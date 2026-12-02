'use client';

import React from 'react';
import { LogOut } from 'lucide-react';
import { useUIStore } from '@/stores/ui';
import { useAuthStore } from '@/stores/auth';
import { Panel, Section, btnSecondary } from './ui';

export function PreferencesSection() {
  const soundEnabled = useUIStore((s) => s.soundEnabled);
  const setSoundEnabled = useUIStore((s) => s.setSoundEnabled);

  return (
    <Section id="preferences" title="Preferences" description="Stored in this browser only.">
      <Panel>
        <label htmlFor="pref-sounds" className="flex cursor-pointer items-start gap-3 p-4">
          <input
            id="pref-sounds"
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => setSoundEnabled(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#2997ff]"
          />
          <span>
            <span className="block text-[13px] text-zinc-100">Interface sounds</span>
            <span className="mt-0.5 block text-[12px] text-zinc-500">A short click when you open the command palette or collapse the sidebar.</span>
          </span>
        </label>
      </Panel>
    </Section>
  );
}

export function SessionSection({ email }: { email: string }) {
  const logout = useAuthStore((s) => s.logout);
  return (
    <Section id="session" title="Session">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="min-w-0 text-[13px] text-zinc-400">
            Signed in as <span className="text-zinc-100">{email}</span>
          </p>
          <button type="button" onClick={logout} className={btnSecondary}>
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </Panel>
    </Section>
  );
}
