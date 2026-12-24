import { useEffect, useRef } from "react";
import { authEnabled } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useAlerts } from "@/lib/alerts-store";
import { idsFromHeartMap, isSignedInForSaves } from "@/lib/favorites-sync";
import { useHearts } from "@/lib/hearts";
import { londonDateKey } from "@/lib/daily-tablet";
import { loadMyListenerPrefs } from "@/lib/listener-prefs";
import { mergeListenerBundle } from "@/lib/listener-sync";
import { readStreak, streakCount, writeStreak } from "@/lib/listen-streak";
import { detectNewDrops } from "@/lib/new-drops";
import { listMyPlaylists, syncMyPlaylists } from "@/lib/playlists-api";
import { usePlaylists } from "@/lib/playlists-store";
import { extraTrackList, TRACKS } from "@/lib/rooms";
import { whenVisible } from "@/lib/visible-gate";

function catalogIds(): string[] {
  return [...extraTrackList(), ...TRACKS].map((track) => track.id);
}

/** Hydrate lists + alerts locally; merge streak / lists / visit when a real session is on. */
export function ListenerSync() {
  const hydrateLists = usePlaylists((s) => s.hydrate);
  const replaceLists = usePlaylists((s) => s.replace);
  const hydrateAlerts = useAlerts((s) => s.hydrate);
  const replaceVisit = useAlerts((s) => s.replaceVisit);
  const setPrefs = useAlerts((s) => s.setPrefs);
  const { user, isPending } = useCurrentUserState();
  const mergedFor = useRef<string | null>(null);

  useEffect(() => {
    hydrateLists();
    hydrateAlerts();
  }, [hydrateLists, hydrateAlerts]);

  useEffect(() => {
    if (
      !isSignedInForSaves({
        authEnabled,
        userId: user?.id,
        isDevFallback: user?.isDevFallback,
      })
    ) {
      mergedFor.current = null;
      return;
    }
    if (isPending || !user) return;
    if (mergedFor.current === user.id) return;
    mergedFor.current = user.id;
    whenVisible("listener-merge", () => {
      void (async () => {
        try {
          const today = londonDateKey(new Date());
          const localStreak = readStreak(today);
          const localLists = usePlaylists.getState().lists;
          const localVisit = useAlerts.getState().visit;
          const localPrefs = useAlerts.getState().prefs;
          const [remotePrefs, remoteLists] = await Promise.all([
            loadMyListenerPrefs(),
            listMyPlaylists(),
          ]);
          if (!remotePrefs?.signedIn) return;
          const merged = mergeListenerBundle(
            {
              hearts: idsFromHeartMap(useHearts.getState().ids),
              playlists: localLists,
              streakDays: localStreak.days,
              alertsOptedIn: localPrefs.optedIn,
              alertsEmail: localPrefs.email || user.primaryEmail,
              lastVisitAt: localVisit?.at ?? null,
              seenTrackIds: localVisit?.seenIds ?? [],
            },
            {
              ...remotePrefs.bundle,
              playlists: remoteLists?.lists ?? remotePrefs.bundle.playlists,
            },
            {
              today,
              known: new Set(catalogIds()),
            },
          );
          writeStreak({
            days: merged.streakDays,
            count: streakCount(merged.streakDays, today),
          });
          replaceLists(merged.playlists);
          const detected = detectNewDrops(catalogIds(), {
            at: merged.lastVisitAt ?? new Date().toISOString(),
            seenIds: merged.seenTrackIds,
          });
          replaceVisit(
            { at: detected.next.at, seenIds: merged.seenTrackIds },
            detected.newIds,
          );
          setPrefs({
            optedIn: merged.alertsOptedIn,
            email: merged.alertsEmail ?? user.primaryEmail ?? "",
          });
          if (localLists.length > 0) {
            const saved = await syncMyPlaylists({ data: localLists });
            if (saved?.lists) replaceLists(saved.lists);
          }
          const { syncMyListenerPrefs } = await import("@/lib/listener-prefs");
          await syncMyListenerPrefs({
            data: {
              ...merged,
              playlists: [],
            },
          });
        } catch {
          /* local state still holds */
        }
      })();
    });
  }, [user, isPending, replaceLists, replaceVisit, setPrefs]);

  return null;
}
