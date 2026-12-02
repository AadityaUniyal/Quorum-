'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Play, Loader2, ShieldCheck, Target, FileSearch, Timer, AlertTriangle, Info } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { toast } from 'react-hot-toast';
import clsx from 'clsx';

export default function BenchmarksPage() {
  const queryClient = useQueryClient();
  const [sampleSize, setSampleSize] = useState(18);

  const { data: report, isLoading, error } = useQuery({
    queryKey: ['benchmarks-latest'],
    queryFn: api.getBenchmarks,
    retry: false,
  });

  const runMutation = useMutation({
    mutationFn: (size: number) => api.runBenchmarks(size),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['benchmarks-latest'] });
      toast.success('Benchmark run completed');
    },
    onError: (err: unknown) => toast.error(err instanceof Error ? err.message : 'Benchmark failed'),
  });

  const m = report?.metrics;
  const layoutData = report
    ? Object.entries(report.per_layout_field_accuracy).map(([layout, acc]) => ({ layout, accuracy: acc }))
    : [];

  const cards = m
    ? [
        { label: 'Field accuracy', value: `${m.field_accuracy}%`, hint: 'Exact match vs. ground truth', icon: Target, tone: 'text-emerald-400' },
        { label: 'Tamper detection', value: `${m.tamper_detection_rate}%`, hint: 'Corrupted totals not auto-approved', icon: ShieldCheck, tone: 'text-emerald-400' },
        { label: 'False approvals', value: String(m.false_approvals), hint: 'Tampered invoices that slipped through', icon: AlertTriangle, tone: m.false_approvals === 0 ? 'text-emerald-400' : 'text-rose-400' },
        { label: 'Clean auto-verify', value: `${m.clean_auto_verify_rate}%`, hint: 'Clean invoices needing no human', icon: FileSearch, tone: 'text-sky-400' },
        { label: 'Avg. time / document', value: `${m.avg_seconds_per_document}s`, hint: 'PDF to verdict, in-process', icon: Timer, tone: 'text-zinc-200' },
      ]
    : [];

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Pipeline Benchmark</h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-400">
            A reproducible regression test of the real extraction pipeline: synthetic invoice PDFs with known answers go through
            text recovery, field parsing and consensus verification, half of them with a corrupted total.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="text-xs text-zinc-400" htmlFor="sample">Documents</label>
          <input
            id="sample"
            type="number"
            min={3}
            max={60}
            value={sampleSize}
            onChange={(e) => setSampleSize(Math.max(3, Math.min(60, Number(e.target.value) || 3)))}
            className="w-20 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
          />
          <button
            onClick={() => runMutation.mutate(sampleSize)}
            disabled={runMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-60"
          >
            {runMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Run benchmark
          </button>
        </div>
      </header>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Running initial benchmark…
        </div>
      )}
      {error && <p className="text-sm text-rose-400">Could not load the benchmark: {(error as Error).message}</p>}

      {report && (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {cards.map((c) => (
              <div key={c.label} className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                <c.icon className={clsx('mb-3 h-5 w-5', c.tone)} />
                <div className={clsx('text-3xl font-semibold tabular-nums', c.tone)}>{c.value}</div>
                <div className="mt-1 text-sm font-medium text-zinc-200">{c.label}</div>
                <div className="mt-0.5 text-xs text-zinc-500">{c.hint}</div>
              </div>
            ))}
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
            <h2 className="mb-4 text-sm font-medium text-zinc-200">Field accuracy by layout</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={layoutData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="layout" tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#a1a1aa', fontSize: 12 }} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip contentStyle={{ background: '#121217', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12 }} />
                  <Bar dataKey="accuracy" fill="#2997FF" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {report.sample_failures.length > 0 && (
            <section className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.04] p-5">
              <h2 className="mb-3 text-sm font-medium text-amber-300">Failure analysis (first {report.sample_failures.length})</h2>
              <ul className="space-y-1.5 font-mono text-xs text-zinc-300">
                {report.sample_failures.map((f, i) => (
                  <li key={i}>
                    [{f.layout}] {f.field}: expected <span className="text-emerald-400">{String(f.expected)}</span> got{' '}
                    <span className="text-rose-400">{String(f.got)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5 text-sm text-zinc-400">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
            <div>
              <p>{report.methodology}</p>
              <p className="mt-2 text-xs text-zinc-500">
                {report.counts.clean} clean + {report.counts.tampered} tampered documents, {report.counts.fields_compared} fields compared · run{' '}
                {new Date(report.timestamp).toLocaleString()}
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
