import { useEffect, useState } from "react";
import { Pause, Play, Dices, ListPlus } from "lucide-react";
import { AccountNudge } from "@/components/account-nudge";
import { AtmanWord } from "@/components/atman-word";
import { DailyRite } from "@/components/daily-rite";
import { HermesNote } from "@/components/hermes-note";
import { MarksPulse } from "@/components/marks-pulse";
import { AutoMixButton } from "@/components/auto-mix";
import { BuyMasterButton } from "@/components/buy-master";
import { DownloadsShelf } from "@/components/downloads-shelf";
import { HeartButton, ShareButton, ShareDayButton } from "@/components/track-actions";
import { FavoritesShelf } from "@/components/favorites-shelf";
import { PlaylistsShelf } from "@/components/playlists-shelf";
import { usePlaylistPicker } from "@/lib/playlist-picker";
import { SaveOfflineButton } from "@/components/save-offline";
import { MarkButton } from "@/components/mark-button";
import { ReadButton } from "@/components/read-button";
import { dailyTrackId } from "@/lib/daily-catalog";
import { useHearts } from "@/lib/hearts";
import { savedTablets } from "@/lib/saved-tablets";
import { useMarksFeed } from "@/lib/marks-feed";
import { usePlayBoard } from "@/lib/play-board";
import { TRACKS, getMeaning, wallTracks, type Track } from "@/lib/rooms";
import { GUEST_BADGE_LABEL, GUEST_FEATURED_LABEL } from "@/lib/submissions";
import { usePlayer } from "@/lib/player-store";
import { noteUserGesture } from "@/lib/sc-widget";
import { playControlFace, playControlShowsPause } from "@/lib/playback";
import { cn } from "@/lib/utils";
import { TrackWaveform } from "@/components/track-waveform";

/**
 * `focusId`: the track a ?tablet= / ?daily=1 link resolved to on the server.
 * The server render and the first client render use it, so the hero's track
 * name and meaning are in the server HTML; after mount the player store
 * (already set by LastTabletSync's layout effect) takes over.
 */
