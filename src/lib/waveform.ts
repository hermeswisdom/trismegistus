import { useEffect, useState } from "react";
import type { SCWidget } from "@/lib/sc-widget";

const cache = new Map<string, Float32Array>();
const inflight = new Map<string, Promise<Float32Array | null>>();
const failed = new Set<string>();
const hydrated = new Set<string>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

function jsonUrl(url: string) {
  return url.replace(/\.png(\?.*)?$/i, ".json$1");
}

function pack(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.08)] ?? 0;
  const hi = sorted[Math.floor(sorted.length * 0.92)] ?? 1;
  const span = Math.max(1, hi - lo);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.min(1, Math.max(0, (samples[i] - lo) / span));
  }
  return out;
}

function remember(packed: Float32Array, ...ids: Array<string | undefined>) {
  for (const id of ids) {
    if (id) cache.set(id, packed);
  }
  notify();
}

async function fetchSamples(waveformUrl: string): Promise<number[] | null> {
  try {
    const res = await fetch(jsonUrl(waveformUrl), { mode: "cors" });
    if (!res.ok) return null;
    const data = (await res.json()) as { samples?: number[] };
    return data.samples?.length ? data.samples : null;
  } catch {
    return null;
  }
}

/** Same-origin peak file written by scripts/generate-waveforms.mjs. */
export function localWaveformUrl(slug: string) {
  return `/waveforms/${slug}.json`;
}

export async function loadWaveform(id: string, waveformUrl: string) {
  if (cache.has(id)) return cache.get(id) ?? null;
  if (failed.has(id)) return null;
  const pending = inflight.get(id);
  if (pending) return pending;
  const work = fetchSamples(waveformUrl)
    .then((samples) => {
      if (!samples) {
        failed.add(id);
        return null;
      }
      const packed = pack(samples);
      remember(packed, id);
      return packed;
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, work);
  return work;
}

/**
 * Local JSON first (`/waveforms/<slug>.json`). SoundCloud's wave.sndcdn.com
 * URL is only fetched when that file is missing.
 */
export async function loadTrackWaveform(
  track: { slug?: string; soundId?: string },
  fallbackUrl?: string | null,
) {
  const slug = track.slug?.trim() || "";
  const soundId = track.soundId?.trim() || "";
  const primary = slug || soundId;
  if (!primary) return null;
  if (cache.has(primary)) return cache.get(primary) ?? null;
  if (soundId && cache.has(soundId)) return cache.get(soundId) ?? null;
  if (failed.has(primary)) return null;
  const pending = inflight.get(primary);
  if (pending) return pending;

  const work = (async () => {
    const urls: string[] = [];
    if (slug) urls.push(localWaveformUrl(slug));
    if (fallbackUrl) urls.push(fallbackUrl);
    for (const url of urls) {
      const samples = await fetchSamples(url);
      if (!samples) continue;
      const packed = pack(samples);
      remember(packed, slug || undefined, soundId || undefined);
      return packed;
    }
    failed.add(primary);
    return null;
  })().finally(() => inflight.delete(primary));

  inflight.set(primary, work);
  return work;
}

export function hydrateWaveform(widget: SCWidget) {
  try {
    widget.getCurrentSound((sound) => {
      try {
        if (!sound?.id || !sound.waveform_url) return;
        const id = String(sound.id);
        if (cache.has(id) || failed.has(id) || hydrated.has(id)) return;
        hydrated.add(id);
        void loadWaveform(id, sound.waveform_url);
      } catch {
        /* malformed sound payload from the widget API */
      }
    });
  } catch {
    /* widget not ready yet, or InvalidStateError inside the embed */
  }
}

export function sampleWave(samples: Float32Array, elapsed: number, duration: number) {
  if (duration <= 0 || samples.length === 0) return 0;
  const x = Math.min(0.999, Math.max(0, elapsed / duration)) * (samples.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = samples[i] ?? 0;
  const b = samples[Math.min(samples.length - 1, i + 1)] ?? a;
  return a * (1 - f) + b * f;
}

export function waveBars(
  samples: Float32Array,
  count: number,
  elapsed: number,
  duration: number,
) {
  const bars = new Array<{ v: number; now: boolean }>(count);
  const head = duration > 0 ? (elapsed / duration) * (samples.length - 1) : 0;
  const step = 8;
  for (let i = 0; i < count; i++) {
    const idx = Math.round(head - (count - 1 - i) * step);
    const raw = idx < 0 ? 0 : (samples[Math.min(samples.length - 1, idx)] ?? 0);
    bars[i] = { v: Math.max(0.07, raw), now: i === count - 1 };
  }
  return bars;
}

/** Peak-downsample packed 0–1 samples to the number of bars the canvas draws. */
export function barsForWidth(samples: ArrayLike<number>, barCount: number) {
  const out = new Float32Array(Math.max(0, barCount));
  const n = samples.length;
  if (n === 0 || barCount <= 0) return out;
  for (let i = 0; i < barCount; i++) {
    const start = Math.floor((i * n) / barCount);
    const end = Math.max(start + 1, Math.floor(((i + 1) * n) / barCount));
    let peak = 0;
    for (let j = start; j < end; j++) {
      const v = samples[j] ?? 0;
      if (v > peak) peak = v;
    }
    out[i] = peak;
  }
  return out;
}

export function formatClock(seconds: number) {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export function seekRatioFromClientX(clientX: number, rect: { left: number; width: number }) {
  if (!(rect.width > 0)) return 0;
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
}

export function useWaveform(id?: string, alt?: string) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);
  if (id && cache.has(id)) return cache.get(id) ?? null;
  if (alt && cache.has(alt)) return cache.get(alt) ?? null;
  return null;
}

export function resetWaveformForTests() {
  cache.clear();
  inflight.clear();
  failed.clear();
  hydrated.clear();
  listeners.clear();
}
