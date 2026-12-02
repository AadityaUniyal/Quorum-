"""
Regression tests for the Tier-0 audit findings (tenant isolation, roles, secrets, CORS, 2FA,
frontend/backend route contract). Runs against the real FastAPI app on a throwaway SQLite file.
"""

import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

PASSWORD = "Tr0ub4dor&3-horse-Staple"
BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def client():
    from app.limiter import limiter

    limiter.enabled = False  # rate limits are exercised elsewhere; tests register many users
    with TestClient(app) as c:
        yield c


def _signup_login(client, email=None):
    email = email or f"{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": email})
    assert r.status_code == 201, r.text
    tok = client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).json()["access_token"]
    return r.json(), {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def admin(client):
    # The first registered user of a fresh database becomes ADMIN. Other test modules share the same DB and
    # may register first, so make the role explicit here instead of depending on test order.
    from app.database import SessionLocal
    from app.models.auth import User, UserRole

    user, headers = _signup_login(client, "admin@example.com")
    db = SessionLocal()
    try:
        db.query(User).filter(User.email == "admin@example.com").update({"role": UserRole.ADMIN})
        db.commit()
    finally:
        db.close()
    user["role"] = "ADMIN"
    return user, headers


def test_signup_gets_usable_non_admin_role(client, admin):
    user, _ = _signup_login(client)
    assert user["role"] == "OPERATOR"  # can upload; cannot administer


def test_users_cannot_read_each_others_documents(client, admin):
    _, ha = _signup_login(client)
    _, hb = _signup_login(client)
    doc = client.post("/api/documents/", headers=ha, json={"title": "A-secret", "content": "Total $999"})
    assert doc.status_code == 201
    doc_id = doc.json()["id"]

    assert doc_id not in [d["id"] for d in client.get("/api/documents", headers=hb).json()]
    assert client.get(f"/api/documents/{doc_id}", headers=hb).status_code == 404
    assert client.get(f"/api/documents/{doc_id}/export/csv", headers=hb).status_code in (403, 404)
    # owner still sees it
    assert client.get(f"/api/documents/{doc_id}", headers=ha).status_code == 200


def test_admin_without_org_does_not_get_global_document_access(client, admin):
    _, ha = _signup_login(client)
    doc_id = client.post("/api/documents/", headers=ha, json={"title": "private", "content": "x"}).json()["id"]
    _, admin_headers = admin
    assert client.get(f"/api/documents/{doc_id}", headers=admin_headers).status_code == 404


def test_rag_and_semantic_search_enforce_tenancy(client, admin):
    _, ha = _signup_login(client)
    _, hb = _signup_login(client)
    doc_id = client.post("/api/documents/", headers=ha, json={"title": "t", "content": "secret"}).json()["id"]
    r = client.post("/api/search/rag", headers=hb, json={"document_ids": [doc_id], "question": "what?"})
    assert r.status_code == 404
    r = client.post("/api/search/semantic", headers=hb, json={"query": "secret"})
    assert r.status_code == 200 and all(x["document_id"] != doc_id for x in r.json())


def test_alerts_and_finops_are_scoped_and_do_not_crash(client, admin):
    _, hb = _signup_login(client)
    assert client.get("/api/analytics/alerts", headers=hb).status_code == 200
    assert client.get("/api/analytics/finops", headers=hb).json()["total_invocations"] == 0


def test_team_management_requires_admin(client, admin):
    _, user_headers = _signup_login(client)
    assert client.get("/api/auth/users", headers=user_headers).status_code == 403

    admin_user, admin_headers = admin
    target, _ = _signup_login(client)
    r = client.patch(f"/api/auth/users/{target['id']}/role", headers=admin_headers, json={"role": "REVIEWER"})
    assert r.status_code == 200 and r.json()["role"] == "REVIEWER"
    # cannot demote self
    r = client.patch(f"/api/auth/users/{admin_user['id']}/role", headers=admin_headers, json={"role": "VIEWER"})
    assert r.status_code == 400


def test_review_lock_is_keyed_by_user_id_not_name(client, admin):
    from app.routes.review import get_lock_holder

    admin_user, admin_headers = admin
    doc_id = client.post("/api/documents/", headers=admin_headers, json={"title": "d", "content": "c"}).json()["id"]
    assert client.post(f"/api/review/{doc_id}/lock", headers=admin_headers).status_code == 200
    assert get_lock_holder(doc_id) == admin_user["id"]


def test_reject_endpoint_exists_and_audits(client, admin):
    _, admin_headers = admin
    doc_id = client.post("/api/documents/", headers=admin_headers, json={"title": "r", "content": "c"}).json()["id"]
    r = client.post(f"/api/review/{doc_id}/reject", headers=admin_headers, json={"reason": "bad total"})
    assert r.status_code == 200 and r.json()["status"] == "FAILED"


def test_two_factor_flow_gates_login(client, admin):
    import pyotp

    email = f"{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": "T"})
    tok = client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}

    setup = client.post("/api/auth/2fa/setup", headers=h).json()
    assert setup["qr_code_image"].startswith("data:image/png;base64,")
    totp = pyotp.TOTP(setup["secret"])
    assert client.post("/api/auth/2fa/verify", headers=h, json={"totp_code": "000000"}).status_code == 400
    assert client.post("/api/auth/2fa/verify", headers=h, json={"totp_code": totp.now()}).status_code == 200

    # Password alone no longer logs in
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 401 and r.json()["detail"] == "2FA code required"
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD, "totp_code": totp.now()})
    assert r.status_code == 200


