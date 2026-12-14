import pymupdf

from app.core.config import Settings
from tests.conftest import FakeOcr, upload


def test_upload_processes_and_lists(client, pdf_path):
    r = upload(client, pdf_path)
    assert r.status_code == 202
    b = r.json()["book"]
    assert b["title"] == "primer" and b["page_count"] == 3
    got = client.get(f"/api/books/{b['id']}").json()
    assert got["status"] == "ready" and got["language"] == "en" and got["processed_pages"] == 3
    lst = client.get("/api/books", params={"q": "prim"}).json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == b["id"]
    assert client.get("/api/books", params={"q": "zzz"}).json()["total"] == 0


def test_duplicate_upload_is_not_reprocessed(client, pdf_path):
    first = upload(client, pdf_path).json()["book"]["id"]
    r = upload(client, pdf_path, name="renamed.pdf")
    assert r.status_code == 200 and r.json()["duplicate"] is True and r.json()["book"]["id"] == first
    assert client.get("/api/books").json()["total"] == 1


def test_rejects_bad_extension_mime_and_magic(client, tmp_path, pdf_path):
    assert upload(client, pdf_path, name="book.txt").json()["error"]["code"] == "invalid_extension"
    assert upload(client, pdf_path, content_type="text/plain").json()["error"]["code"] == "invalid_mime"
    fake = tmp_path / "fake.pdf"
    fake.write_bytes(b"not really a pdf")
    r = upload(client, fake)
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_pdf"
    empty = tmp_path / "empty.pdf"
    empty.write_bytes(b"")
    assert upload(client, empty).status_code == 422


def test_rejects_truncated_pdf_and_cleans_temp_files(client, tmp_path, pdf_path, settings):
    broken = tmp_path / "broken.pdf"
    broken.write_bytes(b"%PDF-1.7\ngarbage garbage")
    r = upload(client, broken)
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_pdf"
    assert not list(settings.upload_dir.glob(".tmp-*")) and not list(settings.upload_dir.glob("*.pdf"))


def test_rejects_oversize_file(make_client, settings, pdf_path):
    c = make_client(settings=Settings(data_dir=settings.data_dir, max_upload_mb=0))
    r = upload(c, pdf_path)
    assert r.status_code == 413 and r.json()["error"]["code"] == "file_too_large"


def test_rejects_encrypted_pdf(client, tmp_path, pdf_path):
    enc = tmp_path / "enc.pdf"
    d = pymupdf.open(pdf_path)
    d.save(enc, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="secret", owner_pw="owner")
    assert upload(client, enc).json()["error"]["code"] == "pdf_encrypted"


def test_path_traversal_filename_is_neutralised(client, pdf_path, settings):
    r = upload(client, pdf_path, name="../../etc/passwd.pdf")
    assert r.status_code == 202
    book = r.json()["book"]
    assert "/" not in book["filename"] and ".." not in book["filename"]
    assert not any(p.name == "passwd.pdf" for p in settings.data_dir.rglob("*"))


def test_pages_chapters_search_file(client, book):
    pages = client.get(f"/api/books/{book['id']}/pages", params={"start": 1, "limit": 2}).json()
    assert [p["number"] for p in pages["pages"]] == [1, 2]
    para = pages["pages"][0]["paragraphs"][1]
    assert para["kind"] == "body" and para["narration"] and para["narration"][0][0] == 0
    chapters = client.get(f"/api/books/{book['id']}/chapters").json()
    assert [c["title"] for c in chapters] == ["Chapter 1: Photosynthesis", "Chapter 2: Respiration", "Chapter 3: Genetics"]
    hits = client.get(f"/api/books/{book['id']}/search", params={"q": "mitochondria"}).json()
    assert hits["total"] == 1 and hits["hits"][0]["page"] == 2 and "Mitochondria" in hits["hits"][0]["snippet"]
    assert client.get(f"/api/books/{book['id']}/search", params={"q": "100%_"}).json()["total"] == 0
    f = client.get(f"/api/books/{book['id']}/file")
    assert f.status_code == 200 and f.content.startswith(b"%PDF-")


def test_pages_beyond_end_are_clamped(client, book):
    pages = client.get(f"/api/books/{book['id']}/pages", params={"start": 3, "limit": 50}).json()
    assert [p["number"] for p in pages["pages"]] == [3]


def test_delete_removes_book_data_and_file(client, book, settings):
    assert any(settings.upload_dir.glob("*.pdf"))
    assert client.delete(f"/api/books/{book['id']}").status_code == 204
    assert client.get(f"/api/books/{book['id']}").status_code == 404
    assert not any(settings.upload_dir.glob("*.pdf"))
    from sqlalchemy import text
    with client.app.state.session_factory() as db:
        assert db.execute(text("SELECT count(*) FROM paragraphs")).scalar() == 0
        assert db.execute(text("SELECT count(*) FROM chunks_fts")).scalar() == 0


