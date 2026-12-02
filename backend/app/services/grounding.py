"""Point every extracted value back to where it is printed on the page.

The page is read as words with boxes: from the PDF text layer (pdfplumber) or, for images, from
Tesseract's word boxes. A field is grounded only when its value is actually found:

* amounts by numeric value ("1,034.00", "$1034", "1.034,00" all equal 1034.00), preferring the line
  that carries the field's own label ("Subtotal", "Sales tax 8%", "Total due"),
* dates by calendar value in any common printed form (14/03/2026, 03-14-2026, 14 Mar 2026, ...),
* text by an exact run of normalised tokens on one line.

If a value cannot be found, the field gets no box. Nothing is ever placed at a guessed position.

Boxes are stored as fractions of the page, [x0, y0, x1, y1] in 0..1 with the origin top-left, so the
client can draw them over a page image of any size.
"""

from __future__ import annotations

import io
import logging
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

logger = logging.getLogger(__name__)

AMOUNT_KEYS = {"subtotal", "tax", "total_amount", "shipping", "discount", "amount_due", "balance_due"}
DATE_KEYS = {"invoice_date", "due_date", "date", "po_date", "issue_date"}
NOT_GROUNDED = {"line_items"}

# Words that should appear on the same line as the value. Checked in order; the first hit wins.
LABELS: dict[str, tuple[str, ...]] = {
    "total_amount": ("total due", "amount due", "balance due", "grand total", "total"),
    "subtotal": ("subtotal", "sub-total", "sub total"),
    "tax": ("tax", "vat", "gst"),
    "shipping": ("shipping", "delivery", "freight"),
    "discount": ("discount",),
    "invoice_date": ("date",),
    "due_date": ("due",),
    "invoice_number": ("invoice", "no", "number", "#"),
}

DATE_FORMATS = (
    "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d", "%d-%m-%Y", "%m-%d-%Y", "%Y-%m-%d", "%d.%m.%Y",
    "%d/%m/%y", "%m/%d/%y", "%d-%m-%y", "%d.%m.%y",
    "%d %b %Y", "%d %B %Y", "%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y", "%d-%b-%Y", "%d-%b-%y",
)

_CODES = r"USD|EUR|GBP|INR|MYR|SGD|AUD|CAD|NZD|JPY|CNY|HKD|CHF|AED|ZAR|RM|Rs\.?"
_CURRENCY = re.compile(rf"^(?:{_CODES}|[$€£¥₹])\s*|\s*(?:{_CODES})$")


@dataclass
class Word:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2

    @property
    def h(self) -> float:
        return self.y1 - self.y0


