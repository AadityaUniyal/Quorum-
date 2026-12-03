'use client';

import React, { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';
import { api, type CrawledPage } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { ago, serverDate } from '@/lib/time';
import { Panel, Stat } from '@/components/benchmarks/surface';
import { PagesTable, hostOf } from '@/components/crawl/PagesTable';

/** POST /api/crawl is limited to these roles on the server (backend/app/routes/crawl.py). */
const CAN_CRAWL = new Set(['ADMIN', 'OPERATOR']);
const DEPTHS = [1, 2, 3] as const;
const FAST_POLL_MS = 5 * 60 * 1000;

interface Submission {
  url: string;
  host: string;
  depth: number;
  at: string; // ISO, client clock
}

export default function WebSourcesPage() {
  const role = useAuthStore((s) => s.user?.role ?? '');
  const isGuest = useAuthStore((s) => !!s.user?.is_guest);
  // Guests are blocked by the API too: a crawl fetches other people's sites and outlives a one-day workspace.
  const canCrawl = CAN_CRAWL.has(role.toUpperCase()) && !isGuest;
  const urlId = useId();
  const depthId = useId();
  const helpId = useId();

  const [url, setUrl] = useState('');
  const [depth, setDepth] = useState<number>(2);
  const [submitted, setSubmitted] = useState<Submission[]>([]);

  const pagesQuery = useQuery<CrawledPage[]>({
    queryKey: ['crawledPages'],
    queryFn: api.getCrawledPages,
    // Crawls run in the background with no progress endpoint; poll faster for a few minutes after one is queued.
    refetchInterval: () => (submitted.some((s) => Date.now() - new Date(s.at).getTime() < FAST_POLL_MS) ? 5000 : 30000),
  });
  const pages = useMemo(() => pagesQuery.data ?? [], [pagesQuery.data]);

  const start = useMutation({
    mutationFn: (v: { url: string; depth: number }) => api.startCrawl(v.url, v.depth),
    onSuccess: (_, v) => {
      setSubmitted((s) => [{ url: v.url, host: hostOf(v.url), depth: v.depth, at: new Date().toISOString() }, ...s]);
      setUrl('');
      toast.success(`Crawl queued for ${hostOf(v.url)}`);
      pagesQuery.refetch();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not start the crawl'),
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = url.trim();
    if (!/^https?:\/\/\S+$/i.test(value)) {
      toast.error('Enter a full address starting with http:// or https://');
      return;
    }
    start.mutate({ url: value, depth });
  };

  const sites = useMemo(() => new Set(pages.map((p) => hostOf(p.url))).size, [pages]);
  const lastFetched = useMemo(
    () =>
      pages.reduce<string | null>((best, p) => {
        if (!best) return p.last_crawled_at;
        return serverDate(p.last_crawled_at) > serverDate(best) ? p.last_crawled_at : best;
      }, null),
    [pages],
  );

  /** Pages from a submitted site fetched since it was queued: the only progress signal the API offers. */
  const savedSince = (s: Submission) => {
    const t = new Date(s.at).getTime();
    return pages.filter((p) => hostOf(p.url) === s.host && serverDate(p.last_crawled_at).getTime() >= t).length;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <Panel title="Crawl a site">
        <form onSubmit={onSubmit} className="space-y-3 px-4 py-4" aria-describedby={helpId}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor={urlId} className="text-[12px] text-zinc-500">
                Start address
              </label>
              <input
                id={urlId}
                type="url"
                required
                inputMode="url"
                autoComplete="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/invoices"
                disabled={!canCrawl}
                className="h-9 w-full rounded-md border border-white/[0.08] bg-transparent px-3 text-[13px] text-white placeholder:text-zinc-500 focus:border-white/25 focus:outline-none disabled:opacity-50"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={depthId} className="text-[12px] text-zinc-500">
                Link depth
              </label>
              <select
                id={depthId}
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
                disabled={!canCrawl}
                className="h-9 rounded-md border border-white/[0.08] bg-[#0a0a0a] px-2 text-[13px] text-zinc-200 focus:border-white/25 focus:outline-none disabled:opacity-50 sm:w-40"
              >
                {DEPTHS.map((d) => (
                  <option key={d} value={d}>
                    {d} {d === 1 ? 'link' : 'links'} deep
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={!canCrawl || start.isPending}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90 disabled:opacity-50"
            >
              {start.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Start crawl
            </button>
          </div>
          <p id={helpId} className="text-[12px] leading-relaxed text-zinc-500">
            Fetches HTML pages on the same domain, plus any listed in its sitemap.xml, and skips anything robots.txt disallows.
            Page text is indexed so it shows up in{' '}
            <Link href="/search" className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
              Search
            </Link>
            . PDFs and other files linked from those pages are not downloaded; upload them to have them checked.
          </p>
          {!canCrawl && (
            <p className="text-[12px] text-[#ff9f0a]">
              {isGuest
                ? 'Guest workspaces cannot start crawls. Create an account from the banner at the top to crawl a site.'
                : 'Only admins and operators can start a crawl. You can still browse what has been indexed.'}
            </p>
          )}
        </form>
      </Panel>

      {submitted.length > 0 && (
        <Panel title="Queued from this tab" action={<span className="text-[12px] text-zinc-500">cleared when you leave the page</span>}>
          <ul className="divide-y divide-white/[0.04]">
            {submitted.map((s) => {
              const n = savedSince(s);
              return (
                <li key={s.at} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[13px]">
                  <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', n ? 'bg-[#30d158]' : 'bg-[#2997ff]')} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-zinc-200" title={s.url}>
                    {s.url}
                  </span>
                  <span className="text-zinc-500">depth {s.depth}</span>
                  <span className={clsx('tabular', n ? 'text-[#30d158]' : 'text-zinc-400')}>
                    {n ? `${n} page${n === 1 ? '' : 's'} fetched since` : 'Queued'}
                  </span>
                  <span className="w-28 text-right text-[12px] text-zinc-500">{ago(s.at)}</span>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-white/[0.06] px-4 py-3 text-[12px] text-zinc-500">
            The server reports when a crawl is queued, not when it finishes. The count is pages from that site fetched since
            you queued it; pages that fail to load or are not HTML are skipped and not counted.
          </p>
        </Panel>
      )}

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Pages indexed" value={pagesQuery.isLoading ? '–' : pages.length} />
        <Stat label="Sites" value={pagesQuery.isLoading ? '–' : sites} />
        <Stat
          label="Last page fetched"
          value={<span className="text-[20px]">{lastFetched ? ago(lastFetched) : 'never'}</span>}
        />
      </dl>

      <PagesTable pages={pages} loading={pagesQuery.isLoading} error={pagesQuery.error} />
    </div>
  );
}
