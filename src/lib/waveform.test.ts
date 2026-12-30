import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  barsForWidth,
  formatClock,
  loadTrackWaveform,
  loadWaveform,
  localWaveformUrl,
  resetWaveformForTests,
  seekRatioFromClientX,
} from "./waveform.ts";
import { SOUNDCLOUD_TRACKS } from "./soundcloud-tracks.ts";

const ROOT = join(import.meta.dirname, "../..");

describe("loadWaveform", () => {
  beforeEach(() => {
    resetWaveformForTests();
  });

  it("does not refetch a 403 wave so the widget is not hammered", async () => {
    let hits = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      hits += 1;
      return { ok: false, status: 403 } as Response;
    }) as typeof fetch;
    try {
      await loadWaveform("2403987975", "https://wave.example/w.png");
      await loadWaveform("2403987975", "https://wave.example/w.png");
      assert.equal(hits, 1);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("loadTrackWaveform", () => {
  beforeEach(() => {
    resetWaveformForTests();
  });

  it("loads the local JSON first and skips SoundCloud when it is present", async () => {
    const hits: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input) => {
      const url = String(input);
      hits.push(url);
      if (url.includes("/waveforms/awake.json")) {
        return {
          ok: true,
          json: async () => ({ samples: [0, 70, 140] }),
        } as Response;
      }
      return { ok: false, status: 500 } as Response;
    }) as typeof fetch;
    try {
      const packed = await loadTrackWaveform(
        { slug: "awake", soundId: "2414888580" },
        "https://wave.sndcdn.com/PHV31tKnhjg9_m.json",
      );
      assert.ok(packed);
      assert.equal(packed!.length, 3);
      assert.deepEqual(hits, [localWaveformUrl("awake")]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("falls back to the SoundCloud URL when the local file is missing", async () => {
    const hits: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input) => {
      const url = String(input);
      hits.push(url);
      if (url.includes("wave.sndcdn.com")) {
        return {
          ok: true,
          json: async () => ({ samples: [10, 20, 30, 40] }),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    }) as typeof fetch;
    try {
      const packed = await loadTrackWaveform(
        { slug: "lift-me-up", soundId: "2312995808" },
        "https://wave.sndcdn.com/example_m.json",
      );
      assert.ok(packed);
      assert.equal(packed!.length, 4);
      assert.equal(hits[0], localWaveformUrl("lift-me-up"));
      assert.match(hits[1] ?? "", /wave\.sndcdn\.com/);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("captured SoundCloud waveforms", () => {
  it("cover every catalogue sound id (no gaps, no orphans)", async () => {
    const { WAVEFORM_URLS } = await import("./waveform-urls.ts");
    const ids = SOUNDCLOUD_TRACKS.map((t) => t.soundId).filter(Boolean);
    assert.deepEqual(ids.filter((id) => !WAVEFORM_URLS[id]), [], "catalogue sounds without a waveform");
    assert.deepEqual(Object.keys(WAVEFORM_URLS).filter((id) => !ids.includes(id)), [], "waveforms for no catalogue sound");
    for (const url of Object.values(WAVEFORM_URLS)) assert.match(url, /^https:\/\/wave\.sndcdn\.com\/[A-Za-z0-9]+_m\.json$/);
    assert.equal(WAVEFORM_URLS["2414888580"], "https://wave.sndcdn.com/PHV31tKnhjg9_m.json");
  });
});

describe("local wall waveforms", () => {
  it("has a committed peak file for every wall tablet", () => {
    const missing: string[] = [];
    const bad: string[] = [];
    for (const track of SOUNDCLOUD_TRACKS) {
      const file = join(ROOT, "public/waveforms", `${track.slug}.json`);
      if (!existsSync(file)) {
        missing.push(track.slug);
        continue;
      }
      const data = JSON.parse(readFileSync(file, "utf8")) as { samples?: unknown };
      if (!Array.isArray(data.samples) || data.samples.length < 100) bad.push(track.slug);
      else if (data.samples.some((n) => !Number.isInteger(n))) bad.push(track.slug);
    }
    assert.deepEqual(missing, [], "wall tablets without public/waveforms/<slug>.json");
    assert.deepEqual(bad, [], "waveform JSON missing integer samples");
    assert.equal(SOUNDCLOUD_TRACKS.length, 131);
  });
});

describe("waveform helpers", () => {
  it("formats elapsed / duration as m:ss", () => {
    assert.equal(formatClock(0), "0:00");
    assert.equal(formatClock(9.9), "0:09");
    assert.equal(formatClock(75), "1:15");
    assert.equal(formatClock(Number.NaN), "0:00");
  });

  it("maps a tap on the canvas to a 0–1 seek ratio", () => {
    const rect = { left: 10, width: 100 };
    assert.equal(seekRatioFromClientX(10, rect), 0);
    assert.equal(seekRatioFromClientX(60, rect), 0.5);
    assert.equal(seekRatioFromClientX(200, rect), 1);
    assert.equal(seekRatioFromClientX(0, { left: 0, width: 0 }), 0);
  });

  it("peak-downsamples packed samples for the canvas bars", () => {
    const samples = new Float32Array([0, 0.2, 0.8, 1]);
    assert.deepEqual([...barsForWidth(samples, 2)].map((n) => Number(n.toFixed(2))), [0.2, 1]);
  });
});

describe("SoundCloud embeds", () => {
  it("does not build a player URL when a tablet has no sound id", () => {
    const rooms = readFileSync(join(ROOT, "src/lib/rooms.ts"), "utf8");
    const nowPlaying = readFileSync(join(ROOT, "src/components/now-playing.tsx"), "utf8");
    assert.match(rooms, /if \(!soundId\?\.trim\(\)\) return ""/);
    assert.match(nowPlaying, /canUseSoundCloud\(current\) && current\.permalink/);
  });
});
