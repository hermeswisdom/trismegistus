import { create } from "zustand";
import {
  addTrackToPlaylist,
  createPlaylist,
  mergePlaylists,
  movePlaylistTrack,
  parsePlaylistList,
  readStoredPlaylists,
  removeTrackFromPlaylist,
  renamePlaylist,
  writeStoredPlaylists,
  type ListenerPlaylist,
} from "@/lib/playlists";
import { extraTrackList, TRACKS } from "@/lib/rooms";

function knownIds(): Set<string> {
  return new Set([...TRACKS, ...extraTrackList()].map((track) => track.id));
}

type PlaylistsState = {
  lists: ListenerPlaylist[];
  ready: boolean;
  hydrate: () => void;
  replace: (lists: readonly ListenerPlaylist[]) => void;
  create: (title: string, trackIds?: readonly string[]) => ListenerPlaylist;
  rename: (id: string, title: string) => void;
  remove: (id: string) => void;
  addTrack: (id: string, trackId: string) => void;
  removeTrack: (id: string, trackId: string) => void;
  moveTrack: (id: string, trackId: string, direction: "up" | "down") => void;
};

function persist(lists: ListenerPlaylist[]) {
  writeStoredPlaylists(lists);
}

export const usePlaylists = create<PlaylistsState>((set, get) => ({
  lists: [],
  ready: false,
  hydrate: () => {
    if (typeof window === "undefined" || get().ready) return;
    set({ lists: readStoredPlaylists(knownIds()), ready: true });
  },
  replace: (lists) => {
    const next = parsePlaylistList(lists, knownIds());
    set({ lists: next, ready: true });
    persist(next);
  },
  create: (title, trackIds = []) => {
    const list = createPlaylist(title, trackIds, knownIds());
    const next = [list, ...get().lists].slice(0, 40);
    set({ lists: next, ready: true });
    persist(next);
    return list;
  },
  rename: (id, title) => {
    const next = get().lists.map((list) =>
      list.id === id ? renamePlaylist(list, title) : list,
    );
    set({ lists: next });
    persist(next);
  },
  remove: (id) => {
    const next = get().lists.filter((list) => list.id !== id);
    set({ lists: next });
    persist(next);
  },
  addTrack: (id, trackId) => {
    const next = get().lists.map((list) =>
      list.id === id ? addTrackToPlaylist(list, trackId, knownIds()) : list,
    );
    set({ lists: next });
    persist(next);
  },
  removeTrack: (id, trackId) => {
    const next = get().lists.map((list) =>
      list.id === id ? removeTrackFromPlaylist(list, trackId) : list,
    );
    set({ lists: next });
    persist(next);
  },
  moveTrack: (id, trackId, direction) => {
    const next = get().lists.map((list) =>
      list.id === id ? movePlaylistTrack(list, trackId, direction) : list,
    );
    set({ lists: next });
    persist(next);
  },
}));

export function mergeAndReplacePlaylists(
  local: readonly ListenerPlaylist[],
  remote: readonly ListenerPlaylist[],
): ListenerPlaylist[] {
  const merged = mergePlaylists(local, remote, knownIds());
  usePlaylists.getState().replace(merged);
  return merged;
}
