import shutil
from typing import Protocol

import pymupdf


class OcrEngine(Protocol):
    def available(self) -> bool: ...
    def languages(self) -> list[str]: ...
    def ocr_page(self, page: "pymupdf.Page", lang: str) -> str: ...


class TesseractOcr:
    def available(self) -> bool:
        return shutil.which("tesseract") is not None

    def languages(self) -> list[str]:
        if not self.available():
            return []
        import pytesseract
        try:
            return sorted(set(pytesseract.get_languages(config="")) - {"osd"})
        except Exception:
            return []

    def ocr_page(self, page: "pymupdf.Page", lang: str) -> str:
        import pytesseract
        from PIL import Image

        pix = page.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY)
        img = Image.frombytes("L", (pix.width, pix.height), pix.samples)
        return pytesseract.image_to_string(img, lang=lang)
