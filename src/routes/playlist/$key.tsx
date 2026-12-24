import { Link, createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { SiteMark } from "@/components/site-mark";
import { loadPublicPlaylist } from "@/lib/playlists-api";
import {
  decodePortablePlaylist,
  isPortablePlaylistKey,
  resolvePlaylistShareKey,
} from "@/lib/playlists";
import { extraTrackList, TRACKS, getTrack, registerExtraTracks, type Track } from "@/lib/rooms";
import { listPublishedGuests } from "@/lib/submissions-fn";
import { usePlayer } from "@/lib/player-store";
import { noteUserGesture } from "@/lib/sc-widget";
import { jsonLdMeta, NOINDEX_META, pageBreadcrumbJsonLd } from "@/lib/seo";
import { SITE_ORIGIN } from "@/lib/tablet-link";

function knownIds(): Set<string> {
  return new Set([...TRACKS, ...extraTrackList()].map((track) => track.id));
}

type PlaylistView = { title: string; trackIds: string[] };

export const Route = createFileRoute("/playlist/$key")({
  loader: async ({ params }): Promise<{ playlist: PlaylistView }> => {
    try {
      const { guests } = await listPublishedGuests();
      registerExtraTracks(guests);
    } catch {
      /* core catalogue still resolves portable / saved lists */
    }
    const resolved = resolvePlaylistShareKey(params.key, knownIds());
    if (!resolved) throw notFound();
    if (resolved.kind === "portable") {
      return { playlist: { title: resolved.playlist.title, trackIds: resolved.playlist.ids } };
    }
    if (isPortablePlaylistKey(params.key)) {
      const portable = decodePortablePlaylist(params.key, knownIds());
      if (portable) return { playlist: { title: portable.title, trackIds: portable.ids } };
    }
    try {
      const remote = await loadPublicPlaylist({ data: resolved.key });
      if (remote?.playlist && remote.playlist.trackIds.length > 0) {
        return {
          playlist: {
            title: remote.playlist.title,
            trackIds: remote.playlist.trackIds,
          },
        };
      }
    } catch {
      /* fall through */
    }
    throw notFound();
  },
  component: PlaylistPage,
  head: ({ loaderData, params }) => {
    const title = loaderData?.playlist.title
      ? `${loaderData.playlist.title} — Atman Music`
      : "Playlist — Atman Music";
    const description = loaderData?.playlist
      ? `${loaderData.playlist.title}: ${loaderData.playlist.trackIds.length} tablets on Atman Music.`
      : "A shared Atman Music playlist.";
    const url = `${SITE_ORIGIN}/playlist/${encodeURIComponent(params.key)}`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        NOINDEX_META,
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "Atman Music" },
        jsonLdMeta(pageBreadcrumbJsonLd("Playlist", "/playlist")),
      ],
    };
  },
});

function PlaylistPage() {
  const { playlist } = Route.useLoaderData();
  const navigate = useNavigate();
  const playQueue = usePlayer((s) => s.playQueue);
  const tracks = playlist.trackIds
    .map((id) => getTrack(id))
    .filter((t): t is Track => Boolean(t));

  return (
    <main className="min-h-dvh px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto max-w-2xl py-12">
        <Link
          to="/"
          className="inline-flex items-center gap-2 font-display text-sm tracking-[0.16em] text-fg uppercase"
        >
          <SiteMark />
          Atman Music
        </Link>
        <p className="mt-12 text-xs font-medium tracking-[0.32em] text-accent uppercase">
          A list
        </p>
        <h1 className="mt-3 font-display text-section text-fg">{playlist.title}</h1>
        <p className="mt-4 text-sm leading-relaxed text-muted">
          {tracks.length} tablet{tracks.length === 1 ? "" : "s"}. Play them in this order on the wall.
        </p>
        <button
          type="button"
          disabled={tracks.length === 0}
          onPointerDown={noteUserGesture}
          onClick={() => {
            playQueue(
              tracks.map((track) => track.id),
              { title: playlist.title },
            );
            const first = tracks[0];
            void navigate({
              to: "/",
              search: first ? { tablet: first.slug } : undefined,
            });
          }}
          className="mt-8 inline-flex h-12 items-center gap-2 bg-accent px-7 text-xs font-medium tracking-[0.2em] text-bg uppercase disabled:opacity-50"
        >
          <Play className="size-3.5" fill="currentColor" />
          Play this list
        </button>
        <ol className="mt-10 divide-y divide-border border-t border-border">
          {tracks.map((track, index) => (
            <li key={track.id} className="flex items-center gap-3 py-3">
              <span className="w-6 text-xs tracking-[0.16em] text-subtle">{index + 1}</span>
              <img src={track.image} alt="" className="size-12 object-cover" />
              <div className="min-w-0">
                <p className="truncate font-display text-lg text-fg">{track.title}</p>
                {track.guest && track.artist ? (
                  <p className="text-xs tracking-[0.16em] text-accent uppercase">{track.artist}</p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
        <Link
          to="/"
          className="mt-10 inline-flex text-xs tracking-[0.2em] text-subtle uppercase hover:text-accent"
        >
          Return to the wall
        </Link>
      </div>
    </main>
  );
}
