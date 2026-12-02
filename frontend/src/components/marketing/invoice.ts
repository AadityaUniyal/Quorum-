/**
 * One sample invoice, described in paper coordinates (x/w in % of width, y/h in % of height), shared by
 * the hero and the scroll story. Overlays use the same numbers, so they always land on the right text.
 * The arithmetic is real: 444.00 + 420.00 + 170.00 = 1,034.00; 8 % tax = 82.72; total 1,116.72.
 */

export type Align = 'left' | 'right';

export interface PaperLine {
  id: string;
  text: string;
  x: number;
  y: number;
  w: number;
  /** font size in cqw (1 = 1 % of paper width) */
  size: number;
  weight?: 400 | 500 | 600 | 700;
  align?: Align;
  tone?: 'ink' | 'soft' | 'faint';
  mono?: boolean;
  tracking?: boolean;
}

export interface PaperField {
  key: 'vendor' | 'number' | 'date' | 'subtotal' | 'tax' | 'total';
  label: string;
  value: string;
  box: { x: number; y: number; w: number; h: number };
}

const row = (id: string, y: number, desc: string, qty: string, unit: string, amount: string): PaperLine[] => [
  { id: `${id}-d`, text: desc, x: 6, y, w: 44, size: 2.35 },
  { id: `${id}-q`, text: qty, x: 50, y, w: 10, size: 2.35, align: 'right', mono: true },
  { id: `${id}-u`, text: unit, x: 62, y, w: 14, size: 2.35, align: 'right', mono: true },
  { id: `${id}-a`, text: amount, x: 78, y, w: 16, size: 2.35, align: 'right', mono: true },
];

export const LINES: PaperLine[] = [
  { id: 'vendor', text: 'Harbor & Lane Supply Co.', x: 6, y: 6, w: 54, size: 3.7, weight: 700 },
  { id: 'addr', text: '48 Wharf Street · Portland, OR 97209', x: 6, y: 11.2, w: 54, size: 2.2, tone: 'soft' },
  { id: 'title', text: 'INVOICE', x: 60, y: 6, w: 34, size: 3.7, weight: 600, align: 'right', tracking: true },
  { id: 'no', text: 'No. INV-2026-0412', x: 60, y: 11.2, w: 34, size: 2.2, align: 'right', tone: 'soft', mono: true },
  { id: 'date', text: 'Date 14/03/2026', x: 60, y: 14.8, w: 34, size: 2.2, align: 'right', tone: 'soft', mono: true },
  { id: 'billto', text: 'BILL TO', x: 6, y: 21.5, w: 30, size: 1.8, weight: 600, tone: 'faint', tracking: true },
  { id: 'cust', text: 'Northwind Logistics Ltd.', x: 6, y: 24.6, w: 50, size: 2.5, weight: 500 },
  { id: 'cust2', text: 'Dock 4, 120 Harbor Road', x: 6, y: 28, w: 50, size: 2.2, tone: 'soft' },
  { id: 'h-d', text: 'DESCRIPTION', x: 6, y: 36, w: 40, size: 1.8, weight: 600, tone: 'faint', tracking: true },
  { id: 'h-q', text: 'QTY', x: 50, y: 36, w: 10, size: 1.8, weight: 600, tone: 'faint', align: 'right', tracking: true },
  { id: 'h-u', text: 'UNIT', x: 62, y: 36, w: 14, size: 1.8, weight: 600, tone: 'faint', align: 'right', tracking: true },
  { id: 'h-a', text: 'AMOUNT', x: 78, y: 36, w: 16, size: 1.8, weight: 600, tone: 'faint', align: 'right', tracking: true },
  ...row('r1', 41.5, 'Pallet wrap, 500 mm', '24', '18.50', '444.00'),
  ...row('r2', 46.5, 'Steel strapping, 1 km', '10', '42.00', '420.00'),
  ...row('r3', 51.5, 'Corner boards', '200', '0.85', '170.00'),
  { id: 'l-sub', text: 'Subtotal', x: 52, y: 61, w: 24, size: 2.35, align: 'right', tone: 'soft' },
  { id: 'v-sub', text: '1,034.00', x: 78, y: 61, w: 16, size: 2.35, align: 'right', mono: true },
  { id: 'l-tax', text: 'Sales tax 8%', x: 52, y: 65.5, w: 24, size: 2.35, align: 'right', tone: 'soft' },
  { id: 'v-tax', text: '82.72', x: 78, y: 65.5, w: 16, size: 2.35, align: 'right', mono: true },
  { id: 'l-tot', text: 'Total due (USD)', x: 46, y: 71.2, w: 30, size: 2.8, weight: 600, align: 'right' },
  { id: 'v-tot', text: '1,116.72', x: 76, y: 71.2, w: 18, size: 2.8, weight: 700, align: 'right', mono: true },
  { id: 'terms', text: 'Payment due within 30 days by bank transfer.', x: 6, y: 86, w: 70, size: 2.1, tone: 'soft' },
  { id: 'thanks', text: 'Thank you for your business.', x: 6, y: 89.6, w: 70, size: 2.1, tone: 'faint' },
];

export const RULES = [33.8, 39.4, 57.6, 69.4];

export const FIELDS: PaperField[] = [
  { key: 'vendor', label: 'Vendor', value: 'Harbor & Lane Supply Co.', box: { x: 4.8, y: 4.9, w: 50.5, h: 5.1 } },
  { key: 'number', label: 'Invoice no.', value: 'INV-2026-0412', box: { x: 68, y: 10.3, w: 27.2, h: 3.4 } },
  { key: 'date', label: 'Date', value: '14 Mar 2026', box: { x: 75.2, y: 13.9, w: 20, h: 3.4 } },
  { key: 'subtotal', label: 'Subtotal', value: '1,034.00', box: { x: 80.6, y: 60.1, w: 14.6, h: 3.6 } },
  { key: 'tax', label: 'Tax', value: '82.72', box: { x: 84.8, y: 64.6, w: 10.4, h: 3.6 } },
  { key: 'total', label: 'Total', value: '1,116.72', box: { x: 78.6, y: 70.1, w: 16.6, h: 4.4 } },
];

/** Approximate per-line word boxes for the "reading the layout" pass. */
export function lineBox(line: PaperLine) {
  const charW = line.size * (line.mono ? 0.6 : 0.52) * (line.tracking ? 1.18 : 1);
  const w = Math.min(line.w, line.text.length * charW);
  const x = line.align === 'right' ? line.x + line.w - w : line.x;
  // paper is 3:4, so a cqw-sized glyph is 0.75 of that in % of height
  return { x: x - 0.6, y: line.y - 0.7, w: w + 1.2, h: line.size * 0.75 + 1.4 };
}

export const TAMPERED_TOTAL = '1,161.72';
