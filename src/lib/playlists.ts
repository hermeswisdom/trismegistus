/**
 * Named listener playlists: local CRUD, reorder, and share-link encoding.
 * Unsigned-in visitors keep lists in localStorage; signed-in lists also
 * persist to listener_playlists. A portable v1. token works with no DB.
 */

export const PLAYLISTS_KEY = "trismegistus-playlists";
export const PORTABLE_PLAYLIST_PREFIX = "v1.";
export const MAX_PLAYLISTS = 40;
export const MAX_PLAYLIST_TRACKS = 40;
export const MAX_PLAYLIST_TITLE = 60;

export type ListenerPlaylist = {
  id: string;
  title: string;
  trackIds: string[];
  updatedAt: number;
  /** Public slug when the list has been saved to the DB. */
  slug?: string;
};

export type PortablePlaylist = {
  title: string;
  ids: string[];
};

export function createPlaylistId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizePlaylistTitle(raw: unknown): string {
  const title = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_PLAYLIST_TITLE);
  return title;
}

export function playlistSlug(title: string, id: string): string {
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "list";
  const tail = id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase() || "list";
  return `${base}-${tail}`;
}

export function sanitizeTrackIds(
  ids: readonly unknown[],
  known?: ReadonlySet<string>,
  max = MAX_PLAYLIST_TRACKS,
): string[] {
  const next: string[] = [];
  for (const value of ids) {
    if (typeof value !== "string") continue;
    const id = value.trim();
    if (!id || id.length > 80) continue;
    if (known && !known.has(id)) continue;
    if (next.includes(id)) continue;
    next.push(id);
    if (next.length >= max) break;
  }
  return next;
}

export function parsePlaylist(raw: unknown, known?: ReadonlySet<string>): ListenerPlaylist | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!id || id.length > 80) return null;
  const title = normalizePlaylistTitle(rec.title) || "Untitled list";
  const trackIds = sanitizeTrackIds(
    Array.isArray(rec.trackIds) ? rec.trackIds : [],
    known,
  );
  const updatedAt =
    typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt)
      ? rec.updatedAt
      : 0;
  const slug =
    typeof rec.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rec.slug)
      ? rec.slug
      : undefined;
  return { id, title, trackIds, updatedAt, ...(slug ? { slug } : {}) };
}

export function parsePlaylistList(
  raw: unknown,
  known?: ReadonlySet<string>,
): ListenerPlaylist[] {
  if (!Array.isArray(raw)) return [];
  const lists: ListenerPlaylist[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const parsed = parsePlaylist(item, known);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    lists.push(parsed);
    if (lists.length >= MAX_PLAYLISTS) break;
  }
  return lists;
}

export function createPlaylist(
  title: string,
  trackIds: readonly string[] = [],
  known?: ReadonlySet<string>,
  now = Date.now(),
): ListenerPlaylist {
  const id = createPlaylistId();
  const cleanTitle = normalizePlaylistTitle(title) || "Untitled list";
  return {
    id,
    title: cleanTitle,
    trackIds: sanitizeTrackIds(trackIds, known),
    updatedAt: now,
    slug: playlistSlug(cleanTitle, id),
  };
}

export function renamePlaylist(
  list: ListenerPlaylist,
  title: string,
  now = Date.now(),
): ListenerPlaylist {
  const cleanTitle = normalizePlaylistTitle(title) || list.title;
  return {
    ...list,
    title: cleanTitle,
    slug: playlistSlug(cleanTitle, list.id),
    updatedAt: now,
  };
}

export function addTrackToPlaylist(
  list: ListenerPlaylist,
  trackId: string,
  known?: ReadonlySet<string>,
  now = Date.now(),
): ListenerPlaylist {
  const ids = sanitizeTrackIds([...list.trackIds, trackId], known);
  return { ...list, trackIds: ids, updatedAt: now };
}

export function removeTrackFromPlaylist(
  list: ListenerPlaylist,
  trackId: string,
  now = Date.now(),
): ListenerPlaylist {
  return {
    ...list,
    trackIds: list.trackIds.filter((id) => id !== trackId),
    updatedAt: now,
  };
}

export function movePlaylistTrack(
  list: ListenerPlaylist,
  trackId: string,
  direction: "up" | "down",
  now = Date.now(),
): ListenerPlaylist {
  const ids = [...list.trackIds];
  const at = ids.indexOf(trackId);
  if (at < 0) return list;
  const swap = direction === "up" ? at - 1 : at + 1;
  if (swap < 0 || swap >= ids.length) return list;
  const current = ids[at]!;
  ids[at] = ids[swap]!;
  ids[swap] = current;
  return { ...list, trackIds: ids, updatedAt: now };
}

