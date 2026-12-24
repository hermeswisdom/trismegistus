/**
 * Playback sequence for a named playlist. The wall player uses this instead
 * of catalogue order while a list is armed; finishing the last track stops.
 */

export const PLAY_QUEUE_KEY = "trismegistus-play-queue";

export type PlayQueue = {
  ids: string[];
  title: string;
  source?: string;
};

export function parsePlayQueue(
  raw: unknown,
  known?: ReadonlySet<string>,
): PlayQueue | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const ids: string[] = [];
  if (Array.isArray(rec.ids)) {
    for (const value of rec.ids) {
      if (typeof value !== "string") continue;
      const id = value.trim();
      if (!id) continue;
      if (known && !known.has(id)) continue;
      if (ids.includes(id)) continue;
      ids.push(id);
    }
  }
  if (ids.length === 0) return null;
  const title =
    typeof rec.title === "string" && rec.title.trim()
      ? rec.title.replace(/\s+/g, " ").trim().slice(0, 80)
      : "Playlist";
  const source =
    typeof rec.source === "string" && rec.source.trim()
      ? rec.source.trim().slice(0, 80)
      : undefined;
  return { ids, title, ...(source ? { source } : {}) };
}

/** Next id in the list after `currentId`. Does not wrap: last track ends the sequence. */
export function nextInQueue(
  ids: readonly string[],
  currentId: string,
): string | undefined {
  if (ids.length === 0) return undefined;
  const at = ids.indexOf(currentId);
  if (at < 0) return ids[0];
  return ids[at + 1];
}

/** Previous id in the list. Does not wrap. */
export function previousInQueue(
  ids: readonly string[],
  currentId: string,
): string | undefined {
  if (ids.length === 0) return undefined;
  const at = ids.indexOf(currentId);
  if (at <= 0) return undefined;
  return ids[at - 1];
}

export function queueContains(ids: readonly string[], trackId: string): boolean {
  return ids.includes(trackId);
}

export function readStoredQueue(known?: ReadonlySet<string>): PlayQueue | null {
  try {
    const raw = sessionStorage.getItem(PLAY_QUEUE_KEY);
    return parsePlayQueue(raw ? JSON.parse(raw) : null, known);
  } catch {
    return null;
  }
}

export function writeStoredQueue(queue: PlayQueue | null): void {
  try {
    if (!queue || queue.ids.length === 0) sessionStorage.removeItem(PLAY_QUEUE_KEY);
    else sessionStorage.setItem(PLAY_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* private mode */
  }
}
