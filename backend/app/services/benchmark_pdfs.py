"""
Synthetic invoice PDFs with known ground truth, in three visual layouts.

Used by (a) the in-app benchmark (`/api/v1/benchmarks/run`) and (b) the test-suite. Rendering real PDFs
(rather than feeding pre-baked text to the parser) means the benchmark exercises the *whole* extraction
path: PDF text layer -> layout reconstruction -> field parsing -> consensus verdict.

Honest scope: these are synthetic documents produced by us, so scores measure regression/robustness on
layouts we know about, NOT accuracy on arbitrary real-world invoices.
"""

from __future__ import annotations

import random
from decimal import Decimal
from pathlib import Path

from reportlab.lib.pagesizes import A4, letter
from reportlab.pdfgen import canvas

VENDORS_US = ["NORTHWIND LOGISTICS LLC", "Bluepeak Freight Inc.", "Harbor & Lane Supply Co.", "Summit Cloud Services LLC"]
VENDORS_IN = ["Sharma Textiles Pvt Ltd", "Iyer Precision Tools Pvt Ltd", "Kapoor Packaging Pvt Ltd"]
VENDORS_EU = ["Müller Maschinenbau GmbH", "Dubois Équipements SARL", "Van Dijk Techniek BV"]
CUSTOMERS = ["Contoso Retail Inc.", "Fabrikam Manufacturing", "Tailspin Toys Ltd", "Adventure Works Co."]
ITEMS = ["Pallet freight, regional", "Fuel surcharge", "Liftgate service", "Managed hosting (monthly)",
         "Cotton fabric roll 40s", "Polyester blend roll", "CNC spindle bearing set", "On-site calibration"]


def _money(v, sym="$"):
    return f"{sym}{Decimal(v):,.2f}"


def _eu(v):
    s = f"{Decimal(v):,.2f}"  # 1,234.50 -> 1.234,50
    return s.replace(",", "X").replace(".", ",").replace("X", ".") + " €"


def make_modern(path, rng: random.Random | None = None) -> dict:
    """Label-above-value header, line-item table, right-aligned totals block (USD)."""
    r = rng or random.Random(1)
    vendor, customer = r.choice(VENDORS_US), r.choice(CUSTOMERS)
    number = f"NW-2026-{r.randint(1000, 9999):04d}"
    c = canvas.Canvas(str(path), pagesize=letter)
    w, h = letter
    c.setFont("Helvetica-Bold", 20)
    c.drawString(50, h - 60, vendor)
    c.setFont("Helvetica-Bold", 26)
    c.drawRightString(w - 50, h - 60, "INVOICE")
    c.setFont("Helvetica", 9)
    c.drawString(50, h - 76, "12 Harbor Way, Seattle, WA 98101")
    c.setFont("Helvetica-Bold", 9)
    for x, label in ((50, "BILLED TO:"), (230, "INVOICE NUMBER:"), (390, "INVOICE DATE:"), (490, "DUE DATE:")):
        c.drawString(x, h - 130, label)
    month, day = r.randint(1, 12), r.randint(1, 14)
    inv_date, due_date = f"2026-{month:02d}-{day:02d}", f"2026-{month:02d}-{day + 14:02d}"
    c.setFont("Helvetica", 9)
    for x, val in ((50, customer), (230, number), (390, inv_date), (490, due_date)):
        c.drawString(x, h - 144, val)
    y = h - 200
    c.setFont("Helvetica-Bold", 9)
    for x, label in ((50, "DESCRIPTION"), (330, "QTY"), (390, "UNIT PRICE"), (490, "AMOUNT")):
        c.drawString(x, y, label)
    c.setFont("Helvetica", 9)
    sub, n_items = Decimal(0), r.randint(2, 4)
    for desc in r.sample(ITEMS[:4], n_items):
        y -= 18
        qty, unit = r.randint(1, 6), Decimal(r.randint(2000, 90000)) / 100
        total = unit * qty
        sub += total
        c.drawString(50, y, desc)
        c.drawRightString(345, y, str(qty))
        c.drawRightString(450, y, _money(unit))
        c.drawRightString(w - 50, y, _money(total))
    discount, shipping = Decimal(r.randint(0, 20)) * 10, Decimal(r.randint(0, 9)) * 15
    tax = ((sub - discount) * Decimal("0.08")).quantize(Decimal("0.01"))
    total = sub - discount + shipping + tax
    y -= 40
    rows = [("Subtotal:", sub)]
    if discount:
        rows.append(("Volume Discount:", -discount))
    if shipping:
        rows.append(("Shipping / Freight:", shipping))
    rows.append(("Tax (8%):", tax))
    for label, val in rows:
        c.drawString(360, y, label)
        c.drawRightString(w - 50, y, _money(val))
        y -= 16
    c.setFont("Helvetica-Bold", 11)
    c.drawString(360, y - 4, "TOTAL DUE:")
    c.drawRightString(w - 50, y - 4, _money(total))
    c.save()
    truth = {"invoice_number": number, "vendor_name": vendor, "invoice_date": inv_date, "due_date": due_date,
             "subtotal": f"{sub:.2f}", "tax": f"{tax:.2f}", "total_amount": f"{total:.2f}", "currency": "USD",
             "n_items": n_items}
    if discount:
        truth["discount"] = f"{discount:.2f}"
    if shipping:
        truth["shipping"] = f"{shipping:.2f}"
    return truth