export function TrackWall({ focusId }: { focusId?: string } = {}) {
  const entered = usePlayer((s) => s.entered);
  const currentId = usePlayer((s) => s.currentId);
  const playing = usePlayer((s) => s.playing);
  const playPending = usePlayer((s) => s.playPending);
  const playError = usePlayer((s) => s.playError);
  const toggleTrack = usePlayer((s) => s.toggleTrack);
  const spinTablet = usePlayer((s) => s.spinTablet);
  const openList = usePlaylistPicker((s) => s.open);
  const hydrateMarks = useMarksFeed((s) => s.hydrate);
  const namedMarks = usePlayBoard((s) => s.namedMarks);
  const listenMarks = usePlayBoard((s) => s.recent);
  const recent = [...namedMarks, ...listenMarks].slice(0, 12);
  const hearts = useHearts((s) => s.ids);
  const [savedOnly, setSavedOnly] = useState(false);
  const [mounted, setMounted] = useState(false);
  const dailyId = dailyTrackId();
  const shownId = !mounted && focusId ? focusId : currentId;
  const wall = wallTracks();
  const current = wall.find((t) => t.id === shownId) ?? TRACKS[0];
  const isDaily = current?.id === dailyId;
  const face = playControlFace({ playing, playPending, playError });
  const showPause = playControlShowsPause(face);
  const saved = savedTablets(wall, hearts);
  const tiles = savedOnly ? saved : wall;
  const guestCount = wall.length - TRACKS.length;

  useEffect(() => {
    void hydrateMarks();
  }, [hydrateMarks]);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <section id="top" className="relative">
      <div className="relative isolate min-h-dvh overflow-x-clip overflow-hidden">
        {/* Desktop bottom padding (sm:pb-52) clears the player bar's waveform
            seek plus a "Tap to play" / "Sounding" line. */}
        {current ? (
          <img
            src={current.image}
            alt=""
            fetchPriority="low"
            className="absolute inset-0 size-full object-cover outline-none brightness-110"
          />
        ) : null}
        <div className="absolute inset-0 bg-linear-to-t from-bg via-bg/55 to-bg/30" />
        <div className="relative mx-auto flex min-h-dvh max-w-6xl flex-col justify-end px-5 pb-[calc(14rem+env(safe-area-inset-bottom))] pt-[calc(6.5rem+env(safe-area-inset-top))] sm:px-8 sm:pb-52">
          <p className="text-xs font-medium tracking-[0.42em] text-accent uppercase">
            Atman Music · {TRACKS.length} tablets
            {guestCount > 0 ? ` · ${guestCount} featured` : ""}
            {isDaily ? " · Today's tablet" : ""}
          </p>
          <h1 className="mt-4 phone-short:mt-2">
            {entered ? (
              <HermesNote playing={playing} align="start" />
            ) : (
              <AtmanWord align="start" />
            )}
          </h1>
          {current ? (
            // Server-rendered track name (SEO). On short phones it stays one
            // line (full text still in the HTML) and the meaning clamps to two
            // lines, so Play / Download MP3 clear the bottom player bar.
            <>
            <h2 className="mt-4 font-display text-xl leading-tight text-fg sm:mt-5 sm:text-3xl phone-short:mt-2 phone-short:truncate">
              {current.title}
            </h2>
            {current.guest ? (
              <p className="mt-2 text-xs font-medium tracking-[0.22em] text-accent uppercase">
                {current.artist ?? "Guest"} · {GUEST_FEATURED_LABEL}
              </p>
            ) : null}
            </>
          ) : null}
          {current ? (
            <>
            <p className="mt-3 max-w-lg line-clamp-4 whitespace-pre-line text-lead font-light text-fg/85 phone-short:mt-2 phone-short:line-clamp-2">
              {getMeaning(current.id)}
            </p>
            <TrackWaveform
              slug={current.slug}
              soundId={current.soundId}
              variant="hero"
              className="mt-4 max-w-lg phone-short:mt-2"
            />
            </>
          ) : null}
          {current ? (
            <>
            <div className="mt-8 flex flex-wrap items-center gap-2 sm:mt-10 phone-short:mt-4" data-hero-play="">
              <button
                type="button"
                onPointerDown={noteUserGesture}
                onClick={() => toggleTrack(current.id)}
                className="inline-flex h-12 w-fit touch-manipulation items-center gap-2 bg-accent px-7 text-xs font-medium tracking-[0.2em] text-bg uppercase transition-[transform,opacity] duration-150 ease-out hover:opacity-90 active:scale-[0.96]"
              >
                {showPause ? (
                  <>
                    <Pause className="size-3.5" fill="currentColor" />
                    {face === "pending" ? "Sounding" : "Pause"}
                  </>
                ) : (
                  <>
                    <Play className="ml-px size-3.5" fill="currentColor" />
                    {face === "retry" ? "Try again" : "Play"}{" "}
                    <span className="hidden sm:inline">{current.title}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onPointerDown={noteUserGesture}
                onClick={() => {
                  document.getElementById("wheel")?.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                  });
                  spinTablet();
                }}
                className="inline-flex h-12 w-fit touch-manipulation items-center gap-2 bg-elevated px-5 text-xs font-medium tracking-[0.2em] text-fg uppercase transition-[transform,opacity] duration-150 ease-out hover:opacity-90 active:scale-[0.96]"
              >
                <Dices className="size-3.5" />
                Random
              </button>
              <AutoMixButton />
              <ReadButton trackId={current.id} className="bg-elevated" />
              <HeartButton id={current.id} className="bg-elevated" />
              {isDaily ? (
                <ShareDayButton
                  track={current}
                  // Short phones: icon-only like the plain Share button, so the
                  // daily tablet keeps the same three CTA rows as any other.
                  className="h-12 phone-short:size-11 phone-short:justify-center phone-short:px-0"
                  labelClassName="phone-short:sr-only"
                />
              ) : (
                <ShareButton track={current} className="bg-elevated" />
              )}
              <MarkButton trackId={current.id} className="bg-elevated" labeled />
              <button
                type="button"
                onClick={() => openList(current.id)}
                className="inline-flex h-12 items-center gap-2 bg-elevated px-5 text-xs font-medium tracking-[0.2em] text-fg uppercase"
              >
                <ListPlus className="size-3.5" />
                List
              </button>
            </div>
            {current.guest ? null : (
            <div className="mt-3 flex flex-wrap items-end gap-2" data-hero-files="">
              <SaveOfflineButton track={current} />
              <BuyMasterButton track={current} />
            </div>
            )}
            </>
          ) : null}
        </div>
      </div>

      <DailyRite />

      <FavoritesShelf
        saved={saved}
        currentId={currentId}
        playing={playing}
        dailyId={dailyId}
        onToggle={toggleTrack}
      />

      <PlaylistsShelf />

      <DownloadsShelf />

      <div id="work" className="border-t border-border">
        <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-16">
          <p className="text-xs font-medium tracking-[0.32em] text-accent uppercase">
            The wall
          </p>
          <h2 className="mt-3 font-display text-section text-fg">
            No genre. The lyric keeps the secret.
          </h2>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-muted">
            Open a tablet and read the meaning. The filing is the verse, not the
            style.
          </p>
          <AccountNudge className="mt-4 max-w-lg" />
          <WallFilter
            savedOnly={savedOnly}
            savedCount={saved.length}
            onChange={setSavedOnly}
          />
          {recent.length > 0 ? (
            <div className="mt-8 max-w-2xl">
              <MarksPulse recent={recent} compact />
            </div>
          ) : null}
        </div>

        <ul className="mx-auto grid max-w-6xl grid-cols-2 border-t border-border lg:grid-cols-3 xl:grid-cols-4">
          {tiles.length === 0 ? (
            <li className="col-span-full border-border px-5 py-12 text-sm text-muted sm:px-8">
              No saved tablets yet. Heart one on the wall.
            </li>
          ) : (
            tiles.map((track) => (
              <TabletTile
                key={track.id}
                track={track}
                active={track.id === currentId}
                isPlaying={track.id === currentId && playing}
                isDaily={track.id === dailyId}
                onToggle={() => toggleTrack(track.id)}
              />
            ))
          )}
        </ul>
      </div>
    </section>
  );
}

