/**
 * Real output of the production confidence model (backend/app/services/confidence.py, model sroie-dev-v1)
 * for the sample invoice drawn on the landing page. Regenerate if the model or the sample changes.
 *
 * The total is arithmetically proven but still goes to a person: the model was trained on retail receipts,
 * where totals look different, so on a B2B invoice it is (correctly) unsure. Vendor names are never
 * auto-accepted because they never reached the precision target on held-out data.
 */
export const SAMPLE_CONFIDENCE: { key: 'date' | 'total' | 'vendor'; p: number; accepted: boolean }[] = [
  { key: 'date', p: 0.9998, accepted: true },
  { key: 'total', p: 0.2777, accepted: false },
  { key: 'vendor', p: 0.8895, accepted: false },
];
