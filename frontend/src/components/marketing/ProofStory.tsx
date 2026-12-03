'use client';

import React, { useRef, useState } from 'react';
import clsx from 'clsx';
import {
  AnimatePresence,
  motion,
  MotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion';
import { Check, X } from 'lucide-react';
import { InvoicePaper } from './InvoicePaper';
import { FIELDS, LINES, PaperField, TAMPERED_TOTAL, lineBox } from './invoice';
import { SAMPLE_CONFIDENCE } from './sampleConfidence';

/** 8 scroll phases: read (0-1), locate (2-3), verify (4 ok, 5 tampered), decide (6-7). */
const PHASES = 8;

const STEPS = [
  {
    n: '01',
    title: 'Read the layout, not a string.',
    body: 'Words keep their position on the page, so a total stays next to its label and a column stays a column. Scanned pages go through OCR first.',
  },
  {
    n: '02',
    title: 'Point every value at its source.',
    body: 'Each extracted field carries the box it came from. In review, hovering a field lights up the exact spot on the original document.',
  },
  {
    n: '03',
    title: 'Do the math. Catch the lie.',
    body: 'Line items, subtotal, tax and total are recomputed with exact decimals. Change one number and the document is blocked, not approved.',
  },
  {
    n: '04',
    title: 'Say how sure it is.',
    body: 'A calibrated model gives each field a probability of being right. Only fields above a bar set on held-out data skip review. Here the total adds up, yet the model has mostly seen receipts, so a person still checks it.',
  },
];

const BLUE = '#2997ff';
const GREEN = '#30d158';
const AMBER = '#ff9f0a';
const RED = '#ff453a';

const sideOf = (k: PaperField['key']) => (k === 'number' || k === 'date' ? 'left' : 'top');
const fmtP = (p: number) => (p > 0.995 ? '>0.99' : p.toFixed(2));

const stepOf = (phase: number) => (phase < 2 ? 0 : phase < 4 ? 1 : phase < 6 ? 2 : 3);

function Box({
  box,
  color,
  label,
  delay = 0,
  fill = 0.1,
  side = 'top',
}: {
  box: { x: number; y: number; w: number; h: number };
  color: string;
  label?: string;
  delay?: number;
  fill?: number;
  /** stacked header fields (number, date) put their tag on the left so neighbouring tags never collide */
  side?: 'top' | 'left';
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, delay, ease: [0.22, 1, 0.36, 1] }}
      className="absolute rounded-[0.6cqw]"
      style={{
        left: `${box.x}%`,
        top: `${box.y}%`,
        width: `${box.w}%`,
        height: `${box.h}%`,
        boxShadow: `inset 0 0 0 0.3cqw ${color}`,
        background: `color-mix(in srgb, ${color} ${Math.round(fill * 100)}%, transparent)`,
      }}
    >
      {label && (
        <span
          className={clsx(
            'absolute whitespace-nowrap rounded-[0.6cqw] px-[1cqw] py-[0.35cqw] font-mono text-[1.7cqw] font-medium leading-none text-white',
            side === 'top' ? '-top-[3.6cqw] right-0' : 'right-[calc(100%+1cqw)] top-1/2 -translate-y-1/2',
          )}
          style={{ background: color }}
        >
          {label}
        </span>
      )}
    </motion.div>
  );
}

/** A faint word box that appears as the scan line passes it. */
function ReadBox({ id, progress }: { id: string; progress: MotionValue<number> }) {
  const line = LINES.find((l) => l.id === id)!;
  const b = lineBox(line);
  const at = (b.y / 100) * (2 / PHASES);
  const opacity = useTransform(progress, [Math.max(0, at - 0.004), at + 0.006, 2 / PHASES + 0.01, 2 / PHASES + 0.04], [0, 1, 1, 0]);
  return (
    <motion.div
      className="absolute rounded-[0.4cqw] bg-[#2997ff]/10"
      style={{
        opacity,
        left: `${b.x}%`,
        top: `${b.y}%`,
        width: `${b.w}%`,
        height: `${b.h}%`,
        boxShadow: 'inset 0 0 0 0.2cqw rgba(41,151,255,0.55)',
      }}
    />
  );
}

