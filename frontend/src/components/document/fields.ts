import type { DocumentResponse, ExtractedField } from '@/lib/api';

const LABELS: Record<string, string> = {
  vendor_name: 'Vendor',
  invoice_number: 'Invoice no.',
  po_number: 'PO no.',
  invoice_date: 'Date',
  due_date: 'Due date',
  bill_to: 'Bill to',
  currency: 'Currency',
  subtotal: 'Subtotal',
  tax: 'Tax',
  shipping: 'Shipping',
  discount: 'Discount',
  total_amount: 'Total',
  line_items: 'Line items',
  payment_terms: 'Payment terms',
};

/** Display order: who, which, when, then the money top to bottom as it is printed. */
const ORDER = [
  'vendor_name', 'invoice_number', 'po_number', 'invoice_date', 'due_date', 'bill_to', 'currency',
  'subtotal', 'discount', 'shipping', 'tax', 'total_amount', 'payment_terms', 'line_items',
];

export const AMOUNT_KEYS = new Set(['subtotal', 'tax', 'shipping', 'discount', 'total_amount']);

export function fieldLabel(key: string): string {
  return LABELS[key] ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function sortFields(fields: ExtractedField[]): ExtractedField[] {
  const rank = (k: string) => {
    const i = ORDER.indexOf(k);
    return i === -1 ? ORDER.length - 1 : i;
  };
  return [...fields].sort((a, b) => rank(a.field_key) - rank(b.field_key));
}

export function fieldValue(f: ExtractedField): string {
  return (f.consensus_value ?? f.extracted_value ?? '').toString();
}

export function isMissing(v: string) {
  return !v || v === 'N/A' || v === 'None' || v === 'null';
}

export function formatAmount(v: string, currency?: string | null): string {
  const n = Number(String(v).replace(/,/g, ''));
  if (!Number.isFinite(n)) return v;
  const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : undefined;
  try {
    return new Intl.NumberFormat('en-US', code ? { style: 'currency', currency: code } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

export function formatDate(v: string): string {
  const d = /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(`${v.slice(0, 10)}T00:00:00`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : v;
}

export function displayValue(f: ExtractedField, currency?: string | null): string {
  const v = fieldValue(f);
  if (isMissing(v)) return 'Not found';
  if (AMOUNT_KEYS.has(f.field_key)) return formatAmount(v, currency);
  if (/date/.test(f.field_key)) return formatDate(v);
  return v;
}

export type FieldState = 'accepted' | 'check' | 'flagged' | 'corrected' | 'missing';

/**
 * accepted  – Quorum stands behind it (calibrated model accepted it, or no model and no objection)
 * check     – nothing wrong found, but not confident enough to skip a person
 * flagged   – a check failed (arithmetic, format, source)
 * corrected – changed by a reviewer
 */
export function fieldState(f: ExtractedField): FieldState {
  if (f.validation_status === 'MANUAL_CORRECTION' || f.is_modified) return 'corrected';
  if (isMissing(fieldValue(f))) return 'missing';
  if (f.validation_status === 'FLAGGED') return 'flagged';
  if (/needs confirmation/i.test(f.validation_notes ?? '')) return 'check';
  return 'accepted';
}

export const STATE_META: Record<FieldState, { label: string; tone: string; dot: string }> = {
  accepted: { label: 'Accepted', tone: 'text-[#30d158]', dot: 'bg-[#30d158]' },
  check: { label: 'Check', tone: 'text-[#ffb340]', dot: 'bg-[#ff9f0a]' },
  flagged: { label: 'Failed a check', tone: 'text-[#ff6961]', dot: 'bg-[#ff453a]' },
  corrected: { label: 'Corrected', tone: 'text-[#64d2ff]', dot: 'bg-[#64d2ff]' },
  missing: { label: 'Not found', tone: 'text-zinc-500', dot: 'bg-zinc-600' },
};

/** The one sentence that explains the state, pulled out of the pipeline's notes. */
export function fieldReason(f: ExtractedField): string | null {
  const parts = (f.validation_notes ?? '')
    .split(' | ')
    .map((p) => p.trim())
    .filter(Boolean);
  const state = fieldState(f);
  if (state === 'flagged') {
    const err = parts.find((p) => /ERROR|mismatch|discrepancy|invalid/i.test(p));
    if (err) return err.replace(/^Auditor:\s*/, '').replace(/^ERROR:\s*/, '');
  }
  const cal = parts.find((p) => /^Calibrated P\(correct\)/.test(p));
  if (cal) return cal.replace(/^Calibrated P\(correct\) = (\d+%),?\s*/, 'Model confidence $1, ');
  return null;
}

export interface LineItem {
  description: string;
  quantity?: number;
  unit_price?: number;
  total?: number;
}

/** line_items arrives as a Python-style list literal; parse it defensively. */
export function parseLineItems(v: string): LineItem[] | null {
  if (!v || !v.trim().startsWith('[')) return null;
  for (const candidate of [v, v.replace(/'/g, '"').replace(/\bNone\b/g, 'null').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')]) {
    try {
      const out = JSON.parse(candidate);
      if (Array.isArray(out)) return out as LineItem[];
    } catch {
      /* try the next form */
    }
  }
  return null;
}

export const DOC_STATUS: Record<DocumentResponse['status'], { label: string; tone: string; dot: string }> = {
  PROCESSED: { label: 'Verified', tone: 'text-[#30d158]', dot: 'bg-[#30d158]' },
  AWAITING_REVIEW: { label: 'Needs review', tone: 'text-[#ffb340]', dot: 'bg-[#ff9f0a]' },
  PROCESSING: { label: 'Processing', tone: 'text-zinc-400', dot: 'bg-zinc-400 animate-pulse' },
  INGESTED: { label: 'Queued', tone: 'text-zinc-400', dot: 'bg-zinc-500 animate-pulse' },
  FAILED: { label: 'Failed', tone: 'text-[#ff6961]', dot: 'bg-[#ff453a]' },
};

export function docStatus(s: string) {
  return DOC_STATUS[s as DocumentResponse['status']] ?? { label: s.replace(/_/g, ' ').toLowerCase(), tone: 'text-zinc-400', dot: 'bg-zinc-500' };
}
