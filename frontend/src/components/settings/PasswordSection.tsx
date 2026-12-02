'use client';

import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { Field, Panel, Section, Spinner, btnPrimary, errorText, inputCls } from './ui';

export function PasswordSection() {
  const logout = useAuthStore((s) => s.logout);
  const email = useAuthStore((s) => s.user?.email ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');

  const mismatch = confirm.length > 0 && next !== confirm;
  const tooShort = next.length > 0 && next.length < 8;

  const change = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onSuccess: () => {
      // The server bumps the token version, which ends every session including this one.
      toast.success('Password changed. Sign in again with the new password.');
      logout();
    },
    onError: (e) => toast.error(errorText(e, 'Could not change the password')),
  });

  const canSubmit = current && next.length >= 8 && next === confirm && !change.isPending;

  return (
    <Section
      id="password"
      title="Password"
      description="At least 8 characters; easily guessed passwords are rejected. Changing it signs out every session, including this one."
    >
      <Panel>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) change.mutate();
          }}
          className="space-y-4 p-4"
        >
          {/* Lets password managers associate the new password with the account. */}
          <input type="text" name="username" autoComplete="username" hidden readOnly value={email} />
          <Field label="Current password" htmlFor="pw-current">
            <input
              id="pw-current"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
              className={inputCls}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New password" htmlFor="pw-new" hint={tooShort ? 'Use at least 8 characters.' : undefined}>
              <input
                id="pw-new"
                type="password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
                aria-invalid={tooShort || undefined}
                className={inputCls}
              />
            </Field>
            <Field label="Confirm new password" htmlFor="pw-confirm" hint={mismatch ? 'The passwords do not match.' : undefined}>
              <input
                id="pw-confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
                aria-invalid={mismatch || undefined}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="flex justify-end border-t border-white/[0.06] pt-4">
            <button type="submit" disabled={!canSubmit} className={btnPrimary}>
              {change.isPending && <Spinner />} Change password
            </button>
          </div>
        </form>
      </Panel>
    </Section>
  );
}
