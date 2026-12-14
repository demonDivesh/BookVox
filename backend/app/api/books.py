import hashlib
import logging
import uuid
from pathlib import Path

import pymupdf
from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.deps import get_book, get_db
from app.core.errors import AppError, NotFound, PayloadTooLarge, ServiceUnavailable, Unprocessable
from app.core.ratelimit import rate_limit
from app.models import Book
from app.repositories import books as books_repo
from app.repositories import content as repo
from app.schemas import books as s
from app.services.chunking import narration_chunks
from app.services.ingest import process_book
from app.utils.text import clip, safe_filename

log = logging.getLogger("bookvox.api")
router = APIRouter(prefix="/api/books", tags=["books"])
CHUNK = 1 << 20


def to_out(book: Book) -> s.BookOut:
    out = s.BookOut.model_validate(book)
    out.completion = round(min(book.max_page / book.page_count, 1.0), 4) if book.page_count else 0.0
    return out


@router.post("/upload", response_model=s.UploadOut, status_code=202, dependencies=[rate_limit("upload", "rate_upload_per_min")])
async def upload(request: Request, file: UploadFile, background: BackgroundTasks, response: Response,
                 db: Session = Depends(get_db)):
    cfg = request.app.state.settings
    name = safe_filename(file.filename or "")
    if not (file.filename or "").lower().endswith(".pdf"):
        raise Unprocessable("Only .pdf files are accepted.", code="invalid_extension")
    if file.content_type not in ("application/pdf", "application/x-pdf", "application/octet-stream"):
        raise Unprocessable("The file's content type is not PDF.", code="invalid_mime")
    cfg.upload_dir.mkdir(parents=True, exist_ok=True)
    tmp = cfg.upload_dir / f".tmp-{uuid.uuid4().hex}"
    sha, size, first = hashlib.sha256(), 0, b""
    try:
        with tmp.open("wb") as fh:
            while chunk := await file.read(CHUNK):
                if not first:
                    first = chunk[:5]
                size += len(chunk)
                if size > cfg.max_upload_bytes:
                    raise PayloadTooLarge(f"File exceeds the {cfg.max_upload_mb} MB limit.", code="file_too_large")
                sha.update(chunk)
                fh.write(chunk)
        if size == 0 or first != b"%PDF-":
            raise Unprocessable("The file is not a valid PDF.", code="invalid_pdf")
        digest = sha.hexdigest()
        if existing := books_repo.by_hash(db, digest):
            tmp.unlink(missing_ok=True)
            response.status_code = 200
            return s.UploadOut(book=to_out(existing), duplicate=True)
        try:
            with pymupdf.open(tmp) as doc:
                if doc.needs_pass:
                    raise Unprocessable("This PDF is password-protected.", code="pdf_encrypted")
                pages = doc.page_count
        except AppError:
            raise
        except Exception:
            raise Unprocessable("The file could not be opened as a PDF.", code="invalid_pdf") from None
        if pages == 0 or pages > cfg.max_pages:
            raise Unprocessable(f"PDF must have between 1 and {cfg.max_pages} pages.", code="invalid_page_count")
        stored = f"{uuid.uuid4().hex}.pdf"
        tmp.replace(cfg.upload_dir / stored)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    book = Book(title=Path(name).stem[:300], filename=name, stored_name=stored, sha256=digest, size_bytes=size,
                page_count=pages)
    db.add(book)
    db.commit()
    background.add_task(process_book, request.app.state.session_factory, cfg, request.app.state.ocr, book.id)
    return s.UploadOut(book=to_out(book))


