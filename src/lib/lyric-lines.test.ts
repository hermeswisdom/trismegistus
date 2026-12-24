import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_LYRIC_CARD_LINES,
  PLACEHOLDER_MEANING,
  formatLyricQuote,
  guestArtistCredit,
  hasShareableLyrics,
  pickStandoutLines,
  selectLyricLines,
  splitLyricLines,
  toggleLyricLine,
} from "./lyric-lines.ts";

const VERSE = `Hold me Feel me You look so divine
Tease me Please me Turned on by your smile

Drop that dirty
Drop that dirty
Drop it down on me`;

describe("splitLyricLines", () => {
  it("drops blank lines and keeps verse order", () => {
    const lines = splitLyricLines(VERSE);
    assert.equal(lines.length, 5);
    assert.equal(lines[0]?.text, "Hold me Feel me You look so divine");
    assert.equal(lines[2]?.index, 2);
    assert.equal(lines[2]?.text, "Drop that dirty");
  });
});

describe("hasShareableLyrics", () => {
  it("rejects empty and the unspoken placeholder", () => {
    assert.equal(hasShareableLyrics(""), false);
    assert.equal(hasShareableLyrics("   \n  "), false);
    assert.equal(hasShareableLyrics(PLACEHOLDER_MEANING), false);
    assert.equal(hasShareableLyrics(VERSE), true);
  });
});

describe("selectLyricLines / toggleLyricLine", () => {
  it("keeps 1–4 lines in verse order", () => {
    const lines = splitLyricLines(VERSE);
    const picked = selectLyricLines(lines, [3, 0, 3, 9, 1]);
    assert.deepEqual(
      picked.map((line) => line.index),
      [0, 1, 3],
    );
    assert.equal(formatLyricQuote(picked).includes("Hold me"), true);
    let selected = toggleLyricLine([], 0);
    selected = toggleLyricLine(selected, 2);
    selected = toggleLyricLine(selected, 0);
    assert.deepEqual(selected, [2]);
    selected = [0, 1, 2, 3];
    assert.equal(toggleLyricLine(selected, 4).length, MAX_LYRIC_CARD_LINES);
  });
});

describe("pickStandoutLines", () => {
  it("prefers a repeated chorus line", () => {
    const picked = pickStandoutLines(VERSE, 2);
    assert.ok(picked.length >= 1 && picked.length <= 2);
    assert.equal(picked[0]?.text, "Drop that dirty");
  });

  it("falls back to a mid-length line on a verse without repeats", () => {
    const picked = pickStandoutLines(
      "Short.\nYour soul is in the mirror of the way you love and care.\nOk.",
    );
    assert.equal(picked[0]?.text.includes("mirror"), true);
  });
});

describe("guestArtistCredit", () => {
  it("credits a guest and skips Atman's own name", () => {
    assert.equal(guestArtistCredit({ artist: "Nia Vale", guest: true }), "Nia Vale");
    assert.equal(guestArtistCredit({ artist: "Atman Music", guest: true }), undefined);
    assert.equal(guestArtistCredit({ artist: "Atman" }), undefined);
    assert.equal(guestArtistCredit({}), undefined);
  });
});
