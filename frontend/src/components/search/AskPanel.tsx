'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';

export const MAX_ASK_DOCS = 20;

interface Citation {
  document_id: string;
  filename: string;
  field_key?: string | null;
  quote: string;
  /** set by the API when the quote's wording is found in the document's own text */
  verified?: boolean;
}

interface Turn {
  question: string;
  answer?: string;
  citations?: Citation[];
  error?: string;
  answeredBy?: string;
  latencyMs?: number;
}

/** Who wrote the answer, in words: "primary:gemini-3.8-flash" -> "Gemini (gemini-3.8-flash)". */
export function describeAnswerer(by?: string): string {
  if (!by) return '';
  const [kind, model] = by.includes(':') ? [by.slice(0, by.indexOf(':')), by.slice(by.indexOf(':') + 1)] : [by, ''];
  const name: Record<string, string> = {
    primary: 'Gemini',
    groq: 'Groq',
    secondary_groq: 'Groq',
    local: 'Ollama',
    tertiary: 'Ollama',
    cache: 'a saved answer to the same question',
    'local-extractive': "Quorum's built-in search (no AI provider was available)",
  };
  const who = name[kind] ?? kind;
  return model ? `${who} (${model})` : who;
}

export function AskPanel({
  picked,
  onRemove,
  onClear,
}: {
  picked: { id: string; title: string }[];
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [draft, setDraft] = useState('');

  const ask = useMutation({
    mutationFn: (question: string) => {
      const history = turns
        .filter((t) => t.answer)
        .flatMap((t) => [
          { role: 'user', content: t.question },
          { role: 'assistant', content: t.answer as string },
        ]);
      return api.askRag(
        picked.map((p) => p.id),
        question,
        sessionId,
        history,
      );
    },
    onMutate: (question) => setTurns((t) => [...t, { question }]),
    onSuccess: (res) => {
      setSessionId(res.session_id);
      setTurns((t) => {
        const copy = [...t];
        copy[copy.length - 1] = {
          ...copy[copy.length - 1],
          answer: res.answer,
          citations: res.citations as Citation[],
          answeredBy: res.answered_by,
          latencyMs: res.latency_ms,
        };
        return copy;
      });
    },
    onError: (e) =>
      setTurns((t) => {
        const copy = [...t];
        copy[copy.length - 1] = { ...copy[copy.length - 1], error: e instanceof Error ? e.message : 'Could not get an answer' };
        return copy;
      }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draft.trim();
    if (!q || !picked.length || ask.isPending) return;
    setDraft('');
    ask.mutate(q);
  };

  const reset = () => {
    setTurns([]);
    setSessionId(undefined);
  };

  return (
    <section aria-labelledby="ask-title" className="self-start rounded-xl border border-white/[0.06] bg-[#0a0a0a] lg:sticky lg:top-6">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <h2 id="ask-title" className="text-[13px] font-medium text-zinc-200">
          Ask the selected documents
        </h2>
        <span className="tabular text-[12px] text-zinc-500">
          {picked.length} of {MAX_ASK_DOCS}
        </span>
      </div>

      {picked.length === 0 ? (
        <p className="px-4 py-4 text-[13px] leading-relaxed text-zinc-500">
          Tick results to ask a question about them. Answers quote the documents, and each quote is checked against the
          document&apos;s text.
        </p>
      ) : (
        <div className="border-b border-white/[0.06] px-4 py-3">
          <ul className="flex flex-wrap gap-1.5" aria-label="Selected documents">
            {picked.map((p) => (
              <li key={p.id} className="flex max-w-full items-center gap-1 rounded-md border border-white/[0.08] py-0.5 pl-2 pr-0.5 text-[12px] text-zinc-300">
                <span className="truncate">{p.title}</span>
                <button
                  type="button"
                  onClick={() => onRemove(p.id)}
                  aria-label={`Remove ${p.title}`}
                  className="rounded p-0.5 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={onClear} className="mt-2 text-[12px] text-zinc-500 hover:text-zinc-200">
            Clear selection
          </button>
        </div>
      )}

      {turns.length > 0 && (
        <ol className="max-h-[28rem] space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
          {turns.map((t, i) => (
            <li key={i} className="space-y-2">
              <p className="text-[13px] font-medium text-zinc-100">{t.question}</p>
              {t.error ? (
                <p className="text-[13px] text-[#ff6961]">{t.error}</p>
              ) : t.answer === undefined ? (
                <p className="inline-flex items-center gap-1.5 text-[12px] text-zinc-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Reading {picked.length} document
                  {picked.length === 1 ? '' : 's'}
                </p>
              ) : (
                <>
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-zinc-300">{t.answer}</p>
                  {t.answeredBy && (
                    <p className="text-[12px] text-zinc-500">
                      Answered by {describeAnswerer(t.answeredBy)}
                      {t.latencyMs !== undefined && <span className="tabular"> · {(t.latencyMs / 1000).toFixed(1)} s</span>}
                    </p>
                  )}
                  {!!t.citations?.length && (
                    <ul className="space-y-2 border-l border-white/[0.08] pl-3">
                      {t.citations.map((c, j) => (
                        <li key={j} className="text-[12px]">
                          {c.document_id ? (
                            <Link href={`/documents/${c.document_id}`} className="text-[#2997ff] underline decoration-[#2997ff]/40 underline-offset-2 hover:decoration-[#2997ff]">
                              {c.filename}
                            </Link>
                          ) : (
                            <span className="text-zinc-300">{c.filename}</span>
                          )}
                          {c.quote && <q className="mt-0.5 block text-zinc-400">{c.quote}</q>}
                          {c.verified !== undefined && (
                            <span className={clsx('mt-1 inline-flex items-center gap-1.5', c.verified ? 'text-[#30d158]' : 'text-[#ffb340]')}>
                              <span className={clsx('h-1.5 w-1.5 rounded-full', c.verified ? 'bg-[#30d158]' : 'bg-[#ff9f0a]')} />
                              {c.verified ? 'Quote found in the document' : 'Quote not found word for word, check it'}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={submit} className="space-y-2 border-t border-white/[0.06] px-4 py-3">
        <label htmlFor="ask-input" className="sr-only">
          Question about the selected documents
        </label>
        <textarea
          id="ask-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          disabled={!picked.length}
          rows={2}
          placeholder={picked.length ? 'What is the total on each invoice?' : 'Select documents first'}
          className="w-full resize-none rounded-md border border-white/[0.08] bg-transparent px-2.5 py-2 text-[13px] text-white placeholder:text-zinc-500 focus:border-[#2997ff]/60 focus:outline-none disabled:opacity-50"
        />
        <div className="flex items-center justify-between">
          {turns.length > 0 ? (
            <button type="button" onClick={reset} className="text-[12px] text-zinc-500 hover:text-zinc-200">
              Clear conversation
            </button>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={!draft.trim() || !picked.length || ask.isPending}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90 disabled:opacity-40"
          >
            {ask.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Ask
          </button>
        </div>
      </form>
    </section>
  );
}
