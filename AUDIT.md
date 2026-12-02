# Quorum OS — Gap Audit (2026-12-02)

Scope: backend (FastAPI), DB layer, frontend (Next.js), and the contract between them.
Method: read the code, ran `ruff`, `pytest`, `tsc`, `eslint`, and ran a live probe (two users, in-process
FastAPI TestClient, SQLite) against the real routes. **Not done:** visual/UX review in a browser, `next build`,
real Postgres/Redis/RabbitMQ run, load tests. Items marked *(verified)* were reproduced; *(read)* come from reading code.

## Verdict
The idea (cross-checked document extraction with deterministic arithmetic and provenance) is strong and the
surface area is impressive. But today the project **claims more than it does**, and a technical interviewer
will find that in ~10 minutes. The fix is not more features; it is making the existing core *true, tested, and measured*.

---

## Tier 0 — Correctness / security bugs (fix before anything else)

> **Status (2026-12-02): #1–#6, #8, #10 fixed with regression tests (`backend/tests/test_security_regressions.py`); #7 and #9 partly open — see the end of this section.**
> Also found and fixed while fixing these: `/api/search/semantic` and `/api/search/rag` had no tenant scoping; `/api/analytics/alerts` and `/finops` aggregated all tenants (alerts also crashed on non-existent columns); the login form silently logged you in as a fake ADMIN on *any* failure; review submit sent `value` while the API required `consensus_value`.
> **Still open:** tokens still live in `localStorage` (#7); refresh-token family revocation / reuse detection and Redis-less revocation (#9); `SearchLog` suggestions are not per-user (needs a column + migration); first-user-becomes-ADMIN race; `/api/search/rag` frontend body shape (`query`) doesn't match the API (`document_ids`+`question`); 2FA secret is stored unencrypted.


| # | Issue | Evidence |
|---|-------|----------|
| 1 | **Cross-user data leak.** Users with no organization (every user — nothing ever assigns one) can read every other org-less user's documents. | *(verified)* user B (VIEWER) listed and fetched user A's doc: `B list -> ['A-secret-invoice']`, `GET /api/documents/{id}` → 200. Cause: `services/auth_access.py` "single-tenant fallback". Organizations/members tables exist but no route creates or assigns them. README markets "per-user clean slate". |
| 2 | **Default JWT secret is a public constant and production does not override it.** `render.yaml` sets `SECRET_KEY`, but config reads `JWT_SECRET_KEY`. `ConfigValidator` only *warns* (and its insecure-list doesn't contain the real default). If the Render dashboard has no `JWT_SECRET_KEY`, anyone can forge an ADMIN token from your public repo. | *(verified)* default secret in use under a fresh env. *(unknown)* what is set on the live Render service — check it. |
| 3 | **CORS: `allow_credentials=True` + regex `https://.*\.vercel\.app`.** Any attacker-owned `*.vercel.app` site is a trusted origin for credentialed requests. | *(read)* `main.py:236-243`, `config.py:123`. Pin to your exact origins. |
| 4 | **Only the first registered user can ever upload.** Public sign-up = VIEWER; upload requires ADMIN/OPERATOR; no UI/API to promote (frontend calls `/api/auth/users/{id}/role`, which doesn't exist). First user is also auto-ADMIN → race on a fresh DB. | *(verified)* `B upload -> 403`. On a public deploy, every visitor after the first cannot use the product. |
| 5 | **Frontend ships a ~1000-line fake backend.** On any 401, non-2xx, or network error in a "demo session", `request()` silently returns fabricated data from localStorage (`getMockResponse`). Real failures become invisible; a reviewer can't tell if a screen is live. Your own commit "remove silent mock split-brain" didn't remove it. | *(read)* `frontend/src/lib/api.ts:299-1000`, mock RAG stream at `:1475`. |
| 6 | **Frontend calls endpoints that don't exist** (404/405). | *(verified)* `/api/auth/2fa/*`, `/api/review/{id}/reject`, `/api/review/{id}/fields/{fid}`, `/api/search/suggestions` (backend: `/suggest`), `/api/search/bookmarks` (backend: `/api/bookmarks`), `/api/auth/users*` (backend: `/admin/users`), `/api/auth/me/password` (backend: `/api/users/me/password`), `/api/crawl/start` (backend: `POST /api/crawl`), `/api/rag/ask/stream` (backend: `/api/rag/stream`). 2FA exists as DB columns + a migration only. |
| 7 | **Auth tokens in `localStorage`** (XSS-stealable) while the backend also sets httpOnly cookies. Pick one (cookies + CSRF protection). `?token=` query param is also accepted for auth (leaks into logs/history). | *(read)* `api.ts:308`, `auth.py:100`. |
| 8 | **Review lock identity = `full_name`**, not user id. Two users named alike share a lock; rename breaks ownership. Falls back to a per-process in-memory dict if Redis is down → locks silently stop working across workers. | *(read)* `review.py:200-247`. |
| 9 | **Refresh tokens aren't a real rotation family**: `family_id` is minted but never checked; no reuse detection. Token blacklist falls back to per-process memory (revocations lost on restart / other replicas). Logout only blacklists the cookie token, not a Bearer one. | *(read)* `core/security.py`, `auth.py:304`. |
| 10 | Raw exception text returned to clients (`detail=f"...{str(e)}"`) on upload/batch errors. | *(read)* `documents.py:165-177, 295`. |

## Tier 1 — Claims that aren't true (resume/interview risk)

- **"SMT / formal verification"**: `services/smt_verifier.py` imports no solver (no Z3). It is `Decimal` arithmetic with tolerance checks. That's *good* (deterministic) — call it "deterministic arithmetic verification", or actually add Z3 and prove something.
- **"7-agent consensus"**: the Extractor's default path is regex (`LocalLayoutParser`), not an LLM. README says Groq+Gemini drive it. Be precise about what runs by default, and **show an ablation**: does consensus actually beat a single-pass extractor?
- **Benchmarks are circular**: `benchmark_evaluator.py` uses `predicted = ground_truth` when no prediction exists, on a synthetic generator you wrote. Any F1 from it is not evidence. Needs real, held-out, labelled documents (e.g. public invoice sets such as SROIE / CORD / FATURA) and per-field precision/recall with confidence intervals.
- **"SOC2 Type II / ISO 27001 / HIPAA compliant"** (README): you have none of these. "Designed with … in mind" at most — otherwise remove.
- **"Neon async engine", `postgresql+asyncpg://`** in README: the app uses a *sync* SQLAlchemy engine with psycopg2; the README URL would not work. README also references `requirements/requirements-base.txt`, which doesn't exist; two different "live" URLs; "ChromaDB / Delaunay / sub-millisecond" claims with no measurements.
- Leftover naming: "DocIntel AI", `googi_*` metric names/API-key prefix, `docintel-*` Docker tags, `doc_intel_token`. Pick one product name.

## Tier 2 — Architecture, DB, sync

**Database**
- `Base.metadata.create_all()` at startup *and* Alembic. Pick Alembic only (run `alembic upgrade head` in the entrypoint). Only 6 migrations; verify they reproduce the models (add a CI check: `alembic upgrade head` on empty Postgres, then `alembic check`).
- README shows GIN indexes on `extracted_fields`/`reconciliation_result`/`audit_trail` columns that **do not exist** in the models (fields are a table). Either build them or delete the claim.
- Money stored as `Float` (`total_amount`). For a product whose pitch is `Δ == 0.00`, use `Numeric(18,4)` + currency code.
- Naive datetimes (`.replace(tzinfo=None)`) everywhere; use timezone-aware `DateTime(timezone=True)`.
- `database.py` hand-rolls a DNS query to 8.8.8.8 and rewrites the DB host to an IP. It can break TLS hostname checks and is a surprising thing to find in a connection layer; remove it.
- No row-level tenancy enforcement (tenancy is app-code `filter_documents_for_user`; one missed call = leak, as #1 shows). Consider a mandatory tenant-scoped repository layer and/or Postgres RLS, plus tests per endpoint.
- Soft delete exists, but vector-store entries and stored files aren't clearly purged together (no retention policy).

**Backend**
- Two near-duplicate Dockerfiles/requirements/entrypoints/alembic.ini (root and `backend/`). Heavy, mostly unused deps (`chromadb`, `boto3`+`minio`, `pika`+`aio-pika`+`aioredis`+`redis`, `authlib`, both google SDKs) → slow cold builds, large attack surface.
- `main.py` mounts `StaticFiles("../../frontend")` at `/` — that folder is a Next.js *source* tree, not a static export. It shadows unknown routes with 405s (seen above).
- Health endpoint is sync `def` doing blocking `pika`/Redis connects per probe; custom in-memory `MetricsCollector` is per-process and wrong under >1 worker while `prometheus-client` sits unused.
- Sync route handlers do OCR/LLM/DB work; `asyncio.run()` inside the worker thread; in-process thread "fallback" for the queue → at-least-once/idempotency not guaranteed. Define idempotency keys and a real retry/DLQ policy with tests.
- `render.yaml` provisions no Redis/RabbitMQ/DB and the free plan has 512 MB — OCR + embeddings + chroma won't fit; many of those paths silently degrade to in-memory fallbacks, hiding failures. Fail loudly instead.
- Audit trail: `AuditLog` rows are mutable. If "tamper-evident" is a headline, hash-chain the audit log (each row stores hash of previous) and verify it in an endpoint.

**Frontend**
- Giant files: `api.ts` (1679), `review/page.tsx` (1625), `settings/page.tsx` (1607), `search/page.tsx` (1162). Split into typed per-domain API modules + feature components; use React Query (already a dependency) rather than hand-rolled state. Generate types from FastAPI's OpenAPI (`openapi-typescript`) so the contract can't drift again — this alone would have caught Tier 0 #6.
- 104 ESLint warnings (unused imports) and `any` casts; `tsc` is clean.
- Fancy iOS components (Dynamic Island, Control Center, activity rings, audio feedback) are style over substance for a finance tool and add weight. Keep the best 20%; spend the time on the review workflow instead.
- Accessibility/perf unmeasured: run Lighthouse + axe, add a visible error/empty/loading state for every data view (right now mock data hides these).

**Testing / CI — the biggest credibility gap**
- Backend: **5 tests total**, all on algorithms. Zero tests for auth, RBAC, tenancy, upload, review flow, worker, migrations. Frontend: zero tests. CI installs only 3 packages for pytest, so it can't import the app.
- Docker CI job tags `docintel-*`, `push: false`; no deploy gate, no dependency audit (`pip-audit`, `npm audit`), no secret scanning.

## Tier 3 — Product gaps vs. "best in category" (Rossum, Nanonets, Docsumo, Klippa, Azure Document Intelligence)

The category wins on: field-level accuracy numbers, human-in-the-loop speed, integrations, and trust. You have the shape of all four, but none is demonstrated.

1. **Measured accuracy** (field-level F1, straight-through-processing rate, cost/doc, p95 latency) on a public dataset, with an error-analysis page in the README. *This is the single most resume-worthy artifact.*
2. **One real integration**, not a modal: e.g. export to QuickBooks/Zoho/Tally sandbox, or a signed webhook with retries — the "ERP dispatch" JSON in the README is currently an illustration.
3. **Working team model**: org creation, invites, role management, per-org settings (this also fixes Tier 0 #1 and #4).
4. **Review UX**: keyboard-first approve/correct, side-by-side bbox highlight (you have the canvas), reject-with-reason, SLA/assignment queue — wire up the missing `reject`/field-edit endpoints.
5. **Real 2FA/SSO** or remove the UI. Google/Microsoft SSO callbacks return 501.
6. **Pricing page without billing** → either implement Stripe test mode or label it as a concept.
7. **Observability people can see**: Grafana/OTel dashboard screenshot, structured logs with trace IDs (you have the plumbing).

---

## Recommended order (and what to say it earns you)

1. **Week 1 — Make it true & safe.** Fix Tier 0 #1–#6; delete the mock engine (or hide it behind an explicit, visibly-labelled `NEXT_PUBLIC_DEMO=1` build); generate API types from OpenAPI; make JWT secret mandatory in production.
2. **Week 2 — Prove it.** Test suite (auth/RBAC/tenancy matrix, upload→process→review happy path, migration check) in CI with Postgres + Redis service containers; coverage gate.
3. **Week 3 — Measure it.** Labelled public dataset, baseline (single LLM pass / regex only) vs. consensus, per-field metrics, confusion/failure analysis, cost + latency table. Rename "SMT" or add Z3.
4. **Week 4 — Ship it.** One-command `docker compose up` with Postgres/Redis/worker that actually works; 90-second demo video; README rewritten with only claims you can back with a number or a test; remove compliance claims.

Resume line you can then defend: *"Built an invoice/contract extraction platform with multi-pass verification and deterministic arithmetic checks; achieved X% field-level F1 (vs. Y% single-pass baseline) on Z-document held-out set; reduced manual review to N% via confidence routing; multi-tenant RBAC with test-enforced isolation."* — fill X/Y/Z only with measured values.

## Questions to answer for yourself (they'll be asked in interviews)
- Who is the user (AP clerk at a 50-person firm? a CA firm?) and what do they use today? Why switch?
- What is your accuracy on invoices you've never seen, and how do you know?
- What happens to a document if the worker crashes mid-pipeline? Prove it with a test.
- Why does a multi-agent consensus beat one good prompt/model — what did the ablation show, and at what cost per document?


---

## Round 2 — product correctness (2026-12-02)

End-to-end testing found the core pipeline was wrong, not just insecure. Fixed and covered by tests:

* **A garbage extraction was auto-approved at 99%** (invoice number "PAYMENT", vendor "$2,500.00", total $0.00). Causes: scrambled PDF text order, a regex parser that guessed, a critic that accepted any value present in the text, and an auditor that treated N/A as 0 = 0. Now: geometry-based text recovery (`layout_text.py`), a layout-aware parser (`invoice_parser.py`), plausibility checks in the critic, strict auditor (zero/missing totals, line-item sum vs subtotal), required-field gate, SMT prover that refuses unreadable data.
* **Fabricated results removed:** the benchmark page and API shipped invented competitor numbers (Textract/Document AI) and a hard-coded timestamp; the UI showed fixed "99.8% accuracy / Cluster: Optimal". Replaced by a real, labelled-synthetic benchmark and live KPIs.
* **Memory Agent never worked** (called a function as an object; its data source held no amounts). Rebuilt on the database, tenant-scoped; vendor/total columns are now populated so spend-by-vendor analytics have data.
* **Neon connection strings were mangled** by the URL cleaner (`...quorum&sslmode=require`), which would have broken production boot. Fixed.
* **Migrations did not match the models** (many missing columns); replaced with a verified baseline, applied to real Postgres on Neon.
* Uploaded files now survive restarts (DB-backed); alerts crashed on non-existent columns; dashboard crashed rendering an object; OCR failures are reported instead of faked; DOCX is actually parsed; RabbitMQ is no longer probed (and timed out) when not configured; tracing no longer spams errors; brand leftovers (`googi`, `DocIntel`) renamed.

**Still open:** LLM-assisted extraction path is untested against a live key; Tesseract path untested in CI; semantic index not durable;
landing-page marketing copy still makes claims (e.g. "< 400ms", "Zero hallucination") that the product does not substantiate; no real-document accuracy study yet.
