import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LYRIC_CARD_BRAND,
  LYRIC_CARD_PRESETS,
  LYRIC_CARD_PRESET_IDS,
  fitLyricQuote,
  isLyricCardPresetId,
  lyricCardAspect,
  lyricCardFilename,
  lyricCardLayout,
  lyricCardShareMode,
  lyricCardShareText,
  wrapLyricText,
} from "./lyric-card.ts";

describe("lyric card presets", () => {
  it("covers story, square and wide at the requested aspect ratios", () => {
    assert.deepEqual(LYRIC_CARD_PRESET_IDS, ["story", "square", "wide"]);
    assert.equal(LYRIC_CARD_PRESETS.story.width, 1080);
    assert.equal(LYRIC_CARD_PRESETS.story.height, 1920);
    assert.equal(LYRIC_CARD_PRESETS.square.width, 1080);
    assert.equal(LYRIC_CARD_PRESETS.square.height, 1080);
    assert.equal(LYRIC_CARD_PRESETS.wide.width, 1200);
    assert.equal(LYRIC_CARD_PRESETS.wide.height, 675);
    assert.ok(Math.abs(lyricCardAspect(LYRIC_CARD_PRESETS.story) - 9 / 16) < 0.001);
    assert.equal(lyricCardAspect(LYRIC_CARD_PRESETS.square), 1);
    assert.ok(Math.abs(lyricCardAspect(LYRIC_CARD_PRESETS.wide) - 16 / 9) < 0.02);
    assert.equal(isLyricCardPresetId("story"), true);
    assert.equal(isLyricCardPresetId("poster"), false);
  });
});

describe("lyricCardLayout", () => {
  it("keeps cover, quote, title and brand inside the frame", () => {
    for (const id of LYRIC_CARD_PRESET_IDS) {
      const layout = lyricCardLayout(id, { hasArtist: true });
      assert.equal(layout.width, LYRIC_CARD_PRESETS[id].width);
      assert.equal(layout.height, LYRIC_CARD_PRESETS[id].height);
      for (const box of [layout.cover, layout.quote, layout.title, layout.artist, layout.brand]) {
        assert.ok(box);
        assert.ok(box.x >= 0, id);
        assert.ok(box.y >= 0, id);
        assert.ok(box.x + box.w <= layout.width + 0.5, `${id} ${box.w}`);
        assert.ok(box.y + box.h <= layout.height + 0.5, id);
      }
      assert.ok(layout.quote.h > 40, id);
      assert.ok(layout.cover.w > 80, id);
    }
  });
});

describe("wrapLyricText / fitLyricQuote", () => {
  it("wraps long lines to the character budget", () => {
    const wrapped = wrapLyricText(
      "Your soul is in the mirror of the way you love and care",
      18,
      4,
    );
    assert.ok(wrapped.length >= 2);
    assert.ok(wrapped.every((line) => line.length <= 18 || line.endsWith("…")));
  });

  it("fits a four-line quote on every preset", () => {
    const lines = [
      "It's how you treat the stranger, how you hold the weak.",
      "It's the kindness in your silence, not the holy words you speak.",
      "Your soul is in the mirror of the way you love and care.",
      "In the end, your character speaks louder than a prayer.",
    ];
    for (const id of LYRIC_CARD_PRESET_IDS) {
      const layout = lyricCardLayout(id);
      const fitted = fitLyricQuote(lines, layout);
      assert.ok(fitted.wrapped.length >= 1, id);
      assert.ok(fitted.fontSize >= 22, id);
      const maxLines = Math.max(1, Math.floor(layout.quote.h / fitted.lineHeight));
      assert.ok(fitted.wrapped.length <= maxLines, id);
    }
  });
});

describe("lyric card share helpers", () => {
  it("names the PNG and brands the share copy", () => {
    assert.equal(
      lyricCardFilename({ title: "Louder Than a Prayer", preset: "square" }),
      "atman-louder-than-a-prayer-square.png",
    );
    const share = lyricCardShareText({
      title: "Night Bus",
      artist: "Nia Vale",
      url: "https://atmanmusic.app/t/night-bus",
    });
    assert.match(share.title, /Night Bus — Nia Vale/);
    assert.match(share.text, /atmanmusic.app/);
    assert.equal(LYRIC_CARD_BRAND, "atmanmusic.app");
  });

  it("uses Web Share files when canShare says so, else download/link", () => {
    const file = { name: "card.png" } as File;
    assert.equal(lyricCardShareMode(undefined, file), "download");
    assert.equal(
      lyricCardShareMode({ share: async () => {}, canShare: () => true }, file),
      "files",
    );
    assert.equal(
      lyricCardShareMode({ share: async () => {}, canShare: () => false }, file),
      "link",
    );
  });
});