@dataclass
class Page:
    number: int
    width: float
    height: float
    words: list[Word] = field(default_factory=list)

    def lines(self) -> list[list[Word]]:
        """Group words into reading lines (same baseline within half a word height), left to right."""
        if not self.words:
            return []
        heights = sorted(w.h for w in self.words if w.h > 0) or [10.0]
        tol = heights[len(heights) // 2] * 0.5
        lines: list[list[Word]] = []
        for w in sorted(self.words, key=lambda w: (w.cy, w.x0)):
            if lines and abs(lines[-1][0].cy - w.cy) <= tol:
                lines[-1].append(w)
            else:
                lines.append([w])
        return [sorted(line, key=lambda w: w.x0) for line in lines]


# ----------------------------------------------------------------------------------------- layout


def extract_layout(file_path: str, file_type: str | None = None) -> list[Page]:
    """Words with boxes for every page. Empty list when the file has no readable geometry."""
    kind = (file_type or file_path.rsplit(".", 1)[-1]).lower().lstrip(".")
    try:
        if kind == "pdf" or file_path.lower().endswith(".pdf"):
            return _pdf_layout(file_path)
        if kind in {"png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"}:
            return _image_layout(file_path)
    except Exception as exc:  # grounding must never break ingestion
        logger.warning("layout extraction failed for %s: %s", file_path, exc)
    return []


def _pdf_layout(path: str) -> list[Page]:
    import pdfplumber

    pages: list[Page] = []
    with pdfplumber.open(path) as pdf:
        for i, p in enumerate(pdf.pages, start=1):
            words = [
                Word(str(w["text"]).strip(), float(w["x0"]), float(w["top"]), float(w["x1"]), float(w["bottom"]))
                for w in (p.extract_words(keep_blank_chars=False) or [])
                if str(w.get("text", "")).strip()
            ]
            pages.append(Page(i, float(p.width), float(p.height), words))
    return pages


def _image_layout(path: str) -> list[Page]:
    import pytesseract
    from PIL import Image

    with Image.open(path) as img:
        img = img.convert("RGB")
        data = pytesseract.image_to_data(img, output_type=pytesseract.Output.DICT)
        words = []
        for text, conf, x, y, w, h in zip(
            data["text"], data["conf"], data["left"], data["top"], data["width"], data["height"]
        ):
            text = str(text).strip()
            try:
                ok = float(conf) >= 30
            except (TypeError, ValueError):
                ok = False
            if text and ok:
                words.append(Word(text, float(x), float(y), float(x + w), float(y + h)))
        return [Page(1, float(img.width), float(img.height), words)]


def layout_as_dict(pages: list[Page]) -> dict[str, Any]:
    return {
        "total_pages": len(pages),
        "pages": [
            {
                "page_number": p.number,
                "width": p.width,
                "height": p.height,
                "words": [{"text": w.text, "bbox": [w.x0, w.y0, w.x1, w.y1]} for w in p.words],
            }
            for p in pages
        ],
    }


# ------------------------------------------------------------------------------------- matching


def parse_amount(text: str) -> Decimal | None:
    s = text.strip().strip("()").replace("−", "-")
    s = _CURRENCY.sub("", s).strip()
    if not s or not re.fullmatch(r"-?[\d.,]*\d", s):
        return None
    if "," in s and "." in s:
        s = s.replace(",", "") if s.rfind(".") > s.rfind(",") else s.replace(".", "").replace(",", ".")
    elif "," in s:
        s = s.replace(",", ".") if re.search(r",\d{2}$", s) and s.count(",") == 1 else s.replace(",", "")
    try:
        return Decimal(s).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None


def _value_amount(value: str) -> Decimal | None:
    try:
        return Decimal(str(value).replace(",", "").strip()).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return parse_amount(str(value))


def _value_date(value: str) -> date | None:
    try:
        return date.fromisoformat(str(value).strip()[:10])
    except ValueError:
        return None


def _parse_date(text: str) -> set[date]:
    s = text.strip().strip(",;:").replace("  ", " ")
    found: set[date] = set()
    for fmt in DATE_FORMATS:
        try:
            found.add(datetime.strptime(s, fmt).date())
        except ValueError:
            continue
    return found


def _norm(token: str) -> str:
    return re.sub(r"[^\w&]+", "", token.lower())


def _line_text(line: list[Word]) -> str:
    return " ".join(w.text for w in line)


def _label_rank(key: str, line: list[Word]) -> int:
    """Lower is better: index of the first label found on the line, or a large number."""
    text = _line_text(line).lower()
    for i, label in enumerate(LABELS.get(key, ())):
        if re.search(rf"(?<![a-z]){re.escape(label)}(?![a-z])", text):
            return i
    return 99


@dataclass
class Hit:
    page: Page
    line: list[Word]
    words: list[Word]

    def box(self) -> list[float]:
        x0 = min(w.x0 for w in self.words) / self.page.width
        y0 = min(w.y0 for w in self.words) / self.page.height
        x1 = max(w.x1 for w in self.words) / self.page.width
        y1 = max(w.y1 for w in self.words) / self.page.height
        return [round(max(0.0, min(1.0, v)), 5) for v in (x0, y0, x1, y1)]


def _find_amount(key: str, value: Decimal, pages: list[Page]) -> Hit | None:
    hits = [
        Hit(p, line, [w])
        for p in pages
        for line in p.lines()
        for w in line
        if parse_amount(w.text) == value
    ]
    if not hits:
        return None
    # Prefer the field's own label on the line; for totals prefer the lowest such line on the page.
    bottom_first = key in {"total_amount", "amount_due", "balance_due"}
    return min(
        hits,
        key=lambda h: (_label_rank(key, h.line), -h.words[0].cy if bottom_first else h.words[0].cy, h.page.number),
    )


def _find_date(key: str, value: date, pages: list[Page]) -> Hit | None:
    hits: list[Hit] = []
    for p in pages:
        for line in p.lines():
            for i in range(len(line)):
                for n in (1, 2, 3):
                    run = line[i : i + n]
                    if len(run) == n and value in _parse_date(" ".join(w.text for w in run)):
                        hits.append(Hit(p, line, run))
    if not hits:
        return None
    return min(hits, key=lambda h: (_label_rank(key, h.line), h.page.number, h.words[0].cy))


def _find_text(key: str, value: str, pages: list[Page]) -> Hit | None:
    target = [t for t in (_norm(x) for x in str(value).split()) if t]
    if not target:
        return None
    hits: list[Hit] = []
    for p in pages:
        for line in p.lines():
            toks = [_norm(w.text) for w in line]
            for i in range(len(line) - len(target) + 1):
                window = [t for t in toks[i : i + len(target)]]
                if window == target:
                    hits.append(Hit(p, line, line[i : i + len(target)]))
    if not hits:
        return None
    return min(hits, key=lambda h: (_label_rank(key, h.line), h.page.number, h.words[0].cy))


def ground_field(key: str, value: Any, pages: list[Page]) -> dict[str, Any] | None:
    """{"page_number", "bounding_box" (page fractions), "evidence_text" (the printed line)} or None."""
    if not pages or value in (None, "", "N/A") or key in NOT_GROUNDED:
        return None
    text = str(value).strip()
    hit: Hit | None = None
    if key in AMOUNT_KEYS:
        amount = _value_amount(text)
        hit = _find_amount(key, amount, pages) if amount is not None else None
    elif key in DATE_KEYS:
        d = _value_date(text)
        hit = _find_date(key, d, pages) if d else None
    else:
        hit = _find_text(key, text, pages)
    if not hit:
        return None
    return {"page_number": hit.page.number, "bounding_box": hit.box(), "evidence_text": _line_text(hit.line)[:500]}


def ground_fields(fields: list[dict[str, Any]], file_path: str | None, file_type: str | None) -> int:
    """Fill page_number / bounding_box / evidence_text in place. Returns how many fields were grounded."""
    if not file_path:
        return 0
    pages = extract_layout(file_path, file_type)
    grounded = 0
    for f in fields:
        if f.get("bounding_box"):
            continue
        try:
            g = ground_field(f.get("field_key", ""), f.get("consensus_value") or f.get("extracted_value"), pages)
        except Exception as exc:
            logger.debug("grounding %s failed: %s", f.get("field_key"), exc)
            g = None
        if g:
            f.update(g)
            grounded += 1
    return grounded


# -------------------------------------------------------------------------------------- render


def render_page(file_path: str, file_type: str | None, page_number: int, max_width: int = 1400) -> bytes | None:
    """JPEG of one page, or None if the page does not exist or the file type has no pages."""
    from PIL import Image

    kind = (file_type or file_path.rsplit(".", 1)[-1]).lower().lstrip(".")
    img: Image.Image | None = None
    if kind == "pdf" or file_path.lower().endswith(".pdf"):
        import pdfplumber

        with pdfplumber.open(file_path) as pdf:
            if not 1 <= page_number <= len(pdf.pages):
                return None
            page = pdf.pages[page_number - 1]
            resolution = max(72, min(200, int(72 * max_width / float(page.width))))
            from app.services.pdfium_lock import PDFIUM_LOCK

            with PDFIUM_LOCK:  # pdfplumber renders through PDFium, which is not thread-safe
                img = page.to_image(resolution=resolution).original.convert("RGB")
    elif kind in {"png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"}:
        if page_number != 1:
            return None
        with Image.open(file_path) as src:
            img = src.convert("RGB")
    if img is None:
        return None
    if img.width > max_width:
        img = img.resize((max_width, round(img.height * max_width / img.width)), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85, optimize=True)
    return buf.getvalue()
