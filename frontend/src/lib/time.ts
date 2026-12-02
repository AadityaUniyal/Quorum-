import { formatDistanceToNow } from 'date-fns';

/** The API sends UTC timestamps without an offset ("2026-12-02T18:07:10"); read them as UTC, not local time. */
export function serverDate(s: string | null | undefined): Date {
  if (!s) return new Date(NaN);
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
}

export function ago(s: string | null | undefined): string {
  const d = serverDate(s);
  return Number.isNaN(d.getTime()) ? '' : formatDistanceToNow(d, { addSuffix: true });
}
