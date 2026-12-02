"""Learned confidence model: shape, safety properties, and pipeline integration."""

import asyncio
import json

from invoice_fixtures import ALL

from app.agents.consensus import run_agent_consensus
from app.models.document import DocumentCategory
from app.services import confidence
from app.services.ocr import perform_ocr


def test_model_file_is_well_formed():
    model = json.loads(confidence.MODEL_PATH.read_text(encoding="utf-8"))
    for fld, names in confidence.FIELD_FEATURES.items():
        spec = model["fields"][fld]
        assert spec["features"] == names and len(spec["coef"]) == len(names)
    # A field whose dev precision never reached the target must never be auto-accepted
    assert model["fields"]["company"]["accept_threshold"] is None


def test_predictions_are_probabilities_and_company_is_never_auto_accepted(tmp_path):
    ALL["modern"](tmp_path / "inv.pdf")
    text = perform_ocr(str(tmp_path / "inv.pdf"), "inv.pdf", "PDF")
    out = confidence.predict(text)
    assert out is not None
    assert all(0.0 <= p <= 1.0 for p in out["fields"].values())
    assert out["accept"]["company"] is False


def test_missing_model_degrades_gracefully(monkeypatch, tmp_path):
    confidence.load_model.cache_clear()
    monkeypatch.setattr(confidence, "MODEL_PATH", tmp_path / "missing.json")
    try:
        assert confidence.predict("TOTAL: 10.00") is None
        res = asyncio.run(run_agent_consensus("Invoice No: INV-1\nTOTAL: $10.00", DocumentCategory.INVOICE))
        assert res["learned_confidence"] is None  # pipeline still runs
    finally:
        confidence.load_model.cache_clear()


def test_pipeline_exposes_calibrated_confidence(tmp_path):
    ALL["inline"](tmp_path / "inv.pdf")
    text = perform_ocr(str(tmp_path / "inv.pdf"), "inv.pdf", "PDF")
    res = asyncio.run(run_agent_consensus(text, DocumentCategory.INVOICE))
    lc = res["learned_confidence"]
    assert lc and set(lc["fields"]) == {"company", "date", "total"}
    by = {f["field_key"]: f for f in res["fields"]}
    assert by["invoice_date"]["confidence_score"] == lc["fields"]["date"]
    assert "Calibrated P(correct)" in by["total_amount"]["validation_notes"]
