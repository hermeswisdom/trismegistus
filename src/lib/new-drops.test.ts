import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectNewDrops,
  markDropsSeen,
  newDropsFeed,
  parseAlertsPrefs,
  parseDropVisit,
  resendConfigured,
} from "./new-drops.ts";

const CATALOG = ["warehouse-drive", "europes-story", "drop-that-dirty"];

describe("detectNewDrops", () => {
  it("shows nothing on a first visit, then highlights later catalogue additions", () => {
    const first = detectNewDrops(CATALOG, null, new Date("2026-12-01T00:00:00Z"));
    assert.deepEqual(first.newIds, []);
    assert.deepEqual(first.next.seenIds, CATALOG);
    const later = detectNewDrops(
      ["brand-new", ...CATALOG],
      first.next,
      new Date("2026-12-24T00:00:00Z"),
    );
    assert.deepEqual(later.newIds, ["brand-new"]);
    const seen = markDropsSeen(later.next, later.next.seenIds, new Date("2026-12-24T01:00:00Z"));
    const quiet = detectNewDrops(["brand-new", ...CATALOG], seen, new Date("2026-12-25T00:00:00Z"));
    assert.deepEqual(quiet.newIds, []);
  });
});

describe("newDropsFeed", () => {
  it("returns tracks in wall order", () => {
    const tracks = CATALOG.map((id) => ({ id, title: id }));
    assert.deepEqual(
      newDropsFeed(tracks, ["drop-that-dirty", "missing", "warehouse-drive"]).map((t) => t.id),
      ["warehouse-drive", "drop-that-dirty"],
    );
  });
});

describe("alerts prefs", () => {
  it("stores opt-in + email and does not require Resend", () => {
    assert.deepEqual(parseAlertsPrefs({ optedIn: true, email: " Listener@Hall.net " }), {
      optedIn: true,
      email: "listener@hall.net",
    });
    assert.equal(parseAlertsPrefs({ optedIn: true, email: "nope" }).email, "");
    assert.equal(resendConfigured({}), false);
    assert.equal(resendConfigured({ RESEND_API_KEY: "re_test" }), true);
    assert.equal(parseDropVisit({ at: "2026-12-24T00:00:00Z", seenIds: ["a"] })?.at, "2026-12-24T00:00:00Z");
  });
});
