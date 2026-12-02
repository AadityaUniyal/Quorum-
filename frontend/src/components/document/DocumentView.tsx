'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { clsx } from 'clsx';
import { Check, Loader2, Pencil, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { api, type ExtractedField } from '@/lib/api';
import { PageCanvas } from './PageCanvas';
import { Verdict } from './Verdict';
import { ago } from '@/lib/time';
import {
  displayValue,
  docStatus,
  fieldLabel,
  fieldReason,
  fieldState,
  fieldValue,
  formatAmount,
  parseLineItems,
  sortFields,
  STATE_META,
} from './fields';

const NEEDS_YOU = new Set(['check', 'flagged', 'missing']);

export function DocumentView({ documentId, mode, onDone }: { documentId: string; mode: 'view' | 'review'; onDone?: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [lockToken, setLockToken] = useState<string | undefined>();
  const [lockError, setLockError] = useState<string | null>(null);

  const { data: doc, isLoading, error } = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api.getDocument(documentId),
    refetchInterval: (q) => (q.state.data && ['INGESTED', 'PROCESSING'].includes(q.state.data.status) ? 2000 : false),
  });
  const { data: audit } = useQuery({
    queryKey: ['formal-audit', documentId, doc?.updated_at],
    queryFn: () => api.getFormalAudit(documentId),
    enabled: !!doc && !['INGESTED', 'PROCESSING'].includes(doc.status),
    retry: false,
  });

  useEffect(() => {
    setSelected(null);
    setEdits({});
    setConfirmed(new Set());
    setEditing(null);
  }, [documentId]);

  // Hold the review lock while the page is open, so two reviewers never overwrite each other.
  const reviewing = mode === 'review' && doc?.status === 'AWAITING_REVIEW';
  useEffect(() => {
    if (!reviewing) return;
    let token: string | undefined;
    let alive = true;
    api
      .lockDocument(documentId)
      .then((r) => {
        token = (r as { lock_token?: string }).lock_token;
        if (alive) {
          setLockToken(token);
          setLockError(null);
        }
      })
      .catch((e) => alive && setLockError(e instanceof Error ? e.message : 'Locked by someone else'));
    const beat = setInterval(() => token && api.heartbeatDocumentLock(documentId, token).catch(() => {}), 60_000);
    return () => {
      alive = false;
      clearInterval(beat);
      if (token) api.unlockDocument(documentId, token).catch(() => {});
    };
  }, [reviewing, documentId]);

  const fields = useMemo(() => sortFields(doc?.fields ?? []), [doc?.fields]);
  const scalar = useMemo(() => fields.filter((f) => f.field_key !== 'line_items'), [fields]);
  const currency = scalar.find((f) => f.field_key === 'currency')?.consensus_value ?? null;
  const lineItems = parseLineItems(fieldValue(fields.find((f) => f.field_key === 'line_items') ?? ({} as ExtractedField)));
  const attention = scalar.filter((f) => NEEDS_YOU.has(fieldState(f)));
  const resolved = attention.filter((f) => confirmed.has(f.field_key) || f.field_key in edits).length;

  const invalidate = () => {
    for (const k of [['document', documentId], ['documents'], ['review-queue'], ['kpis'], ['charts'], ['audit-logs']]) {
      queryClient.invalidateQueries({ queryKey: k });
    }
  };

  const approve = useMutation({
    mutationFn: () =>
      api.submitReview(
        documentId,
        Object.entries(edits).map(([field_key, consensus_value]) => ({ field_key, consensus_value })),
        lockToken,
      ),
    onSuccess: () => {
      toast.success(Object.keys(edits).length ? `Approved with ${Object.keys(edits).length} correction(s)` : 'Approved');
      invalidate();
      onDone?.();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not approve'),
  });
  const reject = useMutation({
    mutationFn: () => api.rejectDocument(documentId),
    onSuccess: () => {
      toast.success('Rejected');
      invalidate();
      onDone?.();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not reject'),
  });
  const reprocess = useMutation({
    mutationFn: () => api.reprocessDocument(documentId),
    onSuccess: () => {
      toast.success('Reprocessing');
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not reprocess'),
  });

  // j / k to move between fields, Enter to confirm, e to edit.
  const listRef = useRef<HTMLDivElement>(null);
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable="true"]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const keys = scalar.map((f) => f.field_key);
      const i = selected ? keys.indexOf(selected) : -1;
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setSelected(keys[Math.min(i + 1, keys.length - 1)] ?? null);
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSelected(keys[Math.max(i - 1, 0)] ?? null);
      } else if (reviewing && selected && e.key === 'Enter') {
        e.preventDefault();
        setConfirmed((s) => new Set(s).add(selected));
      } else if (reviewing && selected && e.key === 'e') {
        e.preventDefault();
        setEditing(selected);
      }
    },
    [scalar, selected, reviewing],
  );
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  useEffect(() => {
    if (selected) listRef.current?.querySelector(`[data-field="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-600" />
      </div>
    );
  }
  if (error || !doc) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <p className="text-[15px] text-zinc-300">This document could not be opened.</p>
        <p className="text-[13px] text-zinc-500">{error instanceof Error ? error.message : 'It may have been deleted.'}</p>
        <button type="button" onClick={() => router.push('/documents')} className="text-[13px] text-[#2997ff] hover:underline">
          Back to documents
        </button>
      </div>
    );
  }

  const st = docStatus(doc.status);
  const busy = ['INGESTED', 'PROCESSING'].includes(doc.status);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* title bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-white/[0.06] px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-white" title={doc.filename}>
            {doc.filename}
          </h2>
          <p className="mt-0.5 flex items-center gap-2 text-[12px] text-zinc-500">
            <span className={clsx('inline-flex items-center gap-1.5', st.tone)}>
              <span className={clsx('h-1.5 w-1.5 rounded-full', st.dot)} />
              {st.label}
            </span>
            <span aria-hidden>·</span>
            <span className="capitalize">{doc.category.replace(/_/g, ' ').toLowerCase()}</span>
            <span aria-hidden>·</span>
            <span>uploaded {ago(doc.created_at)}</span>
          </p>
        </div>
        {!busy && (
          <button
            type="button"
            onClick={() => reprocess.mutate()}
            disabled={reprocess.isPending}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 text-[13px] text-zinc-300 transition-colors hover:border-white/20 hover:text-white disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Re-run checks
          </button>
        )}
      </div>

      {busy ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-500" />
          <p className="text-[14px] text-zinc-300">Reading and checking this document…</p>
          <p className="text-[12px] text-zinc-500">This usually takes a few seconds.</p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px]">
          {/* the page */}
          <div className="min-h-0 overflow-y-auto bg-[#0a0a0a] p-5 lg:p-8">
            <div className="mx-auto max-w-[760px]">
              <PageCanvas
                documentId={doc.id}
                fields={scalar}
                selected={selected}
                onSelect={setSelected}
                fallbackText={doc.ocr_text}
              />
            </div>
          </div>

          {/* what Quorum found */}
          <aside className="flex min-h-0 flex-col border-t border-white/[0.06] lg:border-l lg:border-t-0">
            <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {lockError && (
                <p role="alert" className="rounded-lg border border-[#ff9f0a]/30 bg-[#ff9f0a]/[0.06] px-3 py-2 text-[13px] text-[#ffb340]">
                  {lockError}
                </p>
              )}
              <Verdict smt={audit?.smt_verification} fields={scalar} currency={currency} />

              <section aria-label="Fields">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h3 className="text-[13px] font-medium text-zinc-300">Fields</h3>
                  <span className="text-[11px] text-zinc-600">
                    <kbd className="font-mono">j</kbd>/<kbd className="font-mono">k</kbd> to move
                    {reviewing && (
                      <>
                        , <kbd className="font-mono">↵</kbd> confirm, <kbd className="font-mono">e</kbd> edit
                      </>
                    )}
                  </span>
                </div>
                <ul className="space-y-1">
                  {scalar.map((f) => (
                    <FieldRow
                      key={f.field_key}
                      field={f}
                      currency={currency}
                      selected={selected === f.field_key}
                      onSelect={() => setSelected(f.field_key)}
                      reviewing={reviewing}
                      confirmed={confirmed.has(f.field_key)}
                      edit={edits[f.field_key]}
                      editing={editing === f.field_key}
                      onEdit={() => setEditing(f.field_key)}
                      onCancel={() => setEditing(null)}
                      onSave={(v) => {
                        setEdits((x) => ({ ...x, [f.field_key]: v }));
                        setEditing(null);
                      }}
                      onConfirm={() => setConfirmed((s) => new Set(s).add(f.field_key))}
                    />
                  ))}
                </ul>
              </section>

              {lineItems && lineItems.length > 0 && (
                <section aria-label="Line items">
                  <h3 className="mb-2 px-1 text-[13px] font-medium text-zinc-300">Line items</h3>
                  <div className="overflow-hidden rounded-lg border border-white/[0.06]">
                    <table className="w-full text-[12px]">
                      <thead className="bg-white/[0.02] text-zinc-500">
                        <tr>
                          <th className="px-3 py-2 text-left font-normal">Item</th>
                          <th className="px-2 py-2 text-right font-normal">Qty</th>
                          <th className="px-3 py-2 text-right font-normal">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04] text-zinc-300">
                        {lineItems.map((li, i) => (
                          <tr key={i}>
                            <td className="px-3 py-2">{li.description}</td>
                            <td className="tabular px-2 py-2 text-right">{li.quantity ?? '—'}</td>
                            <td className="tabular px-3 py-2 text-right">
                              {li.total !== undefined ? formatAmount(String(li.total), currency) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {audit?.merkle_provenance?.merkle_root && (
                <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-zinc-600">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Field values are hashed into a Merkle root ({audit.merkle_provenance.merkle_root.slice(0, 12)}…) so any later
                    change to them is detectable in the audit log.
                  </span>
                </p>
              )}
            </div>

            {reviewing && (
              <div className="flex items-center gap-2 border-t border-white/[0.06] bg-black p-3">
                <p className="tabular min-w-0 flex-1 text-[12px] text-zinc-400">
                  {attention.length === 0
                    ? 'Nothing needs you. Approve to finish.'
                    : `${resolved} of ${attention.length} checked`}
                </p>
                <button
                  type="button"
                  onClick={() => reject.mutate()}
                  disabled={reject.isPending || approve.isPending}
                  className="inline-flex h-9 items-center rounded-md px-3 text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => approve.mutate()}
                  disabled={approve.isPending || reject.isPending || resolved < attention.length || !!lockError}
                  title={resolved < attention.length ? 'Confirm or correct every highlighted field first' : undefined}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {approve.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Approve
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function FieldRow({
  field: f,
  currency,
  selected,
  onSelect,
  reviewing,
  confirmed,
  edit,
  editing,
  onEdit,
  onCancel,
  onSave,
  onConfirm,
}: {
  field: ExtractedField;
  currency: string | null;
  selected: boolean;
  onSelect: () => void;
  reviewing: boolean;
  confirmed: boolean;
  edit?: string;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (v: string) => void;
  onConfirm: () => void;
}) {
  const [draft, setDraft] = useState(edit ?? fieldValue(f));
  useEffect(() => setDraft(edit ?? fieldValue(f)), [editing, edit, f]);
  const state = edit !== undefined ? 'corrected' : fieldState(f);
  const meta = STATE_META[state];
  const reason = edit !== undefined ? `Changed from ${displayValue(f, currency)}` : fieldReason(f);
  const needs = NEEDS_YOU.has(fieldState(f)) && edit === undefined;
  const conf = Math.round((f.confidence_score ?? 0) * 100);

  return (
    <li
      data-field={f.field_key}
      onClick={onSelect}
      className={clsx(
        'cursor-pointer rounded-lg border px-3 py-2.5 transition-colors',
        selected ? 'border-[#2997ff]/50 bg-[#2997ff]/[0.06]' : 'border-transparent hover:bg-white/[0.03]',
      )}
    >
      <div className="flex items-center gap-2">
        <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', meta.dot)} aria-hidden />
        <span className="text-[12px] text-zinc-500">{fieldLabel(f.field_key)}</span>
        <span className={clsx('ml-auto text-[11px]', meta.tone)}>
          {confirmed && needs ? 'Confirmed by you' : meta.label}
          {!f.is_modified && edit === undefined && state !== 'missing' && <span className="tabular text-zinc-600"> · {conf}%</span>}
        </span>
      </div>

      {editing ? (
        <form
          className="mt-1.5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(draft.trim());
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onCancel()}
            aria-label={`Correct ${fieldLabel(f.field_key)}`}
            className="tabular h-8 min-w-0 flex-1 rounded-md border border-white/[0.12] bg-black px-2 text-[14px] text-white focus:border-[#2997ff] focus:outline-none"
          />
          <button type="submit" aria-label="Save" className="rounded-md bg-white px-2 text-black">
            <Check className="h-4 w-4" />
          </button>
          <button type="button" onClick={onCancel} aria-label="Cancel" className="rounded-md px-2 text-zinc-400 hover:bg-white/[0.06]">
            <X className="h-4 w-4" />
          </button>
        </form>
      ) : (
        <div className="mt-1 flex items-start gap-2">
          <p
            className={clsx(
              'min-w-0 flex-1 break-words text-[14px]',
              state === 'missing' ? 'text-zinc-600' : 'text-zinc-100',
              /amount|subtotal|tax|total|number/.test(f.field_key) && 'tabular font-mono text-[13px]',
            )}
          >
            {edit !== undefined ? edit : displayValue(f, currency)}
          </p>
          {reviewing && (
            <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
              {needs && !confirmed && (
                <button
                  type="button"
                  onClick={onConfirm}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] px-2 text-[12px] text-zinc-200 hover:border-white/25"
                >
                  <Check className="h-3.5 w-3.5" /> {state === 'missing' ? 'Not on page' : 'Looks right'}
                </button>
              )}
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit ${fieldLabel(f.field_key)}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {reason && <p className="text-pretty mt-1 text-[12px] leading-snug text-zinc-500">{reason}</p>}
      {selected && f.evidence_text && (
        <p className="mt-1.5 rounded-md bg-white/[0.03] px-2 py-1.5 font-mono text-[11px] text-zinc-400">
          <span className="text-zinc-600">printed as </span>
          {f.evidence_text}
        </p>
      )}
    </li>
  );
}
