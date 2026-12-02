'use client';

import React, { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Loader2, Play } from 'lucide-react';
import { api, type BenchmarkReport } from '@/lib/api';
import { ago, serverDate } from '@/lib/time';
import { Meter, Panel, Stat } from './surface';

const KEY = ['benchmarks-latest'];

/** The demo-mode mock in api.ts returns a different shape; only render what the real endpoint produces. */
function isReport(r: unknown): r is BenchmarkReport {
  const m = (r as BenchmarkReport | undefined)?.metrics;
  return !!m && typeof m.field_accuracy === 'number' && typeof m.tamper_detection_rate === 'number';
}

export function SyntheticRun() {
  const queryClient = useQueryClient();
  const inputId = useId();
  const [size, setSize] = useState(12);

  // GET /latest runs a 12-document benchmark on the server if none has run since it started.
  const latest = useQuery({ queryKey: KEY, queryFn: api.getBenchmarks, retry: false, staleTime: Infinity });

  const run = useMutation({
    mutationFn: (n: number) => api.runBenchmarks(n),
    onSuccess: (report) => {
      queryClient.setQueryData(KEY, report);
      toast.success('Benchmark finished');
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Benchmark failed'),
  });

  const report = isReport(latest.data) ? latest.data : undefined;
  const m = report?.metrics;
  const layouts = report ? Object.entries(report.per_layout_field_accuracy ?? {}) : [];
  const busy = run.isPending || latest.isFetching;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-xl border border-white/[0.06] bg-[#0a0a0a] p-4 lg:flex-row lg:items-end lg:justify-between">
        <p className="max-w-2xl text-[13px] leading-relaxed text-zinc-400">
          A regression check, not an accuracy claim. The server renders invoice PDFs in three layouts it knows, with known
          answers, and runs them through the production pipeline. Every second one has its total corrupted, to check that
          tampered documents are never approved. It says little about arbitrary real-world invoices.
        </p>
        <form
          className="flex shrink-0 items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run.mutate(size);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-[12px] text-zinc-500">
              Documents (3–60)
            </label>
            <input
              id={inputId}
              type="number"
              inputMode="numeric"
              min={3}
              max={60}
              value={size}
              onChange={(e) => setSize(Math.max(3, Math.min(60, Number(e.target.value) || 3)))}
              className="tabular h-9 w-24 rounded-md border border-white/[0.08] bg-transparent px-3 text-[13px] text-white focus:border-white/25 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90 disabled:opacity-60"
          >
            {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {run.isPending ? 'Running…' : 'Run again'}
          </button>
        </form>
      </div>

      {latest.isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-[#0a0a0a] py-16 text-[13px] text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Running the benchmark on the server…
        </div>
      ) : latest.error && !report ? (
        <p role="alert" className="rounded-xl border border-[#ff453a]/20 bg-[#ff453a]/[0.05] px-4 py-3 text-[13px] text-[#ff6961]">
          Could not load the benchmark: {latest.error instanceof Error ? latest.error.message : 'unknown error'}
        </p>
      ) : !report || !m ? (
        <p className="rounded-xl border border-white/[0.06] bg-[#0a0a0a] px-4 py-6 text-[13px] text-zinc-500">
          No benchmark result is available from the server.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Field accuracy" value={`${m.field_accuracy}%`} hint={`${report.counts.fields_compared} fields compared`} />
            <Stat
              label="Tampered totals caught"
              value={`${m.tamper_detection_rate}%`}
              hint={`of ${report.counts.tampered} tampered`}
              tone={m.tamper_detection_rate === 100 ? 'text-[#30d158]' : 'text-[#ff9f0a]'}
            />
            <Stat
              label="False approvals"
              value={m.false_approvals}
              hint="tampered but approved"
              tone={m.false_approvals === 0 ? 'text-[#30d158]' : 'text-[#ff453a]'}
            />
            <Stat label="Clean, no person needed" value={`${m.clean_auto_verify_rate}%`} hint={`of ${report.counts.clean} clean`} />
            <Stat label="Time per document" value={`${m.avg_seconds_per_document}s`} hint="PDF to verdict, in-process" />
          </dl>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Field accuracy by layout">
              <ul className="space-y-3 px-4 py-4">
                {layouts.map(([layout, acc]) => (
                  <li key={layout} className="grid grid-cols-[96px_1fr_56px] items-center gap-3 text-[13px]">
                    <span className="capitalize text-zinc-300">{layout.replace(/_/g, ' ')}</span>
                    <Meter value={acc} label={`${layout}: ${acc}%`} />
                    <span className="tabular text-right text-zinc-400">{acc}%</span>
                  </li>
                ))}
              </ul>
              <p className="border-t border-white/[0.06] px-4 py-3 text-[12px] text-zinc-500">
                Line-item count matched on {m.line_item_count_accuracy}% of documents.
              </p>
            </Panel>

            <Panel title={report.sample_failures.length ? `Misses (first ${report.sample_failures.length})` : 'Misses'}>
              {report.sample_failures.length === 0 ? (
                <p className="px-4 py-6 text-[13px] text-zinc-500">Every compared field matched in this run.</p>
              ) : (
                <ul className="divide-y divide-white/[0.04]">
                  {report.sample_failures.map((f, i) => (
                    <li key={i} className="px-4 py-2.5 text-[12px]">
                      <span className="text-zinc-500">{f.layout} · </span>
                      <span className="text-zinc-200">{f.field.replace(/_/g, ' ')}</span>
                      <div className="mt-0.5 font-mono text-zinc-400">
                        expected <span className="text-[#30d158]">{String(f.expected)}</span> got{' '}
                        <span className="text-[#ff6961]">{String(f.got ?? 'nothing')}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <p className="text-[12px] leading-relaxed text-zinc-500">
            {report.sample_size} documents ({report.counts.clean} clean, {report.counts.tampered} tampered) ·{' '}
            <time dateTime={report.timestamp} title={serverDate(report.timestamp).toLocaleString()}>
              ran {ago(report.timestamp)}
            </time>
            . Results are kept in
            server memory only, so a restart clears them.
          </p>
        </>
      )}
    </div>
  );
}
