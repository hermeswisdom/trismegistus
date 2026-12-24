import { create } from "zustand";
import { readFirstSpinDone, writeFirstSpinDone } from "@/lib/first-spin";
import { readLastTablet, resolveEnterIntent, writeLastTablet } from "@/lib/last-tablet";
import { FEATURED_ID, TRACKS, getTrack, nextTrack, randomTrack, wallTracks, type Track } from "@/lib/rooms";
import { usePlayBoard } from "@/lib/play-board";
import { recordPlay } from "@/lib/plays";
import { isQcBrowser } from "@/lib/qc-client";
import { PLAY_BLOCKED_COPY, PLAY_FAILED_COPY, PLAY_OFFLINE_COPY, resolvePlayTap } from "@/lib/playback";
import { peekOfflineCoverObjectUrl, peekOfflineObjectUrl, shouldRecordListen } from "@/lib/offline-library";
import {
  applyPlayback,
  getAttemptPhase,
  getLiveWidget,
  isPriming,
  noteUserGesture,
  primeForLaterPlay,
  quietForSpin,
  subscribePlayback,
} from "@/lib/sc-widget";
import {
  failedStreams,
  nativePause,
  nativePhase,
  nativePlay,
  nativePrime,
  nativeSeek,
  subscribeNative,
} from "@/lib/native-audio";
import {
  configureMediaSession,
  registerMediaSessionActions,
  setMediaSessionPlaying,
  setMediaSessionPosition,
  setMediaSessionTrack,
} from "@/lib/media-session";
import {
  canUseSoundCloud,
  nativeAudioAllowed,
  nextPlayable,
  pickBackend,
  pickRandomPlayable,
  wheelWinnerFilter,
  popHistoryTo,
  pushHistory,
  resolvePrevious,
  streamFailureAction,
  type PlayerBackend,
} from "@/lib/streams";
import {
  nextInQueue,
  previousInQueue,
  readStoredQueue,
  writeStoredQueue,
} from "@/lib/play-queue";
import { debugEvent } from "@/lib/audio-debug";
import { wheelPlayOn } from "@/lib/wheel-rite";
import { useWheelSpin } from "@/lib/wheel-spin";
import { yieldAutoMixPanel } from "@/lib/automix/store";
import { hushBowlGraph } from "@/lib/bowl-synth";

function pageHasDeepLink() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("daily") || params.has("tablet");
}

type PlayerState = {
  entered: boolean;
  currentId: string;
  playing: boolean;
  playPending: boolean;
  elapsed: number;
  duration: number;
  playError: string | null;
  /** Enter resumed the last tablet, so the wheel skips its automatic first spin. */
  resumedOnEnter: boolean;
  /** What plays the current tablet: native <audio> stream, or the SoundCloud widget. */
  backend: PlayerBackend;
  /** Tablets played before the current one (lock-screen "previous"). */
  history: string[];
  /** Armed playlist sequence. Empty means the wall catalogue order. */
  queueIds: string[];
  queueTitle: string | null;
  /**
   * Whether the SoundCloud widget iframe is mounted. Not while only the
   * native player is used: the idle iframe still creates its own media
   * elements in this page (an extra media session on iOS). Mounted for good
   * on the first tablet that needs SoundCloud, or at load with ?player=sc.
   */
  scNeeded: boolean;
  /** Client mount: pick the initial engine (native unless ?player=sc). */
  initEngine: () => void;
  enter: () => void;
  play: (id?: string, opts?: { markEntered?: boolean; fromHistory?: boolean }) => void;
  pause: () => void;
  toggle: () => void;
  toggleTrack: (id: string) => void;
  playNext: () => void;
  playPrevious: () => void;
  playQueue: (ids: readonly string[], opts?: { title?: string; source?: string }) => void;
  clearQueue: () => void;
  retryPlay: () => void;
  /**
   * `markEntered`: the first-visit landing from Enter. `landing`: the wheel's
   * automatic first spin. Either one limits the winner to tablets with a
   * native stream (see `wheelWinnerFilter`); normal spins can land anywhere.
   */
  spinTablet: (opts?: { force?: boolean; markEntered?: boolean; landing?: boolean }) => void;
  landSpin: (id: string) => void;
  seek: (ratio: number) => void;
  setPlaying: (value: boolean) => void;
  setTiming: (elapsed: number, duration: number) => void;
  setPlayError: (value: string | null) => void;
};

