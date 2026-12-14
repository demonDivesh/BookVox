import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.services.chunking import ParaRef

_NUM_WORDS = "one two three four five six seven eight nine ten eleven twelve".split()
CHAPTER_RE = re.compile(
    rf"^(chapter|part|unit|lesson|module)\s+(\d+|[ivxlc]+|{'|'.join(_NUM_WORDS)})\b[\s.:–—-]*(.*)$", re.I)


@dataclass
class ChapterDraft:
    title: str
    level: int
    start_page: int
    start_idx: int
    end_idx: int = 0


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def _from_toc(paras: Sequence[ParaRef], toc: list[tuple[int, str, int]]) -> list[ChapterDraft]:
    level1 = [t for t in toc if t[0] == 1]
    entries = level1 if len(level1) >= 2 else [t for t in toc if t[0] <= 2]
    out: dict[int, ChapterDraft] = {}
    for lvl, title, page in entries[:500]:
        on_page = [p for p in paras if p.page == page]
        nt = _norm(title)
        match = next((p for p in on_page if p.kind == "heading"
                      and (_norm(p.text) == nt or (len(_norm(p.text)) > 3 and nt.startswith(_norm(p.text))))), None)
        start = match or next((p for p in paras if p.page >= page), None)
        if start is not None and start.idx not in out:
            out[start.idx] = ChapterDraft(title, lvl, page, start.idx)
    return sorted(out.values(), key=lambda c: c.start_idx)


def _from_headings(paras: Sequence[ParaRef], sizes: dict[int, float], body: float) -> list[ChapterDraft]:
    heads = [p for p in paras if p.kind == "heading"]
    cands: list[ChapterDraft] = []
    for p in heads:
        if CHAPTER_RE.match(p.text):
            title = p.text
            nxt = next((q for q in heads if q.idx == p.idx + 1 and q.page == p.page and not CHAPTER_RE.match(q.text)), None)
            if nxt and CHAPTER_RE.match(p.text).group(3) == "":
                title = f"{p.text}: {nxt.text}"
            cands.append(ChapterDraft(title, 1, p.page, p.idx))
    if len(cands) >= 2:
        return cands
    big = [p for p in heads if body and sizes.get(p.idx, 0) >= body * 1.35]
    dedup: list[ParaRef] = []
    for p in big:
        if not dedup or _norm(dedup[-1].text) != _norm(p.text):
            dedup.append(p)
    if 2 <= len(dedup) <= 80:
        return [ChapterDraft(p.text, 1, p.page, p.idx) for p in dedup]
    return []


def detect_chapters(paras: Sequence[ParaRef], toc: list[tuple[int, str, int]], page_count: int,
                    sizes: dict[int, float] | None = None, body_size: float = 0.0,
                    window_pages: int = 20) -> list[ChapterDraft]:
    """TOC first, then heading patterns, then fixed page windows so chapter playback always works."""
    if not paras:
        return []
    chapters = _from_toc(paras, toc) if toc else []
    if len(chapters) < 2:
        chapters = _from_headings(paras, sizes or {}, body_size)
    if len(chapters) < 2:
        chapters = []
        for start in range(1, page_count + 1, window_pages):
            first = next((p for p in paras if p.page >= start), None)
            if first and (not chapters or chapters[-1].start_idx != first.idx):
                end = min(start + window_pages - 1, page_count)
                chapters.append(ChapterDraft(f"Pages {start}–{end}", 1, first.page, first.idx))
    elif chapters[0].start_idx > 0:
        chapters.insert(0, ChapterDraft("Front matter", 1, paras[0].page, 0))
    last = paras[-1].idx
    for c, nxt in zip(chapters, chapters[1:] + [None]):
        c.end_idx = (nxt.start_idx - 1) if nxt else last
    return chapters
