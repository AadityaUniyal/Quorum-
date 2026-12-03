'use client';

import React, { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowDown } from 'lucide-react';
import { InvoicePaper } from './InvoicePaper';
import { useAuthDialog } from './useAuthDialog';
import { useTryIt } from './TryIt';

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const show = useAuthDialog((s) => s.show);
  const tryIt = useTryIt((s) => s.start);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });

  // The page lies tilted back under the headline and stands up to face you as you scroll.
  const rotateX = useTransform(scrollYProgress, [0, 0.55], [reduce ? 0 : 38, 0]);
  const scale = useTransform(scrollYProgress, [0, 0.55], [reduce ? 1 : 0.86, 1]);
  const y = useTransform(scrollYProgress, [0, 0.55], [reduce ? 0 : 40, 0]);
  const copyOpacity = useTransform(scrollYProgress, [0, 0.35], [1, reduce ? 1 : 0]);
  const copyY = useTransform(scrollYProgress, [0, 0.35], [0, reduce ? 0 : -60]);

  return (
    <section ref={ref} aria-labelledby="hero-title" className="relative overflow-hidden pt-28 sm:pt-36">
      {/* soft light behind the paper */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[38%] h-[720px] w-[1100px] max-w-[160vw] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(41,151,255,0.16),transparent)]"
      />
      <motion.div style={{ opacity: copyOpacity, y: copyY }} className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
        <p className="text-[13px] font-medium tracking-wide text-[#2997ff]">Document verification</p>
        <h1
          id="hero-title"
          className="text-balance mt-4 text-[clamp(2.75rem,8vw,6.25rem)] font-semibold leading-[0.95] tracking-[-0.045em] text-white"
        >
          Every number,
          <br />
          <span className="bg-gradient-to-b from-white to-zinc-500 bg-clip-text text-transparent">proven.</span>
        </h1>
        <p className="text-pretty mx-auto mt-6 max-w-2xl text-[clamp(1.05rem,2.2vw,1.3rem)] leading-relaxed text-zinc-400">
          Quorum reads invoices and receipts, points every figure back to where it sits on the page, re-does the
          arithmetic, and tells you which fields it can stand behind. The rest go to a person.
        </p>
        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={tryIt}
            className="inline-flex h-12 items-center rounded-full bg-[#0071e3] px-7 text-[15px] font-medium text-white transition-colors hover:bg-[#0066cc]"
          >
            Try it now, no sign-up
          </button>
          <button
            type="button"
            onClick={() => show('signup')}
            className="inline-flex h-12 items-center rounded-full border border-white/15 px-6 text-[15px] text-white transition-colors hover:bg-white/5"
          >
            Create an account
          </button>
          <a
            href="#how"
            className="inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] text-[#2997ff] hover:underline"
          >
            See how it works <ArrowDown className="h-4 w-4" />
          </a>
        </div>
      </motion.div>

      <div className="relative mx-auto mt-16 max-w-[560px] px-6 [perspective:1600px] sm:mt-20">
        <motion.div style={{ rotateX, scale, y, transformOrigin: '50% 100%' }}>
          <InvoicePaper />
        </motion.div>
        {/* fade the bottom of the paper into the next section */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black to-transparent" />
      </div>
    </section>
  );
}
