'use client';

import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'react-hot-toast';
import { Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { serverDate } from '@/lib/time';

function hoursLeft(expires?: string | null): number | null {
  if (!expires) return null;
  return Math.max(0, Math.round((serverDate(expires).getTime() - Date.now()) / 3_600_000));
}

/** A guest workspace says so, says when it goes away, and offers to keep it. */
export function GuestBanner() {
  const user = useAuthStore((s) => s.user);
  const loadUser = useAuthStore((s) => s.loadUser);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user?.is_guest) return null;
  const left = hoursLeft(user.guest_expires_at);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.claimGuest(email.trim(), password, name.trim());
      await loadUser();
      setOpen(false);
      toast.success('Account created. Your documents are kept.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  };

  const input =
    'h-10 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[14px] text-white outline-none placeholder:text-zinc-600 focus:border-[#2997ff]';

  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-[#2997ff]/20 bg-[#2997ff]/[0.07] px-4 py-2 text-center text-[13px] text-zinc-300">
        <span>
          Guest workspace{left !== null ? `, deleted in about ${left} hour${left === 1 ? '' : 's'}` : ''}. Everything here ran on the
          live pipeline.
        </span>
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-[#2997ff] hover:underline">
          Keep it: create an account
        </button>
      </div>

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-[#0b0b0d] p-6">
            <Dialog.Title className="text-lg font-semibold text-white">Keep this workspace</Dialog.Title>
            <Dialog.Description className="mt-1 text-[13px] text-zinc-400">
              Your documents, reviews and audit trail stay. Sign in with these details next time.
            </Dialog.Description>
            <form onSubmit={submit} className="mt-5 space-y-3">
              <input className={input} placeholder="Name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              <input
                className={input}
                type="email"
                required
                placeholder="Work email"
                aria-label="Work email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
              <input
                className={input}
                type="password"
                required
                minLength={8}
                placeholder="Password (8+ characters)"
                aria-label="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
              {error && (
                <p role="alert" className="text-[13px] text-[#ff8a80]">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-white text-[14px] font-medium text-black hover:opacity-90 disabled:opacity-60"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Create account
              </button>
            </form>
            <Dialog.Close aria-label="Close" className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-white">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
