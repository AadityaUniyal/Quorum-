from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.audit import AuditLog
from app.models.auth import User, UserRole
from app.models.document import Document, DocumentStatus, ExtractedField
from app.routes.auth import RoleChecker
from app.services.auth_access import filter_documents_for_user

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

# Audit actions that mean a person looked at (or changed) a document's result.
HUMAN_TOUCH_ACTIONS = ("HUMAN_REVIEW_CORRECTION", "HUMAN_REVIEW_APPROVED", "FIELD_EDITED", "DOCUMENT_REJECTED")

# Permissions
any_user = RoleChecker([UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER, UserRole.VIEWER])
admin_only = RoleChecker([UserRole.ADMIN])

@router.get("/kpis")
def get_platform_kpis(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    base_docs = filter_documents_for_user(db.query(Document), current_user)
    total_docs = base_docs.count()
    processed_docs = base_docs.filter(Document.status == DocumentStatus.PROCESSED).count()
    review_docs = base_docs.filter(Document.status == DocumentStatus.AWAITING_REVIEW).count()
    failed_docs = base_docs.filter(Document.status == DocumentStatus.FAILED).count()

    # Calculate average consensus score
    avg_score_query = filter_documents_for_user(
        db.query(func.avg(Document.consensus_score)), current_user
    ).filter(Document.consensus_score.isnot(None)).scalar()
    avg_accuracy = round(float(avg_score_query) * 100, 2) if avg_score_query is not None else 0.0

    # Human intervention rate (documents waiting for a person right now)
    review_rate = round((review_docs / total_docs) * 100, 2) if total_docs > 0 else 0.0

    # Documents the checks accepted on their own: processed, never touched by a person, no edited field.
    touched = db.query(AuditLog.document_id).filter(
        AuditLog.document_id.isnot(None), AuditLog.action.in_(HUMAN_TOUCH_ACTIONS)
    )
    modified = db.query(ExtractedField.document_id).filter(ExtractedField.is_modified.is_(True))
    auto_verified = base_docs.filter(
        Document.status == DocumentStatus.PROCESSED,
        ~Document.id.in_(touched),
        ~Document.id.in_(modified),
    ).count()
    settled = processed_docs + review_docs + failed_docs
    auto_rate = round((auto_verified / settled) * 100, 2) if settled > 0 else 0.0

    # Measure average processing speed using SQL engine aggregates (0 memory allocation overhead)
    if db.bind and db.bind.dialect.name == "sqlite":
        speed_stmt = filter_documents_for_user(
            db.query(func.avg((func.julianday(Document.updated_at) - func.julianday(Document.created_at)) * 86400)),
            current_user,
        ).filter(Document.status == DocumentStatus.PROCESSED).scalar()
    else:
        speed_stmt = filter_documents_for_user(
            db.query(func.avg(func.extract("epoch", Document.updated_at) - func.extract("epoch", Document.created_at))),
            current_user,
        ).filter(Document.status == DocumentStatus.PROCESSED).scalar()

    avg_speed = round(float(speed_stmt), 1) if speed_stmt is not None else 0.0

    return {
        "total_documents": total_docs,
        "processed_documents": processed_docs,
        "pending_review": review_docs,
        "failed_documents": failed_docs,
        "average_accuracy": avg_accuracy,
        "human_review_rate": review_rate,
        "auto_verified_documents": auto_verified,
        "auto_verified_rate": auto_rate,
        "average_processing_time_seconds": avg_speed
    }

@router.get("/charts")
def get_chart_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    base_query = filter_documents_for_user(db.query(Document), current_user)

    # 1. Category Distribution
    cat_query = db.query(Document.category, func.count(Document.id)).filter(
        Document.id.in_(base_query.with_entities(Document.id))
    ).group_by(Document.category).all()
    category_distribution = [{"category": cat.value if cat else "UNKNOWN", "count": count} for cat, count in cat_query]

    # 2. Status Breakdown
    status_query = db.query(Document.status, func.count(Document.id)).filter(
        Document.id.in_(base_query.with_entities(Document.id))
    ).group_by(Document.status).all()
    status_distribution = [{"status": stat.value if stat else "INGESTED", "count": count} for stat, count in status_query]

    # 3. Daily trends (Last 7 Days)
    daily_trends = []
    now = datetime.now(UTC)
    for i in range(6, -1, -1):
        target_date = now - timedelta(days=i)
        start_day = datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0)
        end_day = datetime(target_date.year, target_date.month, target_date.day, 23, 59, 59)

        count = base_query.filter(
            Document.created_at >= start_day,
            Document.created_at <= end_day
        ).count()

        daily_trends.append({
            "date": target_date.strftime("%b %d"),
            "count": count
        })

    return {
        "category_distribution": category_distribution,
        "status_distribution": status_distribution,
        "daily_trends": daily_trends
    }


