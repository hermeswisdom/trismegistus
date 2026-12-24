import { X } from "lucide-react";
import { usePlaylists } from "@/lib/playlists-store";
import { usePlaylistPicker } from "@/lib/playlist-picker";
import { getTrack } from "@/lib/rooms";
import { savePlaylistIfSignedIn } from "@/lib/listener-client";
import { cn } from "@/lib/utils";

export function PlaylistPicker() {
  const trackId = usePlaylistPicker((s) => s.trackId);
  const close = usePlaylistPicker((s) => s.close);
  const lists = usePlaylists((s) => s.lists);
  const create = usePlaylists((s) => s.create);
  const addTrack = usePlaylists((s) => s.addTrack);
  const track = trackId ? getTrack(trackId) : undefined;

  if (!trackId || !track) return null;
  const id = trackId;
  const tablet = track;

  function addTo(listId: string) {
    addTrack(listId, id);
    const list = usePlaylists.getState().lists.find((item) => item.id === listId);
    if (list) void savePlaylistIfSignedIn(list);
    close();
  }

  function makeNew() {
    const list = create(tablet.title, [id]);
    void savePlaylistIfSignedIn(list);
    close();
  }

  return (
    <div className="fixed inset-0 z-[60]">
      <button type="button" aria-label="Close lists" onClick={close} className="absolute inset-0 bg-bg/70" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-picker-title"
        className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto border-t border-border bg-surface px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-5 sm:px-8"
      >
        <div className="mx-auto max-w-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs tracking-[0.28em] text-accent uppercase">Add to a list</p>
              <h2 id="playlist-picker-title" className="mt-2 font-display text-2xl text-fg">
                {tablet.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="flex size-11 items-center justify-center text-muted hover:text-fg"
            >
              <X className="size-5" />
            </button>
          </div>
          <button
            type="button"
            onClick={makeNew}
            className="mt-6 inline-flex h-12 items-center bg-accent px-6 text-xs font-medium tracking-[0.2em] text-bg uppercase"
          >
            New list from this tablet
          </button>
          <ul className="mt-6 divide-y divide-border border-t border-border">
            {lists.length === 0 ? (
              <li className="py-6 text-sm text-muted">No lists yet. Make one — it stays on this phone until you take a name.</li>
            ) : (
              lists.map((list) => {
                const has = list.trackIds.includes(id);
                return (
                  <li key={list.id}>
                    <button
                      type="button"
                      disabled={has}
                      onClick={() => addTo(list.id)}
                      className={cn(
                        "flex min-h-14 w-full items-center justify-between py-3 text-left",
                        has ? "opacity-50" : "hover:text-accent",
                      )}
                    >
                      <span className="font-display text-lg text-fg">{list.title}</span>
                      <span className="text-xs tracking-[0.16em] text-subtle uppercase">
                        {has ? "Already in" : `${list.trackIds.length} tablets`}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
