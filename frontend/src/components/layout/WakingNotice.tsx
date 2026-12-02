'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { useServerStatus } from '@/lib/serverStatus';

/** Shown while requests wait for the sleeping API to start, so a slow first request is explained, not silent. */
export function WakingNotice() {
  const waking = useServerStatus((s) => s.waking);
  if (!waking) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 top-3 z-[60] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2.5 rounded-full border border-white/10 bg-[#111113]/95 px-4 py-2 text-[13px] text-zinc-300 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur"
    >
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2997ff]" aria-hidden="true" />
      <span>Starting the server. The free hosting sleeps when idle, so this can take up to a minute.</span>
    </div>
  );
}