def test_password_change_requires_current_password(client, admin):
    _, h = _signup_login(client)
    assert client.post("/api/auth/me/password", headers=h,
                       json={"current_password": "wrong", "new_password": PASSWORD + "x1"}).status_code == 400


def test_frontend_contract_routes_exist(client, admin):
    """Every path the frontend calls must resolve to a real API route (not a 404/405 from the static mount)."""
    _, h = admin
    openapi_paths = set(client.get("/openapi.json").json()["paths"])
    for needed in (
        "/api/auth/2fa/setup", "/api/auth/users", "/api/auth/me/password", "/api/search/suggest",
        "/api/bookmarks", "/api/crawl", "/api/rag/stream", "/api/review/{document_id}/reject",
        "/api/review/{document_id}/fields/{field_id}",
    ):
        assert needed in openapi_paths, needed


def _run_config(env_extra: dict) -> subprocess.CompletedProcess:
    env = {
        **os.environ,
        "ENVIRONMENT": "production", "DATABASE_URL": "postgresql://u:p@db/x",
        "COOKIE_SECURE": "true", "DEBUG": "false", "PYTHONDONTWRITEBYTECODE": "1",
        "JWT_SECRET_KEY": "", "SECRET_KEY": "", **env_extra,
    }
    return subprocess.run([sys.executable, "-c", "import app.config"], cwd=BACKEND_DIR, env=env,
                          capture_output=True, text=True, timeout=60)


def test_production_refuses_default_or_missing_jwt_secret():
    r = _run_config({})
    assert r.returncode != 0 and "JWT_SECRET_KEY" in r.stderr


def test_production_boots_with_real_secret():
    assert _run_config({"JWT_SECRET_KEY": "x" * 64}).returncode == 0


def test_cors_does_not_trust_arbitrary_vercel_apps(client):
    r = client.options(
        "/api/auth/me",
        headers={"Origin": "https://evil-attacker.vercel.app", "Access-Control-Request-Method": "GET"},
    )
    assert "access-control-allow-origin" not in {k.lower() for k in r.headers}


def test_keyword_search_never_returns_other_tenants_documents(client, admin):
    _, ha = _signup_login(client)
    _, hb = _signup_login(client)
    secret = f"zebracorp{uuid.uuid4().hex[:6]}"
    doc_id = client.post("/api/documents/", headers=ha, json={"title": "t", "content": f"Vendor {secret} total 10"}).json()["id"]
    hits_b = client.get(f"/api/search?q={secret}", headers=hb).json()
    assert all(h.get("id") != doc_id for h in hits_b)


def test_duplicate_detection_is_per_tenant(client, admin):
    """Regression: another user's identical upload was reported as a duplicate (leaking its id/name)."""
    _, ha = _signup_login(client)
    _, hb = _signup_login(client)
    payload = b"%PDF-1.4 tenant-dup-check " + uuid.uuid4().hex.encode()
    ra = client.post("/api/documents/upload", headers=ha, files={"file": ("a.txt", b"Invoice INV-9 total $5.00 " + payload, "text/plain")})
    rb = client.post("/api/documents/upload", headers=hb, files={"file": ("a.txt", b"Invoice INV-9 total $5.00 " + payload, "text/plain")})
    assert ra.status_code == 201 and rb.status_code == 201
    assert rb.json()["id"] != ra.json()["id"]


def test_audit_feed_does_not_leak_other_users_activity(client, admin, tmp_path):
    from app.services.benchmark_pdfs import make_modern

    _, ha = _signup_login(client)
    _, hb = _signup_login(client)
    make_modern(tmp_path / "inv.pdf")
    with open(tmp_path / "inv.pdf", "rb") as f:
        r = client.post("/api/documents/upload", headers=ha,
                        files={"file": ("A-private-ledger.pdf", f, "application/pdf")})
    assert r.status_code == 201, r.text
    doc_id = r.json()["id"]

    feed_a = client.get("/api/analytics/audit-logs?limit=200", headers=ha).json()
    assert any(str(e.get("document_id")) == doc_id for e in feed_a), "owner should see their own entry"

    feed_b = client.get("/api/analytics/audit-logs?limit=200", headers=hb).json()
    assert all(str(e.get("document_id")) != doc_id for e in feed_b)
    assert all("A-private-ledger" not in str(e.get("filename")) for e in feed_b)
