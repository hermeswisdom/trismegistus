import { createFileRoute } from "@tanstack/react-router";
import { About } from "@/components/about";
import { AudioDebugPanel } from "@/components/audio-debug-panel";
import { EnterGate } from "@/components/enter-gate";
import { FavoritesSync } from "@/components/favorites-sync";
import { FreeEbook } from "@/components/free-ebook";
import { HealingSounds } from "@/components/healing-sounds";
import { LastTabletSync } from "@/components/last-tablet-sync";
import { Leaderboard } from "@/components/leaderboard";
import { MarksBoardSync } from "@/components/marks-board-sync";
import { MarksSheet } from "@/components/marks-sheet";
import { MeaningSheet } from "@/components/meaning-sheet";
import { LyricCardSheet } from "@/components/lyric-card-sheet";
import { PlaylistPicker } from "@/components/playlist-picker";
import { AlertsPanel } from "@/components/alerts-panel";
import { ListenerSync } from "@/components/listener-sync";
import { AutoMixDock } from "@/components/auto-mix";
import { NowPlaying } from "@/components/now-playing";
import { Signal } from "@/components/signal";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SongWheel } from "@/components/song-wheel";
import { TrackWall } from "@/components/track-wall";
import { focusedTrackFromSearch } from "@/lib/daily-catalog";
import { displayMasterPricePence, trackIsForSale } from "@/lib/masters";
import { GuestCatalogSync } from "@/components/guest-catalog-sync";
import { TRACKS, getMeaning, getTrack, registerExtraTracks } from "@/lib/rooms";
import { listPublishedGuests } from "@/lib/submissions-fn";
import { publicOrigin } from "@/lib/og-card";
import { homeCanonical, homeDescription, homeJsonLd, jsonLdMeta, tabletJsonLd } from "@/lib/seo";
import { homeOgCard, shareMetaTags } from "@/lib/share";
import { parseHomeSearch } from "@/lib/tablet-link";
import { getShowAdminNav } from "@/lib/admin-nav";

export const Route = createFileRoute("/")({
  loader: async () => {
    let showAdmin = false;
    try {
      ({ showAdmin } = await getShowAdminNav());
    } catch {
      /* fail closed: no Admin link in HTML */
    }
    try {
      const { guests } = await listPublishedGuests();
      registerExtraTracks(guests);
      return { guests, showAdmin };
    } catch {
      return { guests: [], showAdmin };
    }
  },
  validateSearch: parseHomeSearch,
  head: ({ match }) => {
    const focus = focusedTrackFromSearch(match.search);
    const track = getTrack(focus.trackId);
    if (!track) return {};
    const meaning = getMeaning(track.id);
    const card = homeOgCard({
      source: focus.source,
      title: track.title,
      meaning,
      image: track.image,
      slug: track.slug,
      origin: publicOrigin(),
    });
    const pricePence = displayMasterPricePence();
    // Bare home: the richer site description. Tablet / daily: the verse.
    const description =
      focus.source === "none"
        ? homeDescription({ trackCount: TRACKS.length, pricePence })
        : card.description;
    const canonical = homeCanonical({ source: focus.source, slug: track.slug });
    return {
      meta: [
        { title: card.title },
        { name: "description", content: description },
        ...shareMetaTags(card, description),
        jsonLdMeta(
          focus.source === "none"
            ? homeJsonLd(description)
            : tabletJsonLd({
                track,
                meaning,
                pricePence: trackIsForSale(track) ? pricePence : undefined,
              }),
        ),
      ],
      links: [{ rel: "canonical", href: canonical }],
    };
  },
  component: Home,
});

function Home() {
  const search = Route.useSearch();
  const { guests, showAdmin } = Route.useLoaderData();
  // Server-rendered focus: a ?tablet= / ?daily=1 link renders that track's
  // name and meaning in the first HTML, before LastTabletSync runs.
  const focus = focusedTrackFromSearch(search);
  const focusId = focus.source === "none" ? undefined : focus.trackId;
  return (
    <>
      <div className="grain" aria-hidden="true" />
      <GuestCatalogSync guests={guests} />
      <LastTabletSync search={search} />
      <FavoritesSync />
      <ListenerSync />
      <MarksBoardSync />
      <EnterGate />
      <SiteHeader showAdmin={showAdmin} />
      <main id="wall-main" tabIndex={-1} className="outline-none">
        <TrackWall focusId={focusId} />
        <SongWheel />
        <HealingSounds />
        <Leaderboard />
        <FreeEbook />
        <About />
        <Signal />
      </main>
      <SiteFooter />
      <NowPlaying />
      <AutoMixDock />
      <AudioDebugPanel />
      <MarksSheet />
      <MeaningSheet />
      <LyricCardSheet />
      <PlaylistPicker />
      <AlertsPanel />
    </>
  );
}