let nativeAllowedCache: boolean | null = null;

function nativeAllowed() {
  if (typeof window === "undefined") return false;
  if (nativeAllowedCache === null) nativeAllowedCache = nativeAudioAllowed(window.location.search);
  return nativeAllowedCache;
}

function backendFor(track: Track): PlayerBackend {
  // Guest tablets have no SoundCloud id — they only play from /api/guest-stream.
  if (track.guest) return "native";
  return pickBackend({
    slug: track.slug,
    allowNative: nativeAllowed(),
    failed: failedStreams(),
    soundCloud: canUseSoundCloud(track),
  });
}

/** Neither engine can play the tablet right now: the Try again face. */
const PLAY_FAILED_STATE = { playing: false, playPending: false, playError: PLAY_FAILED_COPY } as const;
const PLAY_OFFLINE_STATE = { playing: false, playPending: false, playError: PLAY_OFFLINE_COPY } as const;

function pageIsOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * UI state right after a start: normally pending, but a start the widget
 * already knows will be refused comes back blocked synchronously.
 */
function afterStart(backend: PlayerBackend) {
  const blocked =
    backend === "native" ? nativePhase() === "blocked" : getAttemptPhase() === "blocked";
  return {
    playing: false,
    playPending: !blocked,
    playError: blocked ? PLAY_BLOCKED_COPY : null,
  };
}

/** Stop the SoundCloud widget only if it is (or may be) sounding. */
function hushWidget(track: Track | undefined) {
  const phase = getAttemptPhase();
  if (phase !== "pending" && phase !== "playing" && !isPriming()) return;
  applyPlayback({ intent: "pause", soundId: track?.soundId ?? "", permalink: track?.permalink ?? "" });
}

/**
 * Starts the tablet on its backend in this call stack, so a tap handler (or
 * the native `ended` event) that reaches here synchronously keeps its user
 * gesture / media session. Returns the backend used.
 */
function startTrack(nextId: string): PlayerBackend | "failed" | "offline" | null {
  const track = getTrack(nextId);
  if (!track) return null;
  if (pageIsOffline() && !peekOfflineObjectUrl(track.slug)) {
    nativePause(`${track.slug}: not saved offline`);
    return "offline";
  }
  const backend = backendFor(track);
  if (backend === "native") {
    hushWidget(track);
    if (nativePlay(track)) return "native";
  }
  if (!canUseSoundCloud(track)) {
    // No stream to start and no SoundCloud sound: never hand the widget an
    // empty id (its permalink load 404s and drops the profile playlist).
    nativePause(`${track.slug}: no stream and no SoundCloud sound`);
    return "failed";
  }
  if (backend !== "native") {
    nativePause(`switched to SoundCloud for ${track.slug} (no stream)`);
    if (!usePlayer.getState().scNeeded) {
      debugEvent("engine", "mounting the SoundCloud iframe");
      usePlayer.setState({ scNeeded: true });
    }
  }
  applyPlayback({ intent: "play", soundId: track.soundId, permalink: track.permalink });
  return "sc";
}

/** Why the next store pause() happens (debug trace); default is a pause tap. */
let pauseReason: string | null = null;

function pauseWith(reason: string) {
  pauseReason = reason;
  usePlayer.getState().pause();
}

const countedAt = new Map<string, number>();

function countPlay(id: string) {
  const now = Date.now();
  if ((countedAt.get(id) ?? 0) > now - 8000) return;
  // Automated QC (?qc=1, headless / emulated test browsers) never counts.
  // Offline playback must not invent or replay listen marks.
  if (!shouldRecordListen({ online: typeof navigator === "undefined" ? undefined : navigator.onLine, qc: isQcBrowser() })) {
    return;
  }
  countedAt.set(id, now);
  // Allowed while hidden (visible-gate.ts): a tablet that starts on a locked
  // phone (auto-advance, lock-screen next) is a real listen and counts.
  void recordPlay({ data: id })
    .then((board) => {
      if (board) usePlayBoard.getState().setBoard(board.rows, board.recent);
    })
    .catch(() => {
      /* board still loads on its own */
    });
}

let bridged = false;