def test_structured_errors_and_validation(client, book):
    r = client.get("/api/books/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "book_not_found"
    r = client.get("/api/books", params={"page_size": 1000})
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"
    assert r.json()["error"]["details"]["fields"][0]["field"] == "page_size"
    assert client.get(f"/api/books/{book['id']}/search", params={"q": "a"}).status_code == 422
    assert client.get("/api/health").json() == {"status": "ok"}


def test_upload_rate_limit(make_client, settings, tmp_path):
    c = make_client(settings=Settings(data_dir=settings.data_dir, rate_upload_per_min=2))
    f = tmp_path / "x.txt"; f.write_text("x")
    codes = [upload(c, f).status_code for _ in range(3)]
    assert codes == [422, 422, 429]


def test_processing_failure_marks_book_failed(client, pdf_path, monkeypatch):
    import app.services.ingest as ingest
    monkeypatch.setattr(ingest, "extract_pdf", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    b = upload(client, pdf_path).json()["book"]
    got = client.get(f"/api/books/{b['id']}").json()
    assert got["status"] == "failed" and "extraction failed" in got["status_detail"].lower()
    assert client.post(f"/api/books/{b['id']}/explain", json={"scope": "page", "page": 1}).status_code == 409


def test_scanned_pdf_needs_ocr_then_ocr_recovers_text(make_client, tmp_path, pdf_path, settings):
    from tests.conftest import to_scanned
    scanned = tmp_path / "scan.pdf"
    to_scanned(pdf_path, scanned)
    c = make_client(ocr=FakeOcr())
    b = upload(c, scanned).json()["book"]
    got = c.get(f"/api/books/{b['id']}").json()
    assert got["status"] == "needs_ocr" and got["scanned_pages"] == 3 and "OCR" in got["status_detail"]
    assert c.get(f"/api/books/{b['id']}/search", params={"q": "mitochondria"}).json()["total"] == 0
    r = c.post(f"/api/books/{b['id']}/ocr", json={"lang": "eng"})
    assert r.status_code == 202
    done = c.get(f"/api/books/{b['id']}").json()
    assert done["status"] == "ready" and done["ocr_used"] is True
    assert c.get(f"/api/books/{b['id']}/search", params={"q": "mitochondria"}).json()["total"] == 3


def test_ocr_endpoint_errors(make_client, tmp_path, pdf_path):
    from tests.conftest import to_scanned
    scanned = tmp_path / "scan.pdf"
    to_scanned(pdf_path, scanned)
    c = make_client(ocr=FakeOcr(available=False))
    b = upload(c, scanned).json()["book"]
    assert c.get(f"/api/books/{b['id']}").json()["status_detail"].endswith("not installed on the server.")
    assert c.post(f"/api/books/{b['id']}/ocr", json={}).json()["error"]["code"] == "ocr_unavailable"
    c2 = make_client(ocr=FakeOcr())
    assert c2.post(f"/api/books/{b['id']}/ocr", json={"lang": "xyz"}).json()["error"]["code"] in ("book_not_found",
                                                                                                   "ocr_lang_unavailable")
    b2 = upload(c2, scanned).json()["book"]
    assert c2.post(f"/api/books/{b2['id']}/ocr", json={"lang": "xyz"}).json()["error"]["code"] == "ocr_lang_unavailable"
    assert c2.post(f"/api/books/{b2['id']}/ocr", json={"lang": "bad lang!"}).status_code == 422


def test_ocr_engine_failure_marks_failed(make_client, tmp_path, pdf_path):
    from tests.conftest import to_scanned
    scanned = tmp_path / "scan.pdf"
    to_scanned(pdf_path, scanned)
    c = make_client(ocr=FakeOcr())
    b = upload(c, scanned).json()["book"]
    c.app.state.ocr = FakeOcr(fail=True)
    c.post(f"/api/books/{b['id']}/ocr", json={"lang": "eng"})
    got = c.get(f"/api/books/{b['id']}").json()
    assert got["status"] == "failed"


def test_single_paragraph_lookup(client, book):
    r = client.get(f"/api/books/{book['id']}/paragraphs/1")
    assert r.status_code == 200 and r.json()["idx"] == 1 and r.json()["page"] == 1 and r.json()["narration"]
    assert client.get(f"/api/books/{book['id']}/paragraphs/9999").json()["error"]["code"] == "paragraph_not_found"
