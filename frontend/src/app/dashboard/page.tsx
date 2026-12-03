'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowRight, FileUp, Loader2 } from 'lucide-react';
import { api, type AuditLogResponse } from '@/lib/api';
import { docStatus } from '@/components/document/fields';
import { SampleButtons } from '@/components/document/SampleButtons';
import { useUploadDialog } from '@/components/layout/useUploadDialog';
import { ago } from '@/lib/time';

const ACTIONS: Record<string, string> = {
  SYSTEM_PROCESSING_COMPLETE: 'Checked',
  HUMAN_REVIEW_CORRECTION: 'Reviewed with corrections',
  HUMAN_REVIEW_APPROVED: 'Approved',
  DOCUMENT_APPROVED: 'Approved',
  DOCUMENT_REJECTED: 'Rejected',
  DOCUMENT_UPLOADED: 'Uploaded',
  INGEST_DOCUMENT: 'Uploaded',
  BATCH_INGEST_DOCUMENT: 'Uploaded',
  FIELD_EDITED: 'Edited a field on',
  TRIGGER_REPROCESS: 'Re-ran checks on',
  DOCUMENT_DELETED: 'Deleted',
};

function actionLabel(a: AuditLogResponse) {
  return ACTIONS[a.action] ?? a.action.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-[#0a0a0a] p-4">
      <dt className="text-[12px] text-zinc-500">{label}</dt>
      <dd className={clsx('tabular mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em]', tone ?? 'text-white')}>{value}</dd>
      {hint && <dd className="mt-2 text-[12px] text-zinc-500">{hint}</dd>}
    </div>
  );
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <h2 className="text-[13px] font-medium text-zinc-200">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function OverviewPage() {
  const openUpload = useUploadDialog((s) => s.setOpen);
  const { data: kpis, isLoading } = useQuery({ queryKey: ['kpis'], queryFn: api.getKpis, refetchInterval: 15000 });
  const { data: queue = [] } = useQuery({ queryKey: ['review-queue'], queryFn: api.getReviewQueue, refetchInterval: 15000 });
  const { data: recent = [] } = useQuery({
    queryKey: ['documents', 'recent'],
    queryFn: () => api.listDocuments(undefined, undefined, 0, 8),
    refetchInterval: 10000,
  });
  const { data: activity = [] } = useQuery({ queryKey: ['audit-logs'], queryFn: () => api.getAuditLogs(8), refetchInterval: 15000 });
  const { data: charts } = useQuery({ queryKey: ['charts'], queryFn: api.getCharts, refetchInterval: 30000 });

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      </div>
    );
  }

  const total = kpis?.total_documents ?? 0;

  if (total === 0) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col px-6 py-16 sm:py-24">
        <p className="text-[13px] font-medium text-[#2997ff]">Get started</p>
        <h2 className="text-balance mt-2 text-[32px] font-semibold leading-tight tracking-[-0.03em] text-white">
          Put your first invoice through it.
        </h2>
        <p className="text-pretty mt-3 text-[15px] leading-relaxed text-zinc-400">
          Quorum reads the document, points every figure back to where it is printed, re-does the arithmetic and tells you
          which fields it can stand behind. Try one of these, or upload your own.
        </p>
        <div className="mt-8">
          <SampleButtons />
        </div>
        <button
          type="button"
          onClick={() => openUpload(true)}
          className="mt-4 flex items-center justify-center gap-2 rounded-lg border border-dashed border-white/[0.12] py-6 text-[13px] text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-200"
        >
          <FileUp className="h-4 w-4" /> Upload your own PDF or image
        </button>
      </div>
    );
  }

  const proven = Math.round(kpis?.auto_verified_rate ?? 0);
  const days = charts?.daily_trends ?? [];
  const peak = Math.max(1, ...days.map((d) => d.count));

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Documents" value={total} hint={`${kpis?.processed_documents ?? 0} finished`} />
        <Stat label="Proven without a person" value={`${proven}%`} hint={`${kpis?.auto_verified_documents ?? 0} accepted by the checks alone`} tone="text-[#30d158]" />
        <Stat
          label="Waiting for you"
          value={kpis?.pending_review ?? 0}
          hint={kpis?.pending_review ? 'open the review queue' : 'nothing to do'}
          tone={kpis?.pending_review ? 'text-[#ffb340]' : 'text-white'}
        />
        <Stat label="Failed to read" value={kpis?.failed_documents ?? 0} hint="unreadable or unsupported files" />
      </dl>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Panel
            title="Needs you"
            action={
              queue.length > 0 && (
                <Link href="/review" className="inline-flex items-center gap-1 text-[12px] text-[#2997ff] hover:underline">
                  Start reviewing <ArrowRight className="h-3 w-3" />
                </Link>
              )
            }
          >
            {queue.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-zinc-500">Nothing is waiting. Every document so far was proven or reviewed.</p>
            ) : (
              <ul className="divide-y divide-white/[0.04]">
                {queue.slice(0, 5).map((d) => (
                  <li key={d.id}>
                    <Link href={`/review?doc_id=${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff9f0a]" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-200">{d.filename}</span>
                      <span className="shrink-0 text-[12px] text-zinc-500">
                        {ago(d.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Recent documents"
            action={
              <Link href="/documents" className="text-[12px] text-zinc-500 hover:text-zinc-200">
                All documents
              </Link>
            }
          >
            <ul className="divide-y divide-white/[0.04]">
              {recent.map((d) => {
                const s = docStatus(d.status);
                return (
                  <li key={d.id}>
                    <Link href={`/documents/${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
                      <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-200">{d.filename}</span>
                      <span className={clsx('inline-flex shrink-0 items-center gap-1.5 text-[12px]', s.tone)}>
                        <span className={clsx('h-1.5 w-1.5 rounded-full', s.dot)} />
                        {s.label}
                      </span>
                      <span className="hidden w-28 shrink-0 text-right text-[12px] text-zinc-500 sm:block">
                        {ago(d.created_at)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>

        <div className="space-y-5">
          {days.length > 0 && (
            <Panel title="Last 7 days">
              <div className="px-4 pb-3 pt-4">
                <div className="flex h-24 items-end gap-1.5" role="img" aria-label={days.map((d) => `${d.date}: ${d.count}`).join(', ')}>
                  {days.map((d) => (
                    <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end">
                      <div
                        className={clsx('w-full rounded-sm', d.count ? 'bg-[#2997ff]' : 'bg-white/[0.06]')}
                        style={{ height: `${Math.max(4, (d.count / peak) * 100)}%` }}
                        title={`${d.date}: ${d.count}`}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-zinc-500">
                  <span>{days[0]?.date}</span>
                  <span>{days[days.length - 1]?.date}</span>
                </div>
              </div>
            </Panel>
          )}

          <Panel title="Activity">
            {activity.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-zinc-500">No activity yet.</p>
            ) : (
              <ol className="space-y-3 px-4 py-4">
                {activity.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" />
                    <div className="min-w-0">
                      <p className="text-[13px] text-zinc-300">
                        {actionLabel(a)}{' '}
                        {a.document_id ? (
                          <Link href={`/documents/${a.document_id}`} className="text-zinc-100 hover:underline">
                            {a.filename}
                          </Link>
                        ) : (
                          <span className="text-zinc-100">{a.filename}</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        {a.operator} · {ago(a.timestamp)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
