#!/usr/bin/env node
/**
 * Peak waveforms for the wall player, same shape SoundCloud's _m.json uses:
 * 1800 integer samples on a 0–140 height. Written to public/waveforms/<slug>.json
 * so the site still draws a wave if the SoundCloud account goes away.
 *
 *   node scripts/generate-waveforms.mjs [--only slug,slug] [--from <dir>] [--base-url https://atmanmusic.app]
 *
 * Prefers a local MP3 (`--from/<slug>.mp3`, or a file just encoded by
 * transcode-streams.mjs). Otherwise fetches the public stream
 * (https://atmanmusic.app/api/stream/<slug> → signed /media/streams/<slug>.mp3).
 * Tablets with no stream fall back to a one-time snapshot of the captured
 * SoundCloud waveform URL.
 *
 * Needs ffmpeg.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const WAVEFORM_BINS = 1800;
export const WAVEFORM_HEIGHT = 140;
export const WAVEFORM_DIR = "public/waveforms";
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DEFAULT_BASE = "https://atmanmusic.app";

/** @param {string} slug */
export function localWaveformPath(slug) {
  if (!SLUG_RE.test(slug)) throw new Error(`invalid slug: ${slug}`);
  return join(WAVEFORM_DIR, `${slug}.json`);
}

/**
 * Catalogue rows: { slug, soundId, title }.
 * @param {string} source
 * @returns {{ slug: string, soundId: string, title: string }[]}
 */
export function parseCatalogTracks(source) {
  const out = [];
  const seen = new Set();
  const blocks = source.split(/\n\s{2}\{\n/).slice(1);
  for (const block of blocks) {
    const slug = /\bslug:\s*"([a-z0-9-]+)"/.exec(block)?.[1];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    out.push({
      slug,
      soundId: /\bsoundId:\s*"([^"]*)"/.exec(block)?.[1] ?? "",
      title: (/\btitle:\s*"((?:[^"\\]|\\.)*)"/.exec(block)?.[1] ?? slug).replace(/\\"/g, '"'),
    });
  }
  return out;
}

/**
 * soundId → wave.sndcdn.com JSON URL, from src/lib/waveform-urls.ts.
 * @param {string} source
 * @returns {Record<string, string>}
 */
export function parseWaveformUrls(source) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of source.matchAll(/"(\d+)":\s*"(https:\/\/wave\.sndcdn\.com\/[^"]+)"/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

/**
 * Peak of each equal-width window over signed 16-bit PCM (mono).
 * @param {Buffer} pcm
 * @param {number} [bins]
 * @returns {Float64Array}
 */
export function peaksFromPcm(pcm, bins = WAVEFORM_BINS) {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
  const n = samples.length;
  const peaks = new Float64Array(bins);
  if (n <= 0 || bins <= 0) return peaks;
  for (let b = 0; b < bins; b++) {
    const start = Math.floor((b * n) / bins);
    const end = Math.max(start + 1, Math.floor(((b + 1) * n) / bins));
    let peak = 0;
    for (let i = start; i < end; i++) {
      const s = samples[i];
      const v = s < 0 ? -s : s;
      if (v > peak) peak = v;
    }
    peaks[b] = peak;
  }
  return peaks;
}

/**
 * Scale raw peaks onto SoundCloud's 0–height integer range.
 * @param {ArrayLike<number>} peaks
 * @param {number} [height]
 * @returns {number[]}
 */
export function scalePeaks(peaks, height = WAVEFORM_HEIGHT) {
  let max = 0;
  for (let i = 0; i < peaks.length; i++) {
    const v = peaks[i] ?? 0;
    if (v > max) max = v;
  }
  const span = Math.max(1, max);
  const out = new Array(peaks.length);
  for (let i = 0; i < peaks.length; i++) {
    out[i] = Math.round(((peaks[i] ?? 0) / span) * height);
  }
  return out;
}

/**
 * Compact SoundCloud-shaped JSON: {"width":1800,"height":140,"samples":[...]}
 * @param {number[]} samples
 */
export function compactWaveformJson(samples) {
  const ints = samples.map((n) => (Number.isFinite(n) ? Math.round(n) : 0));
  return `{"width":${ints.length},"height":${WAVEFORM_HEIGHT},"samples":[${ints.join(",")}]}`;
}

/** @param {string} cmd @param {string[]} args @param {Buffer | null} [stdin] */
function run(cmd, args, stdin = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: [stdin ? "pipe" : "ignore", "pipe", "pipe"] });
    /** @type {Buffer[]} */
    const chunks = [];
    let err = "";
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`${cmd} exited ${code}: ${err.trim()}`));
      else resolve(Buffer.concat(chunks));
    });
    if (stdin) {
      child.stdin.on("error", () => {
        /* ffmpeg may close stdin early */
      });
      child.stdin.end(stdin);
    }
  });
}

/**
 * Decode an MP3 (path or buffer) to mono s16le PCM at 44.1 kHz.
 * @param {string | Buffer} input
 * @returns {Promise<Buffer>}
 */
export async function decodeMp3ToPcm(input) {
  if (typeof input === "string") {
    return run("ffmpeg", [
      "-hide_banner", "-loglevel", "error",
      "-i", input,
      "-ac", "1", "-ar", "44100",
      "-f", "s16le", "-acodec", "pcm_s16le",
      "pipe:1",
    ]);
  }
  return run(
    "ffmpeg",
    [
      "-hide_banner", "-loglevel", "error",
      "-f", "mp3", "-i", "pipe:0",
      "-ac", "1", "-ar", "44100",
      "-f", "s16le", "-acodec", "pcm_s16le",
      "pipe:1",
    ],
    input,
  );
}