@router.get("", response_model=s.BookList)
def list_books(q: str | None = Query(None, max_length=200), status: s.Status | None = None,
               sort: str = Query("recent", pattern="^(recent|title|added|progress)$"),
               page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    total, rows = books_repo.list_books(db, q=q, status=status, sort=sort, page=page, page_size=page_size)
    return s.BookList(items=[to_out(b) for b in rows], total=total, page=page, page_size=page_size)


@router.get("/{book_id}", response_model=s.BookOut)
def get_one(book: Book = Depends(get_book), db: Session = Depends(get_db)):
    books_repo.touch(book)
    db.commit()
    return to_out(book)


@router.delete("/{book_id}", status_code=204)
def delete(request: Request, book: Book = Depends(get_book), db: Session = Depends(get_db)):
    books_repo.delete_book(db, book, request.app.state.settings.upload_dir)
    return Response(status_code=204)


@router.get("/{book_id}/file")
def file(request: Request, book: Book = Depends(get_book)):
    path = books_repo.stored_path(request.app.state.settings.upload_dir, book)
    if not path.exists():
        raise NotFound("The stored PDF file is missing.", code="file_missing")
    return FileResponse(path, media_type="application/pdf", filename=book.filename)


@router.get("/{book_id}/pages", response_model=s.PagesOut)
def pages(book: Book = Depends(get_book), start: int = Query(1, ge=1), limit: int = Query(10, ge=1, le=50),
          db: Session = Depends(get_db)):
    end = min(start + limit - 1, max(book.page_count, start))
    by_page: dict[int, list] = {n: [] for n in range(start, end + 1) if n <= book.page_count}
    for p in repo.paragraphs_for_pages(db, book.id, start, end):
        by_page[p.page_number].append(s.ParagraphOut(idx=p.idx, page=p.page_number, kind=p.kind, text=p.text,
                                                      narration=narration_chunks(p.text)))
    return s.PagesOut(book_id=book.id, page_count=book.page_count, start=start, limit=limit,
                      pages=[s.PageOut(number=n, paragraphs=ps) for n, ps in by_page.items()])


@router.get("/{book_id}/paragraphs/{idx}", response_model=s.ParagraphOut)
def paragraph(idx: int, book: Book = Depends(get_book), db: Session = Depends(get_db)):
    p = repo.get_paragraph(db, book.id, idx)
    if p is None:
        raise NotFound("Paragraph not found.", code="paragraph_not_found")
    return s.ParagraphOut(idx=p.idx, page=p.page_number, kind=p.kind, text=p.text, narration=narration_chunks(p.text))


@router.get("/{book_id}/chapters", response_model=list[s.ChapterOut])
def chapters(book: Book = Depends(get_book), db: Session = Depends(get_db)):
    return repo.list_chapters(db, book.id)


@router.get("/{book_id}/search", response_model=s.SearchOut)
def search(q: str = Query(min_length=2, max_length=200), limit: int = Query(30, ge=1, le=100),
           offset: int = Query(0, ge=0), book: Book = Depends(get_book), db: Session = Depends(get_db)):
    total, rows = repo.search_paragraphs(db, book.id, q, limit, offset)
    hits = []
    for p in rows:
        pos = max(p.text.lower().find(q.lower()), 0)
        start = max(pos - 60, 0)
        hits.append(s.SearchHit(paragraph_idx=p.idx, page=p.page_number,
                                snippet=("…" if start else "") + clip(p.text[start:], 200)))
    return s.SearchOut(query=q, total=total, limit=limit, offset=offset, hits=hits)


@router.post("/{book_id}/ocr", response_model=s.BookOut, status_code=202,
             dependencies=[rate_limit("upload", "rate_upload_per_min")])
def run_ocr(request: Request, body: s.OcrRequest, background: BackgroundTasks, book: Book = Depends(get_book),
            db: Session = Depends(get_db)):
    ocr = request.app.state.ocr
    if not ocr.available():
        raise ServiceUnavailable("Tesseract OCR is not installed on the server.", code="ocr_unavailable")
    missing = [x for x in body.lang.split("+") if x not in ocr.languages()]
    if missing:
        raise Unprocessable(f"OCR language data not installed: {', '.join(missing)}.", code="ocr_lang_unavailable",
                            details={"installed": ocr.languages()})
    if book.status in ("queued", "processing"):
        raise AppError("This book is already being processed.", code="already_processing", status_code=409)
    book.status, book.processed_pages = "queued", 0
    db.commit()
    background.add_task(process_book, request.app.state.session_factory, request.app.state.settings, ocr, book.id,
                        use_ocr=True, ocr_lang=body.lang)
    return to_out(book)


def _progress(book: Book) -> s.ProgressOut:
    return s.ProgressOut(current_page=book.current_page, max_page=book.max_page, completion=to_out(book).completion,
                         audio_idx=book.audio_idx, audio_chunk=book.audio_chunk)


@router.get("/{book_id}/progress", response_model=s.ProgressOut)
def get_progress(book: Book = Depends(get_book)):
    return _progress(book)


@router.put("/{book_id}/progress", response_model=s.ProgressOut)
def put_progress(body: s.ProgressIn, book: Book = Depends(get_book), db: Session = Depends(get_db)):
    if body.current_page is not None:
        if book.page_count and body.current_page > book.page_count:
            raise Unprocessable("current_page is beyond the last page.", code="page_out_of_range")
        book.current_page = body.current_page
        book.max_page = max(book.max_page, body.current_page)
    if body.audio_idx is not None:
        book.audio_idx = body.audio_idx
    if body.audio_chunk is not None:
        book.audio_chunk = body.audio_chunk
    books_repo.touch(book)
    db.commit()
    return _progress(book)