function ensurePlaybackBridge() {
  if (bridged) return;
  bridged = true;
  subscribePlayback((notice) => {
    if (notice.type !== "progress") debugEvent(`sc:${notice.type}`, usePlayer.getState().backend === "sc" ? undefined : "(ignored: native engine)");
    // The widget can report on a sound we already moved off to the native player.
    if (usePlayer.getState().backend !== "sc") return;
    if (notice.type === "pending") {
      usePlayer.setState({ playPending: true, playError: null });
      return;
    }
    if (notice.type === "play") {
      usePlayer.setState({ playing: true, playPending: false, playError: null });
      return;
    }
    if (notice.type === "pause") {
      usePlayer.setState({ playing: false, playPending: false });
      return;
    }
    if (notice.type === "finish") {
      usePlayer.setState({ playing: false, playPending: false });
      usePlayer.getState().playNext();
      return;
    }
    if (notice.type === "blocked") {
      usePlayer.setState({
        playing: false,
        playPending: false,
        playError: notice.message,
      });
    }
  });
  subscribeNative((notice) => {
    const state = usePlayer.getState();
    if (state.backend !== "native" || notice.id !== state.currentId) return;
    switch (notice.type) {
      case "pending":
        usePlayer.setState({ playPending: true, playError: null });
        return;
      case "play":
        usePlayer.setState({ playing: true, playPending: false, playError: null });
        setMediaSessionPlaying(true);
        registerMediaSessionActions();
        return;
      case "pause":
        usePlayer.setState({ playing: false, playPending: false });
        setMediaSessionPlaying(false);
        return;
      case "progress":
        usePlayer.setState({ elapsed: notice.elapsed, duration: notice.duration });
        setMediaSessionPosition(notice.elapsed, notice.duration);
        return;
      case "finish":
        // Synchronously, inside the element's `ended` event: iOS lets the
        // same element start the next src here even with the screen locked.
        usePlayer.setState({ playing: false, playPending: false });
        usePlayer.getState().playNext();
        return;
      case "blocked":
        usePlayer.setState({ playing: false, playPending: false, playError: PLAY_BLOCKED_COPY });
        setMediaSessionPlaying(false);
        return;
      case "fallback": {
        // Stream missing / unplayable: this tablet plays through SoundCloud.
        const id = notice.id;
        const track = getTrack(id);
        if (!track) return;
        if (streamFailureAction(track) === "error") {
          // SoundCloud has no sound for it yet: stay native, show Try again.
          debugEvent("engine", `stream failed, no SoundCloud sound for ${track.slug}`);
          usePlayer.setState(PLAY_FAILED_STATE);
          setMediaSessionPlaying(false);
          return;
        }
        debugEvent("engine", `fallback to SoundCloud: ${track.slug}`);
        usePlayer.setState({ backend: "sc", scNeeded: true });
        applyPlayback({ intent: "play", soundId: track.soundId, permalink: track.permalink });
        usePlayer.setState(afterStart("sc"));
        return;
      }
    }
  });
  configureMediaSession({
    play: () => {
      const s = usePlayer.getState();
      if (!s.playing) s.play();
    },
    pause: () => pauseWith("Media Session pause/stop (lock screen, headphones, car)"),
    next: () => usePlayer.getState().playNext(),
    previous: () => usePlayer.getState().playPrevious(),
    seekTo: (seconds) => {
      const { duration } = usePlayer.getState();
      if (duration > 0) usePlayer.getState().seek(seconds / duration);
    },
  });
}