/**
 * @param {string | Buffer} input
 * @returns {Promise<number[]>}
 */
export async function samplesFromAudio(input) {
  const pcm = await decodeMp3ToPcm(input);
  return scalePeaks(peaksFromPcm(pcm));
}

/**
 * Write public/waveforms/<slug>.json from a local MP3.
 * @param {string} mp3Path
 * @param {string} slug
 * @param {string} [outRoot]
 */
export async function writeWaveformFromAudioFile(mp3Path, slug, outRoot = root) {
  const samples = await samplesFromAudio(mp3Path);
  return writeWaveformFile(slug, samples, outRoot);
}

/**
 * @param {string} slug
 * @param {number[]} samples
 * @param {string} [outRoot]
 */
export async function writeWaveformFile(slug, samples, outRoot = root) {
  const rel = localWaveformPath(slug);
  const dest = join(outRoot, rel);
  await mkdir(dirname(dest), { recursive: true });
  const body = compactWaveformJson(samples);
  await writeFile(dest, body);
  return { path: rel, bytes: Buffer.byteLength(body) };
}

/** @param {string[]} argv @param {string} name */
function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/**
 * Public listening URL. `/media/streams/<slug>.mp3` is signed; `/api/stream`
 * issues the signature and redirects there (same path the player uses).
 * @param {string} slug
 * @param {string} base
 */
export function publicStreamUrl(slug, base = DEFAULT_BASE) {
  return `${base.replace(/\/$/, "")}/api/stream/${slug}`;
}

/** @param {string} slug @param {string} base */
async function fetchStreamMp3(slug, base) {
  const url = publicStreamUrl(slug, base);
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": "atman-waveforms/1" },
  });
  if (!res.ok) throw new Error(`stream ${slug} HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** @param {string} url */
async function fetchSoundCloudSamples(url) {
  const res = await fetch(url, { headers: { "user-agent": "atman-waveforms/1" } });
  if (!res.ok) throw new Error(`waveform ${url} HTTP ${res.status}`);
  const data = /** @type {{ samples?: number[] }} */ (await res.json());
  if (!data.samples?.length) throw new Error(`waveform ${url} had no samples`);
  return data.samples.map((n) => Math.round(Number(n)) || 0);
}

/**
 * @param {{ slug: string, soundId: string }} track
 * @param {{ fromDir?: string, baseUrl?: string, scUrls?: Record<string, string> }} opts
 */
export async function waveformForTrack(track, opts = {}) {
  const local = opts.fromDir ? join(opts.fromDir, `${track.slug}.mp3`) : "";
  if (local && existsSync(local)) {
    return { samples: await samplesFromAudio(local), source: "file" };
  }
  try {
    const mp3 = await fetchStreamMp3(track.slug, opts.baseUrl ?? DEFAULT_BASE);
    return { samples: await samplesFromAudio(mp3), source: "stream" };
  } catch (err) {
    const sc = track.soundId && opts.scUrls?.[track.soundId];
    if (!sc) throw err;
    return { samples: await fetchSoundCloudSamples(sc), source: "soundcloud" };
  }
}

export async function main(argv = process.argv.slice(2)) {
  const only = arg(argv, "--only")?.split(",").filter(Boolean);
  const fromDir = arg(argv, "--from");
  const baseUrl = arg(argv, "--base-url") ?? DEFAULT_BASE;
  const concurrency = Math.max(1, Number(arg(argv, "--concurrency") ?? 4) || 4);

  const catalog = await readFile(join(root, "src/lib/soundcloud-tracks.ts"), "utf8");
  let tracks = parseCatalogTracks(catalog);
  if (only) tracks = tracks.filter((t) => only.includes(t.slug));
  if (tracks.length === 0) throw new Error("no tracks to generate");

  const scSource = await readFile(join(root, "src/lib/waveform-urls.ts"), "utf8");
  const scUrls = parseWaveformUrls(scSource);

  /** @type {{ slug: string, source: string, bytes: number }[]} */
  const ok = [];
  /** @type {{ slug: string, error: string }[]} */
  const failed = [];
  const queue = [...tracks];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (queue.length) {
        const t = queue.shift();
        if (!t) break;
        try {
          const { samples, source } = await waveformForTrack(t, { fromDir, baseUrl, scUrls });
          const written = await writeWaveformFile(t.slug, samples);
          ok.push({ slug: t.slug, source, bytes: written.bytes });
          console.log(`[waveforms] ${t.slug} ${source} ${(written.bytes / 1024).toFixed(1)} kB`);
        } catch (err) {
          const error = err?.message || String(err);
          failed.push({ slug: t.slug, error });
          console.error(`[waveforms] FAIL ${t.slug}: ${error}`);
        }
      }
    }),
  );

  const bytes = ok.reduce((n, r) => n + r.bytes, 0);
  console.log(
    `[waveforms] ${ok.length} written, ${failed.length} failed, ${(bytes / 1024).toFixed(0)} kB → ${WAVEFORM_DIR}/`,
  );
  if (failed.length) {
    const err = new Error(`${failed.length} waveform(s) failed: ${failed.map((f) => f.slug).join(", ")}`);
    err.failed = failed;
    err.ok = ok;
    throw err;
  }
  return { ok, failed, bytes };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((err) => {
    console.error(`[waveforms] ${err?.message || err}`);
    process.exit(1);
  });
}
