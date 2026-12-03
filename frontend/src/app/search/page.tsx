'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'react-hot-toast';
import { clsx } from 'clsx';
import { Bookmark, Download, Loader2, Search, Trash2 } from 'lucide-react';
import { api, type BookmarkResponse } from '@/lib/api';
import { ResultRow, type Hit } from '@/components/search/ResultRow';
import { AskPanel, MAX_ASK_DOCS } from '@/components/search/AskPanel';
import { ago } from '@/lib/time';

type Mode = 'keyword' | 'semantic';

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: 'keyword', label: 'Keyword', hint: 'Matches the words in each document, then ranks close passages higher.' },
  { key: 'semantic', label: 'Meaning', hint: 'Finds passages closest in meaning, even when the wording differs.' },
];

const CATEGORIES = [
  { key: '', label: 'All types' },
  { key: 'INVOICE', label: 'Invoices' },
  { key: 'PURCHASE_ORDER', label: 'Purchase orders' },
  { key: 'RFQ', label: 'RFQs' },
  { key: 'CONTRACT', label: 'Contracts' },
  { key: 'COMPLIANCE', label: 'Compliance' },
];

function Panel({ title, action, children }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
      <div className="flex min-h-[45px] flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <h2 className="min-w-0 truncate text-[13px] font-medium text-zinc-200">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function SearchInner() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();

  // The URL holds the submitted search so it can be shared, bookmarked and navigated with back/forward.
  const q = (params.get('q') ?? '').trim();
  const mode: Mode = params.get('mode') === 'semantic' ? 'semantic' : 'keyword';
  const category = params.get('category') ?? '';

  const [draft, setDraft] = useState(q);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);
  const [bookmarkName, setBookmarkName] = useState('');
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  useEffect(() => setDraft(q), [q]);

  // Suggestions come from earlier searches and file names; debounce so we do not call on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setTyped(draft.trim()), 200);
    return () => clearTimeout(t);
  }, [draft]);

  const go = (next: { q?: string; mode?: Mode; category?: string }) => {
    const p = new URLSearchParams();
    const nq = (next.q ?? q).trim();
    const nm = next.mode ?? mode;
    const nc = next.category ?? category;
    if (nq) p.set('q', nq);
    if (nm !== 'keyword') p.set('mode', nm);
    if (nc) p.set('category', nc);
    const s = p.toString();
    router.replace(s ? `/search?${s}` : '/search', { scroll: false });
  };

  const results = useQuery({
    queryKey: ['search', mode, q, category],
    enabled: q.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Hit[]> => {
      if (mode === 'semantic') {
        const rows = await api.semanticSearch(q, category || undefined, 20);
        return rows.map((r) => ({
          id: r.id,
          kind: 'file',
          title: r.filename,
          category: r.category,
          snippet: r.excerpt,
          similarity: r.confidence_score,
        }));
      }
      const rows = await api.searchMetadata(q, category || undefined);
      return rows.map((r) => ({
        id: r.id,
        kind: r.type === 'web' ? 'web' : 'file',
        title: r.filename,
        url: r.url,
        category: r.category,
        createdAt: r.created_at,
        snippet: r.snippet ?? r.excerpt ?? '',
      }));
    },
  });

  // The keyword endpoint does not apply the type filter when there is a query, so apply it here as well.
  const hits = (results.data ?? []).filter((h) => !category || h.category === category);

  const { data: suggestions = [] } = useQuery({
    queryKey: ['search-suggest', typed],
    queryFn: () => api.searchSuggestions(typed),
    enabled: typed.length > 1 && typed !== q,
    staleTime: 60_000,
  });

  const { data: bookmarks = [] } = useQuery({ queryKey: ['bookmarks'], queryFn: api.listBookmarks });

  // One-click starting points taken from the user's own documents, so they always return something.
  const { data: vendorNames = [] } = useQuery({
    queryKey: ['spend-by-vendor', 90],
    queryFn: () => api.getSpendByVendor(90),
    enabled: !q,
    staleTime: 60_000,
    select: (rows) => [...new Set(rows.map((r) => r.vendor_name))],
  });
  const examples = vendorNames.length ? [...vendorNames.slice(0, 3), 'total due'] : [];

  const saveBookmark = useMutation({
    mutationFn: () => api.createBookmark(bookmarkName.trim() || q, q, { mode, category }),
    onSuccess: () => {
      toast.success('Search saved');
      setSaving(false);
      setBookmarkName('');
      queryClient.invalidateQueries({ queryKey: ['bookmarks'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not save the search'),
  });

  const deleteBookmark = useMutation({
    mutationFn: (id: string) => api.deleteBookmark(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not delete the saved search'),
  });

  const applyBookmark = (b: BookmarkResponse) => {
    const f = (b.filters ?? {}) as { mode?: string; category?: string };
    go({ q: b.query_text, mode: f.mode === 'semantic' ? 'semantic' : 'keyword', category: typeof f.category === 'string' ? f.category : '' });
  };

  const exportResults = async (format: 'csv' | 'pdf') => {
    setExporting(format);
    try {
      download(await api.exportSearchResults(q, format), `quorum-search.${format}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  const toggle = (h: Hit) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(h.id)) next.delete(h.id);
      else if (next.size < MAX_ASK_DOCS) next.set(h.id, h.title);
      return next;
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    go({ q: draft });
  };

  const currentMode = MODES.find((m) => m.key === mode) ?? MODES[0];
  const canExport = mode === 'keyword' && !category && hits.length > 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <form role="search" onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[12rem] flex-1">
          <span className="sr-only">Search documents</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            list="search-suggestions"
            autoComplete="off"
            placeholder={mode === 'semantic' ? 'late payment penalty' : 'Vendor name, invoice number, a phrase'}
            className="h-9 w-full rounded-md border border-white/[0.08] bg-[#0a0a0a] pl-8 pr-3 text-[13px] text-white placeholder:text-zinc-500 focus:border-[#2997ff]/60 focus:outline-none"
          />
          <datalist id="search-suggestions">
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label>
          <span className="sr-only">Document type</span>
          <select
            value={category}
            onChange={(e) => go({ category: e.target.value })}
            className="h-9 rounded-md border border-white/[0.08] bg-[#0a0a0a] px-2.5 text-[13px] text-zinc-300 focus:border-[#2997ff]/60 focus:outline-none"
          >
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="h-9 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90">
          Search
        </button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div role="tablist" aria-label="Search method" className="flex gap-1">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={mode === m.key}
              onClick={() => go({ mode: m.key })}
              className={clsx(
                'h-8 rounded-md px-3 text-[13px] transition-colors',
                mode === m.key ? 'bg-white/[0.09] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-zinc-500">{currentMode.hint}</p>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {!q ? (
            <Panel title="Saved searches">
              {bookmarks.length === 0 ? (
                <div className="px-4 py-6">
                  <p className="text-[13px] leading-relaxed text-zinc-500">
                    Search the text of every document you can see. Results open the document, and you can tick a few to ask
                    a question about them. Searches you save appear here.
                  </p>
                  {examples.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <span className="text-[12px] text-zinc-500">Try</span>
                      {examples.map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => go({ q: ex })}
                          className="rounded-full border border-white/10 px-3 py-1 text-[12px] text-zinc-300 hover:border-white/20 hover:bg-white/[0.04] hover:text-white"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.04]">
                  {bookmarks.map((b) => (
                    <li key={b.id} className="flex items-center gap-2 px-4 py-2.5 hover:bg-white/[0.02]">
                      <button type="button" onClick={() => applyBookmark(b)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] text-zinc-100">{b.name || b.query_text}</span>
                        <span className="block truncate text-[12px] text-zinc-500">
                          {b.query_text}
                          {b.created_at && ` · saved ${ago(b.created_at)}`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteBookmark.mutate(b.id)}
                        aria-label={`Delete saved search ${b.name || b.query_text}`}
                        className="rounded-md p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-[#ff6961]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ) : (
            <Panel
              title={
                results.isLoading ? (
                  <>Searching for &ldquo;{q}&rdquo;</>
                ) : (
                  <>
                    <span className="tabular">{hits.length}</span> result{hits.length === 1 ? '' : 's'} for &ldquo;{q}&rdquo;
                  </>
                )
              }
              action={
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSaving(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 text-[13px] text-zinc-300 hover:border-white/20"
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save
                  </button>
                  {canExport &&
                    (['csv', 'pdf'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => exportResults(f)}
                        disabled={exporting !== null}
                        aria-label={`Export results as ${f.toUpperCase()}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 text-[13px] text-zinc-300 hover:border-white/20 disabled:opacity-40"
                      >
                        {exporting === f ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {f.toUpperCase()}
                      </button>
                    ))}
                </div>
              }
            >
              {results.isLoading ? (
                <div className="flex justify-center py-16">
                  <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Searching" />
                </div>
              ) : results.isError ? (
                <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                  <p className="text-[13px] text-zinc-300">
                    Search failed{results.error instanceof Error ? `: ${results.error.message}` : '.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => results.refetch()}
                    className="h-8 rounded-md border border-white/[0.08] px-2.5 text-[13px] text-zinc-300 hover:border-white/20"
                  >
                    Try again
                  </button>
                </div>
              ) : hits.length === 0 ? (
                <div className="px-4 py-12 text-center">
                  <p className="text-[14px] text-zinc-300">Nothing matched.</p>
                  <p className="mt-1 text-[12px] text-zinc-500">
                    {mode === 'keyword'
                      ? 'Try Meaning, which matches passages by sense rather than exact words.'
                      : category
                        ? 'Try all document types, or Keyword for exact names and numbers.'
                        : 'Try Keyword for exact names and numbers.'}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.04]">
                  {hits.map((h) => (
                    <ResultRow
                      key={`${h.kind}-${h.id}`}
                      hit={h}
                      picked={picked.has(h.id)}
                      canPick={picked.size < MAX_ASK_DOCS}
                      onToggle={() => toggle(h)}
                    />
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>

        <AskPanel
          picked={[...picked].map(([id, title]) => ({ id, title }))}
          onRemove={(id) =>
            setPicked((prev) => {
              const next = new Map(prev);
              next.delete(id);
              return next;
            })
          }
          onClear={() => setPicked(new Map())}
        />
      </div>

      <Dialog.Root open={saving} onOpenChange={setSaving}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
          <Dialog.Content className="fixed left-1/2 top-1/3 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-white/[0.08] bg-[#0c0c0e] p-5 text-white">
            <Dialog.Title className="text-[16px] font-semibold">Save this search</Dialog.Title>
            <Dialog.Description className="mt-1 text-[13px] text-zinc-400">
              &ldquo;{q}&rdquo; with {currentMode.label.toLowerCase()} search
              {category ? ` in ${CATEGORIES.find((c) => c.key === category)?.label.toLowerCase() ?? category}` : ''}.
            </Dialog.Description>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveBookmark.mutate();
              }}
            >
              <label htmlFor="bookmark-name" className="mt-4 block text-[12px] text-zinc-400">
                Name
              </label>
              <input
                id="bookmark-name"
                value={bookmarkName}
                onChange={(e) => setBookmarkName(e.target.value)}
                placeholder={q}
                autoFocus
                className="mt-1.5 h-9 w-full rounded-md border border-white/[0.08] bg-transparent px-2.5 text-[13px] text-white placeholder:text-zinc-500 focus:border-[#2997ff]/60 focus:outline-none"
              />
              <div className="mt-5 flex justify-end gap-2">
                <Dialog.Close className="h-9 rounded-md px-3 text-[13px] text-zinc-300 hover:bg-white/[0.06]">Cancel</Dialog.Close>
                <button
                  type="submit"
                  disabled={saveBookmark.isPending}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90 disabled:opacity-60"
                >
                  {saveBookmark.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Save
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchInner />
    </Suspense>
  );
}
