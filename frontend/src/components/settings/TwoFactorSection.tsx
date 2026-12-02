'use client';

import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { clsx } from 'clsx';
import { api } from '@/lib/api';
import { ConfirmDialog, Field, Panel, Section, Spinner, btnPrimary, btnSecondary, errorText, inputCls } from './ui';

type Setup = { secret: string; qr_code_image: string };
/**
 * /api/auth/me does not say whether TOTP is on, so the state starts unknown.
 * Starting setup tells us: the server refuses it when 2FA is already enabled.
 */
type Mode = { kind: 'unknown' } | { kind: 'enrolling'; setup: Setup } | { kind: 'on' } | { kind: 'disabling' };

const codeInput = (v: string) => v.replace(/\D/g, '').slice(0, 6);

export function TwoFactorSection() {
  const [mode, setMode] = useState<Mode>({ kind: 'unknown' });
  const [code, setCode] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);

  const start = useMutation({
    mutationFn: api.setup2FA,
    onSuccess: (data) => {
      setCode('');
      setMode({ kind: 'enrolling', setup: { secret: data.secret, qr_code_image: data.qr_code_image } });
    },
    onError: (e) => {
      const msg = errorText(e, 'Could not start setup');
      if (/already enabled/i.test(msg)) {
        setCode('');
        setMode({ kind: 'on' });
        toast('Two-factor is already on for this account.');
      } else toast.error(msg);
    },
  });

  const verify = useMutation({
    mutationFn: () => api.verify2FA(code),
    onSuccess: () => {
      setCode('');
      setMode({ kind: 'on' });
      toast.success('Two-factor is on. You will be asked for a code when you sign in.');
    },
    onError: (e) => toast.error(errorText(e, 'That code was not accepted')),
  });

  const disable = useMutation({
    mutationFn: () => api.disable2FA(code),
    onSuccess: () => {
      setCode('');
      setConfirmOff(false);
      setMode({ kind: 'unknown' });
      toast.success('Two-factor is off.');
    },
    onError: (e) => {
      setConfirmOff(false);
      toast.error(errorText(e, 'That code was not accepted'));
    },
  });

  const status =
    mode.kind === 'on' ? (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-[#30d158]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#30d158]" /> On
      </span>
    ) : mode.kind === 'enrolling' ? (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-[#ff9f0a]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#ff9f0a]" /> Not confirmed yet
      </span>
    ) : null;

  const codeField = (id: string, label: string) => (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        placeholder="123456"
        value={code}
        onChange={(e) => setCode(codeInput(e.target.value))}
        className={clsx(inputCls, 'tabular w-36 font-mono tracking-[0.2em]')}
      />
    </Field>
  );

  return (
    <Section
      id="two-factor"
      title="Two-factor authentication"
      description="Ask for a 6-digit code from an authenticator app (1Password, Google Authenticator, Authy) after your password when signing in."
    >
      <Panel>
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
          <p className="text-[13px] text-zinc-300">Authenticator app</p>
          {status}
        </div>

        {mode.kind === 'unknown' && (
          <div className="flex flex-wrap items-center gap-2 p-4">
            <button type="button" onClick={() => start.mutate()} disabled={start.isPending} className={btnPrimary}>
              {start.isPending && <Spinner />} Set up two-factor
            </button>
            <button
              type="button"
              onClick={() => {
                setCode('');
                setMode({ kind: 'disabling' });
              }}
              className="h-9 px-2 text-[13px] text-zinc-400 hover:text-zinc-200"
            >
              Already on? Turn it off
            </button>
          </div>
        )}

        {mode.kind === 'enrolling' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 6) verify.mutate();
            }}
            className="flex flex-col gap-5 p-4 sm:flex-row"
          >
            {mode.setup.qr_code_image && (
              <img
                src={mode.setup.qr_code_image}
                alt="QR code to add Quorum to your authenticator app"
                width={144}
                height={144}
                className="h-36 w-36 shrink-0 rounded-md bg-white p-2"
              />
            )}
            <div className="min-w-0 flex-1 space-y-4">
              <ol className="list-decimal space-y-1 pl-4 text-[13px] text-zinc-300">
                <li>Scan the QR code with your authenticator app.</li>
                <li>Enter the 6-digit code it shows to confirm.</li>
              </ol>
              <div>
                <p className="text-[12px] text-zinc-400">Can&apos;t scan? Enter this key instead</p>
                <code className="mt-1 block break-all font-mono text-[13px] text-zinc-200 select-all">{mode.setup.secret}</code>
              </div>
              {codeField('totp-verify', 'Code from the app')}
              <div className="flex gap-2">
                <button type="submit" disabled={code.length !== 6 || verify.isPending} className={btnPrimary}>
                  {verify.isPending && <Spinner />} Confirm and turn on
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCode('');
                    setMode({ kind: 'unknown' });
                  }}
                  className={btnSecondary}
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        )}

        {(mode.kind === 'on' || mode.kind === 'disabling') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (code.length === 6) setConfirmOff(true);
            }}
            className="space-y-4 p-4"
          >
            <p className="text-[13px] text-zinc-400">To turn two-factor off, enter a current code from your authenticator app.</p>
            {codeField('totp-disable', 'Code from the app')}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={code.length !== 6}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#ff453a]/40 px-3 text-[13px] text-[#ff6961] hover:bg-[#ff453a]/10 disabled:opacity-40"
              >
                Turn off two-factor
              </button>
              {mode.kind === 'disabling' && (
                <button
                  type="button"
                  onClick={() => {
                    setCode('');
                    setMode({ kind: 'unknown' });
                  }}
                  className={btnSecondary}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}
      </Panel>

      <ConfirmDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        title="Turn off two-factor?"
        description="Signing in will need only your password. The entry in your authenticator app stops working; turning two-factor back on means scanning a new QR code."
        confirmLabel="Turn off"
        onConfirm={() => disable.mutate()}
        pending={disable.isPending}
      />
    </Section>
  );
}
