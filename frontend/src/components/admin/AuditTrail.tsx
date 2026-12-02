'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Download, Loader2, Search } from 'lucide-react';
import { api, type AuditLogResponse } from '@/lib/api';
import { ago, serverDate } from '@/lib/time';
import { errorText } from '@/components/settings/ui';

const STEP = 100;

/** Action codes written by the backend (AuditLog.action), in plain words. */
const ACTIONS: Record<string, { label: string; tone?: string }> = {
  INGEST_DOCUMENT: { label: 'Uploaded' },
  BATCH_INGEST_DOCUMENT: { label: 'Uploaded (batch)' },
  DOCUMENT_UPLOADED: { label: 'Uploaded' },
  SYSTEM_PROCESSING_COMPLETE: { label: 'Checked' },
  SYSTEM_PROCESSING_FAILED: { label: 'Failed to process', tone: 'text-[#ff6961]' },
  PROCESSING_FAILED: { label: 'Failed to process', tone: 'text-[#ff6961]' },
  TRIGGER_REPROCESS: { label: 'Re-ran checks on' },
  FIELD_EDITED: { label: 'Edited a field on' },
  HUMAN_REVIEW_CORRECTION: { label: 'Reviewed with corrections' },
  HUMAN_REVIEW_APPROVED: { label: 'Approved', tone: 'text-[#30d158]' },
  DOCUMENT_APPROVED: { label: 'Approved', tone: 'text-[#30d158]' },
  DOCUMENT_REJECTED: { label: 'Rejected', tone: 'text-[#ff6961]' },
  DELETE_DOCUMENT: { label: 'Deleted', tone: 'text-[#ff6961]' },
  DOCUMENT_DELETED: { label: 'Deleted', tone: 'text-[#ff6961]' },
  RAG_QA_SESSION: { label: 'Asked a question about' },
};

function action(a: AuditLogResponse) {
  return (
    ACTIONS[a.action] ?? {
      label: a.action
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/^\w/, (c) => c.toUpperCase()),
    }
  );
}

const isDeleted = (a: AuditLogResponse) => a.action === 'DELETE_DOCUMENT' || a.action === 'DOCUMENT_DELETED' || a.filename === 'N/A';

function toCsv(rows: AuditLogResponse[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['timestamp_utc', 'operator', 'action', 'document_id', 'filename'];
  const body = rows.map((a) => {
    const d = serverDate(a.timestamp);
    return [Number.isNaN(d.getTime()) ? '' : d.toISOString(), a.operator, a.action, a.document_id, a.filename].map(esc).join(',');
  });
  return [head.join(','), ...body].join('\n');
}

export function AuditTrail() {
  const [limit, setLimit] = useState(STEP);
  const [q, setQ] = useState('');
  const logs = useQuery({
    queryKey: ['audit-logs', 'admin', limit],
    queryFn: () => api.getAuditLogs(limit),
    placeholderData: keepPreviousData,
    refetchInterval: 30000,
  });

  const all = useMemo(() => logs.data ?? [], [logs.data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((a) => [a.operator, a.filename, action(a).label, a.action].some((s) => (s ?? '').toLowerCase().includes(needle)));
  }, [all, q]);
  const more = all.length >= limit;

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(shown)], { type: 'text/csv' }));
    const el = Object.assign(document.createElement('a'), { href: url, download: 'quorum-audit-trail.csv' });
    el.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <p className="tabular text-[13px] text-zinc-500">
          {logs.isLoading ? 'Loading…' : `Latest ${all.length} entr${all.length === 1 ? 'y' : 'ies'}${q.trim() ? `, ${shown.length} match` : ''}`}
        </p>
        <div className="ml-auto flex items-center gap-2">
          <label className="relative">
            <span className="sr-only">Filter by person, action or document</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Person, action, document"
              className="h-8 w-56 rounded-md border border-white/[0.08] bg-transparent pl-8 pr-2 text-[13px] text-white placeholder:text-zinc-600 focus:border-[#2997ff] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!shown.length}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 text-[13px] text-zinc-300 hover:border-white/20 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
        {logs.isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-zinc-600" />
          </div>
        ) : logs.isError ? (
          <p className="px-4 py-8 text-[13px] text-[#ff6961]">{errorText(logs.error, 'Could not load the audit trail')}</p>
        ) : shown.length === 0 ? (
          <p className="px-4 py-8 text-[13px] text-zinc-500">{all.length ? 'No entries match.' : 'Nothing has happened yet.'}</p>
        ) : (
          <table className="w-full table-fixed text-[13px]">
            <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
              <tr>
                <th className="w-32 py-2.5 pl-4 font-normal sm:w-36">When</th>
                <th className="hidden w-40 py-2.5 font-normal sm:table-cell">Who</th>
                <th className="hidden w-48 py-2.5 font-normal md:table-cell">Action</th>
                <th className="py-2.5 pr-4 font-normal">Document</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {shown.map((a) => {
                const act = action(a);
                const when = serverDate(a.timestamp);
                const doc =
                  a.document_id && !isDeleted(a) ? (
                    <Link href={`/documents/${a.document_id}`} className="truncate text-zinc-100 hover:underline">
                      {a.filename}
                    </Link>
                  ) : (
                    <span className="truncate text-zinc-400">{a.filename === 'N/A' ? 'Deleted document' : a.filename}</span>
                  );
                return (
                  <tr key={a.id} className="align-top hover:bg-white/[0.02]">
                    <td
                      className="whitespace-nowrap py-2.5 pl-4 text-zinc-500"
                      title={Number.isNaN(when.getTime()) ? undefined : when.toLocaleString()}
                    >
                      <time dateTime={Number.isNaN(when.getTime()) ? undefined : when.toISOString()}>{ago(a.timestamp)}</time>
                    </td>
                    <td className="hidden truncate py-2.5 pr-3 text-zinc-300 sm:table-cell">{a.operator}</td>
                    <td className={clsx('hidden truncate py-2.5 pr-3 md:table-cell', act.tone ?? 'text-zinc-300')}>{act.label}</td>
                    <td className="py-2.5 pr-4">
                      <div className="flex min-w-0 flex-col">
                        {doc}
                        <span className="truncate text-[12px] text-zinc-500 md:hidden">
                          <span className="sm:hidden">{a.operator} · </span>
                          <span className={act.tone}>{act.label}</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {more && !logs.isLoading && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setLimit((l) => l + STEP)}
            disabled={logs.isFetching}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-3 text-[13px] text-zinc-300 hover:border-white/20 disabled:opacity-60"
          >
            {logs.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Load older entries
          </button>
        </div>
      )}
    </>
  );
}