function Overlays({ phase, progress }: { phase: number; progress: MotionValue<number> }) {
  const scanTop = useTransform(progress, [0, 2 / PHASES], ['0%', '100%']);
  const scanOpacity = useTransform(progress, [0, 0.01, 2 / PHASES - 0.01, 2 / PHASES], [0, 1, 1, 0]);
  const step = stepOf(phase);
  const amountBoxes = ['r1-a', 'r2-a', 'r3-a'].map((id) => lineBox(LINES.find((l) => l.id === id)!));
  const byKey = (k: PaperField['key']) => FIELDS.find((f) => f.key === k)!;

  return (
    <>
      {LINES.map((l) => (
        <ReadBox key={l.id} id={l.id} progress={progress} />
      ))}
      <motion.div
        className="absolute inset-x-0 h-[0.5cqw] bg-[#2997ff] shadow-[0_0_3cqw_1cqw_rgba(41,151,255,0.55)]"
        style={{ top: scanTop, opacity: scanOpacity }}
      />
      <AnimatePresence>
        {step === 1 &&
          FIELDS.map((f, i) => (
            <Box key={`loc-${f.key}`} box={f.box} color={BLUE} label={f.label} side={sideOf(f.key)} delay={i * 0.06} />
          ))}
        {phase === 4 && [
          ...amountBoxes.map((b, i) => <Box key={`v-a${i}`} box={b} color={GREEN} delay={i * 0.06} />),
          ...(['subtotal', 'tax', 'total'] as const).map((k, i) => (
            <Box key={`v-${k}`} box={byKey(k).box} color={GREEN} delay={0.2 + i * 0.06} />
          )),
        ]}
        {phase === 5 && [
          ...amountBoxes.map((b, i) => <Box key={`t-a${i}`} box={b} color={GREEN} fill={0.06} />),
          <Box key="t-sub" box={byKey('subtotal').box} color={GREEN} fill={0.06} />,
          <Box key="t-tax" box={byKey('tax').box} color={GREEN} fill={0.06} />,
          <Box key="t-total" box={byKey('total').box} color={RED} label="contradiction" fill={0.16} />,
        ]}
        {step === 3 &&
          SAMPLE_CONFIDENCE.map((c, i) => (
            <Box
              key={`d-${c.key}`}
              box={byKey(c.key).box}
              color={c.accepted ? GREEN : AMBER}
              label={`${c.accepted ? 'auto' : 'review'} ${fmtP(c.p)}`}
              side={sideOf(c.key)}
              delay={i * 0.08}
            />
          ))}
      </AnimatePresence>
    </>
  );
}

