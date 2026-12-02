'use client';

import React from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, MinusCircle } from 'lucide-react';
import type { ExtractedField } from '@/lib/api';
import { fieldState, formatAmount } from './fields';

interface Smt {
  status: string;
  claimed_total?: number;
  computed_total?: number;
  arithmetic_delta?: number;
  subtotal?: number;
  tax_amount?: number;
  unsat_core_reasons?: string[];
}

/** The headline: does the arithmetic hold, and how much of the page can Quorum stand behind on its own. */
export function Verdict({ smt, fields, currency }: { smt?: Smt | null; fields: ExtractedField[]; currency?: string | null }) {
  const scalar = fields.filter((f) => f.field_key !== 'line_items');
  const counts = { accepted: 0, check: 0, flagged: 0, corrected: 0, missing: 0 };
  for (const f of scalar) counts[fieldState(f)]++;
  const m = (v?: number) => (v === undefined || v === null ? '—' : formatAmount(String(v), currency));

  let tone: 'ok' | 'bad' | 'none' = 'none';
  let title = 'Not enough figures to check the arithmetic';
  let body: React.ReactNode = 'Quorum needs a subtotal and a total to prove the sum. Every field below is still checked on its own.';
  if (smt?.status === 'SAT') {
    tone = 'ok';
    title = 'The arithmetic holds';
    body = (
      <>
        Subtotal <b className="tabular font-medium text-zinc-200">{m(smt.subtotal)}</b> plus tax{' '}
        <b className="tabular font-medium text-zinc-200">{m(smt.tax_amount)}</b> equals the printed total{' '}
        <b className="tabular font-medium text-zinc-200">{m(smt.claimed_total)}</b>, to the cent.
      </>
    );
  } else if (smt?.status === 'UNSAT') {
    tone = 'bad';
    title = "The arithmetic doesn't hold";
    body = (
      <>
        Subtotal <b className="tabular font-medium text-zinc-100">{m(smt.subtotal)}</b> plus tax{' '}
        <b className="tabular font-medium text-zinc-100">{m(smt.tax_amount)}</b> is{' '}
        <b className="tabular font-medium text-zinc-100">{m(smt.computed_total)}</b>, but the document says{' '}
        <b className="tabular font-medium text-zinc-100">{m(smt.claimed_total)}</b>. It is off by{' '}
        <b className="tabular font-medium text-[#ff6961]">{m(smt.arithmetic_delta)}</b>.
      </>
    );
  }

  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'bad' ? AlertTriangle : MinusCircle;

  return (
    <section
      aria-label="Verification result"
      className={clsx(
        'rounded-xl border p-4',
        tone === 'ok' && 'border-[#30d158]/25 bg-[#30d158]/[0.05]',
        tone === 'bad' && 'border-[#ff453a]/30 bg-[#ff453a]/[0.06]',
        tone === 'none' && 'border-white/[0.08] bg-white/[0.02]',
      )}
    >
      <div className="flex items-start gap-3">
        <Icon
          className={clsx(
            'mt-0.5 h-5 w-5 shrink-0',
            tone === 'ok' ? 'text-[#30d158]' : tone === 'bad' ? 'text-[#ff453a]' : 'text-zinc-500',
          )}
        />
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-white">{title}</h2>
          <p className="text-pretty mt-1 text-[13px] leading-relaxed text-zinc-400">{body}</p>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-4 gap-2 border-t border-white/[0.06] pt-3 text-center">
        {(
          [
            ['Accepted', counts.accepted + counts.corrected, 'text-[#30d158]'],
            ['Check', counts.check, 'text-[#ffb340]'],
            ['Failed', counts.flagged, 'text-[#ff6961]'],
            ['Missing', counts.missing, 'text-zinc-400'],
          ] as const
        ).map(([k, v, c]) => (
          <div key={k}>
            <dt className="text-[11px] text-zinc-500">{k}</dt>
            <dd className={clsx('tabular text-[17px] font-semibold', v ? c : 'text-zinc-600')}>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
