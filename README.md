# Quorum

[![CI](https://github.com/AadityaUniyal/Quorum-/actions/workflows/ci.yml/badge.svg)](https://github.com/AadityaUniyal/Quorum-/actions/workflows/ci.yml)
[![Live](https://github.com/AadityaUniyal/Quorum-/actions/workflows/live.yml/badge.svg)](https://github.com/AadityaUniyal/Quorum-/actions/workflows/live.yml)

**Invoice and document verification that refuses to guess.** Quorum reads a PDF or image, extracts the fields that matter,
points every value back to where it is printed, re-does the arithmetic in exact decimals, and only auto-approves what it
can verify. Everything else goes to a human reviewer with the evidence next to it.

**Live:** [quorum-os.vercel.app](https://quorum-os.vercel.app) · click **Try it now, no sign-up**. You get a private
workspace on the real pipeline, three sample invoices are uploaded and checked, and you land on the one whose total was
tampered with. Nothing is canned: it is the same API a signed-up user hits. (Free hosting sleeps when idle, so the very
first click of the day can take up to a minute; the page says so while it waits.)

![Review: a tampered invoice. The total is boxed on the page, the arithmetic is shown not to hold, and the subtotal and tax are confirmed independently, so only the total is blamed.](docs/screenshots/review-tampered.png)

> Status: working end-to-end (upload → extraction → verification → human review → export). Invoices are the first-class
> document type; contracts, RFQs and purchase orders use simpler, best-effort extraction.

## What it does

| Step | What happens |
|---|---|
| **Ingest** | PDF, PNG/JPG/TIFF, DOCX, TXT. Files are validated by magic bytes, de-duplicated by content hash, and stored durably in the database. |
| **Read** | PDF text is rebuilt in *visual* reading order from word geometry (pdfium); text positioned off the page is ignored. Scans and photos go through Tesseract (the OCR path needs Tesseract installed and is not exercised by the automated tests). Unreadable files fail with a reason instead of producing placeholder text. |
| **Locate** | Every extracted value is found again on the page (amounts by numeric value, dates by calendar value in any printed form, text by exact token run) and stored as a box in page coordinates with the printed line as evidence. A value that cannot be found gets no box: nothing is drawn at a guessed position. |
| **Extract** | A layout-aware parser handles label-above-value headers, inline `Label: value`, right-aligned totals blocks, line-item tables, US/EU/Indian number formats, and GST splits (CGST+SGST). |
| **Verify** | Seven agents (extractor, critic, auditor, compliance, reconciler, memory, summary). The critic rejects *plausible-looking wrong* values (e.g. an invoice number of "PAYMENT"); the auditor checks `subtotal + tax + shipping − discount = total` and `Σ line items = subtotal` in `Decimal`, and when they disagree it blames only the figure that no independent check confirms; the memory agent compares against the same vendor's earlier invoices (tenant-scoped). |
| **Decide** | Required fields must be present and valid, arithmetic must hold, and confidence must clear the threshold, otherwise the document is routed to **Review**. |
| **Review** | The original page with every field boxed, the arithmetic verdict in one sentence, per-field calibrated confidence. Keyboard-driven (j/k, Enter to confirm, e to edit); a document cannot be approved until every uncertain field is confirmed or corrected. Lock-protected queue, per-field corrections with provenance, approve / reject with reason, multi-stage approval, audit log, comments, webhooks. |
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

A broken sample ([`offpage_totals_invoice.pdf`](backend/tests/fixtures/offpage_totals_invoice.pdf), whose totals sit off-page and are invisible to a human)
is correctly sent to review instead of being approved from hidden text.

## Design decisions

* **Accept less, but be right about it.** Auto-acceptance thresholds are chosen on out-of-fold predictions for a target
  precision (≥ 98%), not for coverage. The cost of a wrong auto-approved total is much higher than one more human check.
* **No guessed geometry.** A box on the page is a claim that the value is printed there. Grounding returns nothing rather
  than an approximate position, and the review screen falls back to the extracted text when the original is unavailable.
* **Blame, don't just flag.** "Subtotal + tax ≠ total" says one of three numbers is wrong. Line items that add up to the
  subtotal, and a tax that is an exact rate of it, clear those two, so the reviewer is pointed at the one figure to check.
* **Measured once, on held-out data.** The SROIE test split was run once after the code was frozen; every number in this
  README and in the app comes from [docs/EVALUATION.md](docs/EVALUATION.md). Where it falls short is listed there too.
* **Deterministic first, LLM optional.** Extraction, arithmetic and grounding work without any model API; LLMs, when
  configured, only add critique, summaries and RAG.
* **The verdict is the commit.** A document's status and the audit entry that explains it are written in one
  transaction. Search indexing happens afterwards and is best effort, so an indexing outage cannot turn a verified
  invoice into a failed one.
* **A demo that is the product.** "Try it now" creates a real, temporary guest account (an OPERATOR, isolated like any
  other user) instead of switching the UI to fake data. Guests cannot create API keys, 2FA or crawls, are deleted with
  everything they made after a day, and can keep their work by creating an account. Expired guests are purged when the
  next one is created, so no scheduler is needed.
* **Accessibility is a test, not a promise.** Secondary text uses a gray chosen by measured contrast (≥ 4.7:1 on every
  surface), inactive states are dimmed with color rather than opacity, and the page overlay boxes are pointer shortcuts
  for the full-size field list, which is what keyboard and screen-reader users get. CI fails on any axe violation.
* **No "first sign-up wins".** In production only the emails in `ADMIN_EMAILS` become admin, so a public URL cannot be
  taken over by whoever registers first.
* **"Proven without a person" means exactly that.** The headline rate counts processed documents with no review action
  and no edited field. A reviewer approving a document unchanged is recorded, so it does not count as automatic.

## Architecture

```
Next.js 16 (Vercel) ──/api/* rewrite──►  FastAPI (Render, Docker)  ──►  PostgreSQL (Neon)
 React 19, TanStack Query                  SQLAlchemy 2 + Alembic        documents, fields, audit, blobs
                                           in-process worker threads     (optional) Redis, RabbitMQ
                                           pdfium · Tesseract · ChromaDB
```

* **Auth:** JWT in httpOnly cookies (plus Bearer), refresh rotation, bcrypt, zxcvbn password policy, TOTP 2FA, API keys, RBAC (ADMIN / REVIEWER / OPERATOR / VIEWER).
* **Tenancy:** deny-by-default. Users see only their own documents (or their organization's); search, RAG, analytics, the activity feed, alerts, FinOps, and the memory agent are all scoped. Covered by tests.
* **Schema:** owned by Alembic (`alembic upgrade head` runs on boot in production). CI fails on drift.
* **Without Redis/RabbitMQ** the app processes documents in-process; with them configured it uses the queue. Each upload is handed off once by the request; the outbox relay only re-sends events still pending after 30 s (a request that died mid-way).
* **PDFium is not thread-safe,** so every call into it (text layer, rasterising, page images) goes through one process-wide lock; concurrent uploads used to be able to crash the process.
* **LLM use is optional.** Without a key, extraction and critique are deterministic. With Gemini/Groq configured the critic, summary and RAG (Ask) use them, falling back from Gemini to Groq to Ollama; a provider that is rate-limited is skipped for its cool-down, and a retired model name is replaced by the newest one the provider serves. Ask citations are kept only for the selected documents and each quote is checked against the document text. The tests mock the providers; real API calls are not part of CI.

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

Sample documents with checkable arithmetic (one tampered) are in [docs/samples](docs/samples), generated by
`python scripts/make_sample_invoices.py`. `python scripts/take_screenshots.py` regenerates the screenshots in this README
from a running local instance.

Optional: install [Tesseract](https://github.com/tesseract-ocr/tesseract) for scanned PDFs and images. Locally the first account you register becomes ADMIN; in production set `ADMIN_EMAILS`.

## Tests

```bash
cd backend && python -m pytest tests -q     # security & tenancy, extraction, grounding, arithmetic, product flow, guests
cd frontend && npm run typecheck && npm run lint
python scripts/smoke_live.py https://quorum-os.vercel.app --guest   # the one-click demo, end to end, on the live site
python scripts/e2e_browser.py --base http://localhost:3100           # real browser: one click, every screen, axe audit
```

CI runs the backend suite twice, on SQLite and on Postgres 16 (with every migration applied and checked against the
models), lints and builds the frontend, and builds both containers. It also builds the frontend exactly as it ships,
starts both servers, and drives a real Chromium through the one-click demo; every screen (landing, review, overview,
documents, search, analytics, accuracy, web sources, settings) must have **zero WCAG 2.2 AA violations in axe-core**
and fit a 375 px phone screen without sideways scrolling. A scheduled workflow keeps the free backend awake
and runs the live smoke test once a day.

## Deploy

Vercel (frontend) + Render (backend) + Neon (database): see **[DEPLOY.md](DEPLOY.md)**.

## Known limits

* Extraction is tuned for invoices in the layouts above; unusual real-world layouts will route to review (by design) rather than be guessed.
* Free-tier hosting sleeps when idle and has no Redis/RabbitMQ; use a single backend instance. The UI retries through a
  cold start (up to 75 s, with a notice) and the keep-warm workflow makes one rare.
* The vector index (ChromaDB) lives on local disk; uploaded files are durable (stored in Postgres), the semantic-search index is not.
* Tokens are still kept in `localStorage` alongside cookies; refresh-token reuse detection and 2FA-secret encryption are open items. See [SECURITY.md](SECURITY.md).
* No third-party compliance certification (SOC 2, ISO 27001, HIPAA) is claimed.

## License

MIT. See [LICENSE](LICENSE).
