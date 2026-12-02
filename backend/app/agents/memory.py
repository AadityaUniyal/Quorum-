"""
Memory Agent — drift detection against the same vendor's document history.

Compares key fields of the current document against the average of previously
processed documents from the same vendor/entity to detect anomalous values.
"""
import logging
from typing import Any

logger = logging.getLogger(__name__)

# Fields to check for drift per category
DRIFT_FIELDS: dict[str, list[str]] = {
    "INVOICE":  ["total_amount", "tax", "subtotal"],
    "RFQ":      ["quantity"],
    "CONTRACT": [],
    "COMPLIANCE": [],
}

# Percentage deviation that triggers a drift warning
DRIFT_WARN_THRESHOLD = 0.40   # 40 % above/below historical average
DRIFT_CRITICAL_THRESHOLD = 1.0  # 100 % (double / half the average)


def run_memory_agent(
    category: str,
    extracted_fields: dict[str, Any],
    vendor_key: str | None = None,
    owner: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Memory Agent: compares numeric fields against historical averages stored in ChromaDB.

    Args:
        category:         Document category string.
        extracted_fields: Extracted field key→value pairs from the extractor agent.
        vendor_key:       Optional vendor identifier used to scope the history lookup.

    Returns:
        {
            "drift_flags": [ { "field": str, "current": float, "historical_avg": float,
                               "deviation_pct": float, "severity": "WARNING"|"CRITICAL" } ],
            "summary": str
        }
    """
    drift_flags = []
    fields_to_check = DRIFT_FIELDS.get(category, [])

    if not fields_to_check:
        return {"drift_flags": [], "summary": "Memory Agent: no numeric drift checks for this document type."}

    # Historical averages from this tenant's earlier documents for the same vendor
    historical_averages = _get_historical_averages(category, vendor_key, fields_to_check, owner)

    for field in fields_to_check:
        raw_val = extracted_fields.get(field)
        if raw_val is None:
            continue

        try:
            current_val = float(str(raw_val).replace("$", "").replace(",", "").strip())
        except (ValueError, TypeError):
            continue

        if current_val == 0:
            continue

        hist_avg = historical_averages.get(field)
        if hist_avg is None or hist_avg == 0:
            continue

        deviation_pct = abs(current_val - hist_avg) / hist_avg

        if deviation_pct >= DRIFT_CRITICAL_THRESHOLD:
            drift_flags.append({
                "field": field,
                "current": current_val,
                "historical_avg": round(hist_avg, 2),
                "deviation_pct": round(deviation_pct * 100, 1),
                "severity": "CRITICAL",
            })
            logger.warning(
                f"Memory Agent CRITICAL drift on '{field}': "
                f"current={current_val}, avg={hist_avg:.2f}, dev={deviation_pct:.1%}"
            )
        elif deviation_pct >= DRIFT_WARN_THRESHOLD:
            drift_flags.append({
                "field": field,
                "current": current_val,
                "historical_avg": round(hist_avg, 2),
                "deviation_pct": round(deviation_pct * 100, 1),
                "severity": "WARNING",
            })
            logger.info(
                f"Memory Agent WARNING drift on '{field}': "
                f"current={current_val}, avg={hist_avg:.2f}, dev={deviation_pct:.1%}"
            )

    if drift_flags:
        flags_desc = "; ".join(
            f"{f['field']} is {f['deviation_pct']}% {'above' if f['current'] > f['historical_avg'] else 'below'} "
            f"the historical average ({f['severity']})"
            for f in drift_flags
        )
        summary = f"Memory Agent detected {len(drift_flags)} drift flag(s): {flags_desc}."
    else:
        summary = "Memory Agent: all numeric fields are within historical norms."

    return {"drift_flags": drift_flags, "summary": summary}


MIN_HISTORY_SAMPLES = 2  # never flag drift from a single earlier document


def _get_historical_averages(
    category: str,
    vendor_key: str | None,
    fields: list[str],
    owner: dict[str, Any] | None = None,
) -> dict[str, float]:
    """
    Average of each numeric field over the caller's earlier documents from the same vendor.

    Strictly tenant-scoped: the history comes from the organization (or, without one, the uploader) that
    owns the current document, never from other tenants. Without an owner or vendor there is no history.
    """
    if not vendor_key or not owner:
        return {}
    try:
        from app.database import SessionLocal
        from app.models.document import Document, DocumentCategory, ExtractedField
        from app.services.invoice_parser import parse_amount

        db = SessionLocal()
        try:
            q = (
                db.query(ExtractedField.field_key, ExtractedField.consensus_value)
                .join(Document, Document.id == ExtractedField.document_id)
                .filter(
                    Document.deleted_at.is_(None),
                    Document.category == DocumentCategory(category),
                    Document.vendor_name == vendor_key,
                    ExtractedField.field_key.in_(fields),
                )
            )
            if owner.get("organization_id"):
                q = q.filter(Document.organization_id == owner["organization_id"])
            elif owner.get("user_id"):
                q = q.filter(Document.uploaded_by == owner["user_id"])
            else:
                return {}
            if owner.get("exclude_document_id"):
                q = q.filter(Document.id != owner["exclude_document_id"])
            rows = q.limit(500).all()
        finally:
            db.close()

        samples: dict[str, list[float]] = {f: [] for f in fields}
        for key, raw in rows:
            amt = parse_amount(raw)
            if amt is not None and amt > 0:
                samples[key].append(float(amt))
        return {f: sum(v) / len(v) for f, v in samples.items() if len(v) >= MIN_HISTORY_SAMPLES}
    except Exception as exc:
        logger.warning(f"Memory Agent history lookup failed (non-critical): {exc}")
        return {}
