'use client';

import React from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { useAuthDialog } from './useAuthDialog';
import { useTryIt } from './TryIt';
import { EVAL_URL } from './Results';

const REPO = 'https://github.com/AadityaUniyal/Quorum-';

export function Closing() {
  const show = useAuthDialog((s) => s.show);
  const tryIt = useTryIt((s) => s.start);
  return (
    <>
      <section aria-labelledby="cta-title" className="relative overflow-hidden border-t border-white/[0.06]">
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-full h-[600px] w-[1000px] max-w-[160vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(0,113,227,0.22),transparent)]"
        />
        <div className="relative mx-auto max-w-3xl px-4 py-28 text-center sm:px-6 sm:py-40">
          <h2
            id="cta-title"
            className="text-balance text-[clamp(2.5rem,6.5vw,4.75rem)] font-semibold leading-[1] tracking-[-0.045em] text-white"
          >
            Put your next invoice through it.
          </h2>
          <p className="text-pretty mx-auto mt-5 max-w-xl text-[clamp(1.05rem,2vw,1.25rem)] text-zinc-400">
            Upload a PDF, image or Word file. See every field traced to the page, every total re-checked, and exactly
            what still needs you.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={tryIt}
              className="inline-flex h-12 items-center rounded-full bg-white px-7 text-[15px] font-medium text-black hover:opacity-90"
            >
              Try it now, no sign-up
            </button>
            <button
              type="button"
              onClick={() => show('signup')}
              className="inline-flex h-12 items-center rounded-full border border-white/15 px-6 text-[15px] text-white hover:bg-white/5"
            >
              Create a free account
            </button>
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-12 items-center rounded-full border border-white/15 px-6 text-[15px] text-white hover:bg-white/5"
            >
              View the source
            </a>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-[13px] text-zinc-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" showWordmark={false} />
            <span>
              Quorum · built by{' '}
              <a href="https://github.com/AadityaUniyal" target="_blank" rel="noreferrer" className="text-zinc-300 underline decoration-white/30 underline-offset-2 hover:text-white hover:decoration-white">
                Aaditya Uniyal
              </a>
            </span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <a href={EVAL_URL} target="_blank" rel="noreferrer" className="hover:text-white">
              Evaluation
            </a>
            <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-white">
              GitHub
            </a>
            <Link href="/pricing" className="hover:text-white">
              Pricing
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
