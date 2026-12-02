"""API-level product flow: upload -> process -> verdict, file durability, benchmark access control."""

import os
import time
import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.benchmark_pdfs import make_modern

PASSWORD = "Tr0ub4dor&3-horse-Staple"


@pytest.fixture(scope="module")
def client():
    from app.limiter import limiter

    limiter.enabled = False
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def headers(client):
    email = f"{uuid.uuid4().hex[:10]}@example.com"
    client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": "Flow Tester"})
    tok = client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).json()["access_token"]
    return {"Authorization": f"Bearer {tok}"}


def _wait_done(client, headers, doc_id, timeout=90):
    end = time.time() + timeout
    while time.time() < end:
        d = client.get(f"/api/documents/{doc_id}", headers=headers).json()
        if d["status"] not in ("INGESTED", "PROCESSING"):
            return d
        time.sleep(1)
    pytest.fail("document did not finish processing")


def test_upload_is_processed_and_verified(client, headers, tmp_path):
    truth = make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        r = client.post("/api/documents/upload", headers=headers, files={"file": ("invoice.pdf", f, "application/pdf")})
    assert r.status_code == 201, r.text
    doc = _wait_done(client, headers, r.json()["id"])
    assert doc["status"] == "PROCESSED" and doc["category"] == "INVOICE"
    fields = {x["field_key"]: x["consensus_value"] for x in doc["fields"]}
    assert fields["invoice_number"] == truth["invoice_number"]
    assert fields["total_amount"] == truth["total_amount"]


def test_file_survives_loss_of_local_disk(client, headers, tmp_path):
    """Ephemeral hosts wipe local files on restart: the DB copy must let reprocessing still work."""
    from app.database import SessionLocal
    from app.models.document import Document

    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("invoice.pdf", f, "application/pdf")}).json()["id"]
    _wait_done(client, headers, doc_id)

    db = SessionLocal()
    try:
        path = db.query(Document).filter(Document.id == doc_id).first().file_path
    finally:
        db.close()
    os.remove(path)  # simulate a restart on an ephemeral disk

    assert client.post(f"/api/documents/{doc_id}/reprocess", headers=headers).status_code == 200
    doc = _wait_done(client, headers, doc_id)
    assert doc["status"] == "PROCESSED"
    assert os.path.exists(path)  # rebuilt from the database copy


def test_unreadable_upload_fails_with_a_reason(client, headers, tmp_path):
    from reportlab.pdfgen import canvas

    c = canvas.Canvas(str(tmp_path / "blank.pdf"))
    c.showPage()
    c.save()
    with open(tmp_path / "blank.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("blank.pdf", f, "application/pdf")}).json()["id"]
    doc = _wait_done(client, headers, doc_id)
    assert doc["status"] == "FAILED"
    logs = client.get("/api/analytics/audit-logs?limit=50", headers=headers).json()
    assert any("PROCESSING_FAILED" in str(entry) for entry in logs)


def test_benchmark_requires_auth_and_reports_honestly(client, headers):
    client.cookies.clear()  # the login in `headers` set an auth cookie on this client
    assert client.get("/api/v1/benchmarks/latest").status_code == 401
    r = client.post("/api/v1/benchmarks/run?sample_size=6", headers=headers)
    assert r.status_code == 200
    body = r.json()
    assert body["dataset"] == "synthetic" and "competitor_comparison" not in body
    assert body["metrics"]["false_approvals"] == 0


def _seed_history(db, user_id, vendor, totals):
    from app.models.document import Document, DocumentCategory, DocumentStatus, ExtractedField

    for t in totals:
        d = Document(filename="h.pdf", file_path="", file_type="PDF", category=DocumentCategory.INVOICE,
                     status=DocumentStatus.PROCESSED, uploaded_by=user_id, vendor_name=vendor)
        db.add(d)
        db.flush()
        db.add(ExtractedField(document_id=d.id, field_key="total_amount", extracted_value=str(t), consensus_value=str(t)))
    db.commit()


def test_memory_agent_flags_drift_only_from_own_history(client, headers):
    import uuid as _uuid

    from app.agents.memory import run_memory_agent
    from app.database import SessionLocal
    from app.models.auth import User

    db = SessionLocal()
    try:
        me = db.query(User).order_by(User.created_at.desc()).first()
        other_user = db.query(User).filter(User.id != me.id).first()
        vendor = f"Acme-{_uuid.uuid4().hex[:6]}"
        _seed_history(db, me.id, vendor, [1000, 1100, 900])
        owner = {"user_id": me.id, "organization_id": None, "exclude_document_id": None}

        spike = run_memory_agent("INVOICE", {"total_amount": "5000.00"}, vendor, owner)
        assert [f["field"] for f in spike["drift_flags"]] == ["total_amount"]
        assert spike["drift_flags"][0]["severity"] == "CRITICAL"
        assert not run_memory_agent("INVOICE", {"total_amount": "1020.00"}, vendor, owner)["drift_flags"]

        # Another tenant must not benefit from (or see) this history
        if other_user:
            stranger = {"user_id": other_user.id, "organization_id": None, "exclude_document_id": None}
            assert not run_memory_agent("INVOICE", {"total_amount": "5000.00"}, vendor, stranger)["drift_flags"]
    finally:
        db.close()


def test_search_endpoints_match_what_the_web_app_sends(client, headers, tmp_path):
    """Regression: the UI sends `q` (GET) and POSTs /semantic; both used to be ignored/404."""
    make_modern(tmp_path / "inv.pdf", None)
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("zebra_invoice.pdf", f, "application/pdf")}).json()["id"]
    _wait_done(client, headers, doc_id)

    hits = client.get("/api/search?q=hosting", headers=headers).json()
    assert hits and all("score" in h for h in hits)
    assert client.get("/api/search?q=zzzqqqxxx", headers=headers).json() == []  # q actually filters

    sem = client.post("/api/search/semantic", headers=headers, json={"query": "freight invoice total", "n_results": 3})
    assert sem.status_code == 200
    for row in sem.json():
        assert 0.0 <= row["confidence_score"] <= 1.0 and "excerpt" in row


