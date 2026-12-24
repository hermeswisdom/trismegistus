/**
 * In-app New Drops: tracks that appeared in the catalogue since the last visit.
 * Zero paid infra — last-visit + seen ids live in localStorage (and user_prefs
 * when signed in). Email opt-in is stored for a later optional Resend blast.
 */

export const NEW_DROPS_KEY = "trismegistus-new-drops";
export const ALERTS_PREFS_KEY = "trismegistus-alerts-prefs";

export type DropVisit = {
  at: string;
  seenIds: string[];
};

export type AlertsPrefs = {
  optedIn: boolean;
  email: string;
};

export function parseDropVisit(raw: unknown): DropVisit | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const at = typeof rec.at === "string" ? rec.at : "";
  const seenIds = Array.isArray(rec.seenIds)
    ? rec.seenIds.filter((id): id is string => typeof id === "string" && Boolean(id.trim()))
    : [];
  if (!at && seenIds.length === 0) return null;
  return { at: at || new Date(0).toISOString(), seenIds };
}

export function parseAlertsPrefs(raw: unknown): AlertsPrefs {
  if (!raw || typeof raw !== "object") return { optedIn: false, email: "" };
  const rec = raw as Record<string, unknown>;
  const email =
    typeof rec.email === "string" ? rec.email.trim().toLowerCase() : "";
  return {
    optedIn: Boolean(rec.optedIn),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
  };
}

/**
 * First visit: nothing is "new" (the whole wall is new). Later visits: any
 * catalogue id that was not seen last time is a drop. Seen set then becomes
 * the current catalogue so the badge clears after the feed is opened.
 */
export function detectNewDrops(
  catalogIds: readonly string[],
  visit: DropVisit | null,
  now = new Date(),
): { newIds: string[]; next: DropVisit } {
  const known = catalogIds.filter(Boolean);
  const at = now.toISOString();
  if (!visit || visit.seenIds.length === 0) {
    return { newIds: [], next: { at, seenIds: [...known] } };
  }
  const seen = new Set(visit.seenIds);
  const newIds = known.filter((id) => !seen.has(id));
  return { newIds, next: { at, seenIds: [...known] } };
}

export function markDropsSeen(
  visit: DropVisit,
  catalogIds: readonly string[],
  now = new Date(),
): DropVisit {
  const seen = new Set(visit.seenIds);
  for (const id of catalogIds) {
    if (id) seen.add(id);
  }
  return { at: now.toISOString(), seenIds: [...seen] };
}

export function newDropsFeed<T extends { id: string }>(
  tracks: readonly T[],
  newIds: readonly string[],
): T[] {
  const want = new Set(newIds);
  return tracks.filter((track) => want.has(track.id));
}

export function readStoredVisit(): DropVisit | null {
  try {
    const raw = localStorage.getItem(NEW_DROPS_KEY);
    return parseDropVisit(raw ? JSON.parse(raw) : null);
  } catch {
    return null;
  }
}

export function writeStoredVisit(visit: DropVisit): void {
  try {
    localStorage.setItem(NEW_DROPS_KEY, JSON.stringify(visit));
  } catch {
    /* private mode */
  }
}

export function readStoredAlertsPrefs(): AlertsPrefs {
  try {
    const raw = localStorage.getItem(ALERTS_PREFS_KEY);
    return parseAlertsPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { optedIn: false, email: "" };
  }
}

export function writeStoredAlertsPrefs(prefs: AlertsPrefs): void {
  try {
    localStorage.setItem(ALERTS_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode */
  }
}

/** Optional later hook: a free Resend blast needs RESEND_API_KEY. Never required. */
export function resendConfigured(env: Record<string, string | undefined> | undefined): boolean {
  return Boolean(env?.RESEND_API_KEY?.trim());
}
