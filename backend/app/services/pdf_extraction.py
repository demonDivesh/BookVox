"""Page-by-page PDF text extraction preserving reading order, paragraphs and font metadata."""
import re
import statistics
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from app.services.ocr import OcrEngine

MIN_CHARS_PER_PAGE = 25
_SENTENCE_END = re.compile(r"[.!?:;\"”’)\]।]$")
_PAGE_NUM = re.compile(r"^(page\s+)?[\divxlc]{1,6}(\s+of\s+\d+)?$", re.I)


@dataclass
class RawPara:
    text: str
    size: float
    bold: bool
    x0: float = 0
    y0: float = 0
    x1: float = 0
    y1: float = 0


@dataclass
class ExtractedParagraph:
    page: int
    text: str
    size: float | None
    kind: str = "body"


@dataclass
class ExtractedDoc:
    page_count: int
    paragraphs: list[ExtractedParagraph]
    toc: list[tuple[int, str, int]]
    title: str | None = None
    scanned_pages: list[int] = field(default_factory=list)
    ocr_pages: list[int] = field(default_factory=list)
    failed_pages: list[int] = field(default_factory=list)
    ocr_failed_pages: list[int] = field(default_factory=list)
    body_size: float = 0.0


def join_lines(lines: list[str]) -> str:
    out = ""
    for ln in lines:
        ln = ln.replace("\u00ad", "").strip()
        if not ln:
            continue
        if out.endswith("-") and not out.endswith(" -") and ln[:1].islower():
            out = out[:-1] + ln
        else:
            out = f"{out} {ln}" if out else ln
    return re.sub(r"\s+", " ", out).strip()


def _block_to_paras(block: dict) -> list[RawPara]:
    lines = []
    for ln in block.get("lines", []):
        spans = [s for s in ln["spans"] if s["text"].strip()]
        if not spans:
            continue
        chars = sum(len(s["text"]) for s in spans)
        size = sum(s["size"] * len(s["text"]) for s in spans) / chars
        bold = sum(len(s["text"]) for s in spans if s["flags"] & 16 or "bold" in s["font"].lower()) > chars / 2
        lines.append((("".join(s["text"] for s in spans)), size, bold, ln["bbox"]))
    if not lines:
        return []
    groups: list[list] = [[lines[0]]]
    bx0 = block["bbox"][0]
    for prev, cur in zip(lines, lines[1:]):
        gap = cur[3][1] - prev[3][3]
        height = max(prev[3][3] - prev[3][1], 1)
        indent = cur[3][0] - bx0
        if gap > 0.6 * height or (indent > cur[1] and _SENTENCE_END.search(prev[0].strip())):
            groups.append([cur])
        else:
            groups[-1].append(cur)
    paras = []
    for g in groups:
        text = join_lines([x[0] for x in g])
        if not text:
            continue
        n = sum(len(x[0]) for x in g)
        paras.append(RawPara(text, sum(x[1] * len(x[0]) for x in g) / n,
                             sum(len(x[0]) for x in g if x[2]) > n / 2,
                             min(x[3][0] for x in g), g[0][3][1], max(x[3][2] for x in g), g[-1][3][3]))
    return paras


def _order_segment(seg: list[RawPara], width: float) -> list[RawPara]:
    mid = width / 2
    left = [b for b in seg if b.x1 <= mid * 1.1]
    right = [b for b in seg if b.x0 >= mid * 0.9]
    if len(left) >= 2 and len(right) >= 2 and len(left) + len(right) == len(seg):
        return sorted(left, key=lambda b: b.y0) + sorted(right, key=lambda b: b.y0)
    return sorted(seg, key=lambda b: (round(b.y0 / 3), b.x0))


def order_blocks(blocks: list[RawPara], width: float) -> list[RawPara]:
    """Reading order: full-width blocks split the page into segments; two-column segments read left then right."""
    out: list[RawPara] = []
    seg: list[RawPara] = []
    for b in sorted(blocks, key=lambda b: (b.y0, b.x0)):
        if b.x1 - b.x0 >= 0.6 * width:
            out.extend(_order_segment(seg, width)); seg = []
            out.append(b)
        else:
            seg.append(b)
    out.extend(_order_segment(seg, width))
    return out


def _signature(text: str) -> str:
    return re.sub(r"\d+", "#", text.lower().strip())


