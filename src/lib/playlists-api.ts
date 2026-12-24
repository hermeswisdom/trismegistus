import { createServerFn } from "@tanstack/react-start";
import { optionalSessionMiddleware } from "@/lib/auth/middleware";
import {
  mergePlaylists,
  parsePlaylist,
  parsePlaylistList,
  playlistSlug,
  type ListenerPlaylist,
} from "@/lib/playlists";

/** Keep well-formed ids even if guest tablets are not yet registered on this request. */

export type PlaylistsPayload = {
  lists: ListenerPlaylist[];
  signedIn: boolean;
};

export type PublicPlaylistPayload = {
  playlist: { title: string; trackIds: string[]; slug?: string } | null;
};

function rowToPlaylist(row: {
  id: string;
  title: string;
  slug: string;
  trackIds: string;
  updatedAt: string | Date | number;
}): ListenerPlaylist | null {
  let ids: unknown = [];
  try {
    ids = JSON.parse(row.trackIds);
  } catch {
    ids = [];
  }
  const updatedAt =
    typeof row.updatedAt === "number"
      ? row.updatedAt
      : new Date(row.updatedAt).getTime();
  return parsePlaylist(
    {
      id: row.id,
      title: row.title,
      slug: row.slug,
      trackIds: ids,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
    },
  );
}

async function readUserPlaylists(userId: string): Promise<ListenerPlaylist[]> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    title: string;
    slug: string;
    trackIds: string;
    updatedAt: string;
  }>`
    select id, title, slug, track_ids as "trackIds", updated_at as "updatedAt"
    from listener_playlists
    where user_id = ${userId}
    order by updated_at desc
  `;
  return rows
    .map(rowToPlaylist)
    .filter((list): list is ListenerPlaylist => Boolean(list));
}

async function upsertPlaylist(userId: string, list: ListenerPlaylist): Promise<void> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const slug = list.slug || playlistSlug(list.title, list.id);
  const trackIds = JSON.stringify(list.trackIds);
  const updated = new Date(list.updatedAt || Date.now()).toISOString();
  await sql`
    insert into listener_playlists (id, user_id, title, slug, track_ids, updated_at)
    values (${list.id}, ${userId}, ${list.title}, ${slug}, ${trackIds}, ${updated})
    on conflict (id) do update
      set title = excluded.title,
          slug = excluded.slug,
          track_ids = excluded.track_ids,
          updated_at = excluded.updated_at
    where listener_playlists.user_id = ${userId}
  `;
}

export const listMyPlaylists = createServerFn({ method: "GET" })
  .middleware([optionalSessionMiddleware])
  .handler(async ({ context }): Promise<PlaylistsPayload> => {
    const user = context.sessionUser;
    if (!user) return { lists: [], signedIn: false };
    try {
      return { lists: await readUserPlaylists(user.id), signedIn: true };
    } catch {
      return { lists: [], signedIn: true };
    }
  });

export const syncMyPlaylists = createServerFn({ method: "POST" })
  .middleware([optionalSessionMiddleware])
  .validator((lists: unknown) => parsePlaylistList(lists))
  .handler(async ({ data, context }): Promise<PlaylistsPayload> => {
    const user = context.sessionUser;
    if (!user) return { lists: data, signedIn: false };
    try {
      const remote = await readUserPlaylists(user.id);
      const merged = mergePlaylists(data, remote);
      for (const list of merged) {
        await upsertPlaylist(user.id, list);
      }
      return { lists: await readUserPlaylists(user.id), signedIn: true };
    } catch {
      return { lists: data, signedIn: true };
    }
  });

export const saveMyPlaylist = createServerFn({ method: "POST" })
  .middleware([optionalSessionMiddleware])
  .validator((input: unknown) => parsePlaylist(input))
  .handler(async ({ data, context }): Promise<PlaylistsPayload> => {
    const user = context.sessionUser;
    if (!user) return { lists: data ? [data] : [], signedIn: false };
    if (!data) {
      try {
        return { lists: await readUserPlaylists(user.id), signedIn: true };
      } catch {
        return { lists: [], signedIn: true };
      }
    }
    try {
      await upsertPlaylist(user.id, data);
      return { lists: await readUserPlaylists(user.id), signedIn: true };
    } catch {
      return { lists: [data], signedIn: true };
    }
  });

export const deleteMyPlaylist = createServerFn({ method: "POST" })
  .middleware([optionalSessionMiddleware])
  .validator((id: string) => (typeof id === "string" ? id.trim().slice(0, 80) : ""))
  .handler(async ({ data, context }): Promise<PlaylistsPayload> => {
    const user = context.sessionUser;
    if (!user) return { lists: [], signedIn: false };
    try {
      if (data) {
        const { getSql } = await import("@/lib/db");
        const sql = await getSql();
        await sql`
          delete from listener_playlists
          where user_id = ${user.id} and id = ${data}
        `;
      }
      return { lists: await readUserPlaylists(user.id), signedIn: true };
    } catch {
      return { lists: [], signedIn: true };
    }
  });

export const loadPublicPlaylist = createServerFn({ method: "GET" })
  .validator((key: string) => (typeof key === "string" ? key.trim().slice(0, 80) : ""))
  .handler(async ({ data }): Promise<PublicPlaylistPayload> => {
    if (!data) return { playlist: null };
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<{
        id: string;
        title: string;
        slug: string;
        trackIds: string;
        updatedAt: string;
      }>`
        select id, title, slug, track_ids as "trackIds", updated_at as "updatedAt"
        from listener_playlists
        where slug = ${data} or id = ${data}
        limit 1
      `;
      const parsed = rows[0] ? rowToPlaylist(rows[0]) : null;
      if (!parsed) return { playlist: null };
      return {
        playlist: {
          title: parsed.title,
          trackIds: parsed.trackIds,
          slug: parsed.slug,
        },
      };
    } catch {
      return { playlist: null };
    }
  });
