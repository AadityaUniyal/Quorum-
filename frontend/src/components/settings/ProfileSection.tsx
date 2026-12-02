'use client';

import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { api, type UserResponse } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { serverDate } from '@/lib/time';
import { Field, Panel, Section, Spinner, btnPrimary, errorText, inputCls } from './ui';

export function ProfileSection({ user }: { user: UserResponse }) {
  const setUser = useAuthStore((s) => s.setUser);
  const [name, setName] = useState(user.full_name ?? '');
  const [email, setEmail] = useState(user.email ?? '');

  const save = useMutation({
    mutationFn: () =>
      api.updateProfile({
        ...(name.trim() !== user.full_name ? { full_name: name.trim() } : {}),
        ...(email.trim() !== user.email ? { email: email.trim() } : {}),
      }),
    onSuccess: (updated) => {
      setUser(updated);
      toast.success('Profile saved');
    },
    onError: (e) => toast.error(errorText(e, 'Could not save your profile')),
  });

  const dirty = name.trim() !== (user.full_name ?? '') || email.trim() !== (user.email ?? '');
  const joined = serverDate(user.created_at);

  return (
    <Section id="profile" title="Profile" description="How your name appears in the audit trail and on reviewed documents.">
      <Panel>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && name.trim() && email.trim()) save.mutate();
          }}
          className="space-y-4 p-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="profile-name">
              <input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
                className={inputCls}
              />
            </Field>
            <Field label="Email" htmlFor="profile-email">
              <input
                id="profile-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                className={inputCls}
              />
            </Field>
          </div>
          <dl className="grid gap-4 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[12px] text-zinc-400">Role</dt>
              <dd className="mt-1 capitalize text-zinc-200">{(user.role || '').toLowerCase()}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-zinc-400">Member since</dt>
              <dd className="tabular mt-1 text-zinc-200">
                {Number.isNaN(joined.getTime())
                  ? 'Unknown'
                  : joined.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
              </dd>
            </div>
          </dl>
          <p className="text-[12px] text-zinc-500">Only an admin can change your role.</p>
          <div className="flex justify-end border-t border-white/[0.06] pt-4">
            <button type="submit" disabled={!dirty || save.isPending} className={btnPrimary}>
              {save.isPending && <Spinner />} Save profile
            </button>
          </div>
        </form>
      </Panel>
    </Section>
  );
}
