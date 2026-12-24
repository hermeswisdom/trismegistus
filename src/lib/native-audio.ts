/**
 * The native player: one top-level <audio> element for the page life, playing
 * the 128 kbps streams (/api/stream/<slug>), or a blob: URL when the visitor
 * explicitly saved that tablet for offline listening. The element stays in
 * the document (never AudioContext-only) so lock-screen / background
 * playback keeps going. Unlike the cross-origin SoundCloud iframe, a
 * top-level media element keeps playing when the phone locks, and drives the
 * lock-screen controls through the Media Session API.
 *
 * Same honest-UI contract as sc-widget.ts: "pending" until audio really
 * flows, "play" on the element's first real progress, "blocked" (Tap to
 * play) when the browser refuses play(), "finish" on ended (the store starts
 * the next tablet synchronously inside that event, which iOS allows while
 * locked). A stream that cannot load falls back to SoundCloud ("fallback").
 */
import { peekOfflineObjectUrl } from "./offline-library.ts";
import { classifyPlayRejection, streamUrl, type NativePhase } from "./streams.ts";
import { streamVia } from "./stream-proxy.ts";
import {
  classifyPause,
  debugEvent,
  recordPause,
  stackSnippet,
  type PauseCall,
} from "./audio-debug.ts";

export type NativeNotice =
  | { type: "pending"; id: string }
  | { type: "play"; id: string }
  | { type: "pause"; id: string }
  | { type: "finish"; id: string }
  | { type: "blocked"; id: string }
  | { type: "fallback"; id: string }
  | { type: "progress"; id: string; elapsed: number; duration: number };

/** A start that never produces audio is shown as blocked after this long. */
export const NATIVE_CONFIRM_MS = 15000;
/** A muted in-tap prime stops by itself after this long. */
export const NATIVE_PRIME_MAX_MS = 12000;

export type NativeTrack = { id: string; slug: string; streamSrc?: string | null };

/** Guest tablets stream from /api/guest-stream/<uuid>, not /api/stream/<slug>. */
const streamSrcBySlug = new Map<string, string>();

function rememberStreamSrc(track: NativeTrack) {
  if (track.streamSrc) streamSrcBySlug.set(track.slug, track.streamSrc);
}

let el: HTMLAudioElement | null = null;
let activeId: string | null = null;
let activeSlug: string | null = null;
let phase: NativePhase = "idle";
let priming = false;
/** Tablet a muted prime ran on: the real play restarts it from 0. */
let primedFor: string | null = null;
let unlocked = false;
let seq = 0;
let confirmTimer: ReturnType<typeof setTimeout> | null = null;
let primeTimer: ReturnType<typeof setTimeout> | null = null;
/** One silent reload per tablet when its signed URL lapses / the network drops. */
let reloadedFor: string | null = null;
/** True while we swap src on the same tablet (network → saved blob). */
let swappingSrc = false;
const failed = new Set<string>();

/** True when this src is a local listening copy (IndexedDB blob URL). */
function isLocalSrc(url: string | null | undefined): boolean {
  return Boolean(url && url.startsWith("blob:"));
}

