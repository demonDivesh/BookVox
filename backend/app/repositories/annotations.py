from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Bookmark, ChatMessage, ExplanationCache, Highlight, Note

KINDS = {"bookmarks": Bookmark, "notes": Note, "highlights": Highlight}


def list_items(db: Session, kind: str, book_id: str):
    m = KINDS[kind]
    return list(db.scalars(select(m).where(m.book_id == book_id).order_by(m.page_number, m.id)))


def get_item(db: Session, kind: str, book_id: str, item_id: int):
    m = KINDS[kind]
    return db.scalar(select(m).where(m.book_id == book_id, m.id == item_id))


def create_item(db: Session, kind: str, book_id: str, data: dict):
    obj = KINDS[kind](book_id=book_id, **data)
    db.add(obj)
    db.commit()
    return obj


def delete_item(db: Session, obj) -> None:
    db.delete(obj)
    db.commit()


def cache_get(db: Session, key: str) -> ExplanationCache | None:
    return db.get(ExplanationCache, key)


def cache_put(db: Session, key: str, book_id: str, response: str, model: str) -> None:
    db.merge(ExplanationCache(key=key, book_id=book_id, response=response, model=model))
    db.commit()


def chat_recent(db: Session, book_id: str, n: int) -> list[ChatMessage]:
    rows = list(db.scalars(select(ChatMessage).where(ChatMessage.book_id == book_id)
                           .order_by(ChatMessage.id.desc()).limit(n)))
    return rows[::-1]


def chat_add(db: Session, book_id: str, role: str, content: str, sources: list | None = None) -> ChatMessage:
    msg = ChatMessage(book_id=book_id, role=role, content=content, sources=sources)
    db.add(msg)
    db.commit()
    return msg


def chat_clear(db: Session, book_id: str) -> None:
    for m in db.scalars(select(ChatMessage).where(ChatMessage.book_id == book_id)):
        db.delete(m)
    db.commit()