export const usePlayer = create<PlayerState>((set, get) => ({
  entered: false,
  currentId: FEATURED_ID,
  playing: false,
  playPending: false,
  elapsed: 0,
  duration: 0,
  playError: null,
  resumedOnEnter: false,
  backend: "sc",
  history: [],
  queueIds: [],
  queueTitle: null,
  scNeeded: false,

  initEngine: () => {
    const stored = readStoredQueue();
    if (stored && get().queueIds.length === 0) {
      set({ queueIds: stored.ids, queueTitle: stored.title });
    }
    if (!nativeAllowed()) {
      set({ scNeeded: true });
      return;
    }
    if (!get().entered && get().backend !== "native") set({ backend: "native" });
  },

  enter: () => {
    ensurePlaybackBridge();
    const last = readLastTablet();
    const lastOk = Boolean(last && getTrack(last));
    const intent = resolveEnterIntent({
      alreadyEntered: get().entered,
      hasDeepLink: pageHasDeepLink(),
      firstSpinDone: readFirstSpinDone(),
      lastTrackId: lastOk ? last : null,
    });
    if (intent === "play" && get().entered) return;
    noteUserGesture();
    writeFirstSpinDone();
    if (intent === "spin") {
      get().spinTablet({ force: true, markEntered: true });
      if (typeof window !== "undefined") {
        document.getElementById("wheel")?.scrollIntoView({
          behavior: "auto",
          block: "center",
        });
      }
      return;
    }
    const resume = pageHasDeepLink()
      ? get().currentId
      : (lastOk && last ? last : get().currentId);
    set({ resumedOnEnter: true });
    get().play(resume, { markEntered: true });
  },

  spinTablet: (opts) => {
    ensurePlaybackBridge();
    noteUserGesture();
    if (get().queueIds.length > 0) {
      writeStoredQueue(null);
      set({ queueIds: [], queueTitle: null });
    }
    if (opts?.markEntered) set({ entered: true, playError: null });
    // Only the automatic first-visit landing is limited to tablets with a
    // stream (no SoundCloud fallback, so no iframe overlay, when autoplay
    // refuses the start). A normal spin can land on every tablet.
    const winner =
      pickRandomPlayable(TRACKS, {
        except: get().currentId,
        playable: wheelWinnerFilter<Track>({
          landing: Boolean(opts?.markEntered || opts?.landing),
          nativeInUse: nativeAllowed(),
          isNative: (t) => backendFor(t) === "native",
        }),
      }) ?? randomTrack(get().currentId);
    if (!useWheelSpin.getState().begin(winner.id, { force: opts?.force ?? true })) {
      return;
    }
    // Keep the rite silent until the pointer rests on the winner.
    // Play is committed in `landSpin` after the disc animation finishes.
    if (wheelPlayOn("begin")) {
      get().play(winner.id, { markEntered: opts?.markEntered });
      return;
    }
    if (get().playing || get().playPending) {
      // SoundCloud: hush (volume 0) rather than pause where that is silent:
      // an early pause() makes SoundCloud throw an AbortError. iOS still
      // pauses. The native element just pauses.
      if (get().backend === "sc" && quietForSpin()) set({ playing: false, playPending: false });
      else pauseWith("wheel spin (pause until it lands)");
    }
    // The winner sounds on landing, ~4s after this tap and outside it. Start
    // it silently now (inside the tap) so iOS allows that later play.
    // No-op once real audio has been heard this page life.
    if (backendFor(winner) === "native") nativePrime(winner);
    else primeForLaterPlay(winner.soundId);
  },

  landSpin: (id) => {
    useWheelSpin.getState().finish(id);
    if (useWheelSpin.getState().busy) return;
    if (useWheelSpin.getState().landedId !== id) return;
    if (wheelPlayOn("land")) {
      get().play(id);
    }
  },

  play: (id, opts) => {
    ensurePlaybackBridge();
    const nextId = id ?? get().currentId;
    const track = getTrack(nextId);
    if (!track) return;
    hushBowlGraph();
    yieldAutoMixPanel();
    const prevId = get().currentId;
    const wasPlaying = get().playing;
    const reset = nextId !== prevId;
    // Lock-screen metadata first, so iOS has it when playback starts.
    setMediaSessionTrack({
      title: track.title,
      image: peekOfflineCoverObjectUrl(track.slug) || track.image,
    });
    // The start (native play() or the widget's skip + play postMessage)
    // leaves first, before any state update or re-render, so it rides the
    // tap's user activation.
    const started = startTrack(nextId);
    const backend = started === "failed" || started === "offline" ? "native" : (started ?? get().backend);
    debugEvent("engine", `${started ?? backend} ${track.slug}`);
    // Honest UI: pending until audio really flows (see reduceAttempt and
    // native-audio.ts). `playing` flips on the first real progress.
    set({
      ...(opts?.markEntered || get().entered ? { entered: true } : {}),
      currentId: nextId,
      backend,
      ...(started === "offline" ? PLAY_OFFLINE_STATE : started === "failed" ? PLAY_FAILED_STATE : afterStart(backend)),
      elapsed: reset ? 0 : get().elapsed,
      duration: reset ? 0 : get().duration,
      ...(reset && get().entered && !opts?.fromHistory
        ? { history: pushHistory(get().history, prevId) }
        : {}),
    });
    writeLastTablet(nextId);
    if (
      reset &&
      !opts?.fromHistory &&
      get().queueIds.length > 0 &&
      !get().queueIds.includes(nextId)
    ) {
      writeStoredQueue(null);
      set({ queueIds: [], queueTitle: null });
    }
    if ((reset || !wasPlaying) && started !== "failed" && started !== "offline") {
      countPlay(nextId);
    }
  },

  pause: () => {
    const track = getTrack(get().currentId);
    const reason = pauseReason ?? "pause tap (dock / wheel / tracklist)";
    pauseReason = null;
    if (get().backend === "native") {
      nativePause(reason);
      set({ playing: false, playPending: false });
      setMediaSessionPlaying(false);
      return;
    }
    applyPlayback({
      intent: "pause",
      soundId: track?.soundId ?? "",
      permalink: track?.permalink ?? "",
    });
    set({ playing: false, playPending: false });
  },

  toggle: () => {
    get().toggleTrack(get().currentId);
  },

  toggleTrack: (id) => {
    const state = get();
    const action = resolvePlayTap({
      currentId: state.currentId,
      tapId: id,
      playing: state.playing,
      playPending: state.playPending,
      playError: state.playError,
    });
    if (action === "pause") state.pause();
    else state.play(id);
  },

  playNext: () => {
    const queued = get().queueIds;
    if (queued.length > 0) {
      const next = nextInQueue(queued, get().currentId);
      if (!next) {
        set({ playing: false, playPending: false });
        return;
      }
      get().play(next);
      return;
    }
    const offline = pageIsOffline();
    const order = wallTracks();
    const next = nativeAllowed()
      ? nextPlayable(order, get().currentId, (slug) => {
          const t = order.find((x) => x.slug === slug);
          if (!t || backendFor(t) !== "native") return false;
          return offline ? Boolean(peekOfflineObjectUrl(slug)) : true;
        })
      : nextTrack(get().currentId);
    if (!next) return;
    if (offline && !peekOfflineObjectUrl(getTrack(next)?.slug ?? "")) return;
    get().play(next);
  },

  playQueue: (ids, opts) => {
    const unique = [...new Set(ids.filter((id) => Boolean(getTrack(id))))];
    if (unique.length === 0) return;
    const title = opts?.title?.trim() || "Playlist";
    writeStoredQueue({ ids: unique, title, source: opts?.source });
    set({ queueIds: unique, queueTitle: title, entered: true });
    noteUserGesture();
    get().play(unique[0], { markEntered: true });
  },

  clearQueue: () => {
    writeStoredQueue(null);
    set({ queueIds: [], queueTitle: null });
  },

  playPrevious: () => {
    const state = get();
    if (state.queueIds.length > 0 && state.elapsed <= 3) {
      const prev = previousInQueue(state.queueIds, state.currentId);
      if (prev) {
        state.play(prev, { fromHistory: true });
        return;
      }
    }
    const step = resolvePrevious({
      elapsed: state.elapsed,
      history: state.history,
      currentId: state.currentId,
      order: wallTracks().map((t) => t.id),
    });
    if (step.action === "restart") {
      state.seek(0);
      if (!state.playing) state.play();
      return;
    }
    set({ history: popHistoryTo(state.history, step.id) });
    state.play(step.id, { fromHistory: true });
  },

  retryPlay: () => {
    const id = get().currentId;
    const track = getTrack(id);
    if (!track) return;
    // Same turn as the tap, and before anything else: native play(), or for
    // the widget a plain play() / skip + play. No await, no state update and
    // no iframe rewrite ahead of it.
    const started = startTrack(id);
    const backend = started === "failed" || started === "offline" ? "native" : (started ?? get().backend);
    ensurePlaybackBridge();
    noteUserGesture();
    set({
      backend,
      ...(started === "offline" ? PLAY_OFFLINE_STATE : started === "failed" ? PLAY_FAILED_STATE : afterStart(backend)),
    });
  },

  seek: (ratio) => {
    const { duration } = get();
    if (duration <= 0) return;
    const next = Math.min(1, Math.max(0, ratio)) * duration;
    if (get().backend === "native") nativeSeek(next);
    else getLiveWidget()?.seekTo(next * 1000);
    set({ elapsed: next });
  },

  setPlaying: (value) => set({ playing: value, playPending: value ? get().playPending : false }),
  setTiming: (elapsed, duration) => set({ elapsed, duration }),
  setPlayError: (value) => set({ playError: value, playPending: false }),
}));
