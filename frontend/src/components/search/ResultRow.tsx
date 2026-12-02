'use client';

import React from 'react';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { ago } from '@/lib/time';

/** One search hit, normalised from either the keyword (/api/search) or the semantic (/api/search/semantic) endpoint. */
export interface Hit {
  id: string;
  kind: 'file' | 'web';
  title: string;
  url?: string;
  category: string | null;
  createdAt?: string;
  snippet: string;
  /** cosine similarity of the closest passage, 0..1 (semantic search only) */
  similarity?: number;
}

export function categoryLabel(c: string | null | undefined): string {
  const s = (c || 'unknown').replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * The keyword endpoint wraps matched terms in <mark>. The rest is raw document text, so render it as text
 * (React escapes it) and turn only the <mark> pairs into elements — no innerHTML.
 */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(<mark>[\s\S]*?<\/mark>)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('<mark>') ? (
          <mark key={i} className="rounded-sm bg-[#2997ff]/20 px-0.5 text-zinc-100">
            {p.slice(6, -7)}
          </mark>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </>
  );
}

export function ResultRow({
  hit,
  picked,
  canPick,
  onToggle,
}: {
  hit: Hit;
  picked: boolean;
  canPick: boolean;
  onToggle: () => void;
}) {
  const meta = [
    hit.kind === 'web' ? 'Web page' : categoryLabel(hit.category),
    hit.createdAt ? ago(hit.createdAt) : null,
  ].filter(Boolean);

  return (
    <li className="flex gap-3 px-4 py-3 hover:bg-white/[0.02]">
      <div className="w-4 shrink-0 pt-0.5">
        {hit.kind === 'file' && (
          <input
            type="checkbox"
            checked={picked}
            disabled={!picked && !canPick}
            onChange={onToggle}
            aria-label={`Ask questions about ${hit.title}`}
            className="accent-[#2997ff] disabled:opacity-40"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3">
          {hit.kind === 'file' ? (
            <Link href={`/documents/${hit.id}`} className="min-w-0 truncate text-[13px] text-zinc-100 hover:text-white hover:underline">
              {hit.title}
            </Link>
          ) : (
            <a
              href={hit.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 items-center gap-1 truncate text-[13px] text-zinc-100 hover:text-white hover:underline"
            >
              <span className="truncate">{hit.title}</span>
              <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
          <span className="ml-auto shrink-0 whitespace-nowrap text-[12px] text-zinc-500">
            {meta.join(' · ')}
            {hit.similarity !== undefined && (
              <span
                className="tabular ml-2 text-zinc-500"
                title="Cosine similarity between your query and the closest passage, from 0 to 1"
              >
                similarity {hit.similarity.toFixed(2)}
              </span>
            )}
          </span>
        </div>
        {hit.snippet && (
          <p className="mt-1 line-clamp-3 text-[12px] leading-relaxed text-zinc-400">
            <Snippet text={hit.snippet} />
          </p>
        )}
      </div>
    </li>
  );
}
