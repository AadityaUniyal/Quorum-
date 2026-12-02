import { create } from 'zustand';
import { api, UserResponse, clearLegacyTokens, DEMO_MODE_ENABLED } from '@/lib/api';

interface AuthState {
  user: UserResponse | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isDemoMode: boolean;
  /** true once the first session check has finished (signed in or not) */
  sessionChecked: boolean;
  login: (email: string, password: string, totpCode?: string) => Promise<void>;
  register: (email: string, password: string, name: string, role: string) => Promise<void>;
  loginAsDemoUser: (role?: string) => void;
  logout: () => void;
  loadUser: () => Promise<void>;
  setUser: (user: UserResponse) => void;
}

const DEMO_USER_KEY = 'docintel_demo_session';

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  isDemoMode: false,
  sessionChecked: false,

  setUser: (user: UserResponse) => {
    set({ user, isAuthenticated: true });
  },

  loginAsDemoUser: (role: string = 'ADMIN') => {
    if (!DEMO_MODE_ENABLED) return;
    const demoUser: UserResponse = {
      id: 'usr_founder_' + Math.random().toString(36).substring(2, 6),
      email: role === 'REVIEWER' ? 'elena.rostova@quorum.ai' : role === 'OPERATOR' ? 'marcus.chen@quorum.ai' : 'founder@quorum.ai',
      full_name: role === 'REVIEWER' ? 'Elena Rostova (Senior Risk Reconciler)' : role === 'OPERATOR' ? 'Marcus Chen (Ops Engineer)' : 'Alex Vance (Lead Auditor)',
      role: role as any,
      created_at: new Date().toISOString(),
    };
    if (typeof window !== 'undefined') {
      localStorage.setItem(DEMO_USER_KEY, JSON.stringify(demoUser));
      localStorage.setItem('doc_intel_token', 'demo-jwt-bypass-token');
    }
    set({ user: demoUser, isAuthenticated: true, isDemoMode: true });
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
    clearLegacyTokens();
    if (typeof window !== 'undefined') {
      localStorage.removeItem(DEMO_USER_KEY);
      localStorage.setItem('docintel_explicit_logout', 'true');
    }
    api.logout().catch(() => {});
    set({ user: null, isAuthenticated: false, isDemoMode: false });
  },

  loadUser: async () => {
    if (typeof window !== 'undefined') {
      const explicitLogout = localStorage.getItem('docintel_explicit_logout');
      if (explicitLogout) {
        set({ user: null, isAuthenticated: false, isDemoMode: false, sessionChecked: true });
        return;
      }

      const storedDemo = DEMO_MODE_ENABLED ? localStorage.getItem(DEMO_USER_KEY) : null;
      if (!DEMO_MODE_ENABLED) localStorage.removeItem(DEMO_USER_KEY);
      if (storedDemo) {
        try {
          const parsed = JSON.parse(storedDemo);
          if (parsed && parsed.email) {
            set({ user: parsed, isAuthenticated: true, isDemoMode: true, sessionChecked: true });
            return;
          }
        } catch {
          localStorage.removeItem(DEMO_USER_KEY);
        }
      }
    }

    try {
      const user = await api.getMe();
      if (user && user.email) {
        set({ user, isAuthenticated: true, isDemoMode: false, sessionChecked: true });
        return;
      }
    } catch {}

    // Clean slate: unauthenticated state for new visitors
    set({ user: null, isAuthenticated: false, isDemoMode: false, sessionChecked: true });
  },
}));
