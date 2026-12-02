'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Panel, Section, Spinner, btnPrimary, btnSecondary, errorText, inputCls } from './ui';

type Row = { term: string; words: string };

const toRows = (d: Record<string, string[]>): Row[] => Object.entries(d).map(([term, words]) => ({ term, words: words.join(', ') }));

function toDict(rows: Row[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    const term = r.term.trim().toLowerCase();
    const words = r.words
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean);
    if (term && words.length) out[term] = [...new Set([...(out[term] ?? []), ...words])];
  }
  return out;
}

function Editor({ initial, canEdit }: { initial: Record<string, string[]>; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>(() => toRows(initial));
  const dirty = JSON.stringify(toDict(rows)) !== JSON.stringify(toDict(toRows(initial)));

  const save = useMutation({
    mutationFn: () => api.updateSynonyms(toDict(rows)),
    onSuccess: () => {
      toast.success('Synonyms saved');
      queryClient.invalidateQueries({ queryKey: ['synonyms'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not save synonyms')),
  });

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  if (!canEdit) {
    const entries = Object.entries(initial);
    return entries.length === 0 ? (
      <p className="px-4 py-6 text-[13px] text-zinc-500">No synonyms configured.</p>
    ) : (
      <dl className="divide-y divide-white/[0.04]">
        {entries.map(([term, words]) => (
          <div key={term} className="grid gap-1 px-4 py-3 sm:grid-cols-[160px_minmax(0,1fr)]">
            <dt className="text-[13px] text-zinc-100">{term}</dt>
            <dd className="text-[13px] text-zinc-400">{words.join(', ')}</dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) save.mutate();
      }}
    >
      <div className="hidden grid-cols-[160px_minmax(0,1fr)_32px] gap-3 border-b border-white/[0.06] px-4 py-2 text-[12px] text-zinc-500 sm:grid">
        <span>Term</span>
        <span>Also matches (comma separated)</span>
      </div>
      {rows.length === 0 && <p className="px-4 py-6 text-[13px] text-zinc-500">No synonyms configured.</p>}
      <ul className="divide-y divide-white/[0.04]">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_32px] gap-2 px-4 py-2.5 sm:grid-cols-[160px_minmax(0,1fr)_32px] sm:gap-3">
            <label className="sr-only" htmlFor={`syn-term-${i}`}>
              Term {i + 1}
            </label>
            <input id={`syn-term-${i}`} value={r.term} onChange={(e) => set(i, { term: e.target.value })} placeholder="invoice" className={inputCls} />
            <label className="sr-only" htmlFor={`syn-words-${i}`}>
              Synonyms for term {i + 1}
            </label>
            <input
              id={`syn-words-${i}`}
              value={r.words}
              onChange={(e) => set(i, { words: e.target.value })}
              placeholder="bill, receipt"
              className={`${inputCls} col-start-1 sm:col-start-auto`}
            />
            <button
              type="button"
              onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
              aria-label={`Remove ${r.term || 'row'}`}
              className="row-start-1 col-start-2 flex h-9 w-8 items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 sm:row-start-auto sm:col-start-auto"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-3">
        <button type="button" onClick={() => setRows((rs) => [...rs, { term: '', words: '' }])} className={btnSecondary}>
          Add term
        </button>
        <div className="flex items-center gap-2">
          {dirty && (
            <button type="button" onClick={() => setRows(toRows(initial))} className="h-9 px-2 text-[13px] text-zinc-400 hover:text-zinc-200">
              Discard
            </button>
          )}
          <button type="submit" disabled={!dirty || save.isPending} className={btnPrimary}>
            {save.isPending && <Spinner />} Save synonyms
          </button>
        </div>
      </div>
    </form>
  );
}

export function SynonymsSection({ canEdit }: { canEdit: boolean }) {
  const q = useQuery({ queryKey: ['synonyms'], queryFn: api.getSynonyms });

  return (
    <Section
      id="synonyms"
      title="Search synonyms"
      description={`When query expansion is on in Search, a term also matches these words. Shared by the whole workspace${
        canEdit ? '.' : '; admins and operators can edit it.'
      }`}
    >
      <Panel>
        {q.isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-600" />
          </div>
        ) : q.isError ? (
          <p className="px-4 py-6 text-[13px] text-[#ff6961]">{errorText(q.error, 'Could not load synonyms')}</p>
        ) : (
          <Editor key={JSON.stringify(q.data ?? {})} initial={q.data ?? {}} canEdit={canEdit} />
        )}
      </Panel>
    </Section>
  );
}
