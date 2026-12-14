"""Builds real PDFs (text, TOC'd, scanned) for integration tests using the backend's own test builders."""
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(root))
from tests.conftest import CH1, CH2, CH3, build_pdf, to_scanned  # noqa: E402

out = pathlib.Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
chapters = [("Chapter 1: Photosynthesis", CH1), ("Chapter 2: Respiration", CH2), ("Chapter 3: Genetics", CH3)]
for name, header in (("api", "API Flow Header"), ("ui", "UI Flow Header"), ("engine", "Engine Flow Header"), ("scan-src", "Scan Source Header")):
    build_pdf(out / f"{name}.pdf", chapters, toc=True, header=header)
to_scanned(out / "scan-src.pdf", out / "scan.pdf")
(out / "scan-src.pdf").unlink()
(out / "not-a-pdf.pdf").write_bytes(b"this is plainly not a pdf file")
print("fixtures:", sorted(p.name for p in out.iterdir()))
