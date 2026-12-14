"""Builds budgeted prompt context from stored paragraphs. Never sends a whole book."""
from collections.abc import Sequence
from dataclasses import dataclass

from app.models import Paragraph
from app.utils.text import clip

TARGET_BUDGET = 7000
PER_PARA_CONDENSED = 320


def condense(paras: Sequence[Paragraph], budget: int) -> tuple[str, bool]:
    """Full text if it fits the budget; otherwise headings plus evenly sampled, trimmed paragraphs."""
    def line(p: Paragraph, limit: int | None = None) -> str:
        return f"[p.{p.page_number}] {clip(p.text, limit) if limit else p.text}"

    total = sum(len(p.text) + 8 for p in paras)
    if total <= budget:
        return "\n".join(line(p) for p in paras), False
    heads = [p for p in paras if p.kind == "heading"]
    body = [p for p in paras if p.kind != "heading"]
    room = max(budget - sum(len(p.text) + 8 for p in heads), budget // 2)
    n = max(1, room // (PER_PARA_CONDENSED + 8))
    step = max(len(body) / n, 1)
    picked = {id(body[int(i * step)]) for i in range(min(n, len(body)))}
    chosen = [p for p in paras if p.kind == "heading" or id(p) in picked]
    return "\n".join(line(p, None if p.kind == "heading" else PER_PARA_CONDENSED) for p in chosen), True


@dataclass
class Target:
    text: str
    label: str
    pages: tuple[int, int]
    condensed: bool = False
    before: str = ""
    after: str = ""


def neighbors(paras_before: Sequence[Paragraph], paras_after: Sequence[Paragraph]) -> tuple[str, str]:
    return (clip(" ".join(p.text for p in paras_before), 700), clip(" ".join(p.text for p in paras_after), 400))
