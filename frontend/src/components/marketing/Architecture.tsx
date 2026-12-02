'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';

const CARDS = [
  {
    tag: 'Frontend',
    title: 'Next.js on Vercel',
    body: 'App Router UI. API calls go through a same-origin rewrite, so session cookies stay first-party and httpOnly.',
    spec: 'next 16 · react 19 · edge CDN',
  },
  {
    tag: 'API',
    title: 'FastAPI on Render',
    body: 'Extraction, consensus and verification run behind one typed API, with live progress streamed to the browser over SSE.',
    spec: 'python · pydantic · server-sent events',
  },
  {
    tag: 'Data',
    title: 'Postgres on Neon',
    body: 'Serverless Postgres with schema changes as versioned Alembic migrations, applied on every deploy.',
    spec: 'sqlalchemy 2 · alembic · pooled connections',
  },
  {
    tag: 'Verification',
    title: 'An arithmetic prover',
    body: 'Exact decimal math over line items, tax and totals. Missing data is “insufficient”, never a silent pass.',
    spec: 'decimal · rounding ≤ 0.05 · tax-inclusive aware',
  },
  {
    tag: 'Confidence',
    title: 'Calibrated, not vibes',
    body: 'Per-field logistic regression trained on dev, thresholds fixed before test. Inference is a dot product, no ML runtime.',
    spec: 'ECE 0.004 on dates · JSON coefficients',
  },
  {
    tag: 'Security',
    title: 'Sessions that rotate',
    body: 'bcrypt passwords, refresh-token rotation, optional TOTP two-factor, rate-limited auth routes and an audit log.',
    spec: 'httpOnly cookies · TOTP · audit trail',
  },
  {
    tag: 'Quality',
    title: 'Tested on every push',
    body: 'Backend tests cover parsing, tampering, security regressions and the confidence model. CI runs typecheck and lint.',
    spec: '53 backend tests · GitHub Actions',
  },
];

function Card({ c }: { c: (typeof CARDS)[number] }) {
  return (
    <article className="flex h-full w-full shrink-0 flex-col rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.06] to-white/[0.02] p-7 sm:p-8 lg:w-[380px]">
      <p className="text-[12px] font-medium uppercase tracking-[0.14em] text-[#2997ff]">{c.tag}</p>
      <h3 className="mt-3 text-[24px] font-semibold leading-tight tracking-[-0.02em] text-white">{c.title}</h3>
      <p className="text-pretty mt-3 flex-1 text-[15px] leading-relaxed text-zinc-400">{c.body}</p>
      <p className="mt-6 border-t border-white/[0.08] pt-4 font-mono text-[12px] text-zinc-500">{c.spec}</p>
    </article>
  );
}

/**
 * On wide screens the cards slide sideways as you scroll down (the track is pinned with position: sticky,
 * the page itself still scrolls normally). On small screens or with reduced motion it is a plain grid.
 */
export function Architecture() {
  const ref = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const [distance, setDistance] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const x = useTransform(scrollYProgress, [0.05, 0.95], [0, -distance]);

  useLayoutEffect(() => {
    const measure = () => {
      const el = track.current;
      if (!el || reduce || !window.matchMedia('(min-width: 1024px)').matches) return setDistance(0);
      setDistance(Math.max(0, el.scrollWidth - el.clientWidth));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [reduce]);

  const pinned = distance > 0;

  return (
    <section id="architecture" aria-labelledby="arch-title" className="relative">
      <div ref={ref} style={pinned ? { height: `calc(100svh + ${distance}px)` } : undefined}>
        <div className={pinned ? 'sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden' : ''}>
          <div className="mx-auto w-full max-w-6xl px-4 pt-24 sm:px-6 lg:pt-0">
            <p className="text-[13px] font-medium tracking-wide text-zinc-500">Architecture</p>
            <h2
              id="arch-title"
              className="text-balance mt-3 max-w-3xl text-[clamp(2.25rem,5.5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.04em] text-white"
            >
              Built like it has to run on Monday.
            </h2>
          </div>
          <div className="mx-auto mt-12 w-full max-w-6xl px-4 pb-24 sm:px-6 lg:pb-0">
            <motion.div
              ref={track}
              style={pinned ? { x } : undefined}
              className="grid gap-4 sm:grid-cols-2 lg:flex lg:gap-5 lg:overflow-visible"
            >
              {CARDS.map((c) => (
                <Card key={c.title} c={c} />
              ))}
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
