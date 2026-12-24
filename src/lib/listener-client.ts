import { authEnabled } from "@/lib/auth/client";
import { isSignedInForSaves } from "@/lib/favorites-sync";
import { setMyAlertsPrefs, syncMyListenerPrefs } from "@/lib/listener-prefs";
import type { ListenerBundle } from "@/lib/listener-sync";
import { deleteMyPlaylist, saveMyPlaylist, syncMyPlaylists } from "@/lib/playlists-api";
import type { ListenerPlaylist } from "@/lib/playlists";
import type { AppUser } from "@/lib/auth/use-current-user";

export function listenerSignedIn(user: AppUser | null | undefined): boolean {
  return isSignedInForSaves({
    authEnabled,
    userId: user?.id,
    isDevFallback: user?.isDevFallback,
  });
}

export async function savePlaylistIfSignedIn(
  list: ListenerPlaylist,
  user?: AppUser | null,
): Promise<void> {
  if (user && !listenerSignedIn(user)) return;
  try {
    await saveMyPlaylist({ data: list });
  } catch {
    /* local list still holds */
  }
}

export async function deletePlaylistIfSignedIn(id: string): Promise<void> {
  try {
    await deleteMyPlaylist({ data: id });
  } catch {
    /* local list still holds */
  }
}

export async function pushPlaylistsIfSignedIn(lists: ListenerPlaylist[]): Promise<ListenerPlaylist[] | null> {
  try {
    const saved = await syncMyPlaylists({ data: lists });
    return saved?.signedIn ? saved.lists : null;
  } catch {
    return null;
  }
}

export async function pushListenerPrefsIfSignedIn(
  bundle: Partial<ListenerBundle>,
): Promise<void> {
  try {
    await syncMyListenerPrefs({ data: bundle as ListenerBundle });
  } catch {
    /* local prefs still hold */
  }
}

export async function pushAlertsPrefsIfSignedIn(opts: {
  optedIn: boolean;
  email: string;
}): Promise<void> {
  try {
    await setMyAlertsPrefs({ data: opts });
  } catch {
    /* local toggle still holds */
  }
}
