from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.deps import get_book, get_db
from app.core.errors import NotFound, Unprocessable
from app.models import Book
from app.repositories import annotations as repo
from app.schemas import annotations as s

router = APIRouter(prefix="/api/books/{book_id}", tags=["annotations"])


def _check_page(book: Book, page: int) -> None:
    if book.page_count and page > book.page_count:
        raise Unprocessable("page_number is beyond the last page.", code="page_out_of_range")


def _crud(kind: str, in_model, out_model):
    @router.get(f"/{kind}", response_model=list[out_model], name=f"list_{kind}")
    def list_(book: Book = Depends(get_book), db: Session = Depends(get_db)):
        return repo.list_items(db, kind, book.id)

    @router.post(f"/{kind}", response_model=out_model, status_code=201, name=f"create_{kind}")
    def create(body: in_model, book: Book = Depends(get_book), db: Session = Depends(get_db)):
        _check_page(book, body.page_number)
        return repo.create_item(db, kind, book.id, body.model_dump())

    @router.delete(f"/{kind}/{{item_id}}", status_code=204, name=f"delete_{kind}")
    def delete(item_id: int, book: Book = Depends(get_book), db: Session = Depends(get_db)):
        obj = repo.get_item(db, kind, book.id, item_id)
        if obj is None:
            raise NotFound(f"{kind[:-1].capitalize()} not found.", code=f"{kind[:-1]}_not_found")
        repo.delete_item(db, obj)
        return Response(status_code=204)


_crud("bookmarks", s.BookmarkIn, s.BookmarkOut)
_crud("notes", s.NoteIn, s.NoteOut)
_crud("highlights", s.HighlightIn, s.HighlightOut)


@router.put("/notes/{item_id}", response_model=s.NoteOut)
def update_note(item_id: int, body: s.NoteUpdate, book: Book = Depends(get_book), db: Session = Depends(get_db)):
    note = repo.get_item(db, "notes", book.id, item_id)
    if note is None:
        raise NotFound("Note not found.", code="note_not_found")
    note.content = body.content
    db.commit()
    return note
