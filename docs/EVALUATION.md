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
| after | **60.1%** | **92.3%** | **74.2%** | **42.6%** | 3.4% | **90.9%** (10/11) |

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
2. **Confidence scores are not discriminative.** Sweeping the threshold from 0.50 to 0.98 changes almost
   nothing: approval is decided by pass/fail field checks, not by a calibrated probability. The obvious
   next step is a learned confidence model (e.g. logistic regression on agent signals, fitted on dev,
   evaluated on test).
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

## Limitations

* Receipts, not B2B invoices; Malaysian layouts only. Results do not transfer automatically to other
  document types or countries.
* Text comes from the dataset's OCR, so real-world numbers will also include OCR errors.
* No LLM baseline yet (requires an API key); a single-call LLM extractor is the natural comparison.
* Published SROIE scores use different pipelines and metrics; these numbers are for comparing versions of
  this system, not a leaderboard claim.
