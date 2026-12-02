"""
Text extraction for uploaded documents.

Strategy (each step only runs if the previous produced no usable text):
  PDF   1. text layer via pdfium, rebuilt in *visual* reading order (layout_text)
        2. OCR of rasterised pages with Tesseract (scanned PDFs)
        3. pypdf / pdfplumber plain text as a last resort
  Image Tesseract word boxes -> layout text
  DOCX  paragraphs + tables from document.xml
  TXT   decoded as UTF-8

Failures are reported honestly: an `OCRError` is raised instead of fabricating placeholder text,
so the worker can mark the document FAILED with a reason rather than "approving" nothing.
"""

import asyncio
import logging
import os
import re
import zipfile
from concurrent.futures import ThreadPoolExecutor
from xml.etree import ElementTree

import pytesseract
from PIL import Image

from app.services.layout_text import image_to_layout_text, pdf_to_layout_text, pdf_to_ocr_layout_text

logger = logging.getLogger(__name__)

# Thread pool for non-blocking OCR (bounded to avoid resource exhaustion)
_ocr_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="ocr")
OCR_SEMAPHORE = asyncio.Semaphore(4)

MIN_USEFUL_CHARS = 20


class OCRError(RuntimeError):
    """Raised when no usable text could be extracted from a document."""


# Optional: Tesseract path on Windows if installed in default locations
for _path in (r"C:\Program Files\Tesseract-OCR\tesseract.exe", r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"):
    if os.path.exists(_path):
        pytesseract.pytesseract.tesseract_cmd = _path
        break


def tesseract_available() -> bool:
    try:
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def extract_text_from_image(image_path: str) -> str:
    """OCR an image into layout text. Raises OCRError if Tesseract is unavailable or finds nothing."""
    try:
        img = Image.open(image_path)
        text = image_to_layout_text(img)
    except pytesseract.TesseractNotFoundError as err:
        raise OCRError("OCR engine (Tesseract) is not installed on the server, so this image cannot be read.") from err
    except Exception as err:
        raise OCRError(f"Could not read image: {err}") from err
    if len(text.strip()) < MIN_USEFUL_CHARS:
        raise OCRError("No readable text was found in the image.")
    return text


def _plain_pdf_text(pdf_path: str) -> str:
    """Last-resort plain extraction (content-stream order)."""
    try:
        import pypdf

        reader = pypdf.PdfReader(pdf_path)
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    except Exception as err:
        logger.warning("pypdf fallback failed: %s", err)
        return ""


def extract_text_from_pdf(pdf_path: str) -> str:
    # 1. Text layer, geometry-aware
    try:
        text = pdf_to_layout_text(pdf_path)
        if len(text.strip()) >= MIN_USEFUL_CHARS:
            return text
    except Exception as err:
        logger.warning("pdfium layout extraction failed: %s", err)

    # 2. Scanned PDF -> OCR
    if tesseract_available():
        try:
            text = pdf_to_ocr_layout_text(pdf_path)
            if len(text.strip()) >= MIN_USEFUL_CHARS:
                return text
        except Exception as err:
            logger.warning("PDF OCR failed: %s", err)

    # 3. Plain text
    text = _plain_pdf_text(pdf_path)
    if len(text.strip()) >= MIN_USEFUL_CHARS:
        return text

    if not tesseract_available():
        raise OCRError("This PDF has no text layer and the OCR engine (Tesseract) is not installed on the server.")
    raise OCRError("No readable text was found in this PDF.")


def extract_text_from_docx(path: str) -> str:
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    try:
        with zipfile.ZipFile(path) as z:
            root = ElementTree.fromstring(z.read("word/document.xml"))
    except Exception as err:
        raise OCRError(f"Could not read DOCX file: {err}") from err

    def para_text(p) -> str:
        return "".join(t.text or "" for t in p.iter(f"{{{ns['w']}}}t"))

    lines: list[str] = []
    body = root.find("w:body", ns)
    for el in list(body) if body is not None else []:
        tag = el.tag.split("}")[-1]
        if tag == "p":
            t = para_text(el).strip()
            if t:
                lines.append(t)
        elif tag == "tbl":
            for tr in el.iter(f"{{{ns['w']}}}tr"):
                cells = [re.sub(r"\s+", " ", para_text(tc)).strip() for tc in tr.findall("w:tc", ns)]
                lines.append("   ".join(c for c in cells if c))  # 3 spaces => column break
    text = "\n".join(lines)
    if len(text.strip()) < MIN_USEFUL_CHARS:
        raise OCRError("No readable text was found in the DOCX file.")
    return text


def perform_ocr(file_path: str, filename: str, file_type: str) -> str:
    """Extract text from a stored file (synchronous; used by the worker thread)."""
    ft = (file_type or "").upper()
    if ft == "TXT":
        with open(file_path, encoding="utf-8", errors="replace") as f:
            text = f.read()
        if len(text.strip()) < 3:
            raise OCRError("The text file is empty.")
        return text
    if ft in ("PNG", "JPG", "JPEG", "TIFF", "TIF"):
        return extract_text_from_image(file_path)
    if ft == "PDF":
        return extract_text_from_pdf(file_path)
    if ft == "DOCX":
        return extract_text_from_docx(file_path)
    raise OCRError(f"Unsupported file type: {file_type}")


async def perform_ocr_async(file_path: str, filename: str, file_type: str) -> str:
    """
    Async wrapper for OCR processing. Runs blocking Tesseract/IO calls
    in a ThreadPoolExecutor so the FastAPI event loop stays unblocked.
    Uses a Redis-based distributed semaphore to limit global concurrent OCR jobs.
    """
    from app.services.cache import acquire_redis_semaphore, release_redis_semaphore

    owner_id = None
    for _ in range(30):
        owner_id = acquire_redis_semaphore("ocr", limit=4, timeout=120)
        if owner_id:
            break
        await asyncio.sleep(1.0)

    if not owner_id:
        owner_id = f"fallback_fastapi:{filename}"

    try:
        async with OCR_SEMAPHORE:
            loop = asyncio.get_running_loop()
            return await loop.run_in_executor(_ocr_executor, perform_ocr, file_path, filename, file_type)
    except OCRError:
        raise
    except Exception as e:
        logger.error(f"Async OCR failed for {filename}: {e}")
        raise OCRError(f"OCR processing failed: {str(e)}") from e
    finally:
        release_redis_semaphore("ocr", owner_id)