def _strip_margins(pages: dict[int, tuple[list[RawPara], float]]) -> None:
    """Remove running headers/footers and bare page numbers located in the page margins."""
    def in_margin(b: RawPara, h: float) -> bool:
        return b.y1 <= 0.09 * h or b.y0 >= 0.91 * h

    counts: Counter[str] = Counter()
    for blocks, h in pages.values():
        counts.update({_signature(b.text) for b in blocks if in_margin(b, h)})
    threshold = max(3, int(0.3 * len(pages)))
    for no, (blocks, h) in pages.items():
        pages[no] = ([b for b in blocks if not (in_margin(b, h) and (
            _PAGE_NUM.match(b.text.strip()) or counts[_signature(b.text)] >= threshold))], h)


def _split_ocr_text(text: str) -> list[str]:
    return [p for p in (join_lines(c.splitlines()) for c in re.split(r"\n\s*\n", text)) if p]


def _classify_headings(paras: list[ExtractedParagraph], bold_flags: list[bool]) -> float:
    sized = [(p.size, len(p.text)) for p in paras if p.size and p.kind == "body"]
    if not sized:
        return 0.0
    # weighted median of font size by character count
    sized.sort()
    half, acc, body = sum(n for _, n in sized) / 2, 0, sized[0][0]
    for s, n in sized:
        acc += n
        if acc >= half:
            body = s
            break
    for p, bold in zip(paras, bold_flags):
        if not p.size or len(p.text) > 120 or p.text.endswith((",", ";")):
            continue
        if p.size >= body * 1.15 or (bold and len(p.text) <= 80 and p.size >= body * 0.98):
            p.kind = "heading"
    return body


def extract_pdf(path: Path, *, ocr: OcrEngine | None = None, ocr_lang: str = "eng",
                on_progress: Callable[[int, int], None] | None = None) -> ExtractedDoc:
    doc = pymupdf.open(path)
    try:
        n = doc.page_count
        pages: dict[int, tuple[list[RawPara], float]] = {}
        scanned, failed, ocr_pages, ocr_failed = [], [], [], []
        ocr_texts: dict[int, list[str]] = {}
        for i, page in enumerate(doc, start=1):
            try:
                w, h = page.rect.width, page.rect.height
                raw = [p for b in page.get_text("dict")["blocks"] if b.get("type") == 0 for p in _block_to_paras(b)]
                pages[i] = (order_blocks(raw, w), h)
                if sum(len(b.text) for b in raw) < MIN_CHARS_PER_PAGE and page.get_images():
                    scanned.append(i)
                    if ocr is not None and ocr.available():
                        try:
                            ocr_texts[i] = _split_ocr_text(ocr.ocr_page(page, ocr_lang))
                            ocr_pages.append(i)
                        except Exception:
                            ocr_failed.append(i)
            except Exception:
                failed.append(i)
                pages[i] = ([], 0.0)
            if on_progress and (i % 10 == 0 or i == n):
                on_progress(i, n)
        _strip_margins(pages)

        paras: list[ExtractedParagraph] = []
        bold_flags: list[bool] = []
        for no in sorted(pages):
            if no in ocr_texts:
                for t in ocr_texts[no]:
                    paras.append(ExtractedParagraph(no, t, None)); bold_flags.append(False)
                continue
            for b in pages[no][0]:
                if paras and paras[-1].page == no and not _SENTENCE_END.search(paras[-1].text) \
                        and b.text[:1].islower() and paras[-1].kind == "body":
                    paras[-1].text = join_lines([paras[-1].text, b.text])  # sentence split across blocks
                    continue
                paras.append(ExtractedParagraph(no, b.text, round(b.size, 1))); bold_flags.append(b.bold)
        body = _classify_headings(paras, bold_flags)
        toc = [(lvl, t.strip(), pg) for lvl, t, pg in doc.get_toc(simple=True) if t.strip() and 1 <= pg <= n]
        title = (doc.metadata or {}).get("title") or None
        remaining_scanned = [p for p in scanned if p not in ocr_pages]
        return ExtractedDoc(n, paras, toc, title, remaining_scanned, ocr_pages, failed, ocr_failed, body)
    finally:
        doc.close()


def median_size(paras: list[ExtractedParagraph]) -> float:
    sizes = [p.size for p in paras if p.size]
    return statistics.median(sizes) if sizes else 0.0
