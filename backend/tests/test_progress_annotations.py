from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import FakeLLM, FakeOcr


def test_progress_defaults_and_updates(client, book):
    bid = book["id"]
    assert client.get(f"/api/books/{bid}/progress").json()["completion"] == 0
    r = client.put(f"/api/books/{bid}/progress", json={"current_page": 2, "audio_idx": 3, "audio_chunk": 1})
    assert r.status_code == 200 and r.json()["completion"] == round(2 / 3, 4)
    client.put(f"/api/books/{bid}/progress", json={"current_page": 1})
    p = client.get(f"/api/books/{bid}/progress").json()
    assert p["current_page"] == 1 and p["max_page"] == 2 and p["audio_idx"] == 3  # max page never regresses


def test_progress_survives_application_restart(settings, pdf_path):
    from tests.conftest import upload
    c1 = TestClient(create_app(settings, llm=FakeLLM(), ocr=FakeOcr()))
    bid = upload(c1, pdf_path).json()["book"]["id"]
    c1.put(f"/api/books/{bid}/progress", json={"current_page": 3, "audio_idx": 4, "audio_chunk": 2})
    c1.close()
    c2 = TestClient(create_app(settings, llm=FakeLLM(), ocr=FakeOcr()))  # new app, same data dir
    p = c2.get(f"/api/books/{bid}/progress").json()
    assert (p["current_page"], p["audio_idx"], p["audio_chunk"]) == (3, 4, 2)
    assert c2.get(f"/api/books/{bid}").json()["completion"] == 1.0


def test_progress_validation(client, book):
    bid = book["id"]
    r = client.put(f"/api/books/{bid}/progress", json={"current_page": 99})
    assert r.status_code == 422 and r.json()["error"]["code"] == "page_out_of_range"
    assert client.put(f"/api/books/{bid}/progress", json={"current_page": 0}).status_code == 422
    assert client.put(f"/api/books/{bid}/progress", json={"audio_idx": -1}).status_code == 422


def test_bookmarks_crud(client, book):
    bid = book["id"]
    r = client.post(f"/api/books/{bid}/bookmarks", json={"page_number": 2, "label": "Respiration"})
    assert r.status_code == 201
    item = r.json()
    assert client.get(f"/api/books/{bid}/bookmarks").json()[0]["label"] == "Respiration"
    assert client.post(f"/api/books/{bid}/bookmarks", json={"page_number": 50}).status_code == 422
    assert client.post(f"/api/books/{bid}/bookmarks", json={"page_number": 0}).status_code == 422
    assert client.delete(f"/api/books/{bid}/bookmarks/{item['id']}").status_code == 204
    assert client.delete(f"/api/books/{bid}/bookmarks/{item['id']}").status_code == 404
    assert client.get(f"/api/books/{bid}/bookmarks").json() == []


def test_notes_and_highlights(client, book):
    bid = book["id"]
    n = client.post(f"/api/books/{bid}/notes", json={"page_number": 1, "content": "Key idea", "quote": "light"}).json()
    assert client.put(f"/api/books/{bid}/notes/{n['id']}", json={"content": "Edited"}).json()["content"] == "Edited"
    assert client.put(f"/api/books/{bid}/notes/999", json={"content": "x"}).status_code == 404
    assert client.post(f"/api/books/{bid}/notes", json={"page_number": 1, "content": ""}).status_code == 422
    h = client.post(f"/api/books/{bid}/highlights", json={"page_number": 1, "text": "chlorophyll", "color": "green"})
    assert h.status_code == 201
    assert client.post(f"/api/books/{bid}/highlights", json={"page_number": 1, "text": "x", "color": "red"}).status_code == 422
    assert len(client.get(f"/api/books/{bid}/highlights").json()) == 1


def test_annotations_are_scoped_to_their_book(client, book, tmp_path):
    from tests.conftest import CH1, build_pdf, upload
    other = tmp_path / "other.pdf"
    build_pdf(other, [("Chapter 1: Other", CH1)] * 3)
    oid = upload(client, other).json()["book"]["id"]
    b = client.post(f"/api/books/{book['id']}/bookmarks", json={"page_number": 1}).json()
    assert client.delete(f"/api/books/{oid}/bookmarks/{b['id']}").status_code == 404
