'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useAuthStore } from '@/stores/auth';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { useAuthDialog } from './useAuthDialog';

const LINKS = [
  { href: '/#how', label: 'How it works' },
  { href: '/#results', label: 'Results' },
  { href: '/#architecture', label: 'Architecture' },
  { href: '/pricing', label: 'Pricing' },
];

export function SiteNav() {
  const { isAuthenticated } = useAuthStore();
  const show = useAuthDialog((s) => s.show);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={clsx(
        'fixed inset-x-0 top-0 z-40 transition-colors duration-300',
        scrolled ? 'border-b border-white/[0.07] bg-black/70 backdrop-blur-xl backdrop-saturate-150' : 'bg-transparent',
      )}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:text-black"
      >
        Skip to content
      </a>
      <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="Quorum home" className="rounded-lg">
          <BrandLogo size="sm" />
        </Link>
        <ul className="hidden items-center gap-7 text-[13px] text-zinc-400 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="transition-colors hover:text-white">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center rounded-full bg-white px-4 text-[13px] font-medium text-black hover:opacity-90"
            >
              Open workspace
            </Link>
          ) : (
            <>
              <button
                type="button"
                onClick={() => show('signin')}
                className="hidden h-9 rounded-full px-3 text-[13px] text-zinc-300 hover:text-white sm:inline-flex sm:items-center"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => show('signup')}
                className="inline-flex h-9 items-center rounded-full bg-white px-4 text-[13px] font-medium text-black hover:opacity-90"
              >
                Get started
              </button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
