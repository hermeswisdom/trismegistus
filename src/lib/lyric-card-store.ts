import { create } from "zustand";
import {
  pickStandoutLines,
  selectLyricLines,
  splitLyricLines,
  toggleLyricLine,
  type LyricLine,
} from "@/lib/lyric-lines";
import { getMeaning } from "@/lib/rooms";
import type { LyricCardPresetId } from "@/lib/lyric-card";

type LyricCardState = {
  trackId: string | null;
  selected: number[];
  preset: LyricCardPresetId;
  open: boolean;
  start: (trackId: string) => void;
  close: () => void;
  toggleLine: (index: number) => void;
  quickPick: () => void;
  setSelected: (indexes: number[]) => void;
  setPreset: (preset: LyricCardPresetId) => void;
  openGenerator: () => void;
};

export const useLyricCard = create<LyricCardState>((set, get) => ({
  trackId: null,
  selected: [],
  preset: "square",
  open: false,
  start: (trackId) =>
    set({ trackId, selected: [], preset: "square", open: false }),
  close: () => set({ trackId: null, selected: [], open: false }),
  toggleLine: (index) =>
    set({ selected: toggleLyricLine(get().selected, index) }),
  quickPick: () => {
    const trackId = get().trackId;
    if (!trackId) return;
    const picked = pickStandoutLines(getMeaning(trackId), 2);
    set({ selected: picked.map((line) => line.index), open: picked.length > 0 });
  },
  setSelected: (indexes) => set({ selected: [...indexes] }),
  setPreset: (preset) => set({ preset }),
  openGenerator: () => {
    if (get().selected.length === 0) return;
    set({ open: true });
  },
}));

export function selectedLyricLines(trackId: string | null, selected: readonly number[]): LyricLine[] {
  if (!trackId) return [];
  return selectLyricLines(splitLyricLines(getMeaning(trackId)), selected);
}
