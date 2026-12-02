'use client';

import React, { useState } from 'react';
import { usePathname } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Bell, Inbox, Search } from 'lucide-react';
import * as Popover from '@radix-ui/react-popover';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { useUIStore } from '@/stores/ui';
import { navFor } from './nav';
import { ago } from '@/lib/time';

interface Notice {
  id: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export const Header: React.FC = () => {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { isDemoMode } = useAuthStore();
  const { setCommandPaletteOpen } = useUIStore();
  const [open, setOpen] = useState(false);
  const current = navFor(pathname);

  const { data: notices = [] } = useQuery<Notice[]>({
    queryKey: ['notifications'],
    queryFn: async () => (isDemoMode ? [] : ((await api.getNotifications().catch(() => [])) as Notice[])),
    refetchInterval: 30000,
    staleTime: 10000,
  });
  const markRead = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const unread = notices.filter((n) => !n.is_read).length;

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/[0.06] bg-black/80 px-4 backdrop-blur-xl sm:px-6">
      <div className="min-w-0">
        <h1 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-white">{current?.label ?? 'Quorum'}</h1>
        {current && <p className="hidden truncate text-[12px] text-zinc-500 sm:block">{current.blurb}</p>}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex h-8 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 text-[13px] text-zinc-400 transition-colors hover:border-white/[0.14] hover:text-zinc-200"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Search or jump to…</span>
          <kbd className="hidden rounded border border-white/10 px-1 font-mono text-[10px] text-zinc-500 sm:inline">⌘K</kbd>
        </button>

        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
              className="relative rounded-md p-2 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <Bell className="h-4 w-4" />
              {unread > 0 && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#2997ff]" />}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={8}
              className="z-50 w-80 rounded-xl border border-white/[0.08] bg-[#0c0c0e] p-1.5 text-white shadow-[0_24px_60px_-12px_rgba(0,0,0,0.9)]"
            >
              <div className="flex items-center justify-between px-2.5 py-2 text-[12px]">
                <span className="font-medium">Notifications</span>
                {unread > 0 && <span className="tabular text-zinc-500">{unread} unread</span>}
              </div>
              <div className="max-h-80 overflow-y-auto">
                {notices.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-[12px] text-zinc-500">
                    <Inbox className="h-5 w-5 opacity-50" />
                    Nothing yet
                  </div>
                ) : (
                  notices.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => !n.is_read && markRead.mutate(n.id)}
                      className={clsx(
                        'block w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]',
                        !n.is_read && 'bg-[#2997ff]/[0.06]',
                      )}
                    >
                      <div className="text-[13px] text-zinc-100">{n.title}</div>
                      <div className="mt-0.5 text-[12px] text-zinc-400">{n.message}</div>
                      <div className="mt-1 text-[11px] text-zinc-600">
                        {ago(n.created_at)}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </header>
  );
};
