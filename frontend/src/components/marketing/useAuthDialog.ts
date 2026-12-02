import { create } from 'zustand';

export type AuthMode = 'signin' | 'signup';

interface AuthDialogState {
  open: boolean;
  mode: AuthMode;
  show: (mode: AuthMode) => void;
  setOpen: (open: boolean) => void;
  setMode: (mode: AuthMode) => void;
}

/** Lets the nav, hero and closing call-to-action open the same sign-in dialog. */
export const useAuthDialog = create<AuthDialogState>((set) => ({
  open: false,
  mode: 'signup',
  show: (mode) => set({ open: true, mode }),
  setOpen: (open) => set({ open }),
  setMode: (mode) => set({ mode }),
}));