function Inspector({ phase }: { phase: number }) {
  const step = stepOf(phase);
  const card = 'rounded-2xl border border-white/10 bg-[#121214]/90 px-4 py-3 shadow-2xl backdrop-blur-xl sm:p-5';
  const row = 'flex items-center justify-between gap-3 py-1 font-mono text-[12px] tabular whitespace-nowrap sm:py-1.5';
  const content =
    step === 0 ? (
      <div key="read" className={card}>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500">Layout</p>
        <p className="mt-2 font-mono text-[13px] text-zinc-300">
          {LINES.length} text lines · 4 columns
          <br />
          <span className="text-zinc-500">date order: day-first (14 &gt; 12)</span>
        </p>
      </div>
    ) : step === 1 ? (
      <div key="locate" className={card}>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500">Extracted</p>
        <div className="mt-2 divide-y divide-white/5">
          {FIELDS.map((f) => (
            <div key={f.key} className={row}>
              <span className="text-zinc-500">{f.label}</span>
              <span className="truncate text-zinc-100">{f.value}</span>
            </div>
          ))}
        </div>
      </div>
    ) : step === 2 ? (
      <div key={`verify-${phase}`} className={card}>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500">Arithmetic</p>
        <div className="mt-2 divide-y divide-white/5">
          <div className={row}>
            <span className="text-zinc-400">444.00 + 420.00 + 170.00</span>
            <span className="flex items-center gap-1.5 text-zinc-100">
              1,034.00 <Check className="h-3.5 w-3.5" style={{ color: GREEN }} />
            </span>
          </div>
          <div className={row}>
            <span className="text-zinc-400">1,034.00 × 8%</span>
            <span className="flex items-center gap-1.5 text-zinc-100">
              82.72 <Check className="h-3.5 w-3.5" style={{ color: GREEN }} />
            </span>
          </div>
          <div className={row}>
            <span className="text-zinc-400">1,034.00 + 82.72</span>
            {phase === 4 ? (
              <span className="flex items-center gap-1.5 text-zinc-100">
                = 1,116.72 <Check className="h-3.5 w-3.5" style={{ color: GREEN }} />
              </span>
            ) : (
              <span className="flex items-center gap-1.5" style={{ color: RED }}>
                ≠ {TAMPERED_TOTAL} <X className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
        </div>
        <p
          className="mt-3 rounded-lg px-2.5 py-1.5 text-[12px] font-medium"
          style={
            phase === 4
              ? { color: GREEN, background: 'rgba(48,209,88,0.1)' }
              : { color: RED, background: 'rgba(255,69,58,0.12)' }
          }
        >
          {phase === 4 ? 'Proven: totals reconcile' : 'Blocked: total contradicts its own line items'}
        </p>
      </div>
    ) : (
      <div key="decide" className={card}>
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500">P(field is correct)</p>
        <div className="mt-2 space-y-2.5">
          {SAMPLE_CONFIDENCE.map((c) => (
            <div key={c.key}>
              <div className="flex items-center justify-between font-mono text-[12px] tabular sm:text-[13px]">
                <span className="text-zinc-400">{FIELDS.find((f) => f.key === c.key)!.label}</span>
                <span style={{ color: c.accepted ? GREEN : AMBER }}>
                  {fmtP(c.p)} · {c.accepted ? 'auto-accept' : 'to a person'}
                </span>
              </div>
              <div className="mt-1 h-1 rounded-full bg-white/5">
                <motion.div
                  className="h-full rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${c.p * 100}%` }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  style={{ background: c.accepted ? GREEN : AMBER }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={content.key as string}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.25 }}
      >
        {content}
      </motion.div>
    </AnimatePresence>
  );
}

export function ProofStory() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [phase, setPhase] = useState(0);
  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    const next = Math.min(PHASES - 1, Math.max(0, Math.floor(v * PHASES)));
    setPhase((p) => (p === next ? p : next));
  });
  const step = stepOf(phase);

  return (
    <section id="how" aria-labelledby="how-title" className="relative">
      <div className="mx-auto max-w-3xl px-4 pb-6 pt-24 text-center sm:px-6 sm:pt-32">
        <p className="text-[13px] font-medium tracking-wide text-zinc-500">How it works</p>
        <h2
          id="how-title"
          className="text-balance mt-3 text-[clamp(2.25rem,5.5vw,4rem)] font-semibold leading-[1.02] tracking-[-0.04em] text-white"
        >
          Four passes over every page.
        </h2>
      </div>

      {/* Tall track; the inner frame sticks while you scroll through it (native scrolling, no hijacking). */}
      <div ref={ref} className="relative" style={{ height: `${PHASES * 65 + 100}svh` }}>
        <div className="sticky top-0 flex h-[100svh] items-center overflow-hidden pt-12 lg:pt-0">
          {/* Mobile: steps, paper, inspector stacked. Desktop: steps above the inspector on the left, paper right. */}
          <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:grid-rows-[auto_auto] lg:items-center lg:gap-x-16 lg:gap-y-8">
            <ol className="flex flex-col gap-1 lg:col-start-1 lg:row-start-1 lg:gap-6 lg:self-end">
              {STEPS.map((s, i) => (
                <li
                  key={s.n}
                  aria-current={i === step ? 'step' : undefined}
                  className={clsx(i !== step && 'max-lg:sr-only')}
                >
                  {/* Inactive steps are dimmed with a colour, not opacity, so they stay above 4.5:1 contrast. */}
                  <p className={clsx('font-mono text-[12px] tabular transition-colors duration-500', i === step ? 'text-[#2997ff]' : 'text-zinc-500')}>
                    {s.n}
                  </p>
                  <h3
                    className={clsx(
                      'mt-1 text-[clamp(1.25rem,2.4vw,1.75rem)] font-semibold leading-tight tracking-[-0.02em] transition-colors duration-500',
                      i === step ? 'text-white' : 'text-zinc-500',
                    )}
                  >
                    {s.title}
                  </h3>
                  <p className={clsx('text-pretty mt-1.5 max-w-md text-[14px] leading-snug text-zinc-400 sm:text-[15px] sm:leading-relaxed lg:mt-2', i !== step && 'lg:hidden')}>
                    {s.body}
                  </p>
                </li>
              ))}
            </ol>

            <div className="relative mx-auto w-[min(64vw,26svh)] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:w-[min(480px,56svh)]">
              <InvoicePaper override={phase === 5 ? { 'v-tot': { text: TAMPERED_TOTAL, color: RED } } : undefined}>
                <Overlays phase={phase} progress={scrollYProgress} />
              </InvoicePaper>
              <p className="mt-2 hidden text-center text-[11px] text-zinc-500 sm:block">
                Sample invoice. Probabilities are this model&apos;s output for it.
              </p>
            </div>
            <div
              className="mx-auto w-full max-w-[360px] lg:col-start-1 lg:row-start-2 lg:mx-0 lg:self-start"
              aria-live={reduce ? undefined : 'polite'}
            >
              <Inspector phase={phase} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
