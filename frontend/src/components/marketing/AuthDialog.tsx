'use client';

import React, { useEffect, useId, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { Eye, EyeOff, Loader2, X } from 'lucide-react';
import clsx from 'clsx';
import { useAuthStore } from '@/stores/auth';
import { DEMO_MODE_ENABLED } from '@/lib/api';
import { useAuthDialog } from './useAuthDialog';

const STRENGTH = ['Too weak', 'Weak', 'Fair', 'Strong', 'Very strong'];

/** zxcvbn is ~400 kB; load it only once someone starts typing a new password. */
function usePasswordScore(password: string, enabled: boolean) {
  const [score, setScore] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled || !password) {
      setScore(null);
      return;
    }
    let live = true;
    import('zxcvbn').then(({ default: zxcvbn }) => {
      if (live) setScore(zxcvbn(password).score);
    });
    return () => {
      live = false;
    };
  }, [password, enabled]);
  return score;
}

function Field({
  label,
  hint,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-zinc-300">
        {label}
      </label>
      <input
        id={id}
        {...input}
        className={clsx(
          'h-11 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-zinc-600',
          'outline-none transition-colors focus:border-[#2997ff] focus:bg-white/[0.06]',
          input.className,
        )}
      />
      {hint}
    </div>
  );
}

export function AuthDialog() {
  const router = useRouter();
  const { open, mode, setOpen, setMode } = useAuthDialog();
  const { login, register, loginAsDemoUser } = useAuthStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const score = usePasswordScore(password, mode === 'signup');

  useEffect(() => {
    setError(null);
  }, [mode, open]);

  // /?signin=1&next=/review: sent here from a workspace page while signed out
  const [next, setNext] = useState('/dashboard');
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const n = q.get('next') || '';
    if (n.startsWith('/') && !n.startsWith('//')) setNext(n); // same-site paths only
    setExpired(q.get('session') === 'expired');
    if (q.get('signin') === '1') useAuthDialog.getState().show('signin');
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        await login(email.trim(), password, needsTotp ? totp.trim() : undefined);
      } else {
        // The server assigns roles (the first account becomes admin), so none is chosen here.
        await register(email.trim(), password, name.trim(), 'OPERATOR');
      }
      setOpen(false);
      toast.success(mode === 'signin' ? 'Signed in' : 'Account created');
      router.push(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong. Try again.';
      if (/2FA code required/i.test(msg)) {
        setNeedsTotp(true);
        setError('Enter the 6-digit code from your authenticator app.');
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const signup = mode === 'signup';

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md data-[state=open]:animate-[fadeIn_200ms_ease-out]" />
        <Dialog.Content
          className={clsx(
            'fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2',
            'max-h-[calc(100svh-32px)] overflow-y-auto rounded-3xl border border-white/10 bg-[#0b0b0d] p-6 sm:p-8',
            'shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] data-[state=open]:animate-[fadeIn_220ms_ease-out]',
          )}
        >
          <Dialog.Title className="text-2xl font-semibold tracking-tight text-white">
            {signup ? 'Create your workspace' : 'Welcome back'}
          </Dialog.Title>
          <Dialog.Description className="mt-1.5 text-[15px] text-zinc-400">
            {signup
              ? 'Upload an invoice and see every field traced and checked.'
              : expired
                ? 'Your session ended. Sign in again to pick up where you left off.'
                : 'Sign in to continue to Quorum.'}
          </Dialog.Description>

          <div role="tablist" aria-label="Account" className="mt-6 grid grid-cols-2 rounded-xl bg-white/[0.05] p-1 text-sm">
            {(['signup', 'signin'] as const).map((m) => (
              <button
                key={m}
                role="tab"
                type="button"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={clsx(
                  'h-9 rounded-lg font-medium transition-colors',
                  mode === m ? 'bg-white text-black' : 'text-zinc-400 hover:text-white',
                )}
              >
                {m === 'signup' ? 'Create account' : 'Sign in'}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="mt-6 flex flex-col gap-4" noValidate>
            {signup && (
              <Field label="Full name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
            )}
            <Field
              label="Work email"
              type="email"
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <div className="relative">
              <Field
                label="Password"
                type={reveal ? 'text' : 'password'}
                autoComplete={signup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-11"
                required
                hint={
                  signup && score !== null ? (
                    <div className="mt-1 flex items-center gap-2" aria-live="polite">
                      <div className="grid h-1 flex-1 grid-cols-4 gap-1">
                        {[0, 1, 2, 3].map((i) => (
                          <span
                            key={i}
                            className={clsx(
                              'rounded-full',
                              i < Math.max(1, score) ? (score >= 3 ? 'bg-[#30d158]' : 'bg-[#ff9f0a]') : 'bg-white/10',
                            )}
                          />
                        ))}
                      </div>
                      <span className="text-xs text-zinc-500">{STRENGTH[score]}</span>
                    </div>
                  ) : undefined
                }
              />
              <button
                type="button"
                onClick={() => setReveal((v) => !v)}
                aria-label={reveal ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-[30px] grid h-9 w-9 place-items-center rounded-lg text-zinc-500 hover:text-white"
              >
                {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {!signup && needsTotp && (
              <Field
                label="Authenticator code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
                required
              />
            )}

            {error && (
              <p role="alert" className="rounded-xl bg-[#ff453a]/10 px-3.5 py-2.5 text-sm text-[#ff6961]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 flex h-11 items-center justify-center gap-2 rounded-full bg-white text-[15px] font-medium text-black transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {signup ? 'Create account' : 'Sign in'}
            </button>
          </form>

          {DEMO_MODE_ENABLED && (
            <button
              type="button"
              onClick={() => {
                loginAsDemoUser('ADMIN');
                setOpen(false);
                router.push('/dashboard');
              }}
              className="mt-3 h-11 w-full rounded-full border border-white/10 text-sm text-zinc-300 hover:bg-white/5"
            >
              Explore with sample data
            </button>
          )}
          <p className="mt-5 text-center text-xs text-zinc-500">
            Passwords are hashed with bcrypt. Sessions use httpOnly cookies with refresh-token rotation.
          </p>
          <Dialog.Close
            aria-label="Close"
            className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
