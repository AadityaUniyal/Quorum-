'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'react-hot-toast';
import { clsx } from 'clsx';
import { Download, FileUp, Loader2, Search, Trash2 } from 'lucide-react';
import { api, type DocumentSimpleResponse } from '@/lib/api';
import { docStatus } from '@/components/document/fields';
import { useUploadDialog } from '@/components/layout/useUploadDialog';
import { ago, serverDate } from '@/lib/time';

const PAGE = 50;
const FILTERS = [
  { key: '', label: 'All' },
  { key: 'AWAITING_REVIEW', label: 'Needs review' },
  { key: 'PROCESSED', label: 'Verified' },
  { key: 'PROCESSING', label: 'Processing' },
  { key: 'FAILED', label: 'Failed' },
] as const;

function toCsv(rows: DocumentSimpleResponse[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['id', 'filename', 'category', 'status', 'consensus_score', 'uploaded_utc'];
  const body = rows.map((d) => [d.id, d.filename, d.category, d.status, d.consensus_score, serverDate(d.created_at).toISOString()].map(esc).join(','));
  return [head.join(','), ...body].join('\n');
}

export default function DocumentsPage() {
  const queryClient = useQueryClient();
  const openUpload = useUploadDialog((s) => s.setOpen);
  const [status, setStatus] = useState<string>('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);

  const list = useInfiniteQuery({
    queryKey: ['documents', 'library', status],
    queryFn: ({ pageParam }) => api.listDocuments(undefined, status || undefined, pageParam, PAGE),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === PAGE ? all.length * PAGE : undefined),
    refetchInterval: 10000,
  });
  const docs = useMemo(() => list.data?.pages.flat() ?? [], [list.data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? docs.filter((d) => d.filename.toLowerCase().includes(needle)) : docs;
  }, [docs, q]);

  const remove = useMutation({
    mutationFn: (ids: string[]) => api.bulkDeleteDocuments(ids),
    onSuccess: (_, ids) => {
      toast.success(`Deleted ${ids.length} document${ids.length === 1 ? '' : 's'}`);
      setPicked(new Set());
      setConfirming(false);
      for (const k of ['documents', 'review-queue', 'kpis', 'charts', 'audit-logs']) queryClient.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not delete'),
  });

  const allPicked = shown.length > 0 && shown.every((d) => picked.has(d.id));
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(shown.map((d) => d.id)));
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(shown)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'quorum-documents.csv' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={status === f.key}
              type="button"
              onClick={() => {
                setStatus(f.key);
                setPicked(new Set());
              }}
              className={clsx(
                'h-8 rounded-md px-3 text-[13px] transition-colors',
                status === f.key ? 'bg-white/[0.09] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="relative">
            <span className="sr-only">Filter by file name</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="File name"
              className="h-8 w-44 rounded-md border border-white/[0.08] bg-transparent pl-8 pr-2 text-[13px] text-white placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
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

      {picked.size > 0 && (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[13px]">
          <span className="tabular text-zinc-300">{picked.size} selected</span>
          <button type="button" onClick={() => setPicked(new Set())} className="text-zinc-500 hover:text-zinc-200">
            Clear
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[#ff6961] hover:bg-[#ff453a]/10"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
        {list.isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
          </div>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-[14px] text-zinc-300">{docs.length ? 'No documents match.' : 'No documents yet.'}</p>
            {!docs.length && (
              <button
                type="button"
                onClick={() => openUpload(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90"
              >
                <FileUp className="h-4 w-4" /> Upload documents
              </button>
            )}
          </div>
        ) : (
          <table className="w-full table-fixed text-[13px]">
            <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
              <tr>
                <th className="w-10 py-2.5 pl-4">
                  <input type="checkbox" checked={allPicked} onChange={toggleAll} aria-label="Select all shown" className="accent-[#2997ff]" />
                </th>
                <th className="py-2.5 font-normal">Name</th>
                <th className="hidden w-28 py-2.5 font-normal sm:table-cell">Type</th>
                <th className="w-36 py-2.5 font-normal">Status</th>
                <th className="hidden w-40 py-2.5 pr-4 text-right font-normal md:table-cell">Uploaded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {shown.map((d) => {
                const s = docStatus(d.status);
                return (
                  <tr key={d.id} className={clsx('group hover:bg-white/[0.02]', picked.has(d.id) && 'bg-[#2997ff]/[0.05]')}>
                    <td className="py-2.5 pl-4">
                      <input
                        type="checkbox"
                        checked={picked.has(d.id)}
                        onChange={() => toggle(d.id)}
                        aria-label={`Select ${d.filename}`}
                        className="accent-[#2997ff]"
                      />
                    </td>
                    <td className="py-2.5 pr-4">
                      <Link href={`/documents/${d.id}`} className="block truncate text-zinc-100 group-hover:text-white">
                        {d.filename}
                      </Link>
                    </td>
                    <td className="hidden py-2.5 capitalize text-zinc-400 sm:table-cell">
                      {(d.category || 'unknown').replace(/_/g, ' ').toLowerCase()}
                    </td>
                    <td className="py-2.5">
                      <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap', s.tone)}>
                        <span className={clsx('h-1.5 w-1.5 rounded-full', s.dot)} />
                        {s.label}
                      </span>
                    </td>
                    <td className="hidden whitespace-nowrap py-2.5 pr-4 text-right text-zinc-500 md:table-cell">{ago(d.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {list.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => list.fetchNextPage()}
            disabled={list.isFetchingNextPage}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-3 text-[13px] text-zinc-300 hover:border-white/20"
          >
            {list.isFetchingNextPage && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Load more
          </button>
        </div>
      )}

      <Dialog.Root open={confirming} onOpenChange={setConfirming}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
          <Dialog.Content className="fixed left-1/2 top-1/3 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-white/[0.08] bg-[#0c0c0e] p-5 text-white">
            <Dialog.Title className="text-[16px] font-semibold">
              Delete {picked.size} document{picked.size === 1 ? '' : 's'}?
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-[13px] leading-relaxed text-zinc-400">
              The files, their extracted fields and review history are removed. This cannot be undone.
            </Dialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close className="h-9 rounded-md px-3 text-[13px] text-zinc-300 hover:bg-white/[0.06]">Cancel</Dialog.Close>
              <button
                type="button"
                onClick={() => remove.mutate([...picked])}
                disabled={remove.isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#ff453a] px-4 text-[13px] font-medium text-white hover:bg-[#ff5c52] disabled:opacity-60"
              >
                {remove.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Delete
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
