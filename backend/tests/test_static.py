from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def make(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html><body>SPA-INDEX</body></html>")
    (dist / "assets" / "app.js").write_text("console.log(1)")
    (dist / "assets" / "pdf.worker.min.mjs").write_text("export {}")
    (dist / "favicon.svg").write_text("<svg/>")
    (tmp_path / "secret.txt").write_text("TOP-SECRET")
    return TestClient(create_app(Settings(data_dir=tmp_path / "data", frontend_dist=dist)))


def test_serves_spa_routes_assets_and_api_side_by_side(tmp_path):
    c = make(tmp_path)
    assert "SPA-INDEX" in c.get("/").text
    assert "SPA-INDEX" in c.get("/library").text and "SPA-INDEX" in c.get("/read/abc123").text  # client-side routes
    assert c.get("/assets/app.js").text == "console.log(1)"
    assert c.get("/favicon.svg").text == "<svg/>"
    assert c.get("/api/health").json() == {"status": "ok"}
    assert c.get("/api/nope").status_code in (404, 200) and "SPA-INDEX" not in c.get("/api/books/x").text


def test_worker_module_has_a_javascript_mime_type(tmp_path):
    r = make(tmp_path).get("/assets/pdf.worker.min.mjs")
    assert r.status_code == 200 and "javascript" in r.headers["content-type"]


def test_static_route_cannot_escape_the_dist_directory(tmp_path):
    c = make(tmp_path)
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt", "/..%2fsecret.txt"):
        assert "TOP-SECRET" not in c.get(path).text, path


def test_without_a_build_the_api_still_works(tmp_path):
    c = TestClient(create_app(Settings(data_dir=tmp_path / "data")))
    assert c.get("/api/health").status_code == 200 and c.get("/library").status_code == 404
