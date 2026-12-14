"""Upload → extraction → chapters → chunks → FTS index. Runs in a background task."""
import logging
from collections.abc import Callable
from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.models import Book
from app.repositories import content as repo
from app.services.chapters import detect_chapters
from app.services.chunking import ParaRef, build_retrieval_chunks
from app.services.ocr import OcrEngine
from app.services.pdf_extraction import MIN_CHARS_PER_PAGE, extract_pdf
from app.utils.lang import detect_language

log = logging.getLogger("bookvox.ingest")
SCANNED_RATIO = 0.6


def process_book(session_factory: sessionmaker[Session], settings: Settings, ocr: OcrEngine,
                 book_id: str, *, use_ocr: bool = False, ocr_lang: str | None = None) -> None:
    db = session_factory()
    try:
        book = db.get(Book, book_id)
        if book is None:
            return
        book.status, book.status_detail, book.processed_pages = "processing", None, 0
        db.commit()

        def progress(done: int, _total: int) -> None:
            book.processed_pages = done
            db.commit()

        path = settings.upload_dir / book.stored_name
        doc = extract_pdf(path, ocr=ocr if use_ocr else None, ocr_lang=ocr_lang or settings.ocr_default_lang,
                          on_progress=progress)
        repo.replace_content(db, book_id)

        refs = [ParaRef(i, p.page, p.kind, p.text) for i, p in enumerate(doc.paragraphs)]
        repo.add_paragraphs(db, book_id, [
            {"idx": r.idx, "page_number": r.page, "kind": r.kind, "text": r.text, "font_size": p.size}
            for r, p in zip(refs, doc.paragraphs)])
        sizes = {r.idx: (p.size or 0) for r, p in zip(refs, doc.paragraphs)}
        chapters = detect_chapters(refs, doc.toc, doc.page_count, sizes, doc.body_size)
        repo.add_chapters(db, book_id, [
            {"order": i, "title": c.title[:300], "level": c.level, "start_page": c.start_page,
             "start_idx": c.start_idx, "end_idx": c.end_idx} for i, c in enumerate(chapters)])
        repo.add_chunks(db, book_id, build_retrieval_chunks(refs, boundaries={c.start_idx for c in chapters}))

        total_chars = sum(len(p.text) for p in doc.paragraphs)
        book.language = detect_language(" ".join(p.text for p in doc.paragraphs[:400]))
        book.scanned_pages = len(doc.scanned_pages)
        book.ocr_used = bool(doc.ocr_pages)
        book.processed_pages = doc.page_count
        if doc.title and book.title == Path(book.filename).stem:
            book.title = doc.title[:300]

        if use_ocr and doc.ocr_failed_pages and not doc.ocr_pages:
            book.status = "failed"
            book.status_detail = "OCR failed on every scanned page. Check the Tesseract installation and language data."
            db.commit()
            return
        mostly_scanned = doc.page_count and len(doc.scanned_pages) / doc.page_count >= SCANNED_RATIO
        if mostly_scanned or (total_chars < MIN_CHARS_PER_PAGE * max(doc.page_count, 1) * 0.2 and doc.scanned_pages):
            book.status = "needs_ocr"
            book.status_detail = ("This PDF looks scanned (images without selectable text). "
                                  "Run OCR to extract its text." if ocr.available() else
                                  "This PDF looks scanned and Tesseract OCR is not installed on the server.")
        elif doc.page_count and total_chars == 0:
            book.status, book.status_detail = "failed", "No text could be extracted from this PDF."
        else:
            book.status = "ready"
            notes = []
            if doc.scanned_pages:
                notes.append(f"{len(doc.scanned_pages)} page(s) have no selectable text; OCR can recover them.")
            if doc.ocr_failed_pages:
                notes.append(f"OCR failed on {len(doc.ocr_failed_pages)} page(s).")
            if doc.failed_pages:
                notes.append(f"{len(doc.failed_pages)} page(s) could not be read.")
            book.status_detail = " ".join(notes) or None
        db.commit()
    except Exception:  # never log document content
        log.exception("ingest failed for book %s", book_id)
        db.rollback()
        book = db.get(Book, book_id)
        if book:
            book.status, book.status_detail = "failed", "Text extraction failed. The file may be damaged or unsupported."
            db.commit()
    finally:
        db.close()


ProcessFn = Callable[..., None]
