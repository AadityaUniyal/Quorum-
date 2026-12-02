"""Grounding: every value points at where it is printed, and nothing is placed at a guessed position."""

from decimal import Decimal
from pathlib import Path

import pytest

from app.services.grounding import Page, Word, extract_layout, ground_field, ground_fields, parse_amount, render_page

SAMPLES = Path(__file__).resolve().parents[2] / "docs" / "samples"


def _line(y, *tokens, x=50.0, h=10.0):
    words, cx = [], x
    for t in tokens:
        w = 6.0 * len(t)
        words.append(Word(t, cx, y, cx + w, y + h))
        cx += w + 5
    return words


def _page(*lines):
    return [Page(1, 600.0, 800.0, [w for line in lines for w in line])]


@pytest.mark.parametrize(
    "text,expected",
    [("1,034.00", "1034.00"), ("$1,116.72", "1116.72"), ("1.034,00", "1034.00"), ("82,72", "82.72"),
     ("RM8.20", "8.20"), ("(45.00)", "45.00"), ("INV-2026", None), ("8%", None), ("Total", None)],
)
def test_parse_amount(text, expected):
    assert parse_amount(text) == (Decimal(expected) if expected else None)


def test_amount_prefers_its_own_label_line():
    # 82.72 is also a line amount above; the tax field must point at the "Sales tax" line.
    pages = _page(
        _line(100, "Freight", "1", "82.72", "82.72"),
        _line(300, "Subtotal", "1,034.00"),
        _line(320, "Sales", "tax", "8%", "82.72"),
        _line(345, "Total", "due", "(USD)", "1,116.72"),
    )
    tax = ground_field("tax", "82.72", pages)
    assert tax["evidence_text"] == "Sales tax 8% 82.72"
    assert ground_field("total_amount", "1116.72", pages)["evidence_text"].startswith("Total due")
    box = tax["bounding_box"]
    assert all(0 <= v <= 1 for v in box) and box[0] < box[2] and box[1] < box[3]


def test_dates_match_by_calendar_value_in_any_printed_form():
    for printed in (["Date", "14/03/2026"], ["Date", "03-14-2026"], ["Date", "14", "Mar", "2026"], ["Mar", "14,", "2026"]):
        g = ground_field("invoice_date", "2026-03-14", _page(_line(100, *printed)))
        assert g is not None, printed


def test_text_needs_an_exact_token_run_and_misses_return_none():
    pages = _page(_line(60, "Harbor", "&", "Lane", "Supply", "Co."), _line(90, "Harbor", "Road"))
    assert ground_field("vendor_name", "Harbor & Lane Supply Co.", pages)["evidence_text"].startswith("Harbor & Lane")
    # Not printed anywhere: no box at all (the old engine returned a made-up rectangle here).
    assert ground_field("vendor_name", "Harbour Lane Ltd", pages) is None
    assert ground_field("total_amount", "999.99", pages) is None
    assert ground_field("line_items", "[...]", pages) is None


@pytest.mark.skipif(not (SAMPLES / "harbor-lane-INV-2026-0431-tampered.pdf").exists(), reason="samples not generated")
def test_sample_pdf_is_grounded_end_to_end():
    path = str(SAMPLES / "harbor-lane-INV-2026-0431-tampered.pdf")
    fields = [
        {"field_key": "vendor_name", "consensus_value": "Harbor & Lane Supply Co."},
        {"field_key": "invoice_number", "consensus_value": "INV-2026-0431"},
        {"field_key": "invoice_date", "consensus_value": "2026-04-21"},
        {"field_key": "subtotal", "consensus_value": "1034.00"},
        {"field_key": "tax", "consensus_value": "82.72"},
        {"field_key": "total_amount", "consensus_value": "1161.72"},
    ]
    assert ground_fields(fields, path, "pdf") == len(fields)
    by_key = {f["field_key"]: f for f in fields}
    assert by_key["total_amount"]["evidence_text"] == "Total due (USD) 1,161.72"
    # the total sits below the tax line on the page
    assert by_key["total_amount"]["bounding_box"][1] > by_key["tax"]["bounding_box"][1]
    assert extract_layout(path, "pdf")[0].width > 0
    jpeg = render_page(path, "pdf", 1)
    assert jpeg[:2] == b"\xff\xd8" and render_page(path, "pdf", 2) is None
