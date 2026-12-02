'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';

export const SAMPLES = [
  { file: 'harbor-lane-INV-2026-0412.pdf', title: 'A clean invoice', note: 'Every figure adds up' },
  { file: 'harbor-lane-INV-2026-0431-tampered.pdf', title: 'A tampered invoice', note: 'The total was changed by 45.00' },
  { file: 'meridian-cloud-MC-88213.pdf', title: 'A UK invoice with VAT', note: 'Different currency and tax' },
];

/** Upload one of the bundled sample PDFs and open it, so a new workspace has something real to look at. */
export function SampleButtons() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (file: string) => {
    setBusy(file);
    try {
      const blob = await (await fetch(`/samples/${file}`)).blob();
      const doc = await api.uploadDocument(new File([blob], file, { type: 'application/pdf' }));
      for (const k of ['documents', 'review-queue', 'kpis', 'charts', 'audit-logs']) queryClient.invalidateQueries({ queryKey: [k] });
      router.push(`/documents/${doc.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not upload the sample');
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul className="grid gap-2 sm:grid-cols-3">
      {SAMPLES.map((s) => (
        <li key={s.file}>
          <button
            type="button"
            onClick={() => run(s.file)}
            disabled={busy !== null}
            className="flex h-full w-full flex-col items-start rounded-lg border border-white/[0.08] bg-white/[0.02] px-3.5 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/[0.04] disabled:opacity-60"
          >
            <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              {busy === s.file && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {s.title}
            </span>
            <span className="mt-0.5 text-[12px] text-zinc-500">{s.note}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
