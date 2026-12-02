import { create } from 'zustand';
import { iosAudio } from '@/lib/iosAudio';

interface UIState {
  sidebarOpen: boolean;
  commandPaletteOpen: boolean;
  soundEnabled: boolean;

  toggleSidebar: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  sidebarOpen: true,
  commandPaletteOpen: false,
  // sound is opt-in: off unless the user turned it on in Settings
  soundEnabled: typeof window !== 'undefined' ? localStorage.getItem('quorum_sound_enabled') === 'true' : false,

  toggleSidebar: () => {
    iosAudio.playTap();
    set((s) => ({ sidebarOpen: !s.sidebarOpen }));
  },

  setCommandPaletteOpen: (open: boolean) => {
    if (open) iosAudio.playPop();
    set({ commandPaletteOpen: open });
  },

  setSoundEnabled: (enabled: boolean) => {
    iosAudio.setEnabled(enabled);
    if (enabled) iosAudio.playSuccess();
    set({ soundEnabled: enabled });
  },
}));
