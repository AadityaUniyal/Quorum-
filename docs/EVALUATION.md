# Evaluation on real receipts (ICDAR-2019 SROIE)

**Question:** how well does Quorum extract the fields that matter, from real documents it was never built
for, and how safe is its auto-approval?

## Setup

| | |
|---|---|
| Dataset | ICDAR-2019 SROIE, 626 labelled scanned receipts (Malaysia), via the corrected [zzzDavid/ICDAR-2019-SROIE](https://github.com/zzzDavid/ICDAR-2019-SROIE) mirror. Not redistributed here. |
| Input | The dataset's own OCR word boxes, rebuilt into layout text with the same code the production PDF path uses. This isolates **extraction** from OCR quality. |
| Fields | company → `vendor_name`, date → `invoice_date`, total → `total_amount` |
| Split | Fixed by file id, decided before any result was seen: first **300 = dev** (error analysis and fixes allowed), remaining **326 = test** (run once, after code was frozen). |
| Matching | total: numeric equality. date: same calendar day. company: exact after removing case, spaces and punctuation (strict: an OCR typo such as `SDN BND` counts as wrong). |
| Auto-approval | Production rule: every field VALID and consensus score ≥ 0.85. Reported as **coverage** (share auto-approved) and **precision** (share of auto-approved documents with all three fields correct). |

Reproduce: `python -m evaluation.sroie_eval --data <sroie>/data --split test` and
`python -m evaluation.risk_coverage --dev dev.json --test test.json`.

## Results (held-out test, n = 326)

| version | company | date | total | all 3 correct | auto-approved | precision of auto-approvals |
|---|---|---|---|---|---|---|
| before (commit `82273f9`) | 58.0% | 32.5% | 52.1% | 14.1% | 0% | n/a |
| after | **60.4%** | **92.3%** | **74.2%** | **42.6%** | 3.4% | **90.9%** (10/11) |

Dev split for comparison (after): 66.3 / 88.3 / 74.0 / 46.0%, 8.7% auto-approved at 92.3% precision.
Dev and test agree, so the gains are not an artefact of tuning on what was measured.

What changed (all general rules, nothing SROIE-specific): day/month order inferred from the document's
own dates or currency locale; two-digit years; unlabelled dates; ranked total lines (rounded/grand/net/due
over plain "total", never qty/tax/excl/discount lines); broader legal-entity markers (SDN BHD, SARL, …);
address and label lines excluded as vendor names; vendors without a business marker sent to review.

![Approval policies on the held-out test set](risk_coverage.png)

## What the numbers say

1. **The gate does its job, and it is conservative.** Approving everything would be right 42.6% of the
   time. The production gate approves 3.4% of documents and is right on 90.9% of those. Everything else
   goes to a human. For a verification product, wrong auto-approvals are the costly error.
2. **The rule-based confidence score was not discriminative** (addressed below). Sweeping the threshold from 0.50 to 0.98 changes almost
   nothing: approval is decided by pass/fail field checks, not by a calibrated probability. See
   "Learned, calibrated field confidence" below.
3. **Relaxing the gate looked free on dev and was not on test.** Requiring only the three receipt fields
   raised dev coverage (8.7% → 11.7%) at similar precision, but on test it dropped to 78.3% precision.
   That is why thresholds and policies are chosen on dev and only reported on test.

## Error analysis (dev)

* **Company (≈34% wrong):** about a quarter of these are OCR errors in the dataset's own input
  (`SDN BND`, `D.T.Y.`, `TEO` for `TED`) that no extractor can fix from text alone; the rest are
  multi-line names cut short or the wrong header line chosen.
* **Total (≈26% wrong):** missing totals on unusual labels, or an amount from a tax column on the same
  line.
* **Label noise:** at least one "wrong" auto-approval had an empty gold total in the dataset.

## Learned, calibrated field confidence

The rule-based score could not rank documents (finding 2), so each key field now gets a probability from a
small logistic regression over evidence the parser already has: whether a date came from a label or a fallback,
how strong the total's label was and how many total lines agree, whether cash − change or subtotal + tax
reproduce the total, whether the vendor line carries a legal-entity marker, and so on
(`app/services/confidence.py`). Inference is a dot product with coefficients in `confidence_model.json`, so
production carries no ML dependency.

**Protocol (fixed before looking at test):** fit on dev with 5-fold CV choosing regularisation by log-loss;
choose each field's acceptance threshold on dev *out-of-fold* predictions as the lowest threshold reaching
≥ 98% precision with ≥ 30 accepted fields; a field that never reaches it is never auto-accepted. Then report
test once (`python -m evaluation.train_confidence`).

| held-out test (n = 326) | auto-accepted | precision of auto-accepted | calibration (ECE) |
|---|---|---|---|
| date | 89.3% (291) | 98.6% | 0.004 |
| total | 46.6% (152) | 100% (152/152) | 0.118 (under-confident at low p, the safe side) |
| company | 0%: never reaches 98% on dev, always sent to a human | n/a | 0.047 |
| **all key fields** | **45.3% of human field checks removed** | **≥ 98.6%** | |

![Risk-coverage and calibration on the held-out test set](confidence_curve.png)

**What did not work, and why it is reported:** a *document-level* learned gate (approve when
P(all three correct) is high) could not reach 95% precision on dev, so none was shipped; the rule gate stays.
Ranking by the learned probability does reach ~90% precision at ~26% coverage on test (left chart), but dev
could not support picking that threshold with confidence, so it is shown as potential, not as a result.

**Arithmetic prover fix found along the way:** on dev, 222/300 receipts were blocked as "arithmetic
contradictions". Almost all were false: missing subtotals treated as 0, barcodes read as line-item prices,
5-sen cash rounding, and tax-inclusive totals (GST counted twice). The prover now returns
INSUFFICIENT_DATA for missing data, ignores implausible line items, tolerates ≤ 0.05 rounding and accepts
tax-inclusive pricing. Tampered totals are still caught (synthetic benchmark: 100% detection, 0 false approvals).

**Disclosure.** The test split was evaluated for two frozen versions: v1 (extraction fixes) and v2 (prover fixes,
an address-filter fix found by the synthetic regression tests, and the confidence model). Every change was
motivated by dev analysis or regression tests, never by test errors.

## Limitations

* Receipts, not B2B invoices; Malaysian layouts only. Results do not transfer automatically to other
  document types or countries.
* Text comes from the dataset's OCR, so real-world numbers will also include OCR errors.
* No LLM baseline yet (requires an API key); a single-call LLM extractor is the natural comparison.
* The confidence model is trained on 300 Malaysian receipts; its thresholds should be re-validated before trusting them on other document types.
* Published SROIE scores use different pipelines and metrics; these numbers are for comparing versions of
  this system, not a leaderboard claim.
