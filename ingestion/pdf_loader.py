import io
import logging
import os
import re

import fitz

from config.settings import (
    OCR_DPI,
    OCR_ENABLED,
    OCR_LANGUAGE,
    OCR_MIN_CHARS,
    TESSERACT_CMD,
)

logger = logging.getLogger(__name__)

_ocr_unavailable_reason = None


def _load_tesseract():
    """
    Import pytesseract and check the Tesseract program once. Returns the module,
    or None (with the reason logged once) so indexing never fails because of OCR.
    """
    global _ocr_unavailable_reason
    if _ocr_unavailable_reason is not None:
        return None
    try:
        import pytesseract
        from PIL import Image  # noqa: F401  (pytesseract needs Pillow)

        cmd = os.environ.get("TESSERACT_CMD") or TESSERACT_CMD
        if cmd:
            pytesseract.pytesseract.tesseract_cmd = cmd
        pytesseract.get_tesseract_version()
        return pytesseract
    except Exception as e:  # ImportError, TesseractNotFoundError, ...
        _ocr_unavailable_reason = type(e).__name__
        logger.warning(
            "ocr_unavailable",
            extra={"event": "ocr_unavailable", "reason": _ocr_unavailable_reason},
        )
        return None


def ocr_page(page, pytesseract, dpi=OCR_DPI, language=OCR_LANGUAGE):
    """Render one PDF page to an image and read it with Tesseract."""
    from PIL import Image

    pixmap = page.get_pixmap(dpi=dpi)
    image = Image.open(io.BytesIO(pixmap.tobytes("png")))
    return pytesseract.image_to_string(image, lang=language)


def load_pdf(pdf_path, ocr=OCR_ENABLED):
    """
    Extract text from a PDF with PyMuPDF. Pages with (almost) no text layer,
    such as scanned pages or slides saved as images, are read with Tesseract OCR.
    """
    doc = fitz.open(pdf_path)
    pages = []
    ocr_pages = 0
    pytesseract = None

    try:
        for page in doc:
            text = page.get_text()

            if ocr and len(text.strip()) < OCR_MIN_CHARS:
                pytesseract = pytesseract or _load_tesseract()
                if pytesseract is not None:
                    try:
                        ocr_text = ocr_page(page, pytesseract)
                    except Exception as e:
                        logger.warning(
                            "ocr_page_failed",
                            extra={
                                "event": "ocr_page_failed",
                                "source": str(pdf_path),
                                "page": page.number + 1,
                                "error_type": type(e).__name__,
                            },
                        )
                    else:
                        if len(ocr_text.strip()) > len(text.strip()):
                            text = ocr_text
                            ocr_pages += 1

            pages.append(text)
    finally:
        doc.close()

    if ocr_pages:
        logger.info(
            "ocr_completed",
            extra={"event": "ocr_completed", "source": str(pdf_path), "ocr_pages": ocr_pages},
        )

    text = "".join(pages)
    text = re.sub(r'\n{2,}', '\n', text)

    return text
