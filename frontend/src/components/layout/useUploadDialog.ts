import { create } from 'zustand';

interface UploadDialogState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useUploadDialog = create<UploadDialogState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