/** Network URL for a tablet: /api/stream/<slug>, plus ?via=direct for the A/B. */
function networkSrcFor(slug: string, extra?: Record<string, string>): string | null {
  const base = streamSrcBySlug.get(slug) || streamUrl(slug);
  if (!base) return null;
  const q = new URLSearchParams(extra);
  if (typeof window !== "undefined" && streamVia(window.location.search) === "direct") q.set("via", "direct");
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

/**
 * Prefer an explicit local save (blob: URL from a copied buffer). Fall back
 * to `/api/stream/<slug>`, which the service worker can answer with Range
 * 206 from Cache Storage when the copy was saved.
 */
function srcFor(slug: string, extra?: Record<string, string>): string | null {
  const local = peekOfflineObjectUrl(slug);
  if (local) return local;
  return networkSrcFor(slug, extra);
}
/** Last time our code paused the element or swapped its src, and why. */
let pauseCall: PauseCall | null = null;

function notePauseCall(reason: string) {
  pauseCall = { at: Date.now(), reason, stack: stackSnippet(3) };
}

function visibility() {
  return typeof document === "undefined" ? "unknown" : document.visibilityState;
}

/**
 * Declare this page's audio as media playback (Safari 16.4+ Audio Session
 * API). The page's category is then MediaPlayback for its whole life, so it
 * keeps playing when the phone locks, between tracks (ended -> next src) and
 * with the ringer switch on silent, instead of WebKit's automatic choice,
 * which drops to "ambient" (silenced on lock) or "none" whenever no element
 * is audibly playing for a moment.
 */
export function claimPlaybackAudioSession() {
  try {
    const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (s && s.type !== "playback") {
      s.type = "playback";
      debugEvent("audioSession", `type=${s.type}`);
    }
  } catch {
    /* unsupported */
  }
}
const listeners = new Set<(n: NativeNotice) => void>();

export function subscribeNative(fn: (n: NativeNotice) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emit(n: NativeNotice) {
  listeners.forEach((fn) => fn(n));
}

export function failedStreams(): ReadonlySet<string> {
  return failed;
}

export function nativePhase(): NativePhase {
  return phase;
}

export function nativeActiveId() {
  return activeId;
}

export function isNativeUnlocked() {
  return unlocked;
}

export function getNativeElement() {
  return el;
}

function clearConfirm() {
  if (confirmTimer !== null) clearTimeout(confirmTimer);
  confirmTimer = null;
}

function stopPrime() {
  priming = false;
  if (primeTimer !== null) clearTimeout(primeTimer);
  primeTimer = null;
}

function fallback(id: string, slug: string) {
  failed.add(slug);
  clearConfirm();
  phase = "idle";
  emit({ type: "fallback", id });
}

function ensureEl(): HTMLAudioElement | null {
  if (el) return el;
  if (typeof document === "undefined") return null;
  const a = document.createElement("audio");
  a.preload = "auto";
  a.setAttribute("playsinline", "");
  a.setAttribute("x-webkit-airplay", "allow");
  a.dataset.atmanNativeAudio = "";
  a.style.display = "none";
  document.body.appendChild(a);

  // Any pause() on this element, from anywhere, leaves a reason + call site
  // (shown by ?debug=audio). Our own calls set a specific reason first.
  const elementPause = a.pause;
  a.pause = function pauseTraced(this: HTMLAudioElement) {
    if (!pauseCall || Date.now() - pauseCall.at > 50) notePauseCall("unlabelled pause() call");
    return elementPause.call(this);
  };
  for (const type of ["loadstart", "play", "playing", "waiting", "stalled", "ended", "error", "emptied", "abort"]) {
    a.addEventListener(type, () => {
      const slug = activeSlug ?? "-";
      const err = type === "error" && a.error ? ` code=${a.error.code}` : "";
      debugEvent(`audio:${type}`, `${slug} t=${(a.currentTime || 0).toFixed(1)}${priming ? " (muted prime)" : ""}${err} [${visibility()}]`);
    });
  }

  a.addEventListener("playing", () => {
    unlocked = true;
    if (priming || !activeId) return;
    clearConfirm();
    if (phase !== "playing") {
      phase = "playing";
      emit({ type: "play", id: activeId });
    }
  });
  a.addEventListener("timeupdate", () => {
    if (priming || !activeId) return;
    if (phase === "pending" && a.currentTime > 0 && !a.paused) {
      clearConfirm();
      phase = "playing";
      emit({ type: "play", id: activeId });
    }
    if (phase === "playing") {
      emit({ type: "progress", id: activeId, elapsed: a.currentTime, duration: Number.isFinite(a.duration) ? a.duration : 0 });
    }
  });
  a.addEventListener("pause", () => {
    const why = classifyPause({ now: Date.now(), call: pauseCall, visibility: visibility(), ended: a.ended });
    let buffered = "";
    try {
      buffered = a.buffered && a.buffered.length ? ` buf=${a.buffered.end(a.buffered.length - 1).toFixed(0)}s` : " buf=0";
    } catch {
      /* ignore */
    }
    recordPause({
      at: Date.now(),
      reason: priming ? `${why.reason} (muted prime)` : why.reason,
      media: `rs=${a.readyState} ns=${a.networkState}${buffered}`,
      ours: why.ours,
      visibility: visibility(),
      time: a.currentTime || 0,
      stack: why.stack,
    });
    // Only a pause of real playback (lock screen, headphones out, another
    // app taking audio). Our own pause() already set idle; a src change
    // during a pending start or a same-track blob adopt must not cancel it.
    if (swappingSrc || priming || !activeId || phase !== "playing" || a.ended) return;
    phase = "idle";
    emit({ type: "pause", id: activeId });
  });
  a.addEventListener("ended", () => {
    if (priming) {
      stopPrime();
      return;
    }
    if (!activeId) return;
    clearConfirm();
    phase = "idle";
    emit({ type: "finish", id: activeId });
  });
  a.addEventListener("error", () => {
    const id = activeId;
    const slug = activeSlug;
    if (!id || !slug) return;
    if (priming) {
      stopPrime();
      return;
    }
    if (phase === "idle" || phase === "blocked") return;
    const at = a.currentTime;
    if (reloadedFor !== slug) {
      reloadedFor = slug;
      // A local blob that failed: try `/api/stream` once (SW Cache Storage
      // can answer Range 206 offline). A signed URL that lapsed: fetch a
      // fresh redirect once.
      const usingLocal = isLocalSrc(a.src);
      // Blob URLs can die on iOS after eviction or a detached IDB blob. Try
      // `/api/stream/<slug>` once: the SW answers Range 206 from Cache Storage
      // even while airplane mode is on. Live (unsaved) streams still need a
      // network round-trip, which fails offline and falls back below.
      const url = networkSrcFor(slug, { r: String(Date.now()) });
      if (url) {
        notePauseCall(usingLocal ? `offline blob failed, network reload (${slug})` : `stream reload after load error (${slug})`);
        a.src = url;
        try {
          if (at > 0) a.currentTime = at;
        } catch {
          /* seek after metadata */
        }
        void a.play()?.catch(() => fallback(id, slug));
        return;
      }
    }
    fallback(id, slug);
  });
  el = a;
  return a;
}

function cueSrcMatches(current: string, next: string): boolean {
  if (!current || !next) return false;
  if (current === next) return true;
  if (isLocalSrc(current) || isLocalSrc(next)) return current === next;
  try {
    const cur = new URL(current, "https://atmanmusic.app");
    const nxt = new URL(next, "https://atmanmusic.app");
    return cur.pathname === nxt.pathname;
  } catch {
    return false;
  }
}

function applySrc(a: HTMLAudioElement, url: string, keepTime: number | null) {
  notePauseCall(`src change to ${activeSlug || url}`);
  a.src = url;
  reloadedFor = null;
  if (keepTime != null && keepTime > 0) {
    const restore = () => {
      try {
        a.currentTime = keepTime;
      } catch {
        /* not seekable yet */
      }
    };
    a.addEventListener("loadedmetadata", restore, { once: true });
    restore();
  }
}

function cue(a: HTMLAudioElement, track: NativeTrack): boolean {
  rememberStreamSrc(track);
  const url = srcFor(track.slug);
  if (!url) return false;
  const current = a.getAttribute("src") || "";
  const sameId = activeId === track.id && Boolean(current) && !failed.has(track.slug);
  // Same tablet still needs a cue when a save replaces the network stream
  // with a blob: URL. Otherwise airplane mode keeps playing /api/stream.
  if (sameId && cueSrcMatches(current, url)) return false;
  applySrc(a, url, sameId ? a.currentTime : null);
  activeId = track.id;
  activeSlug = track.slug;
  return true;
}

/**
 * After an explicit save of the tablet that is already in the native element,
 * swap /api/stream for the blob: URL without restarting the track or emitting
 * pause/pending. Position, play/pause, and the same <audio> (lock-screen)
 * stay put.
 */
export function nativeAdoptLocalSave(slug: string): boolean {
  const a = el;
  if (!a || activeSlug !== slug) return false;
  const local = peekOfflineObjectUrl(slug);
  if (!local) return false;
  const current = a.getAttribute("src") || a.src || "";
  if (isLocalSrc(current) && cueSrcMatches(current, local)) return false;
  const at = a.currentTime;
  const shouldPlay = !a.paused || phase === "playing" || phase === "pending";
  swappingSrc = true;
  try {
    applySrc(a, local, at);
    if (!shouldPlay) return true;
    a.muted = false;
    claimPlaybackAudioSession();
    try {
      const p = a.play();
      if (p && typeof p.catch === "function") p.catch(() => fallback(activeId || slug, slug));
    } catch {
      fallback(activeId || slug, slug);
    }
    return true;
  } finally {
    queueMicrotask(() => {
      swappingSrc = false;
    });
  }
}

/**
 * Start a tablet. Call synchronously from the tap (or the `ended` event): src
 * and play() run in this turn so the gesture / iOS media session carries.
 */
export function nativePlay(track: NativeTrack): boolean {
  rememberStreamSrc(track);
  const a = ensureEl();
  if (!a || !srcFor(track.slug)) return false;
  stopPrime();
  const fresh = cue(a, track);
  const restart = !fresh && primedFor === track.id;
  primedFor = null;
  if (restart) {
    try {
      a.currentTime = 0;
    } catch {
      /* not seekable yet */
    }
  }
  a.muted = false;
  claimPlaybackAudioSession();
  const mine = ++seq;
  const id = track.id;
  const slug = track.slug;
  phase = "pending";
  emit({ type: "pending", id });
  clearConfirm();
  confirmTimer = setTimeout(() => {
    confirmTimer = null;
    if (mine === seq && phase === "pending") {
      phase = "blocked";
      emit({ type: "blocked", id });
    }
  }, NATIVE_CONFIRM_MS);
  const onReject = (err: unknown) => {
    if (mine !== seq) return;
    const kind = classifyPlayRejection((err as { name?: string } | null)?.name);
    if (kind === "ignore") return;
    if (kind === "blocked") {
      clearConfirm();
      phase = "blocked";
      emit({ type: "blocked", id });
      return;
    }
    fallback(id, slug);
  };
  try {
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(onReject);
  } catch (err) {
    onReject(err);
  }
  return true;
}

export function nativePause(reason = "app pause()") {
  seq += 1;
  stopPrime();
  clearConfirm();
  phase = "idle";
  try {
    if (el && !el.paused) notePauseCall(reason);
    el?.pause();
  } catch {
    /* ignore */
  }
}

export function nativeSeek(seconds: number) {
  if (!el) return;
  try {
    el.currentTime = Math.max(0, seconds);
  } catch {
    /* not seekable yet */
  }
}

/**
 * Inside a tap whose sound starts later (the wheel lands ~4 s after the
 * press): start the winner muted now so the element is allowed to play
 * without a gesture on landing (iOS). No-op once the element has played.
 */
export function nativePrime(track: NativeTrack): boolean {
  rememberStreamSrc(track);
  if (unlocked || priming) return false;
  const a = ensureEl();
  if (!a || !srcFor(track.slug)) return false;
  seq += 1;
  clearConfirm();
  phase = "idle";
  cue(a, track);
  a.muted = true;
  claimPlaybackAudioSession();
  priming = true;
  primedFor = track.id;
  try {
    const p = a.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        stopPrime();
      });
    }
  } catch {
    stopPrime();
    return false;
  }
  primeTimer = setTimeout(() => {
    primeTimer = null;
    if (!priming) return;
    stopPrime();
    try {
      notePauseCall("muted prime 12s safety stop (wheel never landed)");
      a.pause();
    } catch {
      /* ignore */
    }
  }, NATIVE_PRIME_MAX_MS);
  return true;
}

export function isNativePriming() {
  return priming;
}

export function resetNativeForTests() {
  el = null;
  activeId = null;
  activeSlug = null;
  phase = "idle";
  stopPrime();
  primedFor = null;
  unlocked = false;
  seq = 0;
  clearConfirm();
  reloadedFor = null;
  swappingSrc = false;
  pauseCall = null;
  failed.clear();
  listeners.clear();
  streamSrcBySlug.clear();
}

// Declare playback audio before any tap (and again right before each play()).
if (typeof window !== "undefined") claimPlaybackAudioSession();
