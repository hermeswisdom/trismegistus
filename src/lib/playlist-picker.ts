import { create } from "zustand";

type PickerState = {
  trackId: string | null;
  open: (trackId: string) => void;
  close: () => void;
};

export const usePlaylistPicker = create<PickerState>((set) => ({
  trackId: null,
  open: (trackId) => set({ trackId }),
  close: () => set({ trackId: null }),
}));