def test_api_key_with_expiry_authenticates(client, headers):
    """Regression: expiring API keys crashed with 'can't compare offset-naive and offset-aware datetimes'."""
    key = client.post("/api/auth/apikeys", headers=headers, json={"name": "ci", "expires_in_days": 30}).json()["api_key"]
    client.cookies.clear()
    r = client.get("/api/auth/me", headers={"X-API-Key": key})
    assert r.status_code == 200


def test_dlq_routes_are_reachable_without_a_broker(client, headers):
    r = client.get("/api/documents/dlq", headers=headers)
    assert r.status_code == 200 and r.json()["configured"] is False


def test_summary_and_rag_answers_are_exposed_and_useful(client, headers, tmp_path):
    truth = make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("invoice.pdf", f, "application/pdf")}).json()["id"]
    doc = _wait_done(client, headers, doc_id)
    assert truth["vendor_name"] in doc["executive_summary"] and "passed automated verification" in doc["executive_summary"]
    ans = client.post("/api/rag/ask", headers=headers, json={"document_ids": [doc_id], "question": "What is the total?"})
    assert ans.status_code == 200 and truth["total_amount"] in ans.json()["answer"]


def test_review_submit_accepts_what_the_review_page_sends(client, headers, tmp_path):
    """Regression: the UI sends {field_key, consensus_value}; the client used to drop the value -> 422."""
    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("invoice.pdf", f, "application/pdf")}).json()["id"]
    _wait_done(client, headers, doc_id)
    # Promote this user so they may review
    from app.database import SessionLocal
    from app.models.auth import User, UserRole

    me = client.get("/api/auth/me", headers=headers).json()["id"]
    db = SessionLocal()
    try:
        db.query(User).filter(User.id == me).update({"role": UserRole.REVIEWER})
        db.commit()
    finally:
        db.close()
    tok = client.post(f"/api/review/{doc_id}/lock", headers=headers).json()["lock_token"]
    r = client.post(f"/api/review/{doc_id}/submit?lock_token={tok}", headers=headers,
                    json={"updates": [{"field_key": "invoice_number", "consensus_value": "INV-1"},
                                      {"field_key": "total_amount", "consensus_value": 123.45}],
                          "deleted_field_keys": []})
    assert r.status_code == 200, r.text
    fields = {f["field_key"]: f for f in r.json()["fields"]}
    assert fields["invoice_number"]["consensus_value"] == "INV-1"
    assert fields["total_amount"]["consensus_value"] == "123.45"
    assert fields["invoice_number"]["validation_status"] == "MANUAL_CORRECTION"


def test_operator_reviews_own_documents_but_not_others(client, headers, tmp_path):
    """Self-signup users are OPERATORs; they must be able to clear their own review queue, and only theirs."""
    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("invoice.pdf", f, "application/pdf")}).json()["id"]
    _wait_done(client, headers, doc_id)
    assert client.get("/api/auth/me", headers=headers).json()["role"] == "OPERATOR"
    assert client.get("/api/review/queue", headers=headers).status_code == 200
    assert client.post(f"/api/review/{doc_id}/reject", headers=headers, json={"reason": "x"}).status_code == 200

    email = f"{uuid.uuid4().hex[:10]}@example.com"
    client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": "Other"})
    other = {"Authorization": "Bearer " + client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).json()["access_token"]}
    assert client.post(f"/api/review/{doc_id}/lock", headers=other).status_code == 404


