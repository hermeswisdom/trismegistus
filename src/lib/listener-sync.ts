/**
 * Merge local listener state with the signed-in server copy so a second
 * device never drops Hearts, lists, or the daily-rite streak.
 */
import { STREAK_KEEP_DAYS, streakCount, type StreakRecord } from "./listen-streak.ts";
import { mergeFavoriteIds } from "./favorites-sync.ts";
import { mergePlaylists, type ListenerPlaylist } from "./playlists.ts";

export { mergeFavoriteIds, mergePlaylists };

export function mergeStreakDays(
  local: readonly string[],
  remote: readonly string[],
  today: string,
): StreakRecord {
  const unique = new Set<string>();
  for (const day of [...remote, ...local]) {
    if (typeof day !== "string") continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    unique.add(day);
  }
  const days = [...unique].sort().slice(-STREAK_KEEP_DAYS);
  return { days, count: streakCount(days, today) };
}

export type ListenerBundle = {
  hearts: string[];
  playlists: ListenerPlaylist[];
  streakDays: string[];
  alertsOptedIn: boolean;
  alertsEmail: string | null;
  lastVisitAt: string | null;
  seenTrackIds: string[];
};

export function emptyListenerBundle(): ListenerBundle {
  return {
    hearts: [],
    playlists: [],
    streakDays: [],
    alertsOptedIn: false,
    alertsEmail: null,
    lastVisitAt: null,
    seenTrackIds: [],
  };
}

export function mergeListenerBundle(
  local: ListenerBundle,
  remote: ListenerBundle,
  opts: { today: string; known?: ReadonlySet<string> },
): ListenerBundle {
  const streak = mergeStreakDays(local.streakDays, remote.streakDays, opts.today);
  const seen = new Set<string>();
  for (const id of [...remote.seenTrackIds, ...local.seenTrackIds]) {
    if (opts.known && !opts.known.has(id)) continue;
    if (id) seen.add(id);
  }
  return {
    hearts: mergeFavoriteIds(local.hearts, remote.hearts, opts.known),
    playlists: mergePlaylists(local.playlists, remote.playlists, opts.known),
    streakDays: streak.days,
    alertsOptedIn: local.alertsOptedIn || remote.alertsOptedIn,
    alertsEmail: local.alertsEmail || remote.alertsEmail,
    lastVisitAt: laterInstant(local.lastVisitAt, remote.lastVisitAt),
    seenTrackIds: [...seen],
  };
}

function laterInstant(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export function parseDayList(raw: unknown): string[] {
  if (typeof raw === "string") {
    try {
      return parseDayList(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (day): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day),
  );
}

export function parseIdList(raw: unknown): string[] {
  if (typeof raw === "string") {
    try {
      return parseIdList(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === "string" && Boolean(id.trim()));
}
