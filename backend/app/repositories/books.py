import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import asc, delete, desc, func, select, text
from sqlalchemy.orm import Session

from app.models import Book, Chunk
from app.utils.text import escape_like


def get(db: Session, book_id: str) -> Book | None:
    return db.get(Book, book_id)


def by_hash(db: Session, sha: str) -> Book | None:
    return db.scalar(select(Book).where(Book.sha256 == sha))


def list_books(db: Session, *, q: str | None, status: str | None, sort: str, page: int, page_size: int):
    cond = []
    if q:
        cond.append(Book.title.ilike(f"%{escape_like(q)}%", escape="\\"))
    if status:
        cond.append(Book.status == status)
    total = db.scalar(select(func.count()).select_from(Book).where(*cond)) or 0
    order = {"title": asc(Book.title), "added": desc(Book.created_at),
             "progress": desc(Book.max_page * 1.0 / func.max(Book.page_count, 1)),
             }.get(sort, desc(func.coalesce(Book.last_opened_at, Book.created_at)))
    rows = list(db.scalars(select(Book).where(*cond).order_by(order).limit(page_size).offset((page - 1) * page_size)))
    return total, rows


def delete_book(db: Session, book: Book, upload_dir: Path) -> None:
    db.execute(text("DELETE FROM chunks_fts WHERE book_id = :b"), {"b": book.id})
    db.execute(delete(Chunk).where(Chunk.book_id == book.id))  # explicit, FK cascade covers the rest
    db.delete(book)
    db.commit()
    path = (upload_dir / book.stored_name).resolve()
    if path.parent == upload_dir.resolve():
        path.unlink(missing_ok=True)


def touch(book: Book) -> None:
    book.last_opened_at = datetime.now(timezone.utc)


def stored_path(upload_dir: Path, book: Book) -> Path:
    path = (upload_dir / book.stored_name).resolve()
    if os.path.commonpath([path, upload_dir.resolve()]) != str(upload_dir.resolve()):
        raise ValueError("path escapes upload directory")
    return path