def test_auto_verified_kpi_excludes_documents_a_person_approved(client, headers, tmp_path):
    """'Proven without a person' must not count a document a reviewer approved, even with no edits."""
    from app.database import SessionLocal
    from app.models.document import Document, DocumentStatus

    ids = []
    for i in range(2):
        make_modern(tmp_path / f"inv{i}.pdf")
        with open(tmp_path / f"inv{i}.pdf", "rb") as f:
            ids.append(client.post("/api/documents/upload", headers=headers,
                                   files={"file": (f"inv{i}.pdf", f, "application/pdf")}).json()["id"])
    for doc_id in ids:
        assert _wait_done(client, headers, doc_id)["status"] == "PROCESSED"

    k = client.get("/api/analytics/kpis", headers=headers).json()
    assert k["auto_verified_documents"] == 2 and k["auto_verified_rate"] == 100.0

    # Send the second one to review, then approve it unchanged.
    with SessionLocal() as db:
        db.query(Document).filter(Document.id == uuid.UUID(ids[1])).update({"status": DocumentStatus.AWAITING_REVIEW})
        db.commit()
    r = client.post(f"/api/review/{ids[1]}/submit", headers=headers, json={"updates": []})
    assert r.status_code == 200, r.text

    k = client.get("/api/analytics/kpis", headers=headers).json()
    assert k["processed_documents"] == 2
    assert k["auto_verified_documents"] == 1 and k["auto_verified_rate"] == 50.0
    actions = [a["action"] for a in client.get("/api/analytics/audit-logs?limit=50", headers=headers).json()]
    assert "HUMAN_REVIEW_APPROVED" in actions


def test_rag_stream_sends_each_token_once_and_finishes(client, headers, tmp_path):
    import json as _json

    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("inv.pdf", f, "application/pdf")}).json()["id"]
    _wait_done(client, headers, doc_id)

    r = client.post("/api/rag/stream", headers=headers,
                    json={"document_ids": [doc_id], "question": "What is the total amount?"})
    assert r.status_code == 200, r.text
    events = [_json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")]
    kinds = [e["type"] for e in events]
    assert "error" not in kinds, events
    assert kinds[0] == "start" and kinds[-1] == "done"
    tokens = [e["content"] for e in events if e["type"] == "token"]
    assert tokens, "no answer was streamed"
    assert not any(a == b for a, b in zip(tokens, tokens[1:]) if a.strip()), "a token was sent twice in a row"
    cites = next(e["citations"] for e in events if e["type"] == "citations")
    assert cites and any(c["verified"] for c in cites), cites  # quotes the printed line, found in the document


def test_upload_is_queued_once_not_again_by_the_outbox_relay(client, headers, tmp_path, monkeypatch):
    """The upload request hands the document off itself; the relay must not process it a second time."""
    from app.database import SessionLocal
    from app.models.outbox import OutboxEvent
    from app.services import outbox_relay

    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("inv.pdf", f, "application/pdf")}).json()["id"]
    _wait_done(client, headers, doc_id)

    sent = []
    monkeypatch.setattr(outbox_relay, "publish_document_event", lambda event_type, document_id: sent.append(document_id))
    with SessionLocal() as db:
        ev = db.query(OutboxEvent).filter(OutboxEvent.document_id == uuid.UUID(doc_id)).one()
        assert ev.status == "PUBLISHED"
        outbox_relay.relay_outbox_events(db, min_age_seconds=0)
    assert doc_id not in sent

    # A pending event younger than the grace period is left for the request that created it.
    with SessionLocal() as db:
        ev = outbox_relay.record_outbox_event(db, "document.uploaded", uuid.uuid4(), payload={})
        db.commit()
        assert outbox_relay.relay_outbox_events(db) == 0
        assert outbox_relay.relay_outbox_events(db, min_age_seconds=0) >= 1
        db.refresh(ev)
        assert ev.status == "PUBLISHED"


def test_search_indexing_failure_does_not_fail_a_verified_document(client, headers, tmp_path, monkeypatch):
    import app.worker as worker

    def boom(*a, **k):
        raise RuntimeError("vector store down")

    monkeypatch.setattr(worker, "add_document_to_vector_store", boom)
    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        doc_id = client.post("/api/documents/upload", headers=headers,
                             files={"file": ("inv.pdf", f, "application/pdf")}).json()["id"]
    assert _wait_done(client, headers, doc_id)["status"] == "PROCESSED"
    logs = client.get("/api/analytics/audit-logs?limit=50", headers=headers).json()
    assert any(e["action"] == "SYSTEM_PROCESSING_COMPLETE" and str(e["document_id"]) == doc_id for e in logs)
