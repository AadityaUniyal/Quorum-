'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { useAuthStore } from '@/stores/auth';
import { UsersPanel } from '@/components/admin/UsersPanel';
import { AuditTrail } from '@/components/admin/AuditTrail';

const TABS = [
  { key: 'users', label: 'Users' },
  { key: 'audit', label: 'Audit trail' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export default function AdminPage() {
  const user = useAuthStore((s) => s.user);
  const [tab, setTab] = useState<Tab>('users');

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="rounded-xl border border-white/[0.06] bg-[#0a0a0a] px-4 py-10 text-center">
          <p className="text-[14px] text-zinc-200">Admins only</p>
          <p className="mt-1 text-[13px] text-zinc-500">
            Managing users and reading the full audit trail needs the Admin role. Ask an admin if you need access.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block text-[13px] text-[#2997ff] hover:underline">
            Back to overview
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div role="tablist" aria-label="Admin sections" className="flex gap-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            id={`admin-tab-${t.key}`}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            aria-controls={`admin-panel-${t.key}`}
            onClick={() => setTab(t.key)}
            className={clsx(
              'h-8 rounded-md px-3 text-[13px] transition-colors',
              tab === t.key ? 'bg-white/[0.09] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id={`admin-panel-${tab}`} role="tabpanel" aria-labelledby={`admin-tab-${tab}`} className="mt-4">
        {tab === 'users' ? <UsersPanel meId={user.id} /> : <AuditTrail />}
      </div>
    </div>
  );
}
