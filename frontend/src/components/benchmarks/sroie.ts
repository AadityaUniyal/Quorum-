/**
 * Held-out results from docs/EVALUATION.md (ICDAR-2019 SROIE). Every number here is copied from that file;
 * the line references point at its source. Do not add numbers that are not in the write-up.
 */

export const EVAL_URL = 'https://github.com/AadityaUniyal/Quorum-/blob/main/docs/EVALUATION.md';
export const DATASET_URL = 'https://github.com/zzzDavid/ICDAR-2019-SROIE';

/** EVALUATION.md lines 10-15 */
export const SETUP = [
  {
    term: 'Dataset',
    detail: 'ICDAR-2019 SROIE: 626 labelled scanned receipts from Malaysia, from the corrected zzzDavid mirror. Not redistributed.',
  },
  {
    term: 'Input',
    detail:
      'The dataset’s own OCR word boxes, rebuilt into layout text by the same code the production PDF path uses. This isolates extraction from OCR quality.',
  },
  { term: 'Fields', detail: 'company → vendor name, date → invoice date, total → total amount' },
  {
    term: 'Split',
    detail:
      'Fixed by file id before any result was seen: first 300 = dev (error analysis and fixes allowed), remaining 326 = test (run once, after the code was frozen).',
  },
  {
    term: 'Matching',
    detail:
      'Total: numeric equality. Date: same calendar day. Company: exact after removing case, spaces and punctuation, so an OCR typo counts as wrong.',
  },
] as const;

export const SPLIT = { total: 626, dev: 300, test: 326 } as const;

/** EVALUATION.md lines 22-25 (held-out test, n = 326) */
export const VERSIONS = [
  { version: 'Before', note: 'commit 82273f9', company: 58.0, date: 32.5, total: 52.1, all3: 14.1, approved: '0%', precision: 'n/a' },
  { version: 'After', note: 'current', company: 60.4, date: 92.3, total: 74.2, all3: 42.6, approved: '3.4%', precision: '90.9% (10/11)' },
] as const;

/** EVALUATION.md line 27 */
export const DEV_AFTER = 'Dev split, same version: 66.3 / 88.3 / 74.0 / 46.0% (company / date / total / all three), 8.7% auto-approved at 92.3% precision.';

/** EVALUATION.md lines 72-77 (held-out test, n = 326) */
export const FIELD_GATE = [
  { field: 'Date', accepted: 89.3, count: '291', precision: '98.6%', ece: '0.004', note: '' },
  { field: 'Total', accepted: 46.6, count: '152', precision: '100% (152/152)', ece: '0.118', note: 'under-confident at low probability, the safe side' },
  { field: 'Company', accepted: 0, count: '0', precision: 'n/a', ece: '0.047', note: 'never reaches 98% precision on dev, so always sent to a person' },
] as const;

/** EVALUATION.md line 77 */
export const CHECKS_REMOVED = 45.3;
export const CHECKS_PRECISION = '≥ 98.6%';

/** EVALUATION.md lines 67-70 */
export const PROTOCOL =
  'A small logistic regression per field, fitted on dev with 5-fold cross-validation. Each field’s threshold is the lowest one reaching ≥ 98% precision with ≥ 30 accepted fields on dev out-of-fold predictions; a field that never reaches it is never auto-accepted. Test was then run once.';

/** EVALUATION.md lines 39-47 and 81-84 */
export const FINDINGS = [
  'The document-level gate is conservative: it approves 3.4% of test receipts and is right on 90.9% of those. Approving everything would be right 42.6% of the time.',
  'Relaxing that gate looked free on dev (coverage 8.7% → 11.7%) but dropped to 78.3% precision on test, which is why policies are chosen on dev and only reported on test.',
  'A learned document-level gate could not reach 95% precision on dev, so none was shipped; the rule gate stays.',
] as const;

/** EVALUATION.md lines 98-104, plus the company accuracy from line 25 */
export const LIMITATIONS = [
  'Receipts, not B2B invoices, and Malaysian layouts only. Results do not transfer automatically to other document types or countries.',
  'Text comes from the dataset’s OCR, so real-world numbers will also include OCR errors.',
  'Company names are right 60.4% of the time, which is why they always go to a person.',
  'No LLM baseline yet; a single-call LLM extractor is the natural comparison.',
  'The confidence model is trained on 300 Malaysian receipts; its thresholds need re-validating before they are trusted on other documents.',
  'Published SROIE scores use different pipelines and metrics. These numbers compare versions of this system, not a leaderboard position.',
] as const;

/** EVALUATION.md lines 17-18 and 70; the evaluation package lives in backend/evaluation */
export const REPRODUCE = [
  'cd backend',
  'python -m evaluation.sroie_eval --data <sroie>/data --split test',
  'python -m evaluation.risk_coverage --dev dev.json --test test.json',
  'python -m evaluation.train_confidence',
].join('\n');
