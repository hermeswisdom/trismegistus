import { createServerFn } from "@tanstack/react-start";
import { optionalSessionMiddleware } from "@/lib/auth/middleware";
import { londonDateKey } from "@/lib/daily-tablet";
import {
  emptyListenerBundle,
  mergeListenerBundle,
  parseDayList,
  parseIdList,
  type ListenerBundle,
} from "@/lib/listener-sync";
import { extraTrackList, TRACKS } from "@/lib/rooms";

function knownIds(): Set<string> {
  return new Set([...TRACKS, ...extraTrackList()].map((track) => track.id));
}

export type ListenerPrefsPayload = {
  bundle: ListenerBundle;
  signedIn: boolean;
};

function parseEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

async function readPrefs(userId: string): Promise<ListenerBundle> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{
    streakDays: string | null;
    alertsOptedIn: boolean | string | number | null;
    alertsEmail: string | null;
    lastVisitAt: string | null;
    seenTrackIds: string | null;
  }>`
    select
      streak_days as "streakDays",
      alerts_opted_in as "alertsOptedIn",
      alerts_email as "alertsEmail",
      last_visit_at as "lastVisitAt",
      seen_track_ids as "seenTrackIds"
    from user_prefs
    where user_id = ${userId}
  `;
  const row = rows[0];
  if (!row) return emptyListenerBundle();
  return {
    ...emptyListenerBundle(),
    streakDays: parseDayList(row.streakDays),
    alertsOptedIn:
      row.alertsOptedIn === true ||
      row.alertsOptedIn === 1 ||
      row.alertsOptedIn === "t" ||
      row.alertsOptedIn === "true",
    alertsEmail: parseEmail(row.alertsEmail),
    lastVisitAt: row.lastVisitAt ? String(row.lastVisitAt) : null,
    seenTrackIds: parseIdList(row.seenTrackIds),
  };
}

async function writePrefs(userId: string, bundle: ListenerBundle): Promise<void> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const streak = JSON.stringify(bundle.streakDays);
  const seen = JSON.stringify(bundle.seenTrackIds);
  const visit = bundle.lastVisitAt;
  await sql`
    insert into user_prefs (
      user_id, streak_days, alerts_opted_in, alerts_email,
      last_visit_at, seen_track_ids, updated_at
    )
    values (
      ${userId}, ${streak}, ${bundle.alertsOptedIn}, ${bundle.alertsEmail},
      ${visit}, ${seen}, now()
    )
    on conflict (user_id) do update
      set streak_days = excluded.streak_days,
          alerts_opted_in = excluded.alerts_opted_in,
          alerts_email = excluded.alerts_email,
          last_visit_at = excluded.last_visit_at,
          seen_track_ids = excluded.seen_track_ids,
          updated_at = now()
  `;
}

export const loadMyListenerPrefs = createServerFn({ method: "GET" })
  .middleware([optionalSessionMiddleware])
  .handler(async ({ context }): Promise<ListenerPrefsPayload> => {
    const user = context.sessionUser;
    if (!user) return { bundle: emptyListenerBundle(), signedIn: false };
    try {
      return { bundle: await readPrefs(user.id), signedIn: true };
    } catch {
      return { bundle: emptyListenerBundle(), signedIn: true };
    }
  });

export const syncMyListenerPrefs = createServerFn({ method: "POST" })
  .middleware([optionalSessionMiddleware])
  .validator((input: Partial<ListenerBundle>) => ({
    hearts: Array.isArray(input?.hearts) ? input.hearts.filter((id) => typeof id === "string") : [],
    playlists: [],
    streakDays: parseDayList(input?.streakDays),
    alertsOptedIn: Boolean(input?.alertsOptedIn),
    alertsEmail: parseEmail(input?.alertsEmail),
    lastVisitAt: typeof input?.lastVisitAt === "string" ? input.lastVisitAt : null,
    seenTrackIds: parseIdList(input?.seenTrackIds),
  }))
  .handler(async ({ data, context }): Promise<ListenerPrefsPayload> => {
    const user = context.sessionUser;
    const local: ListenerBundle = { ...emptyListenerBundle(), ...data };
    if (!user) return { bundle: local, signedIn: false };
    try {
      const remote = await readPrefs(user.id);
      const merged = mergeListenerBundle(local, remote, {
        today: londonDateKey(new Date()),
        known: knownIds(),
      });
      await writePrefs(user.id, merged);
      return { bundle: merged, signedIn: true };
    } catch {
      return { bundle: local, signedIn: true };
    }
  });

export const setMyAlertsPrefs = createServerFn({ method: "POST" })
  .middleware([optionalSessionMiddleware])
  .validator((input: { optedIn?: unknown; email?: unknown }) => ({
    optedIn: Boolean(input?.optedIn),
    email: parseEmail(input?.email),
  }))
  .handler(async ({ data, context }): Promise<ListenerPrefsPayload> => {
    const user = context.sessionUser;
    if (!user) {
      return {
        bundle: {
          ...emptyListenerBundle(),
          alertsOptedIn: data.optedIn,
          alertsEmail: data.email,
        },
        signedIn: false,
      };
    }
    try {
      const current = await readPrefs(user.id);
      const next = {
        ...current,
        alertsOptedIn: data.optedIn,
        alertsEmail: data.email,
      };
      await writePrefs(user.id, next);
      return { bundle: next, signedIn: true };
    } catch {
      return {
        bundle: {
          ...emptyListenerBundle(),
          alertsOptedIn: data.optedIn,
          alertsEmail: data.email,
        },
        signedIn: true,
      };
    }
  });

export type AdminAlertsStats = {
  optedIn: number;
  emails: string[];
};

/** Admin-only count + email export for New-Drop Alerts. Regular listeners never hit this. */
export const getAdminAlertStats = createServerFn({ method: "GET" }).handler(
  async (): Promise<AdminAlertsStats> => {
    const { requireAdmin } = await import("@/lib/upload-queue.server");
    await requireAdmin();
    try {
      const { getSql } = await import("@/lib/db");
      const sql = await getSql();
      const rows = await sql<{ email: string | null }>`
        select alerts_email as email
        from user_prefs
        where alerts_opted_in = true
      `;
      const emails = rows
        .map((row) => parseEmail(row.email))
        .filter((email): email is string => Boolean(email));
      return { optedIn: rows.length, emails };
    } catch {
      return { optedIn: 0, emails: [] };
    }
  },
);
