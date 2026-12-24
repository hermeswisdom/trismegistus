import { useState } from "react";
import { ChevronDown, ChevronUp, ListMusic, Play, Share2, Trash2 } from "lucide-react";
import { AccountNudge } from "@/components/account-nudge";
import { deletePlaylistIfSignedIn, savePlaylistIfSignedIn } from "@/lib/listener-client";
import { playlistSharePath } from "@/lib/playlists";
import { usePlaylists } from "@/lib/playlists-store";
import { getTrack, type Track } from "@/lib/rooms";
import { usePlayer } from "@/lib/player-store";
import { noteUserGesture } from "@/lib/sc-widget";
import { SITE_ORIGIN } from "@/lib/tablet-link";
import { clipboardShareText } from "@/lib/share";
import { cn } from "@/lib/utils";

export function PlaylistsShelf() {
  const lists = usePlaylists((s) => s.lists);
  const create = usePlaylists((s) => s.create);
  const [title, setTitle] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  function onCreate() {
    const list = create(title || "Untitled list");
    setTitle("");
    void savePlaylistIfSignedIn(list);
  }

  return (
    <section id="lists" className="border-t border-border">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
        <p className="text-xs font-medium tracking-[0.32em] text-accent uppercase">Lists</p>
        <h2 className="mt-3 font-display text-section text-fg">Name a sequence.</h2>
        <p className="mt-4 max-w-lg text-sm leading-relaxed text-muted">
          Hearts stay a pile. A list is a drive: reorder, share the link, play it straight through.
        </p>
        <AccountNudge className="mt-3 max-w-lg" />

        <form
          className="mt-8 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate();
          }}
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Late Night Drive"
            maxLength={60}
            className="h-12 min-w-[12rem] flex-1 border-0 border-b border-border bg-transparent px-0 text-base text-fg outline-none focus:border-fg"
          />
          <button
            type="submit"
            className="inline-flex h-12 items-center bg-accent px-6 text-xs font-medium tracking-[0.2em] text-bg uppercase"
          >
            New list
          </button>
        </form>

        {lists.length === 0 ? (
          <p className="mt-8 border border-border px-5 py-8 text-sm text-muted">
            No lists yet. Heart a tablet, then gather it here — or start empty and add from the wall.
          </p>
        ) : (
          <ul className="mt-10 grid gap-6 lg:grid-cols-2">
            {lists.map((list) => (
              <PlaylistCard
                key={list.id}
                listId={list.id}
                copied={copied === list.id}
                onCopied={() => {
                  setCopied(list.id);
                  window.setTimeout(() => setCopied(null), 1600);
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function PlaylistCard({
  listId,
  copied,
  onCopied,
}: {
  listId: string;
  copied: boolean;
  onCopied: () => void;
}) {
  const list = usePlaylists((s) => s.lists.find((item) => item.id === listId));
  const rename = usePlaylists((s) => s.rename);
  const remove = usePlaylists((s) => s.remove);
  const removeTrack = usePlaylists((s) => s.removeTrack);
  const moveTrack = usePlaylists((s) => s.moveTrack);
  const playQueue = usePlayer((s) => s.playQueue);
  const tracks = (list?.trackIds ?? []).map((id) => getTrack(id)).filter((t): t is Track => Boolean(t));

  if (!list) return null;
  const current = list;

  async function shareList() {
    const origin = typeof window !== "undefined" ? window.location.origin : SITE_ORIGIN;
    const path = playlistSharePath(current);
    const url = `${origin}${path}`;
    const title = `${current.title} — Atman Music`;
    const text = `${current.title} on Atman Music. ${tracks.length} tablets.`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
        onCopied();
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(clipboardShareText({ title, text, url }));
      onCopied();
    } catch {
      /* ignore */
    }
  }

  return (
    <li className="border border-border bg-elevated/20 p-5">
      <div className="flex items-start justify-between gap-3">
        <input
          defaultValue={list.title}
          aria-label="List name"
          onBlur={(e) => {
            const next = e.target.value;
            if (next.trim() && next.trim() !== list.title) {
              rename(list.id, next);
              const updated = usePlaylists.getState().lists.find((item) => item.id === list.id);
              if (updated) void savePlaylistIfSignedIn(updated);
            }
          }}
          className="min-w-0 flex-1 border-0 bg-transparent font-display text-xl text-fg outline-none"
        />
        <button
          type="button"
          aria-label="Delete list"
          onClick={() => {
            remove(list.id);
            void deletePlaylistIfSignedIn(list.id);
          }}
          className="flex size-11 items-center justify-center text-muted hover:text-fg"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={tracks.length === 0}
          onPointerDown={noteUserGesture}
          onClick={() => playQueue(list.trackIds, { title: list.title, source: list.id })}
          className="inline-flex h-11 items-center gap-2 bg-accent px-5 text-xs font-medium tracking-[0.2em] text-bg uppercase disabled:opacity-50"
        >
          <Play className="size-3.5" fill="currentColor" />
          Play
        </button>
        <button
          type="button"
          onClick={() => void shareList()}
          className="inline-flex h-11 items-center gap-2 bg-elevated px-5 text-xs font-medium tracking-[0.2em] text-fg uppercase"
        >
          <Share2 className="size-3.5" />
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      {tracks.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Empty. Add a tablet from the wall or from Saved.</p>
      ) : (
        <ol className="mt-4 divide-y divide-border border-t border-border">
          {tracks.map((track, index) => (
            <li key={track.id} className="flex items-center gap-2 py-2">
              <span className="w-6 text-xs tracking-[0.16em] text-subtle">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate font-display text-fg">{track.title}</span>
              <button
                type="button"
                aria-label="Move up"
                disabled={index === 0}
                onClick={() => {
                  moveTrack(list.id, track.id, "up");
                  const updated = usePlaylists.getState().lists.find((item) => item.id === list.id);
                  if (updated) void savePlaylistIfSignedIn(updated);
                }}
                className={cn("flex size-9 items-center justify-center text-muted disabled:opacity-30")}
              >
                <ChevronUp className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Move down"
                disabled={index === tracks.length - 1}
                onClick={() => {
                  moveTrack(list.id, track.id, "down");
                  const updated = usePlaylists.getState().lists.find((item) => item.id === list.id);
                  if (updated) void savePlaylistIfSignedIn(updated);
                }}
                className="flex size-9 items-center justify-center text-muted disabled:opacity-30"
              >
                <ChevronDown className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Remove from list"
                onClick={() => {
                  removeTrack(list.id, track.id);
                  const updated = usePlaylists.getState().lists.find((item) => item.id === list.id);
                  if (updated) void savePlaylistIfSignedIn(updated);
                }}
                className="flex size-9 items-center justify-center text-muted hover:text-fg"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 inline-flex items-center gap-1.5 text-[0.65rem] tracking-[0.16em] text-subtle uppercase">
        <ListMusic className="size-3" />
        {tracks.length} tablet{tracks.length === 1 ? "" : "s"}
      </p>
    </li>
  );
}
