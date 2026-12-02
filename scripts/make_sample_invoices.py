"""Generate the demo documents in docs/samples/.

Every document has a real text layer and arithmetic you can check by hand. One is deliberately
tampered (its printed total does not equal subtotal + tax), so a demo shows a caught contradiction.

    python scripts/make_sample_invoices.py
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parents[1] / "docs" / "samples"
INK, SOFT, FAINT, RULE = HexColor("#1d1d1f"), HexColor("#5b5b60"), HexColor("#8e8e93"), HexColor("#e5e5ea")


@dataclass
class Doc:
    filename: str
    vendor: str
    address: str
    kind: str
    number: str
    date: str
    bill_to: tuple[str, str]
    lines: list[tuple[str, int, Decimal]]
    tax_label: str
    tax_rate: Decimal
    currency: str
    printed_total: Decimal | None = None  # set to tamper
    notes: list[str] = field(default_factory=list)


def money(v: Decimal) -> str:
    return f"{v:,.2f}"


def render(doc: Doc) -> Path:
    w, h = A4
    path = OUT / doc.filename
    c = canvas.Canvas(str(path), pagesize=A4)
    c.setTitle(f"{doc.kind.title()} {doc.number}")
    c.setAuthor(doc.vendor)
    m = 50

    c.setFillColor(INK)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(m, h - 70, doc.vendor)
    c.setFont("Helvetica", 9.5)
    c.setFillColor(SOFT)
    c.drawString(m, h - 88, doc.address)

    c.setFillColor(INK)
    c.setFont("Helvetica-Bold", 18)
    c.drawRightString(w - m, h - 70, doc.kind.upper())
    c.setFont("Courier", 10)
    c.setFillColor(SOFT)
    c.drawRightString(w - m, h - 88, f"No. {doc.number}")
    c.drawRightString(w - m, h - 102, f"Date {doc.date}")

    c.setFont("Helvetica-Bold", 8)
    c.setFillColor(FAINT)
    c.drawString(m, h - 140, "BILL TO")
    c.setFont("Helvetica", 11)
    c.setFillColor(INK)
    c.drawString(m, h - 156, doc.bill_to[0])
    c.setFont("Helvetica", 9.5)
    c.setFillColor(SOFT)
    c.drawString(m, h - 170, doc.bill_to[1])

    y = h - 215
    c.setStrokeColor(RULE)
    c.line(m, y + 14, w - m, y + 14)
    c.setFont("Helvetica-Bold", 8)
    c.setFillColor(FAINT)
    for x, label, right in ((m, "DESCRIPTION", False), (330, "QTY", True), (420, "UNIT", True), (w - m, "AMOUNT", True)):
        (c.drawRightString if right else c.drawString)(x, y, label)
    c.line(m, y - 8, w - m, y - 8)

    subtotal = Decimal("0")
    y -= 30
    for desc, qty, unit in doc.lines:
        amount = unit * qty
        subtotal += amount
        c.setFont("Helvetica", 10)
        c.setFillColor(INK)
        c.drawString(m, y, desc)
        c.setFont("Courier", 10)
        c.drawRightString(330, y, str(qty))
        c.drawRightString(420, y, money(unit))
        c.drawRightString(w - m, y, money(amount))
        y -= 22

    tax = (subtotal * doc.tax_rate / 100).quantize(Decimal("0.01"))
    total = doc.printed_total if doc.printed_total is not None else subtotal + tax
    y -= 10
    c.line(330, y + 12, w - m, y + 12)
    for label, value, bold in (
        ("Subtotal", subtotal, False),
        (doc.tax_label, tax, False),
        (f"Total due ({doc.currency})", total, True),
    ):
        y -= 18 if not bold else 24
        c.setFont("Helvetica-Bold" if bold else "Helvetica", 12 if bold else 10)
        c.setFillColor(INK if bold else SOFT)
        c.drawRightString(440, y, label)
        c.setFont("Courier-Bold" if bold else "Courier", 12 if bold else 10)
        c.setFillColor(INK)
        c.drawRightString(w - m, y, money(value))

    c.setFont("Helvetica", 9)
    c.setFillColor(SOFT)
    ny = 120
    for note in doc.notes:
        c.drawString(m, ny, note)
        ny -= 14
    c.showPage()
    c.save()
    return path


HARBOR = dict(
    vendor="Harbor & Lane Supply Co.",
    address="48 Wharf Street, Portland, OR 97209",
    kind="Invoice",
    bill_to=("Northwind Logistics Ltd.", "Dock 4, 120 Harbor Road"),
    tax_label="Sales tax 8%",
    tax_rate=Decimal("8"),
    currency="USD",
    notes=["Payment due within 30 days by bank transfer.", "Thank you for your business."],
)

DOCS = [
    Doc(
        filename="harbor-lane-INV-2026-0412.pdf",
        number="INV-2026-0412",
        date="14/03/2026",
        lines=[
            ("Pallet wrap, 500 mm", 24, Decimal("18.50")),
            ("Steel strapping, 1 km", 10, Decimal("42.00")),
            ("Corner boards", 200, Decimal("0.85")),
        ],
        **HARBOR,
    ),
    Doc(
        filename="harbor-lane-INV-2026-0431-tampered.pdf",
        number="INV-2026-0431",
        date="21/04/2026",
        lines=[
            ("Pallet wrap, 500 mm", 24, Decimal("18.50")),
            ("Steel strapping, 1 km", 10, Decimal("42.00")),
            ("Corner boards", 200, Decimal("0.85")),
        ],
        printed_total=Decimal("1161.72"),  # subtotal 1,034.00 + tax 82.72 = 1,116.72
        **HARBOR,
    ),
    Doc(
        filename="meridian-cloud-MC-88213.pdf",
        vendor="Meridian Cloud Services Ltd.",
        address="5 Brewery Lane, London EC1V 4PW",
        kind="Invoice",
        number="MC-88213",
        date="31/03/2026",
        bill_to=("Northwind Logistics Ltd.", "Accounts Payable"),
        lines=[
            ("Compute, reserved (March)", 1, Decimal("1240.00")),
            ("Object storage, 4 TB", 4, Decimal("23.00")),
            ("Support plan, business", 1, Decimal("150.00")),
        ],
        tax_label="VAT 20%",
        tax_rate=Decimal("20"),
        currency="GBP",
        notes=["Reverse charge does not apply.", "Questions: billing@meridian.example"],
    ),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for d in DOCS:
        print(render(d).relative_to(OUT.parents[1]))


if __name__ == "__main__":
    main()
