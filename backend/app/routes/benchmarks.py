"""
Benchmark API: an honest, reproducible regression benchmark of the real extraction pipeline.

Each run renders synthetic invoice PDFs (3 layouts, random content, known ground truth), pushes them
through the production path (PDF text layer -> layout reconstruction -> parser -> 7-agent consensus) and
measures:

  * field accuracy         - exact match of extracted fields vs ground truth
  * clean auto-verify rate - clean invoices the system would approve without a human
  * tamper detection rate  - invoices whose stated total we corrupted that were NOT auto-approved
  * false approvals        - tampered invoices that WOULD have been auto-approved (the dangerous number)

It does not compare against third-party products, and synthetic layouts say little about arbitrary
real-world invoices; the response says so explicitly.
"""

import asyncio
import random
import re
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Query, status

from app.agents.consensus import run_agent_consensus
from app.models.auth import User, UserRole
from app.models.document import DocumentCategory
from app.routes.auth import RoleChecker
from app.services.benchmark_pdfs import LAYOUTS, build
from app.services.invoice_parser import extract_invoice_fields, parse_amount
from app.services.ocr import perform_ocr

router = APIRouter(prefix="/api/v1/benchmarks", tags=["benchmarks"])
any_user = RoleChecker([UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER, UserRole.VIEWER])

COMPARED = ("invoice_number", "vendor_name", "invoice_date", "due_date", "subtotal", "tax", "total_amount", "currency")
APPROVE_THRESHOLD = 0.85

_latest_report: dict[str, Any] | None = None

METHODOLOGY = (
    "Synthetic invoices rendered as PDFs by this application (3 layouts: modern, inline-GST, European) with "
    "known ground truth, processed through the production extraction pipeline. Measures regression "
    "robustness on layouts we know; it is not a measure of accuracy on arbitrary real-world invoices and is "
    "not a comparison with other products."
)


def _tamper_total(text: str, total: str) -> str:
    """Corrupt the stated grand total in the text by changing its leading digit."""
    target = parse_amount(total)
    last = None
    for m in re.finditer(r"\d[\d.,]*\d", text):
        if parse_amount(m.group(0)) == target:
            last = m
    if not last:
        return text
    tok = last.group(0)
    bumped = str((int(tok[0]) + 1) % 10) + tok[1:]
    return text[:last.start()] + bumped + text[last.end():]


def _verdict_ok(result: dict) -> bool:
    return result["overall_score"] >= APPROVE_THRESHOLD and all(
        f["validation_status"] == "VALID" for f in result["fields"]
    )


def run_benchmark(sample_size: int, seed: int = 7) -> dict[str, Any]:
    rng = random.Random(seed)  # noqa: S311  (deterministic benchmark data, not security)
    names = list(LAYOUTS)
    per_layout: dict[str, dict[str, int]] = {n: {"ok": 0, "total": 0} for n in names}
    field_hits = field_total = item_hits = clean_n = clean_verified = tampered_n = tampered_caught = 0
    latencies: list[float] = []
    failures: list[dict[str, Any]] = []

    with tempfile.TemporaryDirectory() as tmp:
        for i in range(sample_size):
            layout = names[i % len(names)]
            pdf = Path(tmp) / f"{layout}_{i}.pdf"
            truth = build(layout, pdf, seed=rng.randint(0, 10**9))
            t0 = time.perf_counter()
            text = perform_ocr(str(pdf), pdf.name, "PDF")
            got = extract_invoice_fields(text)
            for key in COMPARED:
                if key in truth:
                    field_total += 1
                    per_layout[layout]["total"] += 1
                    if got.get(key) == truth[key]:
                        field_hits += 1
                        per_layout[layout]["ok"] += 1
                    elif len(failures) < 8:
                        failures.append({"layout": layout, "field": key, "expected": truth[key], "got": got.get(key)})
            item_hits += int(len(got["line_items"]) == truth["n_items"])

            tampered = i % 2 == 1
            doc_text = _tamper_total(text, truth["total_amount"]) if tampered else text
            result = asyncio.run(run_agent_consensus(doc_text, DocumentCategory.INVOICE))
            latencies.append(time.perf_counter() - t0)
            approved = _verdict_ok(result)
            if tampered:
                tampered_n += 1
                tampered_caught += int(not approved)
            else:
                clean_n += 1
                clean_verified += int(approved)

    pct = lambda a, b: round(100.0 * a / b, 1) if b else 0.0  # noqa: E731
    report = {
        "timestamp": datetime.now(UTC).isoformat(),
        "sample_size": sample_size,
        "dataset": "synthetic",
        "methodology": METHODOLOGY,
        "metrics": {
            "field_accuracy": pct(field_hits, field_total),
            "line_item_count_accuracy": pct(item_hits, sample_size),
            "clean_auto_verify_rate": pct(clean_verified, clean_n),
            "tamper_detection_rate": pct(tampered_caught, tampered_n),
            "false_approvals": tampered_n - tampered_caught,
            "avg_seconds_per_document": round(sum(latencies) / max(len(latencies), 1), 2),
        },
        "per_layout_field_accuracy": {n: pct(v["ok"], v["total"]) for n, v in per_layout.items()},
        "counts": {"clean": clean_n, "tampered": tampered_n, "fields_compared": field_total},
        "sample_failures": failures,
    }
    return report


@router.post("/run", status_code=status.HTTP_200_OK)
def run_benchmark_suite(
    sample_size: int = Query(default=12, ge=3, le=60, description="Number of synthetic invoices to evaluate"),
    _: User = Depends(any_user),
) -> dict[str, Any]:
    global _latest_report
    _latest_report = run_benchmark(sample_size)
    return _latest_report


@router.get("/latest", status_code=status.HTTP_200_OK)
def get_latest_benchmark_report(_: User = Depends(any_user)) -> dict[str, Any]:
    global _latest_report
    if _latest_report is None:
        _latest_report = run_benchmark(12)
    return _latest_report
