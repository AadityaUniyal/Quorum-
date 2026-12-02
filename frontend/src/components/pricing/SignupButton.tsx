'use client';

import React from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useAuthStore } from '@/stores/auth';
import { useAuthDialog } from '@/components/marketing/useAuthDialog';

/** Opens the shared sign-up dialog, or goes to the workspace when already signed in. */
export function SignupButton({ className, label = 'Create a free account' }: { className?: string; label?: string }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const show = useAuthDialog((s) => s.show);
  const cls = clsx(
    'inline-flex h-11 items-center justify-center rounded-full bg-white px-6 text-[15px] font-medium text-black hover:opacity-90',
    className,
  );

  if (isAuthenticated) {
    return (
      <Link href="/dashboard" className={cls}>
        Open workspace
      </Link>
    );
  }
  return (
    <button type="button" onClick={() => show('signup')} className={cls}>
      {label}
    </button>
  );
}
