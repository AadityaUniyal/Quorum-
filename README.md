# Quorum

**Invoice and document verification that refuses to guess.** Quorum reads a PDF or image, extracts the fields that matter,
cross-checks them with independent agents and exact decimal arithmetic, and only auto-approves what it can verify.
Everything else goes to a human reviewer with the evidence next to it.

> Status: working end-to-end (upload → extraction → verification → human review → export). Invoices are the first-class
> document type; contracts, RFQs and purchase orders use simpler, best-effort extraction.

## What it does

| Step | What happens |
|---|---|
| **Ingest** | PDF, PNG/JPG/TIFF, DOCX, TXT. Files are validated by magic bytes, de-duplicated by content hash, and stored durably in the database. |
| **Read** | PDF text is rebuilt in *visual* reading order from word geometry (pdfium); text positioned off the page is ignored. Scans and photos go through Tesseract (the OCR path needs Tesseract installed and is not exercised by the automated tests). Unreadable files fail with a reason instead of producing placeholder text. |
| **Extract** | A layout-aware parser handles label-above-value headers, inline `Label: value`, right-aligned totals blocks, line-item tables, US/EU/Indian number formats, and GST splits (CGST+SGST). |
| **Verify** | Seven agents (extractor, critic, auditor, compliance, reconciler, memory, summary). The critic rejects *plausible-looking wrong* values (e.g. an invoice number of "PAYMENT"); the auditor checks `subtotal + tax + shipping − discount = total` and `Σ line items = subtotal` in `Decimal`; the memory agent compares against the same vendor's earlier invoices (tenant-scoped). |
| **Decide** | Required fields must be present and valid, arithmetic must hold, and confidence must clear the threshold, otherwise the document is routed to **Review**. |
| **Review** | Lock-protected review queue, per-field corrections with provenance, approve / reject with reason, multi-stage approval, audit log, comments, webhooks. |
| **Prove** | Each verification is sealed with a SHA-256 Merkle root over the field set so later tampering is detectable. |

## Measured behaviour

### Real documents: ICDAR-2019 SROIE (626 scanned receipts)

Fixed split decided up front: 300 dev receipts for error analysis, **326 held-out test receipts run once** after the code was
frozen. Full method, error analysis and limitations: **[docs/EVALUATION.md](docs/EVALUATION.md)**.

| held-out test (n = 326) | company | date | total | all 3 correct | auto-approved | correct when auto-approved |
|---|---|---|---|---|---|---|
| before | 58.0% | 32.5% | 52.1% | 14.1% | 0% | n/a |
| **now** | **60.4%** | **92.3%** | **74.2%** | **42.6%** | 3.4% | **90.9%** |

![Approval policies on the held-out test set](docs/risk_coverage.png)

**Learned, calibrated field confidence.** A logistic regression per field, trained on dev with thresholds chosen on
out-of-fold predictions, auto-accepts **89% of dates at 98.6% precision** and **47% of totals at 100% precision** on the
held-out test set, removing **45% of human field checks**. Company names never reach the 98% bar (OCR noise), so they
always go to a human. A document-level learned gate did *not* beat the rule gate on dev and was not shipped.

![Risk-coverage and calibration](docs/confidence_curve.png)

### Synthetic regression benchmark

`POST /api/v1/benchmarks/run` (or **Benchmarks** in the app) renders invoice PDFs in three layouts (modern, Indian GST,
European) with known answers, corrupts the total on half of them, and runs the real pipeline: 100% field accuracy, 100% of
tampered totals caught, 0 false approvals on 30 documents. These layouts are ones the parser was built for, so this is a
regression test, not an accuracy claim.

A broken sample (`test_documents/APEX_ACQUISITIONS_INV_2026_8892.pdf`, whose totals sit off-page and are invisible to a human)
is correctly sent to review instead of being approved from hidden text.

## Architecture

```
Next.js 16 (Vercel) ──/api/* rewrite──►  FastAPI (Render, Docker)  ──►  PostgreSQL (Neon)
 React 19, TanStack Query                  SQLAlchemy 2 + Alembic        documents, fields, audit, blobs
                                           in-process worker threads     (optional) Redis, RabbitMQ
                                           pdfium · Tesseract · ChromaDB
```

* **Auth:** JWT in httpOnly cookies (plus Bearer), refresh rotation, bcrypt, zxcvbn password policy, TOTP 2FA, API keys, RBAC (ADMIN / REVIEWER / OPERATOR / VIEWER).
* **Tenancy:** deny-by-default. Users see only their own documents (or their organization's); search, RAG, analytics, alerts, FinOps, and the memory agent are all scoped. Covered by tests.
* **Schema:** owned by Alembic (`alembic upgrade head` runs on boot in production). CI fails on drift.
* **Without Redis/RabbitMQ** the app processes documents in-process; with them configured it uses the queue + outbox relay.
* **LLM use is optional.** Without a key, extraction and critique are deterministic. With Gemini/Groq configured the critic, summary and RAG can use them (not exercised in the automated tests).

## Run it locally

```bash
git clone https://github.com/AadityaUniyal/Quorum-.git && cd Quorum-

# Backend (SQLite by default; no other services needed)
cd backend
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload                       # http://localhost:8000/docs

# Frontend (new terminal)
cd frontend && npm ci
BACKEND_URL=http://127.0.0.1:8000 npm run dev       # http://localhost:3000
```

Optional: install [Tesseract](https://github.com/tesseract-ocr/tesseract) for scanned PDFs and images. The first account you register becomes ADMIN.

## Tests

```bash
cd backend && python -m pytest tests -q     # 36 tests: security & tenancy, extraction quality, product flow, algorithms
cd frontend && npm run typecheck && npm run lint
```

## Deploy

Vercel (frontend) + Render (backend) + Neon (database): see **[DEPLOY.md](DEPLOY.md)**.

## Known limits

* Extraction is tuned for invoices in the layouts above; unusual real-world layouts will route to review (by design) rather than be guessed.
* Free-tier hosting sleeps when idle and has no Redis/RabbitMQ; use a single backend instance.
* The vector index (ChromaDB) lives on local disk; uploaded files are durable (stored in Postgres), the semantic-search index is not.
* Tokens are still kept in `localStorage` alongside cookies; refresh-token reuse detection and 2FA-secret encryption are open items. See [AUDIT.md](AUDIT.md).
* No third-party compliance certification (SOC 2, ISO 27001, HIPAA) is claimed.

## License

MIT. See [LICENSE](LICENSE).
