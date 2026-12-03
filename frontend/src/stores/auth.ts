import { create } from 'zustand';
import { api, UserResponse, clearLegacyTokens } from '@/lib/api';

interface AuthState {
  user: UserResponse | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** true once the first session check has finished (signed in or not) */
  sessionChecked: boolean;
  login: (email: string, password: string, totpCode?: string) => Promise<void>;
  register: (email: string, password: string, name: string, role: string) => Promise<void>;
  /** one click, no sign-up: a private workspace on the real pipeline */
  startGuest: () => Promise<void>;
  logout: () => void;
  loadUser: () => Promise<void>;
  setUser: (user: UserResponse) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  sessionChecked: false,

  setUser: (user: UserResponse) => {
    set({ user, isAuthenticated: true });
  },

  startGuest: async () => {
    set({ isLoading: true });
    try {
      localStorage.removeItem('docintel_explicit_logout');
      await api.startGuest();
      await get().loadUser();
      if (!get().isAuthenticated) throw new Error('The guest workspace could not be opened. Try again.');
    } finally {
      set({ isLoading: false });
    }
  },

  login: async (email: string, password: string, totpCode?: string) => {
    set({ isLoading: true });
    try {
      localStorage.removeItem('docintel_explicit_logout');
      await api.login(email, password, totpCode); // throws on bad credentials / 2FA required
      await get().loadUser();
      if (!get().isAuthenticated) throw new Error('Signed in, but the session could not be loaded.');
    } finally {
      set({ isLoading: false });
    }
  },

  register: async (email: string, password: string, name: string, role: string) => {
    set({ isLoading: true });
    try {
      await api.register(email, password, name, role); // throws with the server's reason
    } finally {
      set({ isLoading: false });
    }
    await get().login(email, password);
  },

  logout: () => {
    // A guest has no password, so signing out is a one-way door: say so before it happens.
    if (
      get().user?.is_guest &&
      typeof window !== 'undefined' &&
      !window.confirm(
        'Leave this guest workspace? Guests cannot sign back in, and it is deleted within a day. ' +
          'To keep it, cancel and choose "Keep it: create an account" at the top.',
      )
    ) {
      return;
    }
    clearLegacyTokens();
    if (typeof window !== 'undefined') {
      localStorage.setItem('docintel_explicit_logout', 'true');
    }
    api.logout().catch(() => {});
    set({ user: null, isAuthenticated: false });
  },

  loadUser: async () => {
    if (typeof window !== 'undefined') {
      const explicitLogout = localStorage.getItem('docintel_explicit_logout');
      if (explicitLogout) {
        set({ user: null, isAuthenticated: false, sessionChecked: true });
        return;
      }
    }

    try {
      const user = await api.getMe();
      if (user && user.email) {
        set({ user, isAuthenticated: true, sessionChecked: true });
        return;
      }
    } catch {}

    // Clean slate: unauthenticated state for new visitors
    set({ user: null, isAuthenticated: false, sessionChecked: true });
  },
}));
