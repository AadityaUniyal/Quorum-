'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CornerDownLeft, FileText, Plus, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { useUIStore } from '@/stores/ui';
import { PRIMARY_NAV, SECONDARY_NAV } from './nav';
import { useUploadDialog } from './useUploadDialog';

interface Entry {
  id: string;
  group: 'Actions' | 'Pages' | 'Documents';
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const router = useRouter();
  const { commandPaletteOpen: open, setCommandPaletteOpen: setOpen } = useUIStore();
  const { isAuthenticated, user } = useAuthStore();
  const openUpload = useUploadDialog((s) => s.setOpen);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useUIStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const { data: docs = [] } = useQuery({
    queryKey: ['documents', 'palette'],
    queryFn: () => api.listDocuments(undefined, undefined, 0, 50),
    enabled: open && isAuthenticated,
    staleTime: 15000,
  });

  const entries = useMemo<Entry[]>(() => {
    const go = (href: string) => () => router.push(href);
    const list: Entry[] = [];
    if (isAuthenticated) {
      list.push({ id: 'upload', group: 'Actions', label: 'Upload documents', icon: Plus, run: () => openUpload(true) });
    }
    for (const n of [...PRIMARY_NAV, ...SECONDARY_NAV]) {
      if (n.adminOnly && user?.role !== 'ADMIN') continue;
      list.push({ id: n.href, group: 'Pages', label: n.label, hint: n.blurb, icon: n.icon, run: go(n.href) });
    }
    for (const d of docs) {
      list.push({
        id: d.id,
        group: 'Documents',
        label: d.filename,
        hint: d.status.replace(/_/g, ' ').toLowerCase(),
        icon: FileText,
        run: go(`/documents/${d.id}`),
      });
    }
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((e) => `${e.label} ${e.hint ?? ''}`.toLowerCase().includes(needle)) : list.slice(0, 18);
  }, [docs, q, isAuthenticated, user?.role, router, openUpload]);

  useEffect(() => setActive(0), [q, open]);

  const choose = (e?: Entry) => {
    if (!e) return;
    setOpen(false);
    setQ('');
    e.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, entries.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(entries[active]);
    }
  };

  let lastGroup = '';
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content
          onKeyDown={onKeyDown}
          className="fixed left-1/2 top-[14vh] z-50 w-[min(92vw,600px)] -translate-x-1/2 overflow-hidden rounded-xl border border-white/[0.1] bg-[#0c0c0e] text-white shadow-[0_40px_120px_-20px_rgba(0,0,0,0.95)]"
        >
          <Dialog.Title className="sr-only">Search Quorum</Dialog.Title>
          <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4">
            <Search className="h-4 w-4 text-zinc-500" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Jump to a page or document…"
              aria-label="Search pages and documents"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-activedescendant={entries[active] ? `pal-${entries[active].id}` : undefined}
              className="h-12 flex-1 bg-transparent text-[15px] text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <kbd className="rounded border border-white/10 px-1.5 font-mono text-[10px] text-zinc-500">esc</kbd>
          </div>
          <ul id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-1.5">
            {entries.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-zinc-500">No matches</li>}
            {entries.map((e, i) => {
              const header = e.group !== lastGroup ? e.group : null;
              lastGroup = e.group;
              const Icon = e.icon;
              return (
                <React.Fragment key={e.id}>
                  {header && <li className="px-3 pb-1 pt-2.5 text-[11px] font-medium text-zinc-500">{header}</li>}
                  <li
                    id={`pal-${e.id}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(e)}
                    className={clsx(
                      'flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-[14px]',
                      i === active ? 'bg-white/[0.07] text-white' : 'text-zinc-300',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-zinc-500" />
                    <span className="truncate">{e.label}</span>
                    {e.hint && <span className="ml-auto hidden truncate pl-4 text-[12px] text-zinc-500 sm:block">{e.hint}</span>}
                    {i === active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-zinc-500" />}
                  </li>
                </React.Fragment>
              );
            })}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
