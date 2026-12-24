import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addTrackToPlaylist,
  createPlaylist,
  decodePortablePlaylist,
  encodePortablePlaylist,
  isPortablePlaylistKey,
  isSavedPlaylistKey,
  mergePlaylists,
  movePlaylistTrack,
  parsePlaylistList,
  playlistSharePath,
  playlistSlug,
  removeTrackFromPlaylist,
  renamePlaylist,
  reorderPlaylistTracks,
  resolvePlaylistShareKey,
  sanitizeTrackIds,
} from "./playlists.ts";

const KNOWN = new Set(["fragile-god", "the-sleepers-waking", "djinn", "awake"]);

describe("playlist CRUD", () => {
  it("creates, renames, adds, removes and reorders tracks", () => {
    let list = createPlaylist("Late Night Drive", ["fragile-god"], KNOWN, 1);
    assert.equal(list.title, "Late Night Drive");
    assert.deepEqual(list.trackIds, ["fragile-god"]);
    assert.match(list.slug ?? "", /^late-night-drive-/);
    list = addTrackToPlaylist(list, "djinn", KNOWN, 2);
    list = addTrackToPlaylist(list, "nope", KNOWN, 3);
    assert.deepEqual(list.trackIds, ["fragile-god", "djinn"]);
    list = movePlaylistTrack(list, "djinn", "up", 4);
    assert.deepEqual(list.trackIds, ["djinn", "fragile-god"]);
    list = reorderPlaylistTracks(list, 0, 1, 5);
    assert.deepEqual(list.trackIds, ["fragile-god", "djinn"]);
    list = removeTrackFromPlaylist(list, "djinn", 6);
    assert.deepEqual(list.trackIds, ["fragile-god"]);
    list = renamePlaylist(list, "  Dawn run  ", 7);
    assert.equal(list.title, "Dawn run");
    assert.match(list.slug ?? "", /^dawn-run-/);
  });

  it("drops unknown ids and caps the title", () => {
    assert.deepEqual(sanitizeTrackIds(["fragile-god", "x", "fragile-god"], KNOWN), [
      "fragile-god",
    ]);
    const list = createPlaylist("x".repeat(200), [], KNOWN);
    assert.equal(list.title.length, 60);
  });
});

describe("portable share links", () => {
  it("round-trips title + ids and rejects junk", () => {
    const token = encodePortablePlaylist(
      { title: "Late Night Drive", trackIds: ["fragile-god", "djinn", "nope"] },
      KNOWN,
    );
    assert.equal(isPortablePlaylistKey(token), true);
    assert.equal(isSavedPlaylistKey(token), false);
    const decoded = decodePortablePlaylist(token, KNOWN);
    assert.deepEqual(decoded, {
      title: "Late Night Drive",
      ids: ["fragile-god", "djinn"],
    });
    assert.equal(decodePortablePlaylist("v1.%%%", KNOWN), null);
    assert.equal(decodePortablePlaylist("late-night-drive", KNOWN), null);
    const saved = resolvePlaylistShareKey("late-night-drive-ab12cd", KNOWN);
    assert.deepEqual(saved, { kind: "saved", key: "late-night-drive-ab12cd" });
    const portable = resolvePlaylistShareKey(token, KNOWN);
    assert.equal(portable?.kind, "portable");
    if (portable?.kind === "portable") {
      assert.equal(portable.playlist.title, "Late Night Drive");
    }
  });

  it("builds a /playlist path for slug or portable token", () => {
    const listed = createPlaylist("Hall", ["awake"], KNOWN, 1);
    assert.equal(playlistSharePath(listed), `/playlist/${listed.slug}`);
    const unsaved = { ...listed, slug: undefined };
    const path = playlistSharePath(unsaved);
    assert.match(path, /^\/playlist\/v1\./);
    assert.equal(isPortablePlaylistKey(decodeURIComponent(path.slice("/playlist/".length))), true);
  });
});

describe("mergePlaylists", () => {
  it("unions tracks per id and keeps both local-only and remote-only lists", () => {
    const local = [
      createPlaylist("Local", ["fragile-god"], KNOWN, 10),
      { ...createPlaylist("Dawn", ["djinn"], KNOWN, 5), id: "shared" },
    ];
    const remote = [
      { ...createPlaylist("Dawn run", ["awake"], KNOWN, 9), id: "shared", slug: "dawn-run-shared" },
      createPlaylist("Remote", ["the-sleepers-waking"], KNOWN, 2),
    ];
    const merged = mergePlaylists(local, remote, KNOWN);
    const shared = merged.find((list) => list.id === "shared");
    assert.ok(shared);
    assert.equal(shared.title, "Dawn run");
    assert.ok(shared.trackIds.includes("awake"));
    assert.ok(shared.trackIds.includes("djinn"));
    assert.equal(merged.length, 3);
  });
});

describe("parsePlaylistList", () => {
  it("ignores junk rows", () => {
    assert.deepEqual(parsePlaylistList("nope"), []);
    const parsed = parsePlaylistList(
      [{ id: "a", title: "Hall", trackIds: ["fragile-god"], updatedAt: 1 }, { title: "x" }],
      KNOWN,
    );
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]?.title, "Hall");
  });
});

describe("playlistSlug", () => {
  it("is url-safe", () => {
    assert.equal(playlistSlug("Late Night Drive!", "abc-def"), "late-night-drive-abcdef");
  });
});

describe("migration 0013", () => {
  it("is idempotent for Neon and PGLite", () => {
    const sql = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../migrations/0013_listener_library.sql"),
      "utf8",
    );
    assert.match(sql, /create table if not exists listener_playlists/);
    assert.match(sql, /slug text not null unique/);
    assert.match(sql, /add column if not exists streak_days/);
    assert.match(sql, /add column if not exists alerts_opted_in/);
    assert.match(sql, /add column if not exists seen_track_ids/);
  });
});
