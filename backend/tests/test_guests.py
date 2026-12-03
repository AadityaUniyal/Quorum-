"""One-click guest workspaces and admin bootstrap."""

import time
import uuid
from datetime import UTC, datetime, timedelta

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


def _guest(client):
    r = client.post("/api/auth/guest")
    assert r.status_code == 201, r.text
    client.cookies.clear()  # use the Bearer token, so several guests can share one test client
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _upload(client, headers, path):
    with open(path, "rb") as f:
        r = client.post("/api/documents/upload", headers=headers, files={"file": ("inv.pdf", f, "application/pdf")})
    assert r.status_code == 201, r.text
    doc_id = r.json()["id"]
    end = time.time() + 90
    while time.time() < end:
        d = client.get(f"/api/documents/{doc_id}", headers=headers).json()
        if d["status"] not in ("INGESTED", "PROCESSING"):
            return d
        time.sleep(1)
    pytest.fail("document did not finish processing")


def test_guest_gets_a_private_working_workspace(client, tmp_path):
    g1, g2 = _guest(client), _guest(client)
    me = client.get("/api/auth/me", headers=g1).json()
    assert me["is_guest"] is True and me["role"] == "OPERATOR" and me["guest_expires_at"]

    make_modern(tmp_path / "inv.pdf")
    doc = _upload(client, g1, tmp_path / "inv.pdf")
    assert doc["status"] == "PROCESSED"  # the real pipeline, not canned data
    assert client.get(f"/api/documents/{doc['id']}", headers=g2).status_code == 404  # guests are isolated


def test_guest_cannot_set_up_anything_that_outlives_it(client):
    g = _guest(client)
    assert client.post("/api/auth/apikeys", headers=g, json={"name": "k"}).status_code == 403
    assert client.post("/api/auth/2fa/setup", headers=g).status_code == 403
    assert client.post("/api/auth/me/password", headers=g,
                       json={"current_password": "x", "new_password": PASSWORD}).status_code == 403
    assert client.post("/api/crawl", headers=g, json={"url": "https://example.com"}).status_code == 403


def test_guest_can_keep_their_workspace_by_creating_an_account(client, tmp_path):
    g = _guest(client)
    make_modern(tmp_path / "inv.pdf")
    doc = _upload(client, g, tmp_path / "inv.pdf")

    email = f"{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/auth/guest/claim", headers=g, json={"email": email, "password": PASSWORD, "full_name": "Kept"})
    assert r.status_code == 200, r.text
    assert r.json()["is_guest"] is False and r.json()["email"] == email

    tok = client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).json()["access_token"]
    client.cookies.clear()
    h = {"Authorization": f"Bearer {tok}"}
    assert client.get(f"/api/documents/{doc['id']}", headers=h).status_code == 200


def test_expired_guests_are_deleted_with_their_documents(client, tmp_path):
    from app.database import SessionLocal
    from app.models.auth import User
    from app.models.document import Document, ExtractedField
    from app.services.guests import purge_expired_guests

    old, fresh = _guest(client), _guest(client)
    make_modern(tmp_path / "inv.pdf")
    doc = _upload(client, old, tmp_path / "inv.pdf")
    old_id = client.get("/api/auth/me", headers=old).json()["id"]
    fresh_id = client.get("/api/auth/me", headers=fresh).json()["id"]

    with SessionLocal() as db:
        db.query(User).filter(User.id == uuid.UUID(old_id)).update(
            {"created_at": (datetime.now(UTC) - timedelta(hours=25)).replace(tzinfo=None)}
        )
        db.commit()
        assert purge_expired_guests(db) >= 1
        assert db.query(User).filter(User.id == uuid.UUID(old_id)).first() is None
        assert db.query(Document).filter(Document.id == uuid.UUID(doc["id"])).first() is None
        assert db.query(ExtractedField).filter(ExtractedField.document_id == uuid.UUID(doc["id"])).count() == 0
        assert db.query(User).filter(User.id == uuid.UUID(fresh_id)).first() is not None  # not expired yet


def test_production_only_makes_listed_emails_admin(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "")
    stranger = f"{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/auth/register", json={"email": stranger, "password": PASSWORD, "full_name": "S"})
    assert r.status_code == 201 and r.json()["role"] != "ADMIN"

    owner = f"owner-{uuid.uuid4().hex[:8]}@example.com"
    monkeypatch.setattr(settings, "ADMIN_EMAILS", f"someone@example.com, {owner.upper()}")
    r = client.post("/api/auth/register", json={"email": owner, "password": PASSWORD, "full_name": "O"})
    assert r.status_code == 201 and r.json()["role"] == "ADMIN"


def test_only_an_admin_can_change_the_shared_synonym_dictionary(client):
    from app.config import settings
    from app.services.local_engine import load_local_synonyms, save_local_synonyms

    original = load_local_synonyms()  # the dictionary is a tracked file: put it back afterwards
    try:
        _synonym_checks(client, settings)
    finally:
        save_local_synonyms(original)


def _synonym_checks(client, settings):
    g = _guest(client)
    assert client.post("/api/documents/settings/synonyms", headers=g, json={"vendor": ["pwned"]}).status_code == 403

    admin_email = f"adm-{uuid.uuid4().hex[:8]}@example.com"
    old = settings.ADMIN_EMAILS
    settings.ADMIN_EMAILS = admin_email
    try:
        client.post("/api/auth/register", json={"email": admin_email, "password": PASSWORD, "full_name": "A"})
    finally:
        settings.ADMIN_EMAILS = old
    tok = client.post("/api/auth/login", json={"email": admin_email, "password": PASSWORD}).json()["access_token"]
    client.cookies.clear()
    a = {"Authorization": f"Bearer {tok}"}
    assert client.post("/api/documents/settings/synonyms", headers=a, json={"x" * 61: ["y"]}).status_code == 422
    assert client.post("/api/documents/settings/synonyms", headers=a, json={str(i): ["y"] for i in range(201)}).status_code == 422
    r = client.post("/api/documents/settings/synonyms", headers=a, json={" Vendor ": ["Supplier", "supplier", " "]})
    assert r.status_code == 200
    assert client.get("/api/documents/settings/synonyms", headers=a).json() == {"vendor": ["supplier"]}


def test_spend_by_vendor_keeps_each_currency_separate(client):
    from pathlib import Path

    samples = Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples"
    g = _guest(client)  # a fresh workspace, so only these two invoices are in scope
    _upload(client, g, samples / "harbor-lane-INV-2026-0412.pdf")
    _upload(client, g, samples / "meridian-cloud-MC-88213.pdf")

    rows = client.get("/api/analytics/spend-by-vendor", headers=g).json()
    by_currency = {r["currency"]: r for r in rows}
    assert set(by_currency) == {"USD", "GBP"}, rows
    assert all(r["invoice_count"] == 1 and r["total_spend"] > 0 for r in rows)
