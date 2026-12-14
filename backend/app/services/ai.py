"""Explanation, summary and chat orchestration."""
import hashlib
import json

from sqlalchemy.orm import Session

from app.core.errors import NotFound, Unprocessable
from app.models import Book
from app.repositories import annotations as notes_repo
from app.repositories import content as repo
from app.schemas.ai import ChatRequest, ChatResponse, ExplainRequest, ExplainResponse, SourceRef, SummarizeRequest
from app.services import prompts
from app.services.context import TARGET_BUDGET, Target, condense, neighbors
from app.services.llm import LLMMessage, LLMProvider
from app.services.retrieval import Retriever
from app.utils.text import clip

CHAT_HISTORY_TURNS = 6
CHAT_HISTORY_CHARS = 600
CHAT_CONTEXT_CHARS = 5500
BOOK_OVERVIEW_BUDGET = 8000


def resolve_target(db: Session, book: Book, req: ExplainRequest) -> Target:
    if req.scope == "selection":
        page = req.page or book.current_page or 1
        return Target(req.text.strip(), f"Selected text (page {page})", (page, page))
    if req.scope == "paragraph":
        p = repo.get_paragraph(db, book.id, req.paragraph_idx)
        if p is None:
            raise NotFound("Paragraph not found.", code="paragraph_not_found")
        before = repo.paragraphs_in_range(db, book.id, max(p.idx - 2, 0), p.idx - 1) if p.idx else []
        after = repo.paragraphs_in_range(db, book.id, p.idx + 1, p.idx + 1)
        b, a = neighbors(before, after)
        return Target(p.text, f"Paragraph on page {p.page_number}", (p.page_number,) * 2, before=b, after=a)
    if req.scope == "page":
        if book.page_count and req.page > book.page_count:
            raise Unprocessable("Page is out of range.", code="page_out_of_range")
        paras = repo.paragraphs_for_pages(db, book.id, req.page, req.page)
        text, cond = condense(paras, TARGET_BUDGET)
        return Target(text, f"Page {req.page}", (req.page, req.page), cond)
    chapter = repo.get_chapter(db, book.id, req.chapter_id)
    if chapter is None:
        raise NotFound("Chapter not found.", code="chapter_not_found")
    paras = repo.paragraphs_in_range(db, book.id, chapter.start_idx, chapter.end_idx)
    text, cond = condense(paras, TARGET_BUDGET)
    pages = (paras[0].page_number, paras[-1].page_number) if paras else (chapter.start_page,) * 2
    return Target(text, f"Chapter: {chapter.title}", pages, cond)


def _user_prompt(book: Book, t: Target) -> str:
    parts = [f"BOOK: {book.title}", f"LOCATION: {t.label}, pages {t.pages[0]}-{t.pages[1]}"]
    if t.condensed:
        parts.append("NOTE: the excerpt below is a condensed sample of a long passage; do not claim to cover everything.")
    if t.before:
        parts.append(f"PRECEDING CONTEXT (reference only):\n{t.before}")
    parts.append(f'BOOK EXCERPT (target):\n"""\n{t.text}\n"""')
    if t.after:
        parts.append(f"FOLLOWING CONTEXT (reference only):\n{t.after}")
    return "\n\n".join(parts)


def _cache_key(book: Book, t: Target, language: str, mode: str, action: str, model: str) -> str:
    raw = json.dumps([book.id, hashlib.sha256(t.text.encode()).hexdigest(), language, mode, action, model])
    return hashlib.sha256(raw.encode()).hexdigest()


