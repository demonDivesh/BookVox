import re
import unicodedata
from pathlib import PurePosixPath, PureWindowsPath


def safe_filename(name: str, default: str = "document.pdf", max_len: int = 120) -> str:
    base = PureWindowsPath(PurePosixPath(name or "").name).name
    base = unicodedata.normalize("NFKC", base)
    base = re.sub(r"[^\w .\-]", "_", base).strip(" .")
    base = re.sub(r"\s+", " ", base)
    stem, dot, ext = base.rpartition(".")
    if not dot or ext.lower() != "pdf":
        stem = base
    stem = stem[: max_len - 4].strip(" .") or default[:-4]
    return f"{stem}.pdf"


def escape_like(s: str) -> str:
    return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def clip(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0] or text[:limit]
    return cut.rstrip(",;:") + "…"
