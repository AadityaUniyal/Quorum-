'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { DocumentView } from '@/components/document/DocumentView';
import { useUploadDialog } from '@/components/layout/useUploadDialog';
import { ago } from '@/lib/time';

function ReviewInner() {
  const router = useRouter();
  const params = useSearchParams();
  const openUpload = useUploadDialog((s) => s.setOpen);
  const selected = params.get('doc_id');

  const { data: queue = [], isLoading } = useQuery({
    queryKey: ['review-queue'],
    queryFn: api.getReviewQueue,
    refetchInterval: 15000,
  });

  const select = (id: string | null) => router.replace(id ? `/review?doc_id=${id}` : '/review', { scroll: false });

  // Open the oldest waiting document when nothing is selected (on wide screens).
  useEffect(() => {
    if (!selected && queue.length && window.matchMedia('(min-width: 1024px)').matches) select(queue[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, queue.length]);

  const next = () => {
    const rest = queue.filter((d) => d.id !== selected);
    select(rest[0]?.id ?? null);
  };

  return (
    <div className="flex h-full min-h-0">
      <section
        aria-label="Review queue"
        className={clsx(
          'flex w-full shrink-0 flex-col border-r border-white/[0.06] lg:w-72',
          selected && 'hidden lg:flex',
        )}
      >
        <div className="flex items-baseline justify-between px-4 py-3">
          <h2 className="text-[13px] font-medium text-zinc-300">Waiting</h2>
          <span className="tabular text-[12px] text-zinc-500">{queue.length}</span>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {isLoading && (
            <li className="flex justify-center py-10">
              <Loader2 className="h-4 w-4 animate-spin text-zinc-600" />
            </li>
          )}
          {queue.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => select(d.id)}
                aria-current={d.id === selected ? 'true' : undefined}
                className={clsx(
                  'w-full rounded-lg px-3 py-2.5 text-left transition-colors',
                  d.id === selected ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]',
                )}
              >
                <div className="truncate text-[13px] text-zinc-100">{d.filename}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <span className="capitalize">{(d.category || 'document').replace(/_/g, ' ').toLowerCase()}</span>
                  <span aria-hidden>·</span>
                  <span>{ago(d.created_at)}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <div className={clsx('min-w-0 flex-1', !selected && 'hidden lg:block')}>
        {selected ? (
          <div className="flex h-full flex-col">
            <button
              type="button"
              onClick={() => select(null)}
              className="border-b border-white/[0.06] px-5 py-2 text-left text-[12px] text-zinc-500 lg:hidden"
            >
              ← Queue
            </button>
            <div className="min-h-0 flex-1">
              <DocumentView documentId={selected} mode="review" onDone={next} />
            </div>
          </div>
        ) : (
          !isLoading && (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <CheckCircle2 className="h-8 w-8 text-[#30d158]" />
              <p className="text-[17px] font-semibold text-white">Nothing needs you</p>
              <p className="max-w-sm text-[13px] text-zinc-400">
                Every document so far was either proven on its own or already reviewed. New ones that need a person will appear here.
              </p>
              <button
                type="button"
                onClick={() => openUpload(true)}
                className="mt-2 inline-flex h-9 items-center rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90"
              >
                Upload documents
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <Suspense>
      <ReviewInner />
    </Suspense>
  );
}
