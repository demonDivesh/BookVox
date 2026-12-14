import re

from sqlalchemy import delete, func, insert, select, text
from sqlalchemy.orm import Session

from app.models import Chapter, Chunk, Paragraph
from app.services.chunking import ChunkDraft
from app.utils.text import escape_like


def replace_content(db: Session, book_id: str) -> None:
    db.execute(text("DELETE FROM chunks_fts WHERE book_id = :b"), {"b": book_id})
    for model in (Chunk, Chapter, Paragraph):
        db.execute(delete(model).where(model.book_id == book_id))


def add_paragraphs(db: Session, book_id: str, rows: list[dict], batch: int = 500) -> None:
    for i in range(0, len(rows), batch):
        db.execute(insert(Paragraph), [{"book_id": book_id, **r} for r in rows[i:i + batch]])


def add_chapters(db: Session, book_id: str, rows: list[dict]) -> None:
    if rows:
        db.execute(insert(Chapter), [{"book_id": book_id, **r} for r in rows])


def add_chunks(db: Session, book_id: str, drafts: list[ChunkDraft]) -> None:
    for i, d in enumerate(drafts):
        c = Chunk(book_id=book_id, idx=i, page_start=d.page_start, page_end=d.page_end,
                  para_start=d.para_start, para_end=d.para_end, text=d.text)
        db.add(c)
        db.flush()
        db.execute(text("INSERT INTO chunks_fts(text, book_id, chunk_id) VALUES (:t, :b, :c)"),
                   {"t": d.text, "b": book_id, "c": c.id})


def paragraphs_for_pages(db: Session, book_id: str, start: int, end: int) -> list[Paragraph]:
    return list(db.scalars(select(Paragraph).where(
        Paragraph.book_id == book_id, Paragraph.page_number.between(start, end)).order_by(Paragraph.idx)))


def paragraphs_in_range(db: Session, book_id: str, idx_start: int, idx_end: int) -> list[Paragraph]:
    return list(db.scalars(select(Paragraph).where(
        Paragraph.book_id == book_id, Paragraph.idx.between(idx_start, idx_end)).order_by(Paragraph.idx)))


def get_paragraph(db: Session, book_id: str, idx: int) -> Paragraph | None:
    return db.scalar(select(Paragraph).where(Paragraph.book_id == book_id, Paragraph.idx == idx))


def paragraph_count(db: Session, book_id: str) -> int:
    return db.scalar(select(func.count()).select_from(Paragraph).where(Paragraph.book_id == book_id)) or 0


def list_chapters(db: Session, book_id: str) -> list[Chapter]:
    return list(db.scalars(select(Chapter).where(Chapter.book_id == book_id).order_by(Chapter.order)))


def get_chapter(db: Session, book_id: str, chapter_id: int) -> Chapter | None:
    return db.scalar(select(Chapter).where(Chapter.book_id == book_id, Chapter.id == chapter_id))


def chapter_for_page(db: Session, book_id: str, page: int) -> Chapter | None:
    return db.scalar(select(Chapter).where(Chapter.book_id == book_id, Chapter.start_page <= page)
                     .order_by(Chapter.order.desc()).limit(1))


def search_paragraphs(db: Session, book_id: str, query: str, limit: int, offset: int) -> tuple[int, list[Paragraph]]:
    pattern = f"%{escape_like(query)}%"
    cond = (Paragraph.book_id == book_id, Paragraph.text.ilike(pattern, escape="\\"))
    total = db.scalar(select(func.count()).select_from(Paragraph).where(*cond)) or 0
    rows = list(db.scalars(select(Paragraph).where(*cond).order_by(Paragraph.idx).limit(limit).offset(offset)))
    return total, rows


_WORD = re.compile(r"\w+", re.UNICODE)


def fts_query(question: str, stopwords: set[str]) -> str | None:
    terms = [t for t in _WORD.findall(question.lower()) if len(t) > 1 and t not in stopwords]
    terms = list(dict.fromkeys(terms))[:16]
    return " OR ".join(f'"{t}"' for t in terms) if terms else None


def fts_search(db: Session, book_id: str, match: str, k: int) -> list[Chunk]:
    ids = [r[0] for r in db.execute(text(
        "SELECT chunk_id FROM chunks_fts WHERE chunks_fts MATCH :q AND book_id = :b ORDER BY bm25(chunks_fts) LIMIT :k"),
        {"q": match, "b": book_id, "k": k})]
    if not ids:
        return []
    by_id = {c.id: c for c in db.scalars(select(Chunk).where(Chunk.id.in_(ids)))}
    return [by_id[i] for i in ids if i in by_id]


def chunks_for_page(db: Session, book_id: str, page: int, limit: int = 3) -> list[Chunk]:
    return list(db.scalars(select(Chunk).where(
        Chunk.book_id == book_id, Chunk.page_start <= page, Chunk.page_end >= page).order_by(Chunk.idx).limit(limit)))