export function reorderPlaylistTracks(
  list: ListenerPlaylist,
  fromIndex: number,
  toIndex: number,
  now = Date.now(),
): ListenerPlaylist {
  const ids = [...list.trackIds];
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex >= ids.length
  ) {
    return list;
  }
  const [moved] = ids.splice(fromIndex, 1);
  if (!moved) return list;
  ids.splice(toIndex, 0, moved);
  return { ...list, trackIds: ids, updatedAt: now };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  const b64 =
    typeof btoa === "function"
      ? btoa(bin)
      : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(token: string): Uint8Array | null {
  const padded = token.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  try {
    const b64 = padded + pad;
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, "base64"));
  } catch {
    return null;
  }
}

export function encodePortablePlaylist(
  playlist: { title: string; trackIds: readonly string[] } | PortablePlaylist,
  known?: ReadonlySet<string>,
): string {
  const title =
    "title" in playlist
      ? normalizePlaylistTitle(playlist.title)
      : normalizePlaylistTitle((playlist as PortablePlaylist).title);
  const ids = sanitizeTrackIds(
    "trackIds" in playlist ? playlist.trackIds : playlist.ids,
    known,
  );
  const json = JSON.stringify({ t: title || "Untitled list", i: ids });
  return PORTABLE_PLAYLIST_PREFIX + bytesToBase64Url(new TextEncoder().encode(json));
}

export function decodePortablePlaylist(
  key: string,
  known?: ReadonlySet<string>,
): PortablePlaylist | null {
  const raw = key.trim();
  if (!raw.startsWith(PORTABLE_PLAYLIST_PREFIX)) return null;
  const token = raw.slice(PORTABLE_PLAYLIST_PREFIX.length);
  if (!token || token.length > 4000) return null;
  const bytes = base64UrlToBytes(token);
  if (!bytes) return null;
  try {
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as { t?: unknown; i?: unknown };
    const title = normalizePlaylistTitle(parsed.t) || "Untitled list";
    const ids = sanitizeTrackIds(Array.isArray(parsed.i) ? parsed.i : [], known);
    if (ids.length === 0) return null;
    return { title, ids };
  } catch {
    return null;
  }
}

export function isPortablePlaylistKey(key: string): boolean {
  return key.trim().startsWith(PORTABLE_PLAYLIST_PREFIX);
}

export function isSavedPlaylistKey(key: string): boolean {
  const value = key.trim();
  if (!value || isPortablePlaylistKey(value)) return false;
  if (value.length > 80) return false;
  return /^[a-z0-9][a-z0-9-]*$/i.test(value);
}

export type ResolvedPlaylistShare =
  | { kind: "portable"; playlist: PortablePlaylist }
  | { kind: "saved"; key: string };

export function resolvePlaylistShareKey(
  key: string,
  known?: ReadonlySet<string>,
): ResolvedPlaylistShare | null {
  const value = key.trim();
  if (!value) return null;
  if (isPortablePlaylistKey(value)) {
    const playlist = decodePortablePlaylist(value, known);
    return playlist ? { kind: "portable", playlist } : null;
  }
  if (isSavedPlaylistKey(value)) return { kind: "saved", key: value };
  return null;
}

export function playlistSharePath(playlist: ListenerPlaylist): string {
  if (playlist.slug) return `/playlist/${encodeURIComponent(playlist.slug)}`;
  return `/playlist/${encodeURIComponent(encodePortablePlaylist(playlist))}`;
}

export function playlistPageUrl(
  playlist: ListenerPlaylist,
  origin = "https://atmanmusic.app",
): string {
  return `${origin.replace(/\/$/, "")}${playlistSharePath(playlist)}`;
}

export function mergePlaylists(
  local: readonly ListenerPlaylist[],
  remote: readonly ListenerPlaylist[],
  known?: ReadonlySet<string>,
): ListenerPlaylist[] {
  const byId = new Map<string, ListenerPlaylist>();
  for (const list of [...remote, ...local]) {
    const parsed = parsePlaylist(list, known);
    if (!parsed) continue;
    const existing = byId.get(parsed.id);
    if (!existing) {
      byId.set(parsed.id, parsed);
      continue;
    }
    const newer = parsed.updatedAt >= existing.updatedAt ? parsed : existing;
    const older = newer === parsed ? existing : parsed;
    const trackIds = sanitizeTrackIds([...newer.trackIds, ...older.trackIds], known);
    byId.set(parsed.id, {
      ...newer,
      trackIds,
      slug: newer.slug ?? older.slug,
    });
  }
  return [...byId.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_PLAYLISTS);
}

export function readStoredPlaylists(known?: ReadonlySet<string>): ListenerPlaylist[] {
  try {
    const raw = localStorage.getItem(PLAYLISTS_KEY);
    return parsePlaylistList(raw ? JSON.parse(raw) : [], known);
  } catch {
    return [];
  }
}

export function writeStoredPlaylists(lists: readonly ListenerPlaylist[]): void {
  try {
    localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(lists.slice(0, MAX_PLAYLISTS)));
  } catch {
    /* private mode */
  }
}
