"""Sentence splitting, narration chunks (TTS) and retrieval chunks (LLM context)."""
import re
from collections.abc import Sequence
from dataclasses import dataclass

_ABBREV = {"mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "e.g", "i.e", "fig", "eq", "no",
           "vol", "pp", "inc", "ltd", "co", "cf", "al", "approx", "dept", "u.s", "u.k", "ch", "sec"}
_BOUNDARY = re.compile(r"""([.!?।…]+["'”’)\]]*)(\s+)""")
_TOKEN_BEFORE = re.compile(r"(?:^|(?<=[\s(\"“]))([A-Za-z][A-Za-z.]*)$|([A-Za-z][A-Za-z.'’]*)$")


def split_sentences(text: str) -> list[tuple[int, int]]:
    """Return (start, end) character offsets of sentences; trailing whitespace excluded."""
    spans: list[tuple[int, int]] = []
    start = 0
    for m in _BOUNDARY.finditer(text):
        nxt = text[m.end():m.end() + 1]
        if nxt.islower():
            continue
        if m.group(1) == ".":
            tok = _TOKEN_BEFORE.search(text[start:m.start(1)])
            word = (tok.group(1) or tok.group(2)) if tok else ""
            if word and (word.lower().strip(".") in _ABBREV or (tok.group(1) and len(word.strip(".")) == 1)):
                continue
        spans.append((start, m.end(1)))
        start = m.end()
    if start < len(text) and text[start:].strip():
        spans.append((start, len(text.rstrip())))
    return spans


def _split_long(text: str, s: int, e: int, max_chars: int) -> list[tuple[int, int]]:
    out = []
    while e - s > max_chars:
        window = text[s:s + max_chars]
        cut = max((window.rfind(c) for c in ";:,—–"), default=-1)
        if cut < max_chars * 0.4:
            cut = window.rfind(" ")
        cut = s + cut + 1 if cut >= max_chars * 0.4 else s + max_chars
        piece_end = len(text[:cut].rstrip())
        out.append((s, piece_end))
        s = cut
        while s < e and text[s].isspace():
            s += 1
    if s < e:
        out.append((s, e))
    return out


def narration_chunks(text: str, max_chars: int = 240, min_chars: int = 25) -> list[tuple[int, int]]:
    """Speakable units (sentence-sized, bounded length) as offsets into `text`."""
    units: list[tuple[int, int]] = []
    for s, e in split_sentences(text):
        units.extend([(s, e)] if e - s <= max_chars else _split_long(text, s, e, max_chars))
    merged: list[tuple[int, int]] = []
    for u in units:
        if merged and merged[-1][1] - merged[-1][0] < min_chars and u[1] - merged[-1][0] <= max_chars:
            merged[-1] = (merged[-1][0], u[1])
        else:
            merged.append(u)
    return merged


@dataclass
class ParaRef:
    idx: int
    page: int
    kind: str
    text: str


@dataclass
class ChunkDraft:
    para_start: int
    para_end: int
    page_start: int
    page_end: int
    text: str


def _pack_sentences(text: str, target: int) -> list[str]:
    pieces, cur = [], ""
    for s, e in split_sentences(text):
        sent = text[s:e]
        if cur and len(cur) + len(sent) + 1 > target:
            pieces.append(cur); cur = sent
        else:
            cur = f"{cur} {sent}".strip()
    if cur:
        pieces.append(cur)
    return pieces


def build_retrieval_chunks(paras: Sequence[ParaRef], target: int = 900, hard_max: int = 1400,
                           boundaries: frozenset[int] | set[int] = frozenset()) -> list[ChunkDraft]:
    """Group paragraphs into ~target-sized chunks; a chunk never spans a boundary (chapter start)."""
    chunks: list[ChunkDraft] = []
    cur: list[ParaRef] = []
    size = 0

    def flush() -> None:
        nonlocal cur, size
        if cur:
            chunks.append(ChunkDraft(cur[0].idx, cur[-1].idx, cur[0].page, cur[-1].page,
                                     "\n".join(p.text for p in cur)))
        cur, size = [], 0

    for p in paras:
        if len(p.text) > hard_max:
            flush()
            for piece in _pack_sentences(p.text, target):
                chunks.append(ChunkDraft(p.idx, p.idx, p.page, p.page, piece))
            continue
        if cur and (p.idx in boundaries or size + len(p.text) > target or (p.kind == "heading" and size >= 300)):
            flush()
        cur.append(p)
        size += len(p.text) + 1
    flush()
    return chunks
