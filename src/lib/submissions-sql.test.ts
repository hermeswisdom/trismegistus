import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  APPROVE_SUBMISSION_SQL,
  GET_SETTINGS_SQL,
  GET_SUBMISSION_SQL,
  INSERT_RATE_EVENT_SQL,
  INSERT_SUBMISSION_SQL,
  LIST_APPROVED_GUESTS_SQL,
  LIST_RATE_EVENTS_SQL,
  LIST_SUBMISSIONS_SQL,
  REJECT_SUBMISSION_SQL,
  UPSERT_SETTINGS_SQL,
} from "./submissions-sql.ts";
import {
  buildApprovedFields,
  buildSubmissionRecord,
  guestTrackFromRow,
  guestTrackId,
  hashIp,
  submissionRateFromEvents,
} from "./submissions.ts";
import { SOUNDCLOUD_TRACKS } from "./soundcloud-tracks.ts";

const MIGRATION = readFileSync(
  new URL("../../migrations/0012_track_submissions.sql", import.meta.url),
  "utf8",
);
const ID = "123e4567-e89b-42d3-a456-426614174000";
const ID2 = "123e4567-e89b-42d3-a456-426614174001";
let db: PGlite;

async function insertPending(id = ID, title = "Night Bus") {
  const rec = buildSubmissionRecord({
    id,
    artistName: "Nia Rivers",
    title,
    mood: "chill",
    note: "Top deck.",
    originalFilename: "night-bus.mp3",
    audioPathname: `submissions/${id}.mp3`,
    audioSizeBytes: 42,
    audioContentType: "audio/mpeg",
    rightsConfirmed: true,
  });
  const res = await db.query(INSERT_SUBMISSION_SQL, [
    rec.id,
    rec.artistName,
    rec.title,
    rec.mood,
    rec.note,
    rec.contactEmail,
    rec.originalFilename,
    rec.audioPathname,
    rec.audioUrl,
    rec.audioSizeBytes,
    rec.audioContentType,
    rec.coverPathname,
    rec.coverUrl,
    rec.coverSizeBytes,
    rec.durationSeconds,
    rec.rightsConfirmed,
    rec.status,
    hashIp("203.0.113.9"),
  ]);
  return res.rows[0] as { status: string; title: string; artistName: string };
}

describe("track submissions SQL (PGLite)", () => {
  before(async () => {
    db = new PGlite();
    await db.waitReady;
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
  });
  after(async () => {
    await db.close();
  });

  it("defaults to open submissions and upserts mode + invite code", async () => {
    const start = await db.query<{ mode: string; inviteCode: string | null }>(GET_SETTINGS_SQL);
    assert.equal(start.rows[0]?.mode, "open");
    assert.equal(start.rows[0]?.inviteCode, null);
    const invite = await db.query(UPSERT_SETTINGS_SQL, ["invite", "secret-code"]);
    assert.equal((invite.rows[0] as { mode: string }).mode, "invite");
    assert.equal((invite.rows[0] as { inviteCode: string }).inviteCode, "secret-code");
    const closed = await db.query(UPSERT_SETTINGS_SQL, ["closed", "secret-code"]);
    assert.equal((closed.rows[0] as { mode: string }).mode, "closed");
  });

  it("creates a pending record and lists it newest first", async () => {
    const row = await insertPending();
    assert.equal(row.status, "pending");
    assert.equal(row.title, "Night Bus");
    assert.equal(row.artistName, "Nia Rivers");
    const list = await db.query(LIST_SUBMISSIONS_SQL, ["pending"]);
    assert.equal(list.rows.length, 1);
    const approved = await db.query(LIST_APPROVED_GUESTS_SQL);
    assert.equal(approved.rows.length, 0);
  });

  it("rejects an invalid status or mode in SQL", async () => {
    await assert.rejects(() =>
      db.query("update track_submissions set status = 'live' where id = $1", [ID]),
    );
    await assert.rejects(() =>
      db.query("update submission_settings set mode = 'hidden' where id = 1"),
    );
  });

  it("approve publishes editable fields and a guest slug that is not in the catalogue", async () => {
    const current = (await db.query(GET_SUBMISSION_SQL, [ID])).rows[0] as {
      id: string;
      title: string;
      artistName: string;
      mood: string;
      note: string | null;
    };
    const fields = buildApprovedFields(current, {
      title: "Night Bus (edit)",
      artistName: "Nia Rivers",
      mood: "dreamy",
      note: "Top deck, last night.",
    });
    const updated = await db.query(APPROVE_SUBMISSION_SQL, [
      ID,
      fields.title,
      fields.artistName,
      fields.mood,
      fields.note,
      fields.slug,
      "smlc@me.com",
    ]);
    assert.equal(updated.rows.length, 1);
    const row = updated.rows[0] as {
      status: string;
      title: string;
      slug: string;
      publishedArtist: string;
      mood: string;
    };
    assert.equal(row.status, "approved");
    assert.equal(row.title, "Night Bus (edit)");
    assert.equal(row.slug, guestTrackId(ID));
    assert.equal(row.publishedArtist, "Nia Rivers");
    assert.equal(row.mood, "dreamy");
    assert.equal(
      SOUNDCLOUD_TRACKS.some((t) => t.id === row.slug || t.slug === row.slug),
      false,
    );
    const guests = await db.query(LIST_APPROVED_GUESTS_SQL);
    assert.equal(guests.rows.length, 1);
    const track = guestTrackFromRow(guests.rows[0] as never);
    assert.equal(track.guest, true);
    assert.equal(track.artist, "Nia Rivers");
    const replay = await db.query(APPROVE_SUBMISSION_SQL, [
      ID,
      fields.title,
      fields.artistName,
      fields.mood,
      fields.note,
      fields.slug,
      "smlc@me.com",
    ]);
    assert.equal(replay.rows.length, 0, "already-approved rows stay approved, not double-published");
  });

  it("reject deletes pending rows and returns blob paths for storage cleanup", async () => {
    await insertPending(ID2, "Second Take");
    const removed = await db.query<{ audioPathname: string; coverPathname: string | null }>(
      REJECT_SUBMISSION_SQL,
      [ID2],
    );
    assert.equal(removed.rows.length, 1);
    assert.equal(removed.rows[0]?.audioPathname, `submissions/${ID2}.mp3`);
    const gone = await db.query(GET_SUBMISSION_SQL, [ID2]);
    assert.equal(gone.rows.length, 0);
    const approvedBlocked = await db.query(REJECT_SUBMISSION_SQL, [ID]);
    assert.equal(approvedBlocked.rows.length, 0, "approved rows are not deleted by reject");
  });

  it("stores hashed ips for the rate window, never the raw address", async () => {
    const hashed = hashIp("198.51.100.10");
    await db.query(INSERT_RATE_EVENT_SQL, [hashed]);
    await db.query(INSERT_RATE_EVENT_SQL, [hashed]);
    const rows = await db.query<{ createdAt: string }>(LIST_RATE_EVENTS_SQL, [hashed]);
    assert.ok(rows.rows.length >= 2);
    const dump = JSON.stringify(rows.rows);
    assert.equal(dump.includes("198.51.100.10"), false);
    const times = rows.rows.map((r) => new Date(r.createdAt).getTime());
    assert.equal(typeof submissionRateFromEvents(times, Date.now()).allowed, "boolean");
  });
});
