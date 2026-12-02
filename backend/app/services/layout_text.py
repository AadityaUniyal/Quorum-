"""
Geometry-aware text reconstruction.

Plain `extract_text()` returns text in *content-stream* order, which for many generated PDFs is
scrambled (labels detached from their values). Here we rebuild reading order from word bounding
boxes: words are clustered into visual rows, ordered left-to-right, and placed on a fixed-width
character grid so horizontal alignment survives. Column gaps become runs of >= 2 spaces, which the
invoice parser uses to split cells and to line up "label above value" layouts.

Sources of words:
  * PDF text layer via pypdfium2 (robust to odd content streams); text positioned outside the page
    (invisible to a human reader) is discarded.
  * Raster pages / images via Tesseract (`image_to_data`) when available.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from statistics import median

logger = logging.getLogger(__name__)

GRID_COLS = 120  # character grid width used for the reconstructed layout


@dataclass
class Word:
    text: str
    x0: float
    x1: float
    top: float  # top-down coordinates (0 = top of page)
    bottom: float

    @property
    def cy(self) -> float:
        return (self.top + self.bottom) / 2


def words_to_layout_text(words: list[Word], page_width: float) -> str:
    """Cluster words into rows and place them on a character grid."""
    words = [w for w in words if w.text.strip()]
    if not words or page_width <= 0:
        return ""

    heights = [max(w.bottom - w.top, 1.0) for w in words]
    tol = max(0.5 * median(heights), 1.5)

    rows: list[list[Word]] = []
    row_cy: list[float] = []
    for w in sorted(words, key=lambda w: w.cy):
        if rows and abs(w.cy - row_cy[-1]) <= tol:
            rows[-1].append(w)
            row_cy[-1] = sum(x.cy for x in rows[-1]) / len(rows[-1])
        else:
            rows.append([w])
            row_cy.append(w.cy)

    col_pt = page_width / GRID_COLS
    out_lines: list[str] = []
    for row in rows:
        row.sort(key=lambda w: w.x0)
        line = ""
        prev: Word | None = None
        for w in row:
            col = int(round(w.x0 / col_pt))
            if prev is None:
                line = " " * max(col, 0) + w.text
            else:
                gap_pt = w.x0 - prev.x1
                if gap_pt < max(6.0, 1.1 * max(prev.bottom - prev.top, w.bottom - w.top)):
                    line += " " + w.text
                else:
                    target = max(col, len(line) + 2)  # >= 2 spaces => column break
                    line += " " * (target - len(line)) + w.text
            prev = w
        out_lines.append(line.rstrip())
    return "\n".join(out_lines)


# ── PDF text layer (pdfium) ────────────────────────────────────────────────────

def pdf_page_words(page) -> tuple[list[Word], float]:
    """Words of one pypdfium2 page in top-down coordinates; off-page text is dropped."""
    width, height = page.get_size()
    tp = page.get_textpage()
    n = tp.count_chars()
    words: list[Word] = []
    cur: list[tuple[str, float, float, float, float]] = []

    def flush():
        nonlocal cur
        if cur:
            text = "".join(c[0] for c in cur)
            words.append(Word(text, min(c[1] for c in cur), max(c[3] for c in cur),
                              height - max(c[4] for c in cur), height - min(c[2] for c in cur)))
        cur = []

    for i in range(n):
        ch = tp.get_text_range(i, 1)
        if not ch or ch.isspace() or ch in ("\x00", "￾", "\r", "\n"):
            flush()
            continue
        left, bottom, right, top = tp.get_charbox(i, loose=True)
        # Drop text that lies (even partly) outside the page: a human never sees it.
        if right <= 0 or left >= width or top <= 0 or bottom >= height or left < -1 or right > width + 1 \
                or bottom < -1 or top > height + 1:
            flush()
            continue
        if cur:
            _, pl, pb, pr, pt = cur[-1]
            size = max(pt - pb, 1.0)
            # new word on a large horizontal gap or a vertical jump
            if left - pr > 0.35 * size or abs(((top + bottom) / 2) - ((pt + pb) / 2)) > 0.6 * size or left < pl - size:
                flush()
        cur.append((ch, left, bottom, right, top))
    flush()
    return words, float(width)


def pdf_to_layout_text(pdf_path: str) -> str:
    """Layout-preserving text for every page of a PDF (empty string if there is no text layer)."""
    import pypdfium2 as pdfium

    from app.services.pdfium_lock import PDFIUM_LOCK

    pages: list[str] = []
    with PDFIUM_LOCK:
        pdf = pdfium.PdfDocument(pdf_path)
        try:
            for page in pdf:
                words, width = pdf_page_words(page)
                text = words_to_layout_text(words, width)
                if text.strip():
                    pages.append(text)
        finally:
            pdf.close()
    return "\n\n".join(pages)


def pdf_to_ocr_layout_text(pdf_path: str, scale: float = 2.5) -> str:
    """OCR rasterised pages (for scanned PDFs). Raises if Tesseract is unavailable."""
    import pypdfium2 as pdfium

    from app.services.pdfium_lock import PDFIUM_LOCK

    # Render under the PDFium lock, then OCR outside it so Tesseract does not hold up other documents.
    images = []
    with PDFIUM_LOCK:
        pdf = pdfium.PdfDocument(pdf_path)
        try:
            for page in pdf:
                images.append(page.render(scale=scale).to_pil())
        finally:
            pdf.close()
    pages: list[str] = []
    for image in images:
        text = image_to_layout_text(image)
        if text.strip():
            pages.append(text)
    return "\n\n".join(pages)


# ── Raster images (Tesseract) ──────────────────────────────────────────────────

def image_to_layout_text(image) -> str:
    """OCR a PIL image into layout text using Tesseract word boxes."""
    import pytesseract

    data = pytesseract.image_to_data(image.convert("L"), output_type=pytesseract.Output.DICT)
    words: list[Word] = []
    for i, text in enumerate(data["text"]):
        text = (text or "").strip()
        try:
            conf = float(data["conf"][i])
        except (TypeError, ValueError):
            conf = -1
        if not text or conf < 30:
            continue
        x, y, w, h = data["left"][i], data["top"][i], data["width"][i], data["height"][i]
        words.append(Word(text, float(x), float(x + w), float(y), float(y + h)))
    return words_to_layout_text(words, float(image.width))
