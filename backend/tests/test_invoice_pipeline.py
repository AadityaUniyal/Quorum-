"""
End-to-end extraction quality tests: PDF -> layout text -> fields -> consensus verdict.

The fixtures have known ground truth, so these double as a (small, synthetic) accuracy benchmark and as
guards against the failure that motivated them: a garbage extraction being auto-approved.
"""

import asyncio
from pathlib import Path

import pytest
from invoice_fixtures import ALL

from app.agents.consensus import run_agent_consensus
from app.models.document import DocumentCategory
from app.services.invoice_parser import extract_invoice_fields, parse_amount, parse_date
from app.services.ocr import OCRError, perform_ocr

COMPARED = ("invoice_number", "vendor_name", "invoice_date", "due_date", "subtotal", "tax", "total_amount", "currency")


@pytest.mark.parametrize("layout", list(ALL))
def test_fields_extracted_exactly(layout, tmp_path):
    truth = ALL[layout](tmp_path / "inv.pdf")
    text = perform_ocr(str(tmp_path / "inv.pdf"), "inv.pdf", "PDF")
    got = extract_invoice_fields(text)
    wrong = {k: (truth[k], got.get(k)) for k in COMPARED if k in truth and got.get(k) != truth[k]}
    assert not wrong, wrong
    assert len(got["line_items"]) == truth["n_items"]


@pytest.mark.parametrize("layout", list(ALL))
def test_clean_invoices_are_auto_verifiable(layout, tmp_path):
    ALL[layout](tmp_path / "inv.pdf")
    text = perform_ocr(str(tmp_path / "inv.pdf"), "inv.pdf", "PDF")
    result = asyncio.run(run_agent_consensus(text, DocumentCategory.INVOICE))
    flagged = [f["field_key"] for f in result["fields"] if f["validation_status"] != "VALID"]
    assert not flagged, flagged
    assert result["overall_score"] >= 0.85
    assert (result["smt_verification"] or {}).get("status") in ("SAT", None)


def test_wrong_total_is_caught(tmp_path):
    from app.routes.benchmarks import _tamper_total

    truth = ALL["modern"](tmp_path / "inv.pdf")
    clean = perform_ocr(str(tmp_path / "inv.pdf"), "inv.pdf", "PDF")
    text = _tamper_total(clean, truth["total_amount"])
    assert text != clean  # the corruption really happened
    result = asyncio.run(run_agent_consensus(text, DocumentCategory.INVOICE))
    assert result["overall_score"] < 0.6
    assert any(f["validation_status"] != "VALID" for f in result["fields"])


def test_garbage_extraction_is_never_approved():
    """Regression: invoice_number='PAYMENT', vendor='$2,500.00', total=0.00 used to score 99%."""
    text = "INVOICE NUMBER: PAYMENT TERMS:\n$2,500.00\n0.00"
    result = asyncio.run(run_agent_consensus(text, DocumentCategory.INVOICE))
    assert result["overall_score"] <= 0.6
    flagged = {f["field_key"] for f in result["fields"] if f["validation_status"] != "VALID"}
    assert {"invoice_number", "vendor_name", "total_amount"} <= flagged


def test_offpage_invisible_text_is_ignored():
    """The shipped sample has its totals positioned off-page (invisible to a human); we must not read them."""
    sample = Path(__file__).resolve().parents[2] / ".." / "test_documents" / "APEX_ACQUISITIONS_INV_2026_8892.pdf"
    if not sample.exists():
        pytest.skip("sample document not present")
    text = perform_ocr(str(sample), sample.name, "PDF")
    got = extract_invoice_fields(text)
    assert got["vendor_name"] == "APEX TECHNOLOGIES GLOBAL LTD."
    assert got["total_amount"] is None  # nothing visible to read -> must go to a human, not be invented


def test_unreadable_files_fail_loudly(tmp_path):
    p = tmp_path / "blank.pdf"
    from reportlab.pdfgen import canvas

    c = canvas.Canvas(str(p))
    c.showPage()
    c.save()
    with pytest.raises(OCRError):
        perform_ocr(str(p), "blank.pdf", "PDF")


