"""
Layout-aware invoice field extraction (deterministic, no LLM required).

Works on layout text produced by `layout_text` (columns separated by >= 2 spaces and horizontally
aligned), but degrades gracefully to plain "Label: value" text.

Supported label/value geometries:
  1. inline            "Invoice No: INV-1"           (one cell)
  2. same row          "Subtotal:        $1,200.00"  (label cell, value cell to its right)
  3. label above value "INVOICE NUMBER:   DUE DATE:" / "INV-2026-8892   2026-12-01"

Anything that cannot be found is reported as None (never guessed). Amounts are returned as plain
decimal strings; ambiguity is surfaced to the Critic/Auditor rather than hidden.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

CELL_RE = re.compile(r"\S+(?: \S+)*")
CURRENCY_SYMBOLS = {"$": "USD", "€": "EUR", "£": "GBP", "₹": "INR", "¥": "JPY"}
CURRENCY_CODES = ("USD", "EUR", "GBP", "INR", "JPY", "CAD", "AUD", "CHF", "SGD", "AED", "MYR")

# (field, regex). Order matters: more specific first. Matched at the START of a cell.
LABELS: list[tuple[str, str]] = [
    ("invoice_number", r"invoice\s*(?:number|no\.?|num\.?|#|id)|inv\.?\s*(?:no\.?|#|number)|bill\s*(?:no\.?|number)"),
    ("due_date", r"(?:payment\s+)?due\s+date|payment\s+due(?:\s+date)?|due\s+on|date\s+due"),
    ("invoice_date", r"(?:invoice|issue|billing|bill)\s+date|date\s+of\s+(?:invoice|issue)|date"),
    ("subtotal", r"sub[\s\-]?total|net\s+amount|amount\s+before\s+tax|total\s+before\s+tax|taxable\s+(?:value|amount)"),
    ("discount", r"(?:[a-z]+\s+)?discounts?|rebate"),
    ("shipping", r"shipping(?:\s*(?:/|&|and)\s*(?:freight|handling))?|freight|delivery\s+charges?|postage|handling"),
    ("tax", r"(?!(?:tax|vat|gst)\s*(?:id|no\.?|number|reg|registration|remit|code|invoice|exempt)\b)"
            r"(?:(?:(?:sales|state|service|total)\s+)?tax(?:es)?(?:\s*\([^)]*\))?|vat(?:\s*\([^)]*\))?|[cis]?gst(?:\s*\([^)]*\))?)"
            # an inline rate ("Sales tax 8%", "VAT 20 %", "GST @ 6%") is part of the label, not the amount
            r"(?:\s*@?\s*\d{1,2}(?:[.,]\d{1,3})?\s*%)?"),
    ("total", r"grand\s+total|total\s+(?:due|payable|amount(?:\s+due)?|invoice\s+value)|amount\s+(?:due|payable)|balance\s+due|invoice\s+total|total"),
    ("bill_to", r"bill(?:ed)?\s+to|customer|sold\s+to|buyer"),
    ("payment_terms", r"payment\s+terms?|terms"),
    ("po_number", r"(?:purchase\s+order|p\.?o\.?)\s*(?:number|no\.?|#)?"),
]
_LABEL_RES = [(f, re.compile(rf"^(?P<label>{p})(?![A-Za-z0-9])(?P<sep>\s*[:\-#.]?\s*)(?P<rest>.*)$", re.I)) for f, p in LABELS]

COMPANY_SUFFIX = re.compile(
    r"\b(ltd|limited|inc|incorporated|llc|llp|lp|corp|corporation|gmbh|pvt|private|co|company|ag|sa|bv|plc|pte|"
    r"technologies|solutions|systems|services|enterprises|industries|group|labs|holdings|partners|associates|"
    r"consulting|software|logistics|trading|supplies|sdn|bhd|berhad|enterprises?|restaurant|restoran|stores?|"
    r"mart|supermarket|hypermarket|pharmacy|hotel|cafe|bakery|hardware|motor|machinery|stationery|kitchen|"
    r"sarl|srl|spa|oy|nv|kk|gmbh|ug|sas|sl)\b\.?", re.I)
ADDRESS_LIKE = re.compile(
    r"(?i)\b(?:jalan|jln|taman|lorong|persiaran|road|rd|street|st|avenue|ave|lane|ln|boulevard|blvd|floor|flr|"
    r"suite|block|blk|lot|level|marg|nagar|sector|strasse|straße|rue)\b\.?|\b\d{5,6}\b|^no\.?\s*\d")
NON_NAME = re.compile(
    r"^(?:cashier|receipt|official\s+receipt|tax\s+invoice|invoice|cash\s+bill|bill|simplified|gst|tel|phone|fax|"
    r"thank|welcome|document|doc\s+no|member|table|order|date|time|counter|server|cash|change|total|qty|"
    r"item|description|address)\b", re.I)
TITLE_WORDS = re.compile(r"^(?:tax\s+)?invoice(?:\s+(?:copy|original|duplicate))?$|^(?:original|duplicate|copy|bill|receipt|page\s+\d+).*$", re.I)
STOP_NUMBER_WORDS = {
    "payment", "terms", "invoice", "number", "date", "due", "total", "amount", "bill", "billed", "to", "from",
    "net", "days", "no", "na", "n/a", "none", "ref", "reference", "page", "tax", "vat", "subtotal",
}
CURRENCY_WORD_RE = re.compile(r"(?i)\b(?:rs|inr|usd|eur|gbp|cad|aud|chf|sgd|aed|jpy|rm|myr)\b\.?|\bS\$")
AMOUNT_RE = re.compile(r"\(?-?\s*[$€£₹¥]?\s*-?\s*\d[\d.,\s]*\d(?:\s*[$€£₹¥])?\)?|\(?-?\s*[$€£₹¥]?\s*-?\d\)?")
DATE_FORMATS = ("%Y-%m-%d", "%Y/%m/%d", "%d %B %Y", "%d %b %Y", "%B %d, %Y", "%b %d, %Y", "%B %d %Y", "%b %d %Y",
                "%d-%b-%Y", "%d-%B-%Y", "%d.%m.%Y")


# ── Number / date helpers ──────────────────────────────────────────────────────

def parse_amount(raw: str | None) -> Decimal | None:
    """Parse '$1,234.50', '-$1,200.00', '(1,200.00)', '1.234,50 €', '12 500,00' -> Decimal; None if not an amount."""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s or not re.search(r"\d", s):
        return None
    s = CURRENCY_WORD_RE.sub("", s).strip()
    neg = s.startswith("(") and s.endswith(")") or s.startswith("-") or s.startswith("−") or bool(re.match(r"^[$€£₹¥]\s*-", s))
    s = re.sub(r"[^\d.,]", "", s).strip(".,")
    if not s:
        return None
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):  # 1.234,50
            s = s.replace(".", "").replace(",", ".")
        else:  # 1,234.50
            s = s.replace(",", "")
    elif "," in s:
        head, _, tail = s.rpartition(",")
        s = head.replace(",", "") + "." + tail if len(tail) in (1, 2) else s.replace(",", "")
    elif s.count(".") > 1:
        head, _, tail = s.rpartition(".")
        s = head.replace(".", "") + "." + tail if len(tail) in (1, 2) else s.replace(".", "")
    try:
        val = Decimal(s)
    except InvalidOperation:
        return None
    return -val if neg else val


_MONEY_CELL = re.compile(r"^\(?\s*[-−]?\s*[$€£₹¥]?\s*[-−]?\s*\d[\d.,\s]*\)?\s*[$€£₹¥]?$")


def money_value(raw: str | None) -> Decimal | None:
    """Like parse_amount, but only for cells that *look* like money ("VAT-GB-99281726" is not)."""
    if raw is None:
        return None
    cell = CURRENCY_WORD_RE.sub("", str(raw)).strip()
    if not _MONEY_CELL.match(cell):
        return None
    return parse_amount(cell)


def fmt_amount(val: Decimal | None) -> str | None:
    return None if val is None else f"{val.quantize(Decimal('0.01')):.2f}"


def _numeric_date(a: int, b: int, y: int, dayfirst: bool | None) -> str | None:
    if y < 100:
        y += 2000
    order = []
    if a > 12 and b <= 12:
        order = [(a, b)]
    elif b > 12 and a <= 12:
        order = [(b, a)]
    elif dayfirst is True:
        order = [(a, b)]
    elif dayfirst is False:
        order = [(b, a)]
    for day, month in order:
        try:
            return datetime(y, month, day).date().isoformat()
        except ValueError:
            return None
    return None  # ambiguous and no locale hint: leave for a human


def parse_date(raw: str | None, dayfirst: bool | None = None) -> str | None:
    """ISO date for unambiguous inputs. `dayfirst` resolves 03/04/2026-style dates using the document locale."""
    if not raw:
        return None
    s = re.sub(r"\bSept\b", "Sep", re.sub(r"\s+", " ", raw.strip().strip(".,;:")))
    s = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", s)
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    m = re.match(r"^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})$", s)
    if m:
        return _numeric_date(int(m.group(1)), int(m.group(2)), int(m.group(3)), dayfirst)
    return None


_DATE_PATTERNS = [r"\d{4}[-/]\d{1,2}[-/]\d{1,2}", r"\d{1,2}[ -](?:[A-Za-z]{3,9})[ -,]*\d{4}",
                  r"[A-Za-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}", r"(?<!\d)\d{1,2}[/\-.]\d{1,2}[/\-.](?:\d{4}|\d{2})(?!\d)"]


def iter_dates(text: str) -> set[str]:
    """All unambiguous dates found anywhere in `text`, as ISO strings."""
    found: set[str] = set()
    for p in _DATE_PATTERNS:
        for m in re.finditer(p, text):
            for df in (None, True, False):  # verification accepts either reading of an ambiguous date
                iso = parse_date(m.group(0), df)
                if iso:
                    found.add(iso)
    return found


def amounts_in(text: str) -> set[Decimal]:
    """Every number-like token in `text` parsed as a Decimal (for value-vs-source verification)."""
    out: set[Decimal] = set()
    for m in re.finditer(r"\(?-?[$€£₹¥]?\s?-?\d[\d.,]*\d\)?|\d", text):
        v = parse_amount(m.group(0))
        if v is not None:
            out.add(abs(v))
    return out


def find_date_in(text: str, dayfirst: bool | None = None) -> str | None:
    for p in _DATE_PATTERNS:
        for m in re.finditer(p, text):
            iso = parse_date(m.group(0), dayfirst)
            if iso:
                return iso
    return None


# ── Row/cell model ─────────────────────────────────────────────────────────────

@dataclass
class Cell:
    text: str
    start: int
    end: int


@dataclass
class Row:
    idx: int
    cells: list[Cell]

    @property
    def text(self) -> str:
        return "  ".join(c.text for c in self.cells)


def to_rows(text: str) -> list[Row]:
    rows: list[Row] = []
    for line in text.replace("\t", "    ").split("\n"):
        if not line.strip():
            continue
        cells = [Cell(m.group(0), m.start(), m.end()) for m in CELL_RE.finditer(line)]
        if cells:
            rows.append(Row(len(rows), cells))
    return rows


def match_label(cell_text: str) -> tuple[str, str] | None:
    """(field, inline_rest) if the cell starts with a known label."""
    for fld, rx in _LABEL_RES:
        m = rx.match(cell_text.strip())
        if m:
            rest = m.group("rest").strip()
            # "Total Amount Payable ..." style: label must end at a boundary (sep) or consume the whole cell
            return fld, rest
    return None


def is_label_like(cell_text: str) -> bool:
    t = cell_text.strip()
    if t.endswith(":"):
        return True
    m = match_label(t)
    return bool(m and not m[1])


# ── Result ─────────────────────────────────────────────────────────────────────

@dataclass
class ParsedInvoice:
    fields: dict[str, Any] = field(default_factory=dict)
    line_items: list[dict[str, Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    meta: dict[str, Any] = field(default_factory=dict)  # how each value was found (evidence for confidence)


class InvoiceParser:
    TABLE_HEADER_WORDS = re.compile(r"\b(description|item|qty|quantity|unit\s*price|price|rate|amount|total|hsn|sku|code)\b", re.I)

    def __init__(self, text: str):
        self.text = text
        self.meta: dict[str, Any] = {}
        self.rows = to_rows(text)
        self.table_start, self.table_end = self._find_table()
        self.dayfirst = self._infer_dayfirst()

    # ---- table region -------------------------------------------------------
    def _find_table(self) -> tuple[int | None, int | None]:
        for r in self.rows:
            hits = {m.group(1).lower().replace(" ", "") for c in r.cells for m in self.TABLE_HEADER_WORDS.finditer(c.text)}
            if len(r.cells) >= 3 and len(hits) >= 3 and not any(match_label(c.text) and match_label(c.text)[1] for c in r.cells if parse_amount(c.text)):
                start = r.idx
                end = len(self.rows)
                for r2 in self.rows[start + 1:]:
                    first = match_label(r2.cells[0].text) or (match_label(r2.cells[1].text) if len(r2.cells) > 1 else None)
                    if first and first[0] in ("subtotal", "tax", "total", "shipping", "discount") and any(parse_amount(c.text) is not None for c in r2.cells):
                        end = r2.idx
                        break
                return start, end
        return None, None

    def _in_table(self, idx: int) -> bool:
        return self.table_start is not None and self.table_start <= idx < (self.table_end or 0)

    # ---- label/value resolution --------------------------------------------
    def _value_for(self, row: Row, j: int, rest: str) -> str | None:
        if rest:
            return rest
        nxt_start = None
        for k in range(j + 1, len(row.cells)):
            c = row.cells[k]
            if is_label_like(c.text):
                nxt_start = c.start
                break
            return c.text  # same-row value cell
        # label above value: look at the next row for a cell overlapping this label's column span
        if row.idx + 1 < len(self.rows):
            below = self.rows[row.idx + 1]
            right = nxt_start if nxt_start is not None else 10**6
            left_edge = row.cells[j].start - 2
            for c in below.cells:
                if c.start < right and c.end > left_edge:
                    return c.text
        return None

    def _labelled(self, field_name: str, skip_table: bool = True) -> list[tuple[Row, str]]:
        found: list[tuple[Row, str]] = []
        for r in self.rows:
            if skip_table and self._in_table(r.idx):
                continue
            for j, c in enumerate(r.cells):
                m = match_label(c.text)
                if m and m[0] == field_name:
                    val = self._value_for(r, j, m[1])
                    if val:
                        found.append((r, val))
                    break
        return found

    # ---- individual fields --------------------------------------------------
    def _amount(self, name: str) -> Decimal | None:
        for _, val in self._labelled(name):
            amt = money_value(val.split("  ")[0])
            if amt is not None:
                return amt
        return None

    def _invoice_number(self) -> str | None:
        for _, val in self._labelled("invoice_number"):
            token = re.split(r"\s+(?:/|\|)\s+|\s{2,}", val.strip())[0].split()[0] if val.strip() else ""
            token = token.strip(".,;:")
            if token and token.lower() not in STOP_NUMBER_WORDS and re.search(r"\d", token):
                return token
        m = re.search(r"\b(INV[-/ ]?(?=[A-Z0-9\-/]*\d)[A-Z0-9][A-Z0-9\-/]{2,})\b", self.text, re.I)
        if m:
            return m.group(1).upper()
        # "No. MC-88213" on its own line under an INVOICE heading: a bare "No." label, but only for a
        # code that has both letters and digits, so "Reg No. 001234" style registration numbers never match
        if re.search(r"\binvoice\b", self.text, re.I):
            m = re.search(r"(?im)(?:^|\s{2,})(?:no\.|n[oº]\s*:|#)\s*([A-Z]{1,6}[-/]?\d[A-Z0-9\-/]{2,})\b", self.text)
            if m:
                return m.group(1).upper()
        return None

    def _infer_dayfirst(self) -> bool | None:
        """Day/month order from unambiguous dates in the document, else from its currency/locale."""
        votes = {True: 0, False: 0}
        for m in re.finditer(r"(?<!\d)(\d{1,2})[/\-.](\d{1,2})[/\-.](?:\d{4}|\d{2})(?!\d)", self.text):
            a, b = int(m.group(1)), int(m.group(2))
            if a > 12 >= b:
                votes[True] += 1
            elif b > 12 >= a:
                votes[False] += 1
        if votes[True] != votes[False]:
            self.meta["dayfirst_source"] = "dates"
            return votes[True] > votes[False]
        cur = self._currency()
        self.meta["dayfirst_source"] = "currency" if cur else None
        if cur == "USD":
            return False
        if cur:
            return True  # most of the world writes day/month
        return None

    def _dates(self) -> tuple[str | None, str | None]:
        inv = due = None
        df = self.dayfirst
        for _, val in self._labelled("invoice_date"):
            inv = parse_date(val, df) or find_date_in(val, df)
            if inv:
                self.meta["date_source"] = "label"
                break
        for _, val in self._labelled("due_date"):
            due = parse_date(val, df) or find_date_in(val, df)
            if due:
                break
        if inv is None:
            # Unlabelled documents (most receipts): the first date printed, ignoring due-date lines
            for r in self.rows:
                m = match_label(r.cells[0].text)
                if m and m[0] == "due_date":
                    continue
                inv = find_date_in(r.text, df)
                if inv and inv != due:
                    self.meta["date_source"] = "fallback"
                    break
                inv = None
        return inv, due

    _TOTAL_ROW = re.compile(r"(?i)\b(?:grand\s*total|total|amount\s+(?:due|payable)|balance\s+due|nett?\s+(?:amount|payable))")
    _TOTAL_EXCLUDE = re.compile(r"(?i)\b(?:sub[\s\-]?total|qty|quantity|items?|pcs|gst|vat|tax|excl\w*|before|"
                                r"discount|disc|savings?|tendered|adj\w*|points|weight|paid)\b")
    _TOTAL_INCLUSIVE = re.compile(r"(?i)\b(?:incl\w*|round\w*|nett?|grand|due|payable)\b")

    def _total(self) -> Decimal | None:
        """Rank every total-like line (rounded/grand/net/due > plain total; never qty/tax/excl/discount lines)."""
        best: tuple[int, int, Decimal] | None = None
        found: list[tuple[int, Decimal]] = []
        for r in self.rows:
            if self._in_table(r.idx):
                continue
            label_cells = [c for c in r.cells if self._TOTAL_ROW.search(c.text)]
            if not label_cells:
                continue
            label = label_cells[0].text
            if self._TOTAL_EXCLUDE.search(label) and not self._TOTAL_INCLUSIVE.search(label):
                continue
            prio = 2 if self._TOTAL_INCLUSIVE.search(label) else 1
            start = r.cells.index(label_cells[0])
            amount = None
            for c in reversed(r.cells[start:]):
                tail = re.split(r"[:]", c.text)[-1] if c is label_cells[0] else c.text
                amount = money_value(tail.strip())
                if amount is not None:
                    break
            if amount is None and r.idx + 1 < len(self.rows):  # label above value
                nxt = self.rows[r.idx + 1]
                amount = money_value(nxt.cells[-1].text)
            if amount is None or amount <= 0:
                continue
            key = (prio, r.idx, amount)
            found.append((prio, amount))
            if best is None or key[:2] > best[:2]:
                best = key
        if best:
            self.meta["total_prio"] = best[0]
            self.meta["total_candidates"] = len(found)
            self.meta["total_agreeing"] = sum(1 for _, a in found if a == best[2])
        return best[2] if best else None

    def _vendor(self) -> str | None:
        top = self.rows[:14]
        # stop before the "bill to" block so we don't mistake the customer for the vendor
        limit = len(top)
        for i, r in enumerate(top):
            m = match_label(r.cells[0].text)
            if m and m[0] == "bill_to":
                limit = i
                break
        cands = top[:limit] if limit else top
        for r in cands:
            for c in r.cells:
                t = c.text.strip()
                if COMPANY_SUFFIX.search(t) and not parse_amount(t) and len(t) <= 80 and not match_label(t) \
                        and not NON_NAME.match(t) and not (ADDRESS_LIKE.search(t) and re.search(r"\d", t)):
                    self.meta.update(vendor_rule="suffix", vendor_row=r.idx)
                    return t
        for r in cands:
            t = r.cells[0].text.strip()
            if TITLE_WORDS.match(t) or NON_NAME.match(t) or ADDRESS_LIKE.search(t) or match_label(t) or parse_amount(t) \
                    or len(re.findall(r"[A-Za-z]", t)) < 3:
                continue
            self.meta.update(vendor_rule="first_line", vendor_row=r.idx)
            return t
        return None

    def _bill_to(self) -> str | None:
        vals = self._labelled("bill_to")
        for _, v in vals:
            if not parse_amount(v) and len(v) > 2:
                return v
        return None

    def _currency(self) -> str | None:
        counts: dict[str, int] = {}
        for sym, code in CURRENCY_SYMBOLS.items():
            n = self.text.count(sym)
            if n:
                counts[code] = counts.get(code, 0) + n
        for code in CURRENCY_CODES:
            n = len(re.findall(rf"\b{code}\b", self.text))
            if n:
                counts[code] = counts.get(code, 0) + n * 2
        if re.search(r"\bRs\.?\s*\d", self.text):
            counts["INR"] = counts.get("INR", 0) + 2
        if re.search(r"\bRM\s?\d|\(RM\)|\bRM\b", self.text):
            counts["MYR"] = counts.get("MYR", 0) + 3
            counts.pop("USD", None) if counts.get("USD", 0) <= 1 else None
        if "S$" in self.text:
            counts["SGD"] = counts.get("SGD", 0) + 3
        return max(counts, key=counts.get) if counts else None

    def _tax(self) -> Decimal | None:
        amounts: list[tuple[str, Decimal]] = []
        for r, val in self._labelled("tax"):
            first = next((c.text for c in r.cells if match_label(c.text) and match_label(c.text)[0] == "tax"), "")
            amt = money_value(val.split("  ")[0])
            if amt is not None and amt >= 0:
                amounts.append((first.lower(), amt))
        if not amounts:
            return None
        split_taxes = [a for lbl, a in amounts if re.search(r"\b[cis]gst\b", lbl)]
        if len(split_taxes) >= 2:
            return sum(split_taxes, Decimal(0))
        return amounts[0][1]

    # ---- line items ---------------------------------------------------------
    def _line_items(self) -> list[dict[str, Any]]:
        if self.table_start is None:
            return []
        header = self.rows[self.table_start]
        cols = [(c.text.lower(), (c.start + c.end) / 2) for c in header.cells]

        def kind(label: str) -> str:
            if re.search(r"qty|quantity|units|nos", label):
                return "qty"
            if re.search(r"unit\s*price|price|rate", label):
                return "unit"
            if re.search(r"amount|total|value|net", label):
                return "total"
            if re.search(r"desc|item|particular|service|product|details", label) and "code" not in label:
                return "desc"
            return "other"

        kinds = [(kind(lbl), mid) for lbl, mid in cols]
        num_cols = [(k, mid) for k, mid in kinds if k in ("qty", "unit", "total")]
        items: list[dict[str, Any]] = []
        for r in self.rows[self.table_start + 1:self.table_end]:
            nums: dict[str, Decimal] = {}
            desc_parts: list[str] = []
            for c in r.cells:
                amt = parse_amount(c.text) if re.fullmatch(r"[\s$€£₹¥\-−().,\d]+(?:\s*[$€£₹¥])?", CURRENCY_WORD_RE.sub("", c.text)) else None
                if amt is not None and num_cols:
                    mid = (c.start + c.end) / 2
                    k = min(num_cols, key=lambda kc: abs(kc[1] - mid))[0]
                    if k not in nums:
                        nums[k] = amt
                        continue
                if amt is None:
                    desc_parts.append(c.text)
            if not nums:
                if items and desc_parts and not any(re.search(r"\d", p) for p in desc_parts):
                    items[-1]["description"] += " " + " ".join(desc_parts)  # wrapped description
                continue
            desc = max(desc_parts, key=len) if desc_parts else ""
            qty, unit, total = nums.get("qty"), nums.get("unit"), nums.get("total")
            if total is None and qty is not None and unit is not None:
                total = qty * unit
            if unit is None and qty and total is not None and qty != 0:
                unit = total / qty
            if qty is None and unit and total is not None and unit != 0:
                qty = total / unit
            if total is None:
                continue
            items.append({
                "description": desc.strip(),
                "quantity": float(qty if qty is not None else 1),
                "unit_price": float(unit if unit is not None else total),
                "total": float(total),
            })
        return items

    # ---- entry point --------------------------------------------------------
    def parse(self) -> ParsedInvoice:
        out = ParsedInvoice()
        f = out.fields
        f["invoice_number"] = self._invoice_number()
        f["vendor_name"] = self._vendor()
        inv_date, due_date = self._dates()
        f["invoice_date"] = inv_date
        f["due_date"] = due_date
        f["bill_to"] = self._bill_to()
        f["currency"] = self._currency()

        sub, disc, ship, tax, total = (self._amount("subtotal"), self._amount("discount"), self._amount("shipping"),
                                       self._tax(), self._total() or self._amount("total"))
        out.line_items = self._line_items()
        if sub is None and out.line_items:
            sub = sum((Decimal(str(i["total"])) for i in out.line_items), Decimal(0))
            out.notes.append("subtotal derived from the sum of line items")
        f["subtotal"] = fmt_amount(sub)
        f["discount"] = fmt_amount(abs(disc)) if disc is not None else None
        f["shipping"] = fmt_amount(ship)
        f["tax"] = fmt_amount(tax)
        f["total_amount"] = fmt_amount(total)
        out.meta = dict(self.meta)
        return out


def extract_invoice_fields(text: str) -> dict[str, Any]:
    """Dict in the shape the consensus pipeline expects (None -> 'N/A' / '0.00' handled by caller)."""
    parsed = InvoiceParser(text).parse()
    fields = dict(parsed.fields)
    fields["line_items"] = parsed.line_items
    fields["_notes"] = parsed.notes
    return fields
