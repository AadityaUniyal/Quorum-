'use client';

import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2 } from 'lucide-react';

/** Shared form primitives for Settings and Admin. Plain elements, one look. */

export const inputCls =
  'h-9 w-full rounded-md border border-white/[0.1] bg-black px-3 text-[14px] text-white placeholder:text-zinc-500 focus:border-[#2997ff] focus:outline-none disabled:opacity-50';

export const btnPrimary =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-white px-4 text-[13px] font-medium text-black hover:opacity-90 disabled:opacity-40';

export const btnSecondary =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-white/[0.1] px-3 text-[13px] text-zinc-200 hover:border-white/25 disabled:opacity-40';

export const btnDangerGhost =
  'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-[#ff6961] hover:bg-[#ff453a]/10 disabled:opacity-40';

export function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6">
      <h2 id={`${id}-title`} className="text-[15px] font-semibold text-white">
        {title}
      </h2>
      {description && <p className="mt-1 text-[13px] leading-relaxed text-zinc-400">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-white/[0.06] bg-[#0a0a0a] ${className ?? ''}`}>{children}</div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[12px] text-zinc-400">
        {label}
      </label>
      {children}
      {hint && <p className="text-[12px] text-zinc-500">{hint}</p>}
    </div>
  );
}

export function Spinner() {
  return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  pending?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed left-1/2 top-1/3 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-white/[0.08] bg-[#0c0c0e] p-5 text-white">
          <Dialog.Title className="text-[16px] font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-[13px] leading-relaxed text-zinc-400">{description}</Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close className="h-9 rounded-md px-3 text-[13px] text-zinc-300 hover:bg-white/[0.06]">Cancel</Dialog.Close>
            <button
              type="button"
              onClick={onConfirm}
              disabled={pending}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#ff453a] px-4 text-[13px] font-medium text-white hover:bg-[#ff5c52] disabled:opacity-60"
            >
              {pending && <Spinner />} {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function errorText(e: unknown, fallback: string) {
  return e instanceof Error && e.message ? e.message : fallback;
}
