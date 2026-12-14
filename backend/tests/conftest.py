import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

CH1 = ["Photosynthesis converts light energy into chemical energy. Plants absorb sunlight using chlorophyll in the "
       "chloroplasts. The process produces glucose and releases oxygen.",
       "The inter-\nnational community studies carbon fixation closely. Dr. Smith et al. measured rates in 1998. "
       "The Calvin cycle runs in the stroma."]
CH2 = ["Cellular respiration releases the energy stored in glucose. Mitochondria are the main site of this process. "
       "It consumes oxygen and produces carbon dioxide.",
       "Fermentation is an anaerobic alternative. Yeast converts sugar into ethanol and carbon dioxide."]
CH3 = ["Genetics studies heredity and variation in living organisms. Gregor Mendel described the laws of inheritance "
       "using pea plants. Alleles can be dominant or recessive."]


def build_pdf(path, chapters, *, toc=False, header="Biology Primer Running Header"):
    doc = pymupdf.open()
    entries = []
    for title, paras in chapters:
        page = doc.new_page()
        y = 100
        assert page.insert_textbox(pymupdf.Rect(50, y, 545, y + 60), title, fontsize=24, fontname="hebo") >= 0
        entries.append([1, title, doc.page_count])
        y += 70
        for p in paras:
            if y > 650:
                page = doc.new_page(); y = 100
            assert page.insert_textbox(pymupdf.Rect(50, y, 545, y + 95), p, fontsize=11, fontname="helv") >= 0
            y += 105
    for i, pg in enumerate(doc, start=1):
        pg.insert_text((50, 30), header, fontsize=9)
        pg.insert_text((280, 810), str(i), fontsize=9)
    if toc:
        doc.set_toc(entries)
    doc.save(path)
    doc.close()


def build_two_column(path):
    doc = pymupdf.open()
    page = doc.new_page()
    assert page.insert_textbox(pymupdf.Rect(50, 40, 545, 90), "Two Column Article", fontsize=20, fontname="hebo") >= 0
    for x, tag in ((50, "LEFT"), (315, "RIGHT")):
        for n, y in enumerate((120, 280), start=1):
            page.insert_textbox(pymupdf.Rect(x, y, x + 230, y + 120),
                                f"{tag}{n} column paragraph with enough words to wrap across several lines of text.",
                                fontsize=11, fontname="helv")
    doc.save(path)


def to_scanned(src, dst):
    s = pymupdf.open(src)
    out = pymupdf.open()
    for page in s:
        pix = page.get_pixmap(dpi=200)
        np = out.new_page(width=page.rect.width, height=page.rect.height)
        np.insert_image(np.rect, stream=pix.tobytes("png"))
    out.save(dst)


class FakeLLM:
    name, model = "fake", "fake-model"

    def __init__(self):
        self.calls, self.error, self.reply = [], None, "**From the book** answer [p.1]"

    async def complete(self, messages, *, max_tokens, temperature=0.3):
        self.calls.append({"messages": messages, "max_tokens": max_tokens})
        if self.error:
            raise self.error
        return self.reply


class FakeOcr:
    def __init__(self, available=True, fail=False):
        self._a, self.fail = available, fail

    def available(self): return self._a
    def languages(self): return ["eng", "hin"] if self._a else []

    def ocr_page(self, page, lang):
        if self.fail:
            raise RuntimeError("ocr exploded")
        return "Recovered scanned text about mitochondria.\n\nSecond recovered paragraph."


@pytest.fixture
def settings(tmp_path):
    return Settings(data_dir=tmp_path / "data", rate_upload_per_min=1000, rate_ai_per_min=1000)


@pytest.fixture
def llm():
    return FakeLLM()


@pytest.fixture
def make_client(settings):
    def _make(**kw):
        return TestClient(create_app(kw.pop("settings", settings), **kw))
    return _make


@pytest.fixture
def client(make_client, llm):
    return make_client(llm=llm, ocr=FakeOcr())


@pytest.fixture
def pdf_path(tmp_path):
    p = tmp_path / "primer.pdf"
    build_pdf(p, [("Chapter 1: Photosynthesis", CH1), ("Chapter 2: Respiration", CH2), ("Chapter 3: Genetics", CH3)])
    return p


def upload(client, path, name=None, content_type="application/pdf"):
    with open(path, "rb") as fh:
        return client.post("/api/books/upload", files={"file": (name or path.name, fh, content_type)})


@pytest.fixture
def book(client, pdf_path):
    r = upload(client, pdf_path)
    assert r.status_code == 202, r.text
    return client.get(f"/api/books/{r.json()['book']['id']}").json()
