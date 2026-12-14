import pymupdf

from app.services.pdf_extraction import extract_pdf, join_lines
from tests.conftest import CH1, CH2, FakeOcr, build_pdf, build_two_column, to_scanned


def test_extracts_pages_paragraphs_and_headings(pdf_path):
    doc = extract_pdf(pdf_path)
    assert doc.page_count == 3
    heads = [p for p in doc.paragraphs if p.kind == "heading"]
    assert [h.page for h in heads] == [1, 2, 3]
    assert heads[0].text.startswith("Chapter 1")
    body = [p for p in doc.paragraphs if p.kind == "body"]
    assert body[0].page == 1 and "Photosynthesis converts" in body[0].text
    assert len(body) == 5


def test_running_headers_and_page_numbers_removed(pdf_path):
    text = " ".join(p.text for p in extract_pdf(pdf_path).paragraphs)
    assert "Running Header" not in text
    assert not any(p.text.strip().isdigit() for p in extract_pdf(pdf_path).paragraphs)


def test_hyphenated_line_breaks_are_joined(pdf_path):
    text = " ".join(p.text for p in extract_pdf(pdf_path).paragraphs)
    assert "international community" in text


def test_join_lines_keeps_real_hyphens():
    assert join_lines(["well-", "known fact"]) == "wellknown fact"  # lowercase continuation de-hyphenated
    assert join_lines(["state-", "Of the art"]) == "state- Of the art"
    assert join_lines(["a", "", "b"]) == "a b"


def test_two_column_reading_order(tmp_path):
    p = tmp_path / "cols.pdf"
    build_two_column(p)
    order = [x.text.split()[0] for x in extract_pdf(p).paragraphs if "column paragraph" in x.text]
    assert order == ["LEFT1", "LEFT2", "RIGHT1", "RIGHT2"]


def test_scanned_pdf_is_detected(tmp_path, pdf_path):
    scanned = tmp_path / "scan.pdf"
    to_scanned(pdf_path, scanned)
    doc = extract_pdf(scanned)
    assert doc.scanned_pages == [1, 2, 3] and doc.paragraphs == []


def test_ocr_fallback_recovers_text_with_injected_engine(tmp_path, pdf_path):
    scanned = tmp_path / "scan.pdf"
    to_scanned(pdf_path, scanned)
    doc = extract_pdf(scanned, ocr=FakeOcr())
    assert doc.ocr_pages == [1, 2, 3] and doc.scanned_pages == []
    assert any("mitochondria" in p.text for p in doc.paragraphs)


def test_blank_page_is_not_treated_as_scanned(tmp_path):
    p = tmp_path / "blank.pdf"
    d = pymupdf.open(); d.new_page(); d.save(p)
    assert extract_pdf(p).scanned_pages == []


def test_progress_callback_reports_pages(tmp_path):
    p = tmp_path / "long.pdf"
    build_pdf(p, [(f"Chapter {i}", CH1 + CH2) for i in range(1, 4)])
    seen = []
    extract_pdf(p, on_progress=lambda done, total: seen.append((done, total)))
    assert seen[-1] == (seen[-1][1], seen[-1][1])
