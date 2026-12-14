from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.deps import get_book, get_db
from app.core.ratelimit import rate_limit
from app.models import Book
from app.repositories import annotations as notes_repo
from app.schemas import ai as s
from app.services import ai as service

router = APIRouter(prefix="/api/books/{book_id}", tags=["ai"], dependencies=[rate_limit("ai", "rate_ai_per_min")])


def _ready(book: Book) -> None:
    from app.core.errors import AppError
    if book.status != "ready":
        raise AppError("This book has no extracted text yet.", code="book_not_ready", status_code=409,
                       details={"status": book.status})


@router.post("/explain", response_model=s.ExplainResponse)
async def explain(body: s.ExplainRequest, request: Request, book: Book = Depends(get_book),
                  db: Session = Depends(get_db)):
    _ready(book)
    return await service.explain(db, request.app.state.llm, book, body)


@router.post("/summarize", response_model=s.ExplainResponse)
async def summarize(body: s.SummarizeRequest, request: Request, book: Book = Depends(get_book),
                    db: Session = Depends(get_db)):
    _ready(book)
    return await service.summarize(db, request.app.state.llm, book, body)


@router.post("/chat", response_model=s.ChatResponse)
async def chat(body: s.ChatRequest, request: Request, book: Book = Depends(get_book), db: Session = Depends(get_db)):
    _ready(book)
    return await service.chat(db, request.app.state.llm, request.app.state.retriever, book, body)


@router.get("/chat/history", response_model=list[s.ChatMessageOut])
def history(book: Book = Depends(get_book), db: Session = Depends(get_db)):
    return notes_repo.chat_recent(db, book.id, 100)


@router.delete("/chat/history", status_code=204)
def clear_history(book: Book = Depends(get_book), db: Session = Depends(get_db)):
    notes_repo.chat_clear(db, book.id)
    return Response(status_code=204)
