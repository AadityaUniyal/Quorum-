'use client';

import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, Loader2, Search } from 'lucide-react';
import type { CrawledPage } from '@/lib/api';
import { ago, serverDate } from '@/lib/time';

const STEP = 50;

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function toCsv(rows: CrawledPage[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['url', 'title', 'rank', 'last_fetched_utc'];
  const body = rows.map((p) => {
    const d = serverDate(p.last_crawled_at);
    return [p.url, p.title, p.pagerank, Number.isNaN(d.getTime()) ? '' : d.toISOString()].map(esc).join(',');
  });
  return [head.join(','), ...body].join('\n');
}

export function PagesTable({ pages, loading, error }: { pages: CrawledPage[]; loading: boolean; error: unknown }) {
  const [q, setQ] = useState('');
  const [site, setSite] = useState('');
  const [limit, setLimit] = useState(STEP);

  const sites = useMemo(() => [...new Set(pages.map((p) => hostOf(p.url)))].sort(), [pages]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return pages.filter(
      (p) =>
        (!site || hostOf(p.url) === site) &&
        (!needle || p.url.toLowerCase().includes(needle) || (p.title ?? '').toLowerCase().includes(needle)),
    );
  }, [pages, q, site]);

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(shown)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'quorum-web-pages.csv' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-labelledby="pages-title" className="rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <h2 id="pages-title" className="mr-auto text-[13px] font-medium text-zinc-200">
          Indexed pages <span className="tabular text-zinc-500">{pages.length ? `· ${pages.length}` : ''}</span>
        </h2>
        {sites.length > 1 && (
          <label className="flex items-center">
            <span className="sr-only">Site</span>
            <select
              value={site}
              onChange={(e) => {
                setSite(e.target.value);
                setLimit(STEP);
              }}
              className="h-8 max-w-[180px] rounded-md border border-white/[0.08] bg-[#0a0a0a] px-2 text-[13px] text-zinc-300 focus:border-white/25 focus:outline-none"
            >
              <option value="">All sites</option>
              {sites.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="relative">
          <span className="sr-only">Filter by URL or title</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setLimit(STEP);
            }}
            placeholder="URL or title"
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

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Loading pages" />
        </div>
      ) : error ? (
        <p role="alert" className="px-4 py-6 text-[13px] text-[#ff6961]">
          Could not load pages: {error instanceof Error ? error.message : 'unknown error'}
        </p>
      ) : shown.length === 0 ? (
        <p className="px-4 py-12 text-center text-[13px] text-zinc-500">
          {pages.length ? 'No pages match.' : 'Nothing indexed yet. Start a crawl above; pages appear here as they are saved.'}
        </p>
      ) : (
        <>
          <table className="w-full table-fixed text-[13px]">
            <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
              <tr>
                <th scope="col" className="py-2.5 pl-4 font-normal">Page</th>
                <th scope="col" className="hidden w-44 py-2.5 font-normal md:table-cell">Site</th>
                <th scope="col" className="hidden w-20 py-2.5 text-right font-normal sm:table-cell">
                  <abbr title="PageRank over the links between crawled pages. Higher means more of the crawled pages link to it.">
                    Rank
                  </abbr>
                </th>
                <th scope="col" className="w-32 py-2.5 pr-4 text-right font-normal">Fetched</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {shown.slice(0, limit).map((p) => (
                <tr key={p.id} className="group hover:bg-white/[0.02]">
                  <td className="py-2.5 pl-4 pr-4">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex min-w-0 items-center gap-1.5 text-zinc-100 group-hover:text-white"
                    >
                      <span className="truncate">{p.title || p.url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500" aria-label="opens in a new tab" />
                    </a>
                    <span className="block truncate text-[12px] text-zinc-500">{p.url}</span>
                  </td>
                  <td className="hidden truncate py-2.5 pr-4 text-zinc-400 md:table-cell">{hostOf(p.url)}</td>
                  <td className="tabular hidden py-2.5 text-right text-zinc-400 sm:table-cell">{p.pagerank.toFixed(3)}</td>
                  <td className="whitespace-nowrap py-2.5 pr-4 text-right text-zinc-500">{ago(p.last_crawled_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > limit && (
            <div className="flex justify-center border-t border-white/[0.06] py-3">
              <button
                type="button"
                onClick={() => setLimit((l) => l + STEP)}
                className="inline-flex h-8 items-center rounded-md border border-white/[0.08] px-3 text-[13px] text-zinc-300 hover:border-white/20"
              >
                Show more <span className="tabular ml-1 text-zinc-500">({shown.length - limit} left)</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