def test_amount_and_date_parsing_edge_cases():
    assert str(parse_amount("1.234,50 €")) == "1234.50"
    assert str(parse_amount("-$1,200.00")) == "-1200.00"
    assert str(parse_amount("(1,200.00)")) == "-1200.00"
    assert str(parse_amount("Rs. 79,600.00")) == "79600.00"
    assert parse_amount("PAYMENT") is None
    assert parse_date("15.03.2026") == "2026-03-15"
    assert parse_date("12 March 2026") == "2026-03-12"
    assert parse_date("03/04/2026") is None  # ambiguous: leave it to a human


def test_docx_invoice_is_readable(tmp_path):
    import zipfile

    ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    paras = ["ACME SUPPLIES LLC", "Invoice No: AC-2026-0042", "Invoice Date: 2026-05-04"]
    rows = [("Subtotal:", "$1,000.00"), ("Tax (10%):", "$100.00"), ("TOTAL DUE:", "$1,100.00")]
    body = "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paras)
    body += "<w:tbl>" + "".join(
        "<w:tr>" + "".join(f"<w:tc><w:p><w:r><w:t>{c}</w:t></w:r></w:p></w:tc>" for c in r) + "</w:tr>" for r in rows
    ) + "</w:tbl>"
    path = tmp_path / "inv.docx"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("word/document.xml", f'<w:document xmlns:w="{ns}"><w:body>{body}</w:body></w:document>')
    got = extract_invoice_fields(perform_ocr(str(path), "inv.docx", "DOCX"))
    assert (got["invoice_number"], got["vendor_name"], got["total_amount"], got["tax"]) == \
        ("AC-2026-0042", "ACME SUPPLIES LLC", "1100.00", "100.00")


@pytest.mark.parametrize("label", ["Sales tax 8%", "VAT 20 %", "GST @ 6%", "Tax (8%)", "Sales Tax"])
def test_inline_tax_rate_is_part_of_the_label_not_the_amount(label):
    text = f"Widget  100.00\nSubtotal      100.00\n{label}      8.00\nTotal      108.00"
    fields = extract_invoice_fields(text)
    assert fields["tax"] == "8.00", (label, fields.get("tax"))
    assert fields["total_amount"] == "108.00"


def test_tax_inclusive_receipt_is_not_a_contradiction_but_a_tampered_one_is():
    from app.agents.auditor import run_auditor_agent

    inclusive = {"subtotal": "8.20", "tax": "0.46", "total_amount": "8.20"}  # "PRICE INCLUSIVE OF GST"
    audits = run_auditor_agent(DocumentCategory.INVOICE, inclusive)
    assert audits["total_amount"]["score"] == 1.0, audits["total_amount"]["notes"]

    tampered = {"subtotal": "8.20", "tax": "0.46", "total_amount": "9.20"}  # matches neither reading
    audits = run_auditor_agent(DocumentCategory.INVOICE, tampered)
    assert audits["total_amount"]["score"] < 0.5, audits["total_amount"]["notes"]


def test_bare_no_label_under_an_invoice_heading_but_not_a_registration_number():
    text = "Meridian Cloud Services Ltd.                    INVOICE\n5 Brewery Lane                    No. MC-88213\nTotal  1,782.00"
    assert extract_invoice_fields(text)["invoice_number"] == "MC-88213"
    receipt = "KEDAI SENTOSA\nGST Reg No. 001234567890\nTotal 8.20"  # no invoice heading, digits only
    assert extract_invoice_fields(receipt)["invoice_number"] in (None, "N/A")


def test_contradiction_is_blamed_on_the_total_when_subtotal_and_tax_are_confirmed():
    from app.agents.auditor import run_auditor_agent

    items = [{"description": "a", "quantity": 24.0, "unit_price": 18.5, "total": 444.0},
             {"description": "b", "quantity": 10.0, "unit_price": 42.0, "total": 420.0},
             {"description": "c", "quantity": 200.0, "unit_price": 0.85, "total": 170.0}]
    tampered = {"subtotal": "1034.00", "tax": "82.72", "total_amount": "1161.72", "line_items": items}
    a = run_auditor_agent(DocumentCategory.INVOICE, tampered)
    assert a["total_amount"]["score"] < 0.9 and "total is the figure that is wrong" in a["total_amount"]["notes"]
    assert a["subtotal"]["score"] >= 0.9 and a["tax"]["score"] >= 0.9

    # without line items nothing is confirmed, so all three stay suspect
    b = run_auditor_agent(DocumentCategory.INVOICE, {k: v for k, v in tampered.items() if k != "line_items"})
    assert b["subtotal"]["score"] < 0.9 and b["tax"]["score"] < 0.9