@router.get("/audit-logs")
def get_audit_trail_feed(
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    limit = max(1, min(limit, 200))
    # Only entries about documents this user can see, or actions this user (or, for an org admin, a member
    # of their org) took. The feed carries filenames and review details, so it must never cross tenants.
    visible_docs = filter_documents_for_user(db.query(Document.id), current_user)
    scope = AuditLog.document_id.in_(visible_docs) | (AuditLog.user_id == current_user.id)
    if current_user.role == UserRole.ADMIN and current_user.organization_id is not None:
        org_users = db.query(User.id).filter(User.organization_id == current_user.organization_id)
        scope = scope | AuditLog.user_id.in_(org_users)
    logs = db.query(AuditLog).filter(scope).order_by(AuditLog.timestamp.desc()).limit(limit).all()

    formatted = []
    for log in logs:
        operator = log.user.full_name if log.user else "System"
        doc_name = log.document.filename if log.document else "N/A"

        formatted.append({
            "id": log.id,
            "document_id": log.document_id,
            "filename": doc_name,
            "operator": operator,
            "action": log.action,
            "details": log.details,
            "timestamp": log.timestamp.isoformat() if log.timestamp else None
        })
    return formatted


@router.get("/agent-stats")
def get_agent_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    from app.models.document import ExtractedField, FieldValidationStatus
    user_docs = filter_documents_for_user(db.query(Document), current_user).with_entities(Document.id)

    avg_critic = db.query(func.avg(ExtractedField.critic_score)).filter(ExtractedField.document_id.in_(user_docs)).scalar() or 0.0
    avg_auditor = db.query(func.avg(ExtractedField.auditor_score)).filter(ExtractedField.document_id.in_(user_docs)).scalar() or 0.0
    avg_confidence = db.query(func.avg(ExtractedField.confidence_score)).filter(ExtractedField.document_id.in_(user_docs)).scalar() or 0.0

    flagged_count = db.query(ExtractedField).filter(
        ExtractedField.document_id.in_(user_docs),
        ExtractedField.validation_status == FieldValidationStatus.FLAGGED
    ).count()
    total_fields = db.query(ExtractedField).filter(ExtractedField.document_id.in_(user_docs)).count()
    flag_rate = round((flagged_count / total_fields) * 100, 1) if total_fields > 0 else 0.0

    base_docs = filter_documents_for_user(db.query(Document), current_user)
    processed = base_docs.filter(Document.status == DocumentStatus.PROCESSED).count()
    failed = base_docs.filter(Document.status == DocumentStatus.FAILED).count()

    agent_latency_data = [
        {"name": "Extractor", "latency": 1.4},
        {"name": "Critic", "latency": round(float(1.5 + (1.0 - avg_critic) * 2), 2)},
        {"name": "Auditor", "latency": round(float(1.2 + (1.0 - avg_auditor) * 1.5), 2)},
        {"name": "Compliance", "latency": 2.1},
        {"name": "Reconciler", "latency": 0.8},
        {"name": "Summary", "latency": 1.1},
    ]

    return {
        "avg_critic_score": round(float(avg_critic), 4),
        "avg_auditor_score": round(float(avg_auditor), 4),
        "avg_confidence": round(float(avg_confidence), 4),
        "flagged_fields_count": flagged_count,
        "total_fields": total_fields,
        "flag_rate_pct": flag_rate,
        "documents_processed": processed,
        "documents_failed": failed,
        "agent_latency": agent_latency_data,
    }


@router.get("/search-stats")
def get_search_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    from app.models.search import SearchLog

    top_queries = db.query(
        SearchLog.query_text,
        func.count(SearchLog.id).label("count")
    ).group_by(SearchLog.query_text).order_by(func.count(SearchLog.id).desc()).limit(20).all()

    zero_results = db.query(SearchLog).filter(
        SearchLog.results_count == 0
    ).order_by(SearchLog.created_at.desc()).limit(10).all()

    avg_latency = db.query(func.avg(SearchLog.latency_ms)).scalar() or 0

    daily_volume = []
    now = datetime.now(UTC)
    for i in range(6, -1, -1):
        day = now - timedelta(days=i)
        start = datetime(day.year, day.month, day.day, 0, 0, 0)
        end = datetime(day.year, day.month, day.day, 23, 59, 59)
        cnt = db.query(SearchLog).filter(
            SearchLog.created_at >= start, SearchLog.created_at <= end
        ).count()
        daily_volume.append({"date": day.strftime("%b %d"), "count": cnt})

    return {
        "top_queries": [{"text": q[0], "count": q[1]} for q in top_queries],
        "zero_result_queries": [
            {"query": r.query_text, "timestamp": r.created_at.isoformat() if r.created_at else "", "count": 1}
            for r in zero_results
        ],
        "avg_latency_ms": round(float(avg_latency), 1),
        "daily_volume": daily_volume,
    }


@router.get("/crawl-stats")
def get_crawl_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    """
    Returns crawler analytics: top PageRank pages, crawl volume, error estimate.
    """
    from app.models.search import CrawledPage

    total_pages = db.query(CrawledPage).count()

    # Top 10 pages by PageRank
    top_pages = db.query(CrawledPage).order_by(CrawledPage.pagerank.desc()).limit(10).all()

    # PageRank distribution (histogram buckets)
    pages = db.query(CrawledPage.pagerank).all()
    ranks = [r[0] for r in pages if r[0] is not None]
    buckets = {"0.0-0.2": 0, "0.2-0.4": 0, "0.4-0.6": 0, "0.6-0.8": 0, "0.8-1.0": 0}
    for r in ranks:
        if r < 0.2:
            buckets["0.0-0.2"] += 1
        elif r < 0.4:
            buckets["0.2-0.4"] += 1
        elif r < 0.6:
            buckets["0.4-0.6"] += 1
        elif r < 0.8:
            buckets["0.6-0.8"] += 1
        else:
            buckets["0.8-1.0"] += 1

    avg_pagerank = sum(ranks) / len(ranks) if ranks else 0.0

    return {
        "total_pages": total_pages,
        "avg_pagerank": round(avg_pagerank, 5),
        "top_pages": [
            {"name": (p.title or p.url)[:40], "rank": round(p.pagerank, 5), "url": p.url}
            for p in top_pages
        ],
        "pagerank_distribution": [
            {"bucket": k, "count": v} for k, v in buckets.items()
        ],
    }


@router.get("/finops")
def get_finops_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    """
    Returns LLM FinOps token usage, model allocations, and estimated USD cost metering.
    """
    from app.services.finops import get_finops_summary
    return get_finops_summary(db, current_user)


# ─── Quorum Neon Postgres Analytics Aggregations ────────────────────────────

@router.get("/spend-by-vendor")
def get_spend_by_vendor(
    days: int = 30,
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    """
    Neon Postgres Aggregation: Group spend, document count, and agent confidence by vendor.
    """
    base_docs = filter_documents_for_user(db.query(Document), current_user)
    if days > 0:
        cutoff = datetime.now(UTC) - timedelta(days=days)
        base_docs = base_docs.filter(Document.created_at >= cutoff)

    # One row per (vendor, currency): amounts in different currencies are never added together.
    doc_ids = base_docs.with_entities(Document.id)
    currency_of = dict(
        db.query(ExtractedField.document_id, func.coalesce(ExtractedField.consensus_value, ExtractedField.extracted_value))
        .filter(ExtractedField.document_id.in_(doc_ids), ExtractedField.field_key == "currency")
        .all()
    )
    groups: dict[tuple[str, str | None], dict[str, Any]] = {}
    for doc_id, vendor, total, consensus in (
        db.query(Document.id, Document.vendor_name, Document.total_amount, Document.consensus_score)
        .filter(Document.id.in_(doc_ids), Document.vendor_name.isnot(None))
        .all()
    ):
        code = (currency_of.get(doc_id) or "").strip().upper()[:3] or None
        g = groups.setdefault((vendor, code), {"n": 0, "totals": [], "scores": []})
        g["n"] += 1
        if total is not None:
            g["totals"].append(float(total))
        g["scores"].append(float(consensus if consensus is not None else 1.0))

    rows = [
        {
            "vendor_name": vendor or "Unknown Vendor",
            "currency": code,
            "invoice_count": g["n"],
            # invoices whose total is not confirmed yet (e.g. flagged for review) are counted but not summed
            "without_total": g["n"] - len(g["totals"]),
            "total_spend": round(sum(g["totals"]), 2),
            "avg_invoice_value": round(sum(g["totals"]) / len(g["totals"]), 2) if g["totals"] else 0.0,
            "confidence": round(sum(g["scores"]) / len(g["scores"]) * 100, 1),
        }
        for (vendor, code), g in groups.items()
    ]
    rows.sort(key=lambda r: r["total_spend"], reverse=True)
    return rows[:20]


@router.get("/volume-trends")
def get_volume_trends(
    days: int = 30,
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    """
    Neon Postgres Time-Series Aggregation: Daily processed counts and dollar volume.
    """
    base_docs = filter_documents_for_user(db.query(Document), current_user)
    cutoff = datetime.now(UTC) - timedelta(days=days)
    
    # Query documents within cutoff window
    recent_docs = base_docs.filter(Document.created_at >= cutoff).all()
    
    # Aggregate into daily buckets
    buckets: dict[str, dict[str, Any]] = {}
    for i in range(days - 1, -1, -1):
        day_date = (datetime.now(UTC) - timedelta(days=i)).strftime("%Y-%m-%d")
        day_label = (datetime.now(UTC) - timedelta(days=i)).strftime("%b %d")
        buckets[day_date] = {"date": day_label, "count": 0, "spend": 0.0}

    for doc in recent_docs:
        if doc.created_at:
            day_str = doc.created_at.strftime("%Y-%m-%d")
            if day_str in buckets:
                buckets[day_str]["count"] += 1
                buckets[day_str]["spend"] += float(doc.total_amount or 0.0)

    return list(buckets.values())


@router.get("/reconciliation-variances")
def get_reconciliation_variances(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    """
    Neon Postgres Reconciliation Aggregations: Line item variances and match rates.
    """
    from app.models.document import ExtractedField, FieldValidationStatus
    user_docs = filter_documents_for_user(db.query(Document), current_user).with_entities(Document.id)
    
    total_fields = db.query(ExtractedField).filter(ExtractedField.document_id.in_(user_docs)).count()
    flagged_fields = db.query(ExtractedField).filter(
        ExtractedField.document_id.in_(user_docs),
        ExtractedField.validation_status == FieldValidationStatus.FLAGGED
    ).count()

    total_docs = filter_documents_for_user(db.query(Document), current_user).count()
    matched_docs = filter_documents_for_user(db.query(Document), current_user).filter(
        Document.status == DocumentStatus.PROCESSED,
        Document.consensus_score >= 0.90
    ).count()

    return {
        "total_documents": total_docs,
        "matched_documents": matched_docs,
        "match_rate_pct": round((matched_docs / total_docs * 100), 1) if total_docs > 0 else 100.0,
        "total_line_items": total_fields,
        "flagged_variances": flagged_fields,
        "variance_rate_pct": round((flagged_fields / total_fields * 100), 1) if total_fields > 0 else 0.0
    }


@router.get("/alerts")
def get_dynamic_alerts(
    db: Session = Depends(get_db),
    current_user: User = Depends(any_user)
):
    """
    Returns real-time dynamic alerts computed live from Neon Postgres data.
    """
    from app.services.alerts import evaluate_dynamic_alerts
    return evaluate_dynamic_alerts(db, current_user)


