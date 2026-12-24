import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createPlaylist } from "./playlists.ts";
import {
  emptyListenerBundle,
  mergeListenerBundle,
  mergeStreakDays,
  parseDayList,
  parseIdList,
} from "./listener-sync.ts";

const KNOWN = new Set(["fragile-god", "djinn", "awake"]);

describe("mergeStreakDays", () => {
  it("unions local and remote days without dropping a streak", () => {
    const merged = mergeStreakDays(
      ["2026-12-22", "2026-12-24"],
      ["2026-12-23", "2026-12-22"],
      "2026-12-24",
    );
    assert.deepEqual(merged.days, ["2026-12-22", "2026-12-23", "2026-12-24"]);
    assert.equal(merged.count, 3);
  });
});

describe("mergeListenerBundle", () => {
  it("merges hearts, playlists and streak so nothing is lost on sign-in", () => {
    const local = emptyListenerBundle();
    local.hearts = ["fragile-god"];
    local.playlists = [createPlaylist("Local", ["djinn"], KNOWN, 1)];
    local.streakDays = ["2026-12-23"];
    local.alertsOptedIn = true;
    local.alertsEmail = "listener@example.com";
    local.seenTrackIds = ["fragile-god"];
    const remote = emptyListenerBundle();
    remote.hearts = ["awake"];
    remote.playlists = [createPlaylist("Remote", ["fragile-god"], KNOWN, 2)];
    remote.streakDays = ["2026-12-24"];
    remote.lastVisitAt = "2026-12-20T00:00:00.000Z";
    remote.seenTrackIds = ["djinn"];
    const merged = mergeListenerBundle(local, remote, {
      today: "2026-12-24",
      known: KNOWN,
    });
    assert.ok(merged.hearts.includes("fragile-god"));
    assert.ok(merged.hearts.includes("awake"));
    assert.equal(merged.playlists.length, 2);
    assert.deepEqual(merged.streakDays, ["2026-12-23", "2026-12-24"]);
    assert.equal(merged.alertsOptedIn, true);
    assert.equal(merged.alertsEmail, "listener@example.com");
    assert.ok(merged.seenTrackIds.includes("fragile-god"));
    assert.ok(merged.seenTrackIds.includes("djinn"));
  });
});

describe("parse helpers", () => {
  it("reads JSON day/id lists", () => {
    assert.deepEqual(parseDayList('["2026-12-24","nope"]'), ["2026-12-24"]);
    assert.deepEqual(parseIdList('["fragile-god"]'), ["fragile-god"]);
    assert.deepEqual(parseDayList(null), []);
  });
});