def make_inline(path, rng: random.Random | None = None) -> dict:
    """Inline 'Label: value' lines, Indian GST invoice with CGST + SGST (INR)."""
    r = rng or random.Random(2)
    vendor = r.choice(VENDORS_IN)
    number = f"ST/26-27/{r.randint(1, 999):04d}"
    c = canvas.Canvas(str(path), pagesize=A4)
    w, h = A4
    c.setFont("Helvetica-Bold", 16)
    c.drawString(50, h - 60, vendor)
    c.setFont("Helvetica", 10)
    c.drawString(50, h - 76, "GSTIN: 07AABCS1234F1Z5")
    c.drawString(50, h - 110, "Tax Invoice")
    c.drawString(50, h - 128, f"Invoice No: {number}")
    month, day = r.randint(1, 12), r.randint(1, 14)
    months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
              "November", "December"]
    due_m = month % 12 + 1
    c.drawString(50, h - 142, f"Invoice Date: {day} {months[month - 1]} 2026")
    c.drawString(50, h - 156, f"Due Date: {day} {months[due_m - 1]} {2026 + (1 if month == 12 else 0)}")
    c.drawString(50, h - 180, f"Bill To: {r.choice(CUSTOMERS)}")
    y = h - 220
    c.setFont("Helvetica-Bold", 10)
    for x, label in ((50, "Item"), (300, "Qty"), (360, "Rate"), (460, "Amount")):
        c.drawString(x, y, label)
    c.setFont("Helvetica", 10)
    sub, n_items = Decimal(0), r.randint(1, 3)
    for desc in r.sample(ITEMS[4:7], n_items):
        y -= 18
        qty, rate = r.randint(2, 20), Decimal(r.randint(100000, 600000)) / 100
        t = rate * qty
        sub += t
        c.drawString(50, y, desc)
        c.drawRightString(320, y, str(qty))
        c.drawRightString(410, y, f"Rs. {rate:,.2f}")
        c.drawRightString(w - 50, y, f"Rs. {t:,.2f}")
    cg = (sub * Decimal("0.09")).quantize(Decimal("0.01"))
    total = sub + cg * 2
    y -= 36
    for label, val in (("Sub Total", sub), ("CGST (9%)", cg), ("SGST (9%)", cg)):
        c.drawString(330, y, f"{label}:")
        c.drawRightString(w - 50, y, f"Rs. {val:,.2f}")
        y -= 16
    c.setFont("Helvetica-Bold", 10)
    c.drawString(330, y - 4, "Grand Total:")
    c.drawRightString(w - 50, y - 4, f"Rs. {total:,.2f}")
    c.save()
    return {"invoice_number": number, "vendor_name": vendor,
            "invoice_date": f"2026-{month:02d}-{day:02d}",
            "due_date": f"{2026 + (1 if month == 12 else 0)}-{due_m:02d}-{day:02d}",
            "subtotal": f"{sub:.2f}", "tax": f"{cg * 2:.2f}", "total_amount": f"{total:.2f}", "currency": "INR",
            "n_items": n_items}


def make_european(path, rng: random.Random | None = None) -> dict:
    """European number format (1.234,50 €), dotted dates, VAT."""
    r = rng or random.Random(3)
    vendor = r.choice(VENDORS_EU)
    number = f"RE-2026-{r.randint(1000, 9999)}"
    c = canvas.Canvas(str(path), pagesize=A4)
    w, h = A4
    c.setFont("Helvetica-Bold", 16)
    c.drawString(50, h - 60, vendor)
    c.setFont("Helvetica", 10)
    month, day = r.randint(1, 12), r.randint(13, 28)
    due_m = month % 12 + 1
    c.drawString(50, h - 100, f"Invoice No.: {number}")
    c.drawString(50, h - 114, f"Invoice Date: {day:02d}.{month:02d}.2026")
    c.drawString(50, h - 128, f"Due Date: {day:02d}.{due_m:02d}.{2026 + (1 if month == 12 else 0)}")
    y = h - 170
    c.setFont("Helvetica-Bold", 10)
    for x, label in ((50, "Description"), (310, "Qty"), (370, "Unit price"), (470, "Total")):
        c.drawString(x, y, label)
    c.setFont("Helvetica", 10)
    sub, n_items = Decimal(0), r.randint(1, 3)
    for desc in r.sample(ITEMS[5:], min(n_items, 3)):
        y -= 18
        qty, unit = r.randint(1, 8), Decimal(r.randint(5000, 250000)) / 100
        t = unit * qty
        sub += t
        c.drawString(50, y, desc)
        c.drawRightString(330, y, str(qty))
        c.drawRightString(430, y, _eu(unit))
        c.drawRightString(w - 50, y, _eu(t))
    n_items = min(n_items, 3)
    vat = (sub * Decimal("0.19")).quantize(Decimal("0.01"))
    total = sub + vat
    y -= 40
    for label, val in (("Subtotal:", sub), ("VAT (19%):", vat)):
        c.drawString(340, y, label)
        c.drawRightString(w - 50, y, _eu(val))
        y -= 16
    c.setFont("Helvetica-Bold", 10)
    c.drawString(340, y - 4, "Total amount due:")
    c.drawRightString(w - 50, y - 4, _eu(total))
    c.save()
    return {"invoice_number": number, "vendor_name": vendor, "invoice_date": f"2026-{month:02d}-{day:02d}",
            "due_date": f"{2026 + (1 if month == 12 else 0)}-{due_m:02d}-{day:02d}", "subtotal": f"{sub:.2f}",
            "tax": f"{vat:.2f}", "total_amount": f"{total:.2f}", "currency": "EUR", "n_items": n_items}


LAYOUTS = {"modern": make_modern, "inline": make_inline, "european": make_european}


def build(layout: str, path: Path | str, seed: int | None = None) -> dict:
    return LAYOUTS[layout](path, random.Random(seed) if seed is not None else None)