function TabletTile({
  track,
  active,
  isPlaying,
  isDaily,
  onToggle,
}: {
  track: Track;
  active: boolean;
  isPlaying: boolean;
  isDaily: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="relative">
      <button
        type="button"
        data-tablet-id={track.id}
        onPointerDown={noteUserGesture}
        onClick={onToggle}
        className="group relative block w-full overflow-hidden text-left"
      >
        <img
          src={track.image}
          alt=""
          loading="lazy"
          className="aspect-square w-full object-cover outline-none transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
        />
        <div
          className={cn(
            "absolute inset-0 bg-linear-to-t from-bg via-bg/20 to-transparent transition-opacity duration-200",
            isPlaying ? "opacity-100" : "opacity-80 group-hover:opacity-90",
          )}
        />
        {active ? (
          <span className="absolute inset-0 ring-2 ring-accent ring-inset" />
        ) : null}
        <span className={cn("absolute inset-x-0 bottom-0 z-[6] p-2.5 sm:p-4", active && "pb-16 sm:pb-[4.5rem]")}>
          <span className="block truncate font-display text-base leading-tight text-fg sm:text-xl">
            {track.title}
          </span>
          {track.guest && track.artist ? (
            <span className="mt-0.5 block truncate text-[0.65rem] tracking-[0.14em] text-accent uppercase">
              {track.artist}
            </span>
          ) : null}
          <span
            className={cn(
              "mt-1.5 line-clamp-2 text-[0.7rem] leading-relaxed text-fg/80 transition-opacity duration-200 sm:mt-2 sm:line-clamp-3 sm:text-xs",
              active
                ? "opacity-100"
                : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100",
            )}
          >
            {getMeaning(track.id)}
          </span>
        </span>
      </button>
      {active ? (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-10 px-2 pb-2 sm:px-3 sm:pb-3">
          <TrackWaveform slug={track.slug} soundId={track.soundId} variant="tile" />
        </div>
      ) : null}
      {/*
        Outside the tile <button> (Buy is itself a <button> — nesting caused
        React #418). Row 1: Today | icon strip. Row 2: Buy full width under the
        strip so it is never covered. Daily tiles pack four icons 2×2 on mobile.
        pointer-events-none on the shell lets taps on Today fall through to play.
      */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 gap-y-1.5 p-1.5 sm:p-2">
        <div className="min-w-0">
          {isDaily ? (
            <span className="inline-block bg-accent px-2 py-1 text-[0.6rem] font-medium tracking-[0.16em] text-bg uppercase">
              Today
            </span>
          ) : track.guest ? (
            <span className="inline-block bg-accent/90 px-2 py-1 text-[0.6rem] font-medium tracking-[0.16em] text-bg uppercase">
              {GUEST_BADGE_LABEL}
            </span>
          ) : null}
        </div>
        <div
          className={cn(
            "pointer-events-auto shrink-0 -mt-0.5 -mr-0.5 sm:mt-0 sm:mr-0",
            // Four icons on a phone tile need a 2×2 pack; from sm a row fits.
            isDaily ? "grid grid-cols-2 sm:flex" : "flex",
          )}
        >
          <ReadButton
            trackId={track.id}
            className="size-8 bg-bg/55 text-fg sm:size-10"
          />
          <HeartButton
            id={track.id}
            className="size-8 bg-bg/55 text-fg sm:size-10"
          />
          <ShareButton
            track={track}
            className={cn(
              "size-8 bg-bg/55 text-fg sm:size-10",
              isDaily ? "flex" : "hidden",
            )}
          />
          <MarkButton
            trackId={track.id}
            className="size-8 bg-bg/55 text-fg sm:size-10"
          />
        </div>
        {/* Full-width under the icon row so Save / price are never clipped by the strip. */}
        {track.guest ? null : (
        <div className="col-span-2 flex min-w-0 flex-col gap-1 [&_button]:pointer-events-auto">
          <SaveOfflineButton track={track} variant="card" />
          <BuyMasterButton track={track} variant="card" />
        </div>
        )}
      </div>
    </li>
  );
}

function WallFilter({
  savedOnly,
  savedCount,
  onChange,
}: {
  savedOnly: boolean;
  savedCount: number;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-pressed={!savedOnly}
        onClick={() => onChange(false)}
        className={cn(
          "inline-flex h-10 items-center px-4 text-[0.65rem] font-medium tracking-[0.2em] uppercase transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.96]",
          savedOnly ? "bg-elevated text-fg" : "bg-accent text-bg",
        )}
      >
        All tablets
      </button>
      <button
        type="button"
        aria-pressed={savedOnly}
        onClick={() => onChange(true)}
        className={cn(
          "inline-flex h-10 items-center px-4 text-[0.65rem] font-medium tracking-[0.2em] uppercase transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.96]",
          savedOnly ? "bg-accent text-bg" : "bg-elevated text-fg",
        )}
      >
        Saved{savedCount > 0 ? ` · ${savedCount}` : ""}
      </button>
    </div>
  );
}
