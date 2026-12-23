"""OCR fallback in the PDF loader, with fake pages (no Tesseract needed).
Run: python -m pytest tests/test_ocr.py
"""

import ingestion.pdf_loader as pdf_loader


class FakePage:
    def __init__(self, number, text):
        self.number = number
        self._text = text

    def get_text(self):
        return self._text


class FakeDoc:
    def __init__(self, pages):
        self.pages = pages
        self.closed = False

    def __iter__(self):
        return iter(self.pages)

    def close(self):
        self.closed = True


TEXT_PAGE = "Residual learning eases the training of very deep networks. " * 3
SCANNED_PAGE = "   \n"


def setup(monkeypatch, pages, tesseract=object()):
    doc = FakeDoc(pages)
    ocr_calls = []
    monkeypatch.setattr(pdf_loader.fitz, "open", lambda path: doc)
    monkeypatch.setattr(pdf_loader, "_load_tesseract", lambda: tesseract)

    def fake_ocr(page, pytesseract, **kwargs):
        ocr_calls.append(page.number)
        return f"OCR text from page {page.number + 1}"

    monkeypatch.setattr(pdf_loader, "ocr_page", fake_ocr)
    return doc, ocr_calls


def test_ocr_runs_only_on_pages_without_text(monkeypatch):
    doc, calls = setup(monkeypatch, [FakePage(0, TEXT_PAGE), FakePage(1, SCANNED_PAGE)])
    text = pdf_loader.load_pdf("lecture.pdf")
    assert calls == [1]
    assert "Residual learning" in text
    assert "OCR text from page 2" in text
    assert doc.closed


def test_missing_tesseract_keeps_the_text_layer(monkeypatch):
    _, calls = setup(monkeypatch, [FakePage(0, TEXT_PAGE), FakePage(1, SCANNED_PAGE)], tesseract=None)
    text = pdf_loader.load_pdf("lecture.pdf")
    assert calls == []
    assert "Residual learning" in text


def test_ocr_can_be_turned_off(monkeypatch):
    _, calls = setup(monkeypatch, [FakePage(0, SCANNED_PAGE)])
    pdf_loader.load_pdf("lecture.pdf", ocr=False)
    assert calls == []


def test_a_failing_page_does_not_stop_the_document(monkeypatch):
    doc, _ = setup(monkeypatch, [FakePage(0, SCANNED_PAGE), FakePage(1, TEXT_PAGE)])

    def boom(page, pytesseract, **kwargs):
        raise RuntimeError("tesseract crashed")

    monkeypatch.setattr(pdf_loader, "ocr_page", boom)
    text = pdf_loader.load_pdf("lecture.pdf")
    assert "Residual learning" in text
    assert doc.closed
