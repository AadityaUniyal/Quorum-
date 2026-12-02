'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { LogOut, PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { useUIStore } from '@/stores/ui';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { PRIMARY_NAV, SECONDARY_NAV, type NavItem } from './nav';
import { useUploadDialog } from './useUploadDialog';

export const Sidebar: React.FC = () => {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const { sidebarOpen, toggleSidebar } = useUIStore();
  const openUpload = useUploadDialog((s) => s.setOpen);

  const { data: queue } = useQuery({
    queryKey: ['review-queue'],
    queryFn: api.getReviewQueue,
    refetchInterval: 20000,
    staleTime: 10000,
  });
  const waiting = queue?.length ?? 0;

  const item = (n: NavItem) => {
    if (n.adminOnly && user?.role !== 'ADMIN') return null;
    const active = pathname === n.href || pathname.startsWith(n.href + '/');
    const Icon = n.icon;
    const badge = n.href === '/review' && waiting > 0 ? waiting : null;
    return (
      <li key={n.href}>
        <Link
          href={n.href}
          aria-current={active ? 'page' : undefined}
          title={sidebarOpen ? undefined : n.label}
          className={clsx(
            'group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors',
            active ? 'bg-white/[0.08] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100',
            !sidebarOpen && 'justify-center px-0',
          )}
        >
          <Icon className={clsx('h-4 w-4 shrink-0', active ? 'text-white' : 'text-zinc-500 group-hover:text-zinc-300')} />
          {sidebarOpen && <span className="flex-1 truncate">{n.label}</span>}
          {badge !== null &&
            (sidebarOpen ? (
              <span className="tabular rounded-full bg-[#ff9f0a]/15 px-1.5 text-[11px] font-medium leading-5 text-[#ffb340]">
                {badge}
              </span>
            ) : (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#ff9f0a]" aria-label={`${badge} waiting`} />
            ))}
        </Link>
      </li>
    );
  };

  return (
    <aside
      aria-label="Workspace"
      className={clsx(
        'hidden h-screen shrink-0 flex-col border-r border-white/[0.06] bg-[#050505] md:flex',
        sidebarOpen ? 'w-56' : 'w-14',
      )}
    >
      <div className={clsx('flex h-14 items-center', sidebarOpen ? 'justify-between px-3' : 'justify-center')}>
        {sidebarOpen && (
          <Link href="/dashboard" aria-label="Quorum overview" className="rounded-md px-1">
            <BrandLogo size="sm" />
          </Link>
        )}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
        >
          {sidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
        </button>
      </div>

      <div className={clsx('pb-3', sidebarOpen ? 'px-3' : 'px-2')}>
        <button
          type="button"
          onClick={() => openUpload(true)}
          className={clsx(
            'flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-white text-[13px] font-medium text-black transition-opacity hover:opacity-90',
          )}
          title={sidebarOpen ? undefined : 'Upload documents'}
        >
          <Plus className="h-4 w-4" />
          {sidebarOpen && 'Upload'}
        </button>
      </div>

      <nav aria-label="Primary" className={clsx('flex-1 overflow-y-auto', sidebarOpen ? 'px-3' : 'px-2')}>
        <ul className="space-y-0.5">{PRIMARY_NAV.map(item)}</ul>
      </nav>

      <div className={clsx('border-t border-white/[0.06] py-3', sidebarOpen ? 'px-3' : 'px-2')}>
        <ul className="space-y-0.5">{SECONDARY_NAV.map(item)}</ul>
        {user && (
          <div className={clsx('mt-3 flex items-center gap-2.5', !sidebarOpen && 'justify-center')}>
            <div
              aria-hidden
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[12px] font-medium text-zinc-200"
            >
              {(user.full_name || user.email || 'U')[0].toUpperCase()}
            </div>
            {sidebarOpen && (
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-zinc-200">{user.full_name || user.email}</div>
                <div className="text-[11px] capitalize text-zinc-500">{(user.role || '').toLowerCase()}</div>
              </div>
            )}
            {sidebarOpen && (
              <button
                type="button"
                onClick={logout}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
