'use client';

import React, { useEffect, useRef, useState } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';

export const EVAL_URL = 'https://github.com/AadityaUniyal/Quorum-/blob/main/docs/EVALUATION.md';

/** Numbers from docs/EVALUATION.md, held-out SROIE test split (n = 326), evaluated after code freeze. */
const STATS = [
  { value: 45.3, suffix: '%', label: 'of human field checks removed', note: 'while staying ≥ 98.6% precise on what it accepts' },
  { value: 92.3, suffix: '%', label: 'of dates read correctly', note: 'day/month order inferred from the document itself' },
  { value: 74.2, suffix: '%', label: 'of totals read correctly', note: 'up from 52.1% in the first version' },
  { value: 100, suffix: '%', label: 'of tampered totals blocked', note: 'synthetic benchmark, zero false approvals' },
];

const COVERAGE = [
  { field: 'Date', accepted: 89.3, precision: '98.6%' },
  { field: 'Total', accepted: 46.6, precision: '100%' },
  { field: 'Vendor', accepted: 0, precision: 'always reviewed' },
];

function CountUp({ to, suffix }: { to: number; suffix: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-15% 0px' });
  const reduce = useReducedMotion();
  const [v, setV] = useState(to);
  const decimals = Number.isInteger(to) ? 0 : 1;

  useEffect(() => {
    if (!inView || reduce) return;
    const c = animate(0, to, { duration: 1.4, ease: [0.22, 1, 0.36, 1], onUpdate: setV });
    return () => c.stop();
  }, [inView, reduce, to]);

  return (
    <span ref={ref} className="tabular">
      {v.toFixed(decimals)}
      {suffix}
    </span>
  );
}

export function Results() {
  return (
    <section id="results" aria-labelledby="results-title" className="bg-[#f5f5f7] text-[#1d1d1f]">
      <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
        <div className="max-w-3xl">
          <p className="text-[13px] font-medium tracking-wide text-[#0066cc]">Results</p>
          <h2
            id="results-title"
            className="text-balance mt-3 text-[clamp(2.25rem,5.5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.04em]"
          >
            Measured on 326 receipts it had never seen.
          </h2>
          <p className="text-pretty mt-5 text-[clamp(1.05rem,2vw,1.25rem)] leading-relaxed text-[#6e6e73]">
            ICDAR-2019 SROIE, real scanned receipts. The split was fixed before any result was seen, and the test set
            was run only after the code was frozen.
          </p>
        </div>

        <dl className="mt-14 grid gap-px overflow-hidden rounded-3xl bg-black/[0.08] sm:grid-cols-2 lg:grid-cols-4">
          {STATS.map((s) => (
            <div key={s.label} className="flex flex-col bg-white p-7 sm:p-8">
              {/* dt comes first in the markup (a valid term/description group); CSS order puts the number on top. */}
              <dt className="order-2 mt-4 text-[17px] font-medium leading-snug">{s.label}</dt>
              <dd className="order-1 text-[clamp(2.75rem,5vw,3.75rem)] font-semibold leading-none tracking-[-0.04em]">
                <CountUp to={s.value} suffix={s.suffix} />
              </dd>
              <dd className="order-3 mt-1.5 text-[14px] leading-snug text-[#6e6e73]">{s.note}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 rounded-3xl bg-white p-7 sm:p-10">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <h3 className="text-[21px] font-semibold tracking-[-0.01em]">What it accepts on its own</h3>
            <p className="text-[14px] text-[#6e6e73]">Share of fields auto-accepted · precision of those</p>
          </div>
          <div className="mt-7 space-y-5">
            {COVERAGE.map((c) => (
              <div key={c.field} className="grid grid-cols-[64px_1fr] items-center gap-4 sm:grid-cols-[88px_1fr_180px]">
                <span className="text-[15px] font-medium">{c.field}</span>
                <div className="h-3 overflow-hidden rounded-full bg-black/[0.06]">
                  <motion.div
                    className="h-full rounded-full bg-[#0071e3]"
                    initial={{ width: 0 }}
                    whileInView={{ width: `${c.accepted}%` }}
                    viewport={{ once: true, margin: '-10% 0px' }}
                    transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
                <span className="col-start-2 font-mono text-[13px] tabular text-[#6e6e73] sm:col-start-auto sm:text-right">
                  {c.accepted}% · {c.precision}
                </span>
              </div>
            ))}
          </div>
          <p className="text-pretty mt-8 border-t border-black/[0.08] pt-6 text-[15px] leading-relaxed text-[#6e6e73]">
            <span className="font-medium text-[#1d1d1f]">Where it falls short.</span> Vendor names are right 60.4% of the
            time, so they always go to a person. These are Malaysian retail receipts; other document types need their own
            validation before the thresholds are trusted.
          </p>
        </div>

        <a
          href={EVAL_URL}
          target="_blank"
          rel="noreferrer"
          className="mt-8 inline-flex items-center gap-1 text-[17px] text-[#0066cc] hover:underline"
        >
          Read the full evaluation <ArrowUpRight className="h-4 w-4" />
        </a>
      </div>
    </section>
  );
}
