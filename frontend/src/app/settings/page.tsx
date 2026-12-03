'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { ProfileSection } from '@/components/settings/ProfileSection';
import { PasswordSection } from '@/components/settings/PasswordSection';
import { TwoFactorSection } from '@/components/settings/TwoFactorSection';
import { ApiKeysSection } from '@/components/settings/ApiKeysSection';
import { WebhooksSection } from '@/components/settings/WebhooksSection';
import { SynonymsSection } from '@/components/settings/SynonymsSection';
import { PreferencesSection, SessionSection } from '@/components/settings/PreferencesSection';

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      </div>
    );
  }

  const isAdmin = user.role === 'ADMIN';
  const canEditSynonyms = isAdmin; // one dictionary for every account, so only admins change it
  const full = !user.is_guest; // guest workspaces are temporary: no credentials, 2FA or keys

  const nav = [
    { id: 'profile', label: 'Profile' },
    ...(full
      ? [
          { id: 'password', label: 'Password' },
          { id: 'two-factor', label: 'Two-factor' },
          { id: 'api-keys', label: 'API keys' },
        ]
      : []),
    ...(isAdmin ? [{ id: 'webhooks', label: 'Webhooks' }] : []),
    { id: 'synonyms', label: 'Search synonyms' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'session', label: 'Session' },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:grid lg:max-w-5xl lg:grid-cols-[168px_minmax(0,1fr)] lg:gap-10">
      <nav aria-label="Settings sections" className="hidden lg:block">
        <ul className="sticky top-6 space-y-0.5">
          {nav.map((n) => (
            <li key={n.id}>
              <a
                href={`#${n.id}`}
                className="block rounded-md px-2.5 py-1.5 text-[13px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-100"
              >
                {n.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 max-w-3xl space-y-10">
        {full ? (
          <ProfileSection key={user.id} user={user} />
        ) : (
          <p className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-[13px] leading-relaxed text-zinc-400">
            This is a guest workspace. Create an account from the banner at the top to set a password, two-factor
            authentication and API keys, and to keep your documents.
          </p>
        )}
        {full && <PasswordSection />}
        {full && <TwoFactorSection />}
        {full && <ApiKeysSection />}
        {isAdmin && <WebhooksSection />}
        <SynonymsSection canEdit={canEditSynonyms} />
        <PreferencesSection />
        <SessionSection email={user.email} />
      </div>
    </div>
  );
}
