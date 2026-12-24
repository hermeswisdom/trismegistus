import { create } from "zustand";
import {
  detectNewDrops,
  parseAlertsPrefs,
  readStoredAlertsPrefs,
  readStoredVisit,
  writeStoredAlertsPrefs,
  writeStoredVisit,
  type AlertsPrefs,
  type DropVisit,
} from "@/lib/new-drops";
import { extraTrackList, TRACKS } from "@/lib/rooms";

function catalogIds(): string[] {
  return [...extraTrackList(), ...TRACKS].map((track) => track.id);
}

type AlertsState = {
  ready: boolean;
  newIds: string[];
  visit: DropVisit | null;
  prefs: AlertsPrefs;
  panelOpen: boolean;
  hydrate: () => void;
  openPanel: () => void;
  closePanel: () => void;
  markSeen: () => void;
  setPrefs: (prefs: AlertsPrefs) => void;
  replaceVisit: (visit: DropVisit, newIds?: string[]) => void;
};

export const useAlerts = create<AlertsState>((set, get) => ({
  ready: false,
  newIds: [],
  visit: null,
  prefs: { optedIn: false, email: "" },
  panelOpen: false,
  hydrate: () => {
    if (typeof window === "undefined" || get().ready) return;
    const visit = readStoredVisit();
    const detected = detectNewDrops(catalogIds(), visit);
    // Keep the previous seen set until the feed is opened, so the badge
    // survives a refresh. Persist last-visit time only.
    const stored = visit ?? detected.next;
    writeStoredVisit({ at: detected.next.at, seenIds: stored.seenIds });
    set({
      ready: true,
      visit: stored,
      newIds: detected.newIds,
      prefs: readStoredAlertsPrefs(),
    });
  },
  openPanel: () => set({ panelOpen: true }),
  closePanel: () => set({ panelOpen: false }),
  markSeen: () => {
    const next = detectNewDrops(catalogIds(), get().visit).next;
    writeStoredVisit(next);
    set({ visit: next, newIds: [] });
  },
  setPrefs: (prefs) => {
    const next = parseAlertsPrefs(prefs);
    writeStoredAlertsPrefs(next);
    set({ prefs: next });
  },
  replaceVisit: (visit, newIds) => {
    writeStoredVisit(visit);
    set({ visit, ...(newIds ? { newIds } : {}) });
  },
}));
