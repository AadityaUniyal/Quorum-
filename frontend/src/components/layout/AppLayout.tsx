'use client';

import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MobileNav } from './MobileNav';
import { CommandPalette } from './CommandPalette';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import { UploadDialog } from './UploadDialog';
import { GuestBanner } from './GuestBanner';
import { WakingNotice } from './WakingNotice';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 5000 } },
});

const toaster = (
  <Toaster
    position="bottom-right"
    toastOptions={{
      duration: 4000,
      style: {
        background: '#0c0c0e',
        color: '#f5f5f7',
        border: '1px solid rgba(255,255,255,0.08)',
        fontSize: '13px',
        borderRadius: '10px',
        boxShadow: '0 16px 40px rgba(0,0,0,0.8)',
      },
      success: { iconTheme: { primary: '#30d158', secondary: '#000' } },
      error: { iconTheme: { primary: '#ff453a', secondary: '#000' } },
    }}
  />
);

const PUBLIC = new Set(['/', '/pricing']);

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { loadUser, isAuthenticated, sessionChecked } = useAuthStore();
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const isPublic = PUBLIC.has(pathname);

  useEffect(() => {
    setMounted(true);
    loadUser();
    // Older builds stored cosmetic overrides here; the workspace now has one look.
    document.documentElement.removeAttribute('data-accent');
    document.documentElement.removeAttribute('data-font');
  }, [loadUser]);

  // Signed-out visitors to a workspace page go to sign-in and come back afterwards.
  useEffect(() => {
    if (!isPublic && sessionChecked && !isAuthenticated) {
      router.replace(`/?signin=1&next=${encodeURIComponent(pathname)}`);
    }
  }, [isPublic, sessionChecked, isAuthenticated, pathname, router]);

  // Public pages render on the server; nothing on them depends on the session.
  if (isPublic) {
    return (
      <QueryClientProvider client={queryClient}>
        <div className="min-h-screen bg-black font-sans text-foreground">
          <main id="main-content">{children}</main>
        </div>
        {mounted && <CommandPalette />}
        <WakingNotice />
        {toaster}
      </QueryClientProvider>
    );
  }

  if (!mounted || !sessionChecked || !isAuthenticated) {
    return (
      <div className="flex h-screen items-center justify-center bg-black" aria-busy="true">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-600" aria-label="Loading workspace" />
        <WakingNotice />
      </div>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex h-screen overflow-hidden bg-black text-zinc-100">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <GuestBanner />
          <Header />
          <main id="main-content" className="flex-1 overflow-auto pb-16 md:pb-0">
            {children}
          </main>
          <MobileNav />
        </div>
      </div>
      <CommandPalette />
      <KeyboardShortcutsModal />
      <UploadDialog />
      <WakingNotice />
      {toaster}
    </QueryClientProvider>
  );
};
