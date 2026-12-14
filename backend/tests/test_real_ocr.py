"""Runs the real Tesseract binary end to end (skipped when it is not installed)."""
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.ocr import TesseractOcr
from tests.conftest import CH1, build_pdf, to_scanned, upload

pytestmark = pytest.mark.skipif(not TesseractOcr().available(), reason="tesseract not installed")


def test_real_tesseract_recovers_text_from_scanned_pdf(tmp_path, settings, llm):
    src, scanned = tmp_path / "t.pdf", tmp_path / "s.pdf"
    build_pdf(src, [("Chapter 1: Photosynthesis", CH1)] * 3)
    to_scanned(src, scanned)
    c = TestClient(create_app(settings, llm=llm))  # real TesseractOcr
    b = upload(c, scanned).json()["book"]
    assert c.get(f"/api/books/{b['id']}").json()["status"] == "needs_ocr"
    assert c.post(f"/api/books/{b['id']}/ocr", json={"lang": "eng"}).status_code == 202
    done = c.get(f"/api/books/{b['id']}").json()
    assert done["status"] == "ready" and done["ocr_used"] is True
    hits = c.get(f"/api/books/{b['id']}/search", params={"q": "chlorophyll"}).json()
    assert hits["total"] >= 1
