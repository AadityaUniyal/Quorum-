'use client';

import React, { useEffect, useEffectEvent, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { clsx } from 'clsx';
import { create } from 'zustand';
import { api, fetchWhileWaking, getApiBaseUrl } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { SAMPLES } from '@/components/document/SampleButtons';

type Step = 'workspace' | 'upload' | 'read' | 'open';

const STEPS: { key: Step; label: string }[] = [
  { key: 'workspace', label: 'Opening a private workspace' },
  { key: 'upload', label: 'Uploading three sample invoices' },
  { key: 'read', label: 'Reading, locating and checking every figure' },
  { key: 'open', label: 'Opening the one that does not add up' },
];

const TAMPERED = 'harbor-lane-INV-2026-0431-tampered.pdf';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Shared so the hero, nav and closing call-to-action start the same run. */
export const useTryIt = create<{ open: boolean; start: () => void; close: () => void }>((set) => ({
  open: false,
  start: () => set({ open: true }),
  close: () => set({ open: false }),
}));

/**
 * One click, no sign-up: a guest workspace on the real pipeline, seeded with the three sample invoices, ending on
 * the review screen for the tampered one. Nothing here is canned; it is the same API a signed-up user hits.
 */
export function TryIt() {
  const { open, close } = useTryIt();
  const router = useRouter();
  const startGuest = useAuthStore((s) => s.startGuest);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      setStep('workspace');
      // Wake the API with a safe GET first (retried through a cold start), so the POST below never meets one.
      await fetchWhileWaking(`${getApiBaseUrl()}/health/live`, { cache: 'no-store' });
      await startGuest();

      setStep('upload');
      const docs = await Promise.all(
        SAMPLES.map(async (s) => {
          const blob = await (await fetch(`/samples/${s.file}`)).blob();
          return api.uploadDocument(new File([blob], s.file, { type: 'application/pdf' }));
        }),
      );

      setStep('read');
      const deadline = Date.now() + 90_000;
      let pending = docs.map((d) => d.id);
      while (pending.length && Date.now() < deadline) {
        await sleep(1200);
        const states = await Promise.all(pending.map((id) => api.getDocument(id)));
        pending = states.filter((d) => d.status === 'INGESTED' || d.status === 'PROCESSING').map((d) => d.id);
      }

      setStep('open');
      const tampered = docs.find((d) => d.filename === TAMPERED) ?? docs[0];
      router.push(`/review?doc_id=${tampered.id}`);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setRunning(false);
      setStep(null);
    }
  };

  // Opening the dialog is the click: start straight away.
  const autoStart = useEffectEvent(() => run());
  useEffect(() => {
    if (open) autoStart();
  }, [open]);

  const at = step ? STEPS.findIndex((s) => s.key === step) : -1;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        if (!o && !running) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md" />
        <Dialog.Content
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-white/10 bg-[#0b0b0d] p-6 shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] sm:p-8"
        >
          <Dialog.Title className="text-2xl font-semibold tracking-tight text-white">Try it on real invoices</Dialog.Title>
          <Dialog.Description className="mt-1.5 text-[15px] leading-relaxed text-zinc-400">
            No sign-up. You get a private workspace on the live pipeline with three sample invoices, one of them
            tampered. It is deleted after a day unless you keep it.
          </Dialog.Description>

          <ol className="mt-6 space-y-3" aria-live="polite">
            {STEPS.map((s, i) => {
              const done = at > i;
              const active = at === i;
              return (
                <li key={s.key} className={clsx('flex items-center gap-3 text-[14px]', done || active ? 'text-zinc-100' : 'text-zinc-600')}>
                  <span
                    className={clsx(
                      'grid h-5 w-5 shrink-0 place-items-center rounded-full border',
                      done ? 'border-[#30d158] bg-[#30d158]/15 text-[#30d158]' : active ? 'border-[#2997ff]' : 'border-white/15',
                    )}
                    aria-hidden="true"
                  >
                    {done ? <Check className="h-3 w-3" /> : active ? <Loader2 className="h-3 w-3 animate-spin text-[#2997ff]" /> : null}
                  </span>
                  {s.label}
                </li>
              );
            })}
          </ol>

          {error && (
            <p role="alert" className="mt-5 rounded-xl border border-[#ff453a]/30 bg-[#ff453a]/10 px-3.5 py-2.5 text-[13px] text-[#ff8a80]">
              {error}
            </p>
          )}

          <div className="mt-7 flex gap-2">
            <button
              type="button"
              onClick={run}
              disabled={running}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#0071e3] text-[15px] font-medium text-white transition-colors hover:bg-[#0077ed] disabled:opacity-70"
            >
              {running && <Loader2 className="h-4 w-4 animate-spin" />}
              {running ? 'Working…' : error ? 'Try again' : 'Start again'}
            </button>
            {!running && (
              <Dialog.Close className="h-11 rounded-full px-5 text-[15px] text-zinc-400 hover:bg-white/5 hover:text-white">Cancel</Dialog.Close>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
