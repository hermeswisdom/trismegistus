import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  WAVEFORM_BINS,
  WAVEFORM_HEIGHT,
  compactWaveformJson,
  localWaveformPath,
  parseCatalogTracks,
  parseWaveformUrls,
  peaksFromPcm,
  publicStreamUrl,
  scalePeaks,
  writeWaveformFile,
} from "./generate-waveforms.mjs";

test("parses catalogue slugs and SoundCloud waveform URLs", () => {
  const tracks = parseCatalogTracks(`
export const SOUNDCLOUD_TRACKS = [
  {
    id: "awake",
    title: "Awake",
    soundId: "1",
    slug: "awake",
    permalink: "https://soundcloud.com/x/awake",
  },
  {
    id: "guest",
    title: "Guest",
    soundId: "",
    slug: "guest-row",
    permalink: "",
  },
];
`);
  assert.deepEqual(
    tracks.map((t) => t.slug),
    ["awake", "guest-row"],
  );
  assert.equal(tracks[1].soundId, "");
  const urls = parseWaveformUrls(`
export const WAVEFORM_URLS = {
  "2414888580": "https://wave.sndcdn.com/PHV31tKnhjg9_m.json",
};
`);
  assert.equal(urls["2414888580"], "https://wave.sndcdn.com/PHV31tKnhjg9_m.json");
});

test("peaks are window maxes scaled onto SoundCloud's 0–140 integers", () => {
  const pcm = Buffer.alloc(16);
  const samples = new Int16Array(pcm.buffer);
  samples[0] = 0;
  samples[1] = 1000;
  samples[2] = -500;
  samples[3] = 0;
  samples[4] = 0;
  samples[5] = 0;
  samples[6] = 2000;
  samples[7] = 1;
  const peaks = peaksFromPcm(pcm, 4);
  assert.equal(peaks.length, 4);
  assert.equal(peaks[0], 1000);
  assert.equal(peaks[1], 500);
  assert.equal(peaks[2], 0);
  assert.equal(peaks[3], 2000);
  assert.deepEqual(scalePeaks(peaks, 140), [70, 35, 0, 140]);
});

test("compact JSON matches the SoundCloud {width,height,samples} shape", () => {
  const json = compactWaveformJson([1.2, 140, 0]);
  assert.equal(json, '{"width":3,"height":140,"samples":[1,140,0]}');
  const parsed = JSON.parse(json);
  assert.equal(parsed.height, WAVEFORM_HEIGHT);
  assert.equal(parsed.samples.length, 3);
});

test("writes a cacheable per-slug file under public/waveforms", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atman-waves-"));
  const samples = Array.from({ length: WAVEFORM_BINS }, (_, i) => (i === 10 ? 140 : 1));
  const written = await writeWaveformFile("awake", samples, dir);
  assert.equal(written.path, localWaveformPath("awake"));
  const body = readFileSync(join(dir, written.path), "utf8");
  const parsed = JSON.parse(body);
  assert.equal(parsed.width, WAVEFORM_BINS);
  assert.equal(parsed.height, WAVEFORM_HEIGHT);
  assert.equal(parsed.samples.length, WAVEFORM_BINS);
  assert.equal(parsed.samples[10], 140);
  assert.doesNotMatch(body, /\s/);
  assert.equal(publicStreamUrl("awake"), "https://atmanmusic.app/api/stream/awake");
});

test("rejects a path-traversal slug", () => {
  assert.throws(() => localWaveformPath("../masters/x"), /invalid slug/);
});
