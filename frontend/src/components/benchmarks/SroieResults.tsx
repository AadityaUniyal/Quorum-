'use client';

import React, { useState } from 'react';
import { clsx } from 'clsx';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { Meter, Panel, Stat } from './surface';
import {
  CHECKS_PRECISION,
  CHECKS_REMOVED,
  DATASET_URL,
  DEV_AFTER,
  EVAL_URL,
  FIELD_GATE,
  FINDINGS,
  LIMITATIONS,
  PROTOCOL,
  REPRODUCE,
  SETUP,
  SPLIT,
  VERSIONS,
} from './sroie';

const pct = (n: number) => `${n.toFixed(1)}%`;

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      setDone(false);
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.08] px-2 text-[12px] text-zinc-300 hover:border-white/20"
    >
      {done ? <Check className="h-3.5 w-3.5 text-[#30d158]" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

export function SroieResults() {
  const after = VERSIONS[1];
  const before = VERSIONS[0];

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-[13px] leading-relaxed text-zinc-400">
        Held-out test split of ICDAR-2019 SROIE: {SPLIT.test} real scanned receipts the system was never tuned on, run once after
        the code was frozen. Fields are counted right only when they match the label exactly.{' '}
        <a href={EVAL_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
          Full write-up <ArrowUpRight className="h-3 w-3" />
        </a>
      </p>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Human field checks removed"
          value={pct(CHECKS_REMOVED)}
          hint={`${CHECKS_PRECISION} precise on the fields it accepts`}
          tone="text-[#30d158]"
        />
        <Stat label="Dates read correctly" value={pct(after.date)} hint={`was ${pct(before.date)}`} />
        <Stat label="Totals read correctly" value={pct(after.total)} hint={`was ${pct(before.total)}`} />
        <Stat
          label="Company names read correctly"
          value={pct(after.company)}
          hint="always sent to a person"
          tone="text-[#ff9f0a]"
        />
      </dl>

      <Panel title="Which fields it accepts on its own" action={<span className="text-[12px] text-zinc-500">held-out test, n = {SPLIT.test}</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
              <tr>
                <th scope="col" className="py-2.5 pl-4 font-normal">Field</th>
                <th scope="col" className="py-2.5 font-normal">Auto-accepted</th>
                <th scope="col" className="py-2.5 font-normal">Precision of those</th>
                <th scope="col" className="py-2.5 pr-4 text-right font-normal">
                  <abbr title="Expected calibration error: how far stated confidence is from observed accuracy. Lower is better.">ECE</abbr>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {FIELD_GATE.map((f) => (
                <tr key={f.field} className="align-top">
                  <th scope="row" className="py-3 pl-4 text-left font-medium text-zinc-200">{f.field}</th>
                  <td className="w-[38%] py-3 pr-6">
                    <div className="flex items-center gap-3">
                      <span className="tabular w-24 shrink-0 text-zinc-200">
                        {pct(f.accepted)} <span className="text-zinc-500">({f.count})</span>
                      </span>
                      <Meter value={f.accepted} label={`${f.field}: ${pct(f.accepted)} auto-accepted`} />
                    </div>
                    {f.note && <p className="mt-1.5 text-[12px] leading-snug text-zinc-500">{f.note}</p>}
                  </td>
                  <td className={clsx('tabular py-3', f.accepted ? 'text-[#30d158]' : 'text-zinc-500')}>{f.precision}</td>
                  <td className="tabular py-3 pr-4 text-right text-zinc-400">{f.ece}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-white/[0.06] px-4 py-3 text-[12px] leading-relaxed text-zinc-500">{PROTOCOL}</p>
      </Panel>

      <Panel title="Field accuracy, before and after" action={<span className="text-[12px] text-zinc-500">held-out test, n = {SPLIT.test}</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
              <tr>
                <th scope="col" className="py-2.5 pl-4 font-normal">Version</th>
                <th scope="col" className="py-2.5 text-right font-normal">Company</th>
                <th scope="col" className="py-2.5 text-right font-normal">Date</th>
                <th scope="col" className="py-2.5 text-right font-normal">Total</th>
                <th scope="col" className="py-2.5 text-right font-normal">All three</th>
                <th scope="col" className="py-2.5 text-right font-normal">Doc auto-approved</th>
                <th scope="col" className="py-2.5 pr-4 text-right font-normal">Precision of approvals</th>
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-white/[0.04]">
              {VERSIONS.map((v) => (
                <tr key={v.version} className={v.version === 'After' ? 'text-zinc-100' : 'text-zinc-400'}>
                  <th scope="row" className="py-3 pl-4 text-left font-normal">
                    {v.version} <span className="text-[12px] text-zinc-500">· {v.note}</span>
                  </th>
                  <td className="py-3 text-right">{pct(v.company)}</td>
                  <td className="py-3 text-right">{pct(v.date)}</td>
                  <td className="py-3 text-right">{pct(v.total)}</td>
                  <td className="py-3 text-right">{pct(v.all3)}</td>
                  <td className="py-3 text-right">{v.approved}</td>
                  <td className="py-3 pr-4 text-right">{v.precision}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-white/[0.06] px-4 py-3 text-[12px] leading-relaxed text-zinc-500">
          {DEV_AFTER} Dev and test agree, so the gains are not an artefact of tuning on what was measured.
        </p>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Where it falls short">
          <ul className="space-y-2.5 px-4 py-4">
            {LIMITATIONS.map((l) => (
              <li key={l} className="flex gap-3 text-[13px] leading-relaxed text-zinc-300">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff9f0a]" aria-hidden />
                {l}
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-5">
          <Panel title="What else the evaluation found">
            <ul className="space-y-2.5 px-4 py-4">
              {FINDINGS.map((f) => (
                <li key={f} className="flex gap-3 text-[13px] leading-relaxed text-zinc-300">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" aria-hidden />
                  {f}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="How it was measured">
            <dl className="divide-y divide-white/[0.04]">
              {SETUP.map((s) => (
                <div key={s.term} className="grid gap-1 px-4 py-3 sm:grid-cols-[88px_1fr] sm:gap-4">
                  <dt className="text-[12px] text-zinc-500">{s.term}</dt>
                  <dd className="text-[13px] leading-relaxed text-zinc-300">
                    {s.detail}
                    {s.term === 'Dataset' && (
                      <>
                        {' '}
                        <a href={DATASET_URL} target="_blank" rel="noreferrer" className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
                          Source
                        </a>
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>

      <Panel title="Reproduce it" action={<CopyButton text={REPRODUCE} />}>
        <pre className="overflow-x-auto px-4 py-4 font-mono text-[12px] leading-relaxed text-zinc-300">
          <code>{REPRODUCE}</code>
        </pre>
        <p className="border-t border-white/[0.06] px-4 py-3 text-[12px] text-zinc-500">
          Needs the SROIE data downloaded separately; it is not included in the repository.{' '}
          <a href={EVAL_URL} target="_blank" rel="noreferrer" className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
            Read the full evaluation
          </a>
        </p>
      </Panel>
    </div>
  );
}
