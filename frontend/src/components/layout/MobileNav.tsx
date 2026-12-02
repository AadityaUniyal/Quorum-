'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { clsx } from 'clsx';
import { LogOut, Menu, Plus, X } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { PRIMARY_NAV, SECONDARY_NAV } from './nav';
import { useUploadDialog } from './useUploadDialog';

const TABS = PRIMARY_NAV.slice(0, 3);

export const MobileNav: React.FC = () => {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const openUpload = useUploadDialog((s) => s.setOpen);
  const [more, setMore] = useState(false);
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');

  return (
    <nav
      aria-label="Workspace"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-black/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <ul className="grid h-14 grid-cols-5">
        {TABS.map((n) => {
          const Icon = n.icon;
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={isActive(n.href) ? 'page' : undefined}
                className={clsx(
                  'flex h-full flex-col items-center justify-center gap-0.5 text-[10px]',
                  isActive(n.href) ? 'text-white' : 'text-zinc-500',
                )}
              >
                <Icon className="h-5 w-5" />
                {n.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => openUpload(true)}
            className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-[10px] text-zinc-500"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-black">
              <Plus className="h-4 w-4" />
            </span>
            Upload
          </button>
        </li>
        <li>
          <Dialog.Root open={more} onOpenChange={setMore}>
            <Dialog.Trigger className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-[10px] text-zinc-500">
              <Menu className="h-5 w-5" />
              More
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
              <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-white/[0.08] bg-[#0c0c0e] p-3 pb-[calc(env(safe-area-inset-bottom)+12px)] text-white">
                <div className="flex items-center justify-between px-2 pb-2">
                  <Dialog.Title className="text-[15px] font-semibold">Go to</Dialog.Title>
                  <Dialog.Close aria-label="Close" className="rounded-md p-1.5 text-zinc-500">
                    <X className="h-4 w-4" />
                  </Dialog.Close>
                </div>
                <ul className="space-y-0.5">
                  {[...PRIMARY_NAV.slice(3), ...SECONDARY_NAV]
                    .filter((n) => !n.adminOnly || user?.role === 'ADMIN')
                    .map((n) => {
                      const Icon = n.icon;
                      return (
                        <li key={n.href}>
                          <Link
                            href={n.href}
                            onClick={() => setMore(false)}
                            className={clsx(
                              'flex h-11 items-center gap-3 rounded-lg px-3 text-[15px]',
                              isActive(n.href) ? 'bg-white/[0.08] text-white' : 'text-zinc-300',
                            )}
                          >
                            <Icon className="h-5 w-5 text-zinc-500" />
                            {n.label}
                          </Link>
                        </li>
                      );
                    })}
                  <li>
                    <button
                      type="button"
                      onClick={logout}
                      className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-[15px] text-zinc-300"
                    >
                      <LogOut className="h-5 w-5 text-zinc-500" />
                      Sign out
                    </button>
                  </li>
                </ul>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </li>
      </ul>
    </nav>
  );
};
