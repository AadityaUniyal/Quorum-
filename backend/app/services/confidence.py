"""
Learned, calibrated confidence for extracted fields.

The rule-based consensus score turned out not to be discriminative on real documents (sweeping its
threshold changed almost nothing; see docs/EVALUATION.md). This module scores each key field with a small
logistic regression over *evidence* signals: how the value was found (label vs fallback, legal suffix vs
first line), whether independent cues agree (cash - change = total, subtotal + tax = total, several total
lines agreeing), and document context.

Model: one logistic regression per field (company, date, total), trained on the SROIE dev split by
`evaluation/train_confidence.py`, coefficients stored in confidence_model.json. Inference is a dot product,
so production needs no ML dependency. P(all three correct) is the product of the per-field probabilities.
"""

from __future__ import annotations

import json
import math
import re
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.services.invoice_parser import COMPANY_SUFFIX, InvoiceParser, amounts_in, money_value, parse_amount

MODEL_PATH = Path(__file__).with_name("confidence_model.json")

FIELD_FEATURES: dict[str, list[str]] = {
    "company": ["c_present", "c_suffix", "c_rule_suffix", "c_row", "c_words", "c_upper", "c_digit", "c_short"],
    "date": ["d_present", "d_label", "d_fallback", "d_order_from_dates", "d_order_from_currency", "d_n_dates"],
    "total": ["t_present", "t_prio2", "t_prio1", "t_candidates", "t_agree", "t_is_max", "t_cash_change",
              "t_sum_check", "t_round"],
}


def _clip(x: float, hi: float) -> float:
    return max(0.0, min(hi, x)) / hi


def features(text: str, values: dict[str, Any] | None = None) -> dict[str, float]:
    """Evidence features for one document. `values` overrides parser output (e.g. consensus values)."""
    parsed = InvoiceParser(text).parse()
    meta, f = parsed.meta, dict(parsed.fields)
    if values:
        f.update({k: v for k, v in values.items() if v is not None})

    vendor = str(f.get("vendor_name") or "")
    vendor = "" if vendor == "N/A" else vendor
    date = f.get("invoice_date")
    date = None if date in (None, "N/A") else date
    total = parse_amount(str(f.get("total_amount"))) if f.get("total_amount") not in (None, "N/A") else None

    letters = re.findall(r"[A-Za-z]", vendor)
    x: dict[str, float] = {
        "c_present": float(bool(vendor)),
        "c_suffix": float(bool(COMPANY_SUFFIX.search(vendor))),
        "c_rule_suffix": float(meta.get("vendor_rule") == "suffix"),
        "c_row": _clip(meta.get("vendor_row", 10), 10),
        "c_words": _clip(len(vendor.split()), 8),
        "c_upper": (sum(ch.isupper() for ch in letters) / len(letters)) if letters else 0.0,
        "c_digit": float(bool(re.search(r"\d", vendor))),
        "c_short": float(0 < len(vendor.split()) <= 2),
        "d_present": float(bool(date)),
        "d_label": float(meta.get("date_source") == "label"),
        "d_fallback": float(meta.get("date_source") == "fallback"),
        "d_order_from_dates": float(meta.get("dayfirst_source") == "dates"),
        "d_order_from_currency": float(meta.get("dayfirst_source") == "currency"),
        "d_n_dates": _clip(len(re.findall(r"(?<!\d)\d{1,2}[/\-.]\d{1,2}[/\-.](?:\d{4}|\d{2})(?!\d)", text)), 5),
    }

    # total evidence
    amts = sorted(a for a in amounts_in(text) if Decimal("0.01") <= a < Decimal("1000000"))
    cash = change = None
    for line in text.split("\n"):
        low = line.lower()
        cells = [c for c in re.split(r"\s{2,}", line.strip()) if c]
        val = next((money_value(c) for c in reversed(cells) if money_value(c) is not None), None)
        if val is None:
            continue
        if re.search(r"\bcash\b|\btender", low) and cash is None:
            cash = val
        elif re.search(r"\bchange\b", low) and change is None:
            change = val
    sub, tax = (parse_amount(str(f.get(k))) if f.get(k) not in (None, "N/A") else None for k in ("subtotal", "tax"))
    cand = meta.get("total_candidates") or 0
    x.update({
        "t_present": float(total is not None),
        "t_prio2": float(meta.get("total_prio") == 2),
        "t_prio1": float(meta.get("total_prio") == 1),
        "t_candidates": _clip(cand, 5),
        "t_agree": (meta.get("total_agreeing", 0) / cand) if cand else 0.0,
        "t_is_max": float(total is not None and bool(amts) and abs(total) == amts[-1]),
        "t_cash_change": float(total is not None and cash is not None and change is not None
                               and abs(cash - change - total) <= Decimal("0.01")),
        "t_sum_check": float(total is not None and sub is not None
                             and abs(sub + (tax or 0) - total) <= Decimal("0.05")),
        "t_round": float(total is not None and (abs(total) * 100) % 5 == 0),
    })
    return x


@lru_cache(maxsize=1)
def load_model() -> dict | None:
    try:
        return json.loads(MODEL_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def predict(text: str, values: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """Calibrated probabilities that company/date/total are correct, P(all), and the trained gate decision."""
    model = load_model()
    if not model:
        return None
    x = features(text, values)
    probs: dict[str, float] = {}
    for fld, spec in model["fields"].items():
        z = spec["intercept"] + sum(w * x[name] for name, w in zip(spec["features"], spec["coef"], strict=True))
        probs[fld] = 1.0 / (1.0 + math.exp(-z))
    p_all = 1.0
    for p in probs.values():
        p_all *= p
    accept = {k: (spec.get("accept_threshold") is not None and probs[k] >= spec["accept_threshold"])
              for k, spec in model["fields"].items()}
    return {"fields": {k: round(v, 4) for k, v in probs.items()}, "accept": accept, "p_all": round(p_all, 4),
            "threshold": model["threshold"], "auto_approve": p_all >= model["threshold"],
            "model_version": model.get("version")}