async def _run(db: Session, llm: LLMProvider, book: Book, t: Target, *, language: str, mode: str, action: str,
               scope: str, refresh: bool) -> ExplainResponse:
    if not t.text.strip():
        raise Unprocessable("There is no extractable text here to work with.", code="no_text")
    key = _cache_key(book, t, language, mode, action, llm.model)
    sources = [SourceRef(page=p) for p in sorted({t.pages[0], t.pages[1]})]
    if not refresh and (hit := notes_repo.cache_get(db, key)):
        return ExplainResponse(text=hit.response, cached=True, language=language, mode=mode, action=action,
                               scope=scope, condensed=t.condensed, sources=sources, model=hit.model)
    text = await llm.complete([LLMMessage("system", prompts.system_prompt(language, mode, action)),
                               LLMMessage("user", _user_prompt(book, t))], max_tokens=prompts.MAX_TOKENS[mode])
    notes_repo.cache_put(db, key, book.id, text, llm.model)
    return ExplainResponse(text=text, cached=False, language=language, mode=mode, action=action, scope=scope,
                           condensed=t.condensed, sources=sources, model=llm.model)


async def explain(db: Session, llm: LLMProvider, book: Book, req: ExplainRequest) -> ExplainResponse:
    t = resolve_target(db, book, req)
    return await _run(db, llm, book, t, language=req.language, mode=req.mode, action=req.action,
                      scope=req.scope, refresh=req.refresh)


async def summarize(db: Session, llm: LLMProvider, book: Book, req: SummarizeRequest) -> ExplainResponse:
    if req.scope == "chapter":
        chapter = repo.get_chapter(db, book.id, req.chapter_id)
        if chapter is None:
            raise NotFound("Chapter not found.", code="chapter_not_found")
        paras = repo.paragraphs_in_range(db, book.id, chapter.start_idx, chapter.end_idx)
        label = f"Chapter: {chapter.title}"
    elif req.scope == "pages":
        paras = repo.paragraphs_for_pages(db, book.id, req.page_start, req.page_end)
        label = f"Pages {req.page_start}-{req.page_end}"
    else:
        paras = repo.paragraphs_in_range(db, book.id, 0, 10**9)
        label = "Whole book (condensed overview)"
    budget = BOOK_OVERVIEW_BUDGET if req.scope == "book" else TARGET_BUDGET
    text, cond = condense(paras, budget)
    pages = (paras[0].page_number, paras[-1].page_number) if paras else (1, 1)
    action = "summary" if req.style == "summary" else "revision_notes"
    return await _run(db, llm, book, Target(text, label, pages, cond), language=req.language, mode=req.mode,
                      action=action, scope=req.scope, refresh=req.refresh)


async def chat(db: Session, llm: LLMProvider, retriever: Retriever, book: Book, req: ChatRequest) -> ChatResponse:
    history = notes_repo.chat_recent(db, book.id, CHAT_HISTORY_TURNS)
    query = req.question
    if len(query.split()) < 5 and history:
        prev = next((m.content for m in reversed(history) if m.role == "user"), "")
        query = f"{prev} {query}"
    chunks = retriever.retrieve(db, book.id, query, k=6, current_page=req.current_page)
    used, budget, blocks = [], CHAT_CONTEXT_CHARS, []
    for c in chunks:
        body = clip(c.text, 1200)
        if budget - len(body) < 0 and used:
            break
        budget -= len(body)
        pages = f"{c.page_start}" if c.page_start == c.page_end else f"{c.page_start}-{c.page_end}"
        blocks.append(f"[p.{pages}]\n{body}")
        used.append(c)
    excerpts = "\n\n".join(blocks) if blocks else "(no relevant excerpts were found in the book)"
    messages = [LLMMessage("system", prompts.chat_system_prompt(req.language, req.mode))]
    messages += [LLMMessage(m.role, clip(m.content, CHAT_HISTORY_CHARS)) for m in history]
    messages.append(LLMMessage("user", f"BOOK: {book.title}\n\nBOOK EXCERPTS:\n{excerpts}\n\nQUESTION: {req.question}"))
    answer = await llm.complete(messages, max_tokens=prompts.MAX_TOKENS[req.mode])
    sources = [SourceRef(page=c.page_start, paragraph_idx=c.para_start, snippet=clip(c.text, 160)) for c in used]
    notes_repo.chat_add(db, book.id, "user", req.question)
    notes_repo.chat_add(db, book.id, "assistant", answer, [s.model_dump() for s in sources])
    return ChatResponse(answer=answer, sources=sources, grounded=bool(used), model=llm.model)
