import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AUDIO_CONTENT_TYPES,
  COVER_CONTENT_TYPES,
  GUEST_FALLBACK_COVER,
  HONEYPOT_FIELD,
  MAX_AUDIO_BYTES,
  MAX_COVER_BYTES,
  adminSubmissionMediaPath,
  buildApprovedFields,
  buildSubmissionRecord,
  cleanArtistName,
  cleanEmail,
  cleanInviteCode,
  cleanNote,
  cleanTitle,
  evaluateSubmissionRate,
  generateInviteCode,
  guestCoverPath,
  guestStreamPath,
  guestTrackFromRow,
  guestTrackId,
  hashIp,
  honeypotFilled,
  isGuestTrackId,
  isSubmissionBlobPath,
  isSubmissionId,
  publicSubmitAccess,
  submissionBlobPath,
  submissionIdFromGuestTrackId,
  submissionRateFromEvents,
  submitAccessDecision,
  submitClosedCopy,
  validateAudioFile,
  validateCoverFile,
  validateSubmissionBlobPathname,
} from "./submissions.ts";
import { readFileSync } from "node:fs";
import { SOUNDCLOUD_TRACKS } from "./soundcloud-tracks.ts";

const ID = "123e4567-e89b-42d3-a456-426614174000";

function baseInput(over: Record<string, unknown> = {}) {
  return {
    id: ID,
    artistName: "Nia Rivers",
    title: "Night Bus",
    mood: "chill",
    originalFilename: "night-bus.mp3",
    audioPathname: `submissions/${ID}.mp3`,
    audioSizeBytes: 1_200_000,
    audioContentType: "audio/mpeg",
    rightsConfirmed: true,
    ...over,
  };
}

describe("submission access modes", () => {
  it("is open by default and closed/invite are distinct", () => {
    assert.deepEqual(publicSubmitAccess("open"), { kind: "open" });
    assert.deepEqual(publicSubmitAccess("invite"), { kind: "invite", inviteRequired: true });
    assert.deepEqual(publicSubmitAccess("closed"), { kind: "closed" });
  });

  it("open allows anyone; closed refuses; invite requires the code", () => {
    assert.equal(submitAccessDecision("open", "", null).ok, true);
    assert.equal(submitAccessDecision("open", "anything", "secret").ok, true);
    const closed = submitAccessDecision("closed", "secret", "secret");
    assert.equal(closed.ok, false);
    if (!closed.ok) assert.equal(closed.status, 403);
    assert.equal(submitAccessDecision("invite", "secret", "secret").ok, true);
    const bad = submitAccessDecision("invite", "nope", "secret");
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.error, /invite code/);
    const empty = submitAccessDecision("invite", "secret", "");
    assert.equal(empty.ok, false);
  });

  it("invite compare is exact after trimming, not a prefix match", () => {
    assert.equal(submitAccessDecision("invite", "secret", "secret-extra").ok, false);
    assert.equal(submitAccessDecision("invite", " secret ", "secret").ok, true);
  });
});

describe("spam protection", () => {
  it("treats a filled honeypot as filled and an empty one as clean", () => {
    assert.equal(honeypotFilled("http://spam.test"), true);
    assert.equal(honeypotFilled("  "), false);
    assert.equal(honeypotFilled(""), false);
    assert.equal(honeypotFilled(undefined), false);
    assert.equal(HONEYPOT_FIELD, "company");
  });

  it("buildSubmissionRecord throws HONEYPOT without storing shape", () => {
    assert.throws(() => buildSubmissionRecord(baseInput({ honeypot: "bot" })), /HONEYPOT/);
  });

  it("rate-limits per window and min gap", () => {
    const now = 1_000_000;
    const first = evaluateSubmissionRate(null, now);
    assert.equal(first.allowed, true);
    const gap = evaluateSubmissionRate(first.next, now + 1000);
    assert.equal(gap.allowed, false);
    assert.equal(gap.reason, "gap");
    let window = first.next;
    let t = now;
    for (let i = 1; i < 3; i++) {
      t += 20_000;
      const next = evaluateSubmissionRate(window, t);
      assert.equal(next.allowed, true);
      window = next.next;
    }
    const blocked = evaluateSubmissionRate(window, t + 20_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, "window");
  });

  it("counts recent timestamps the same way the SQL window will", () => {
    const now = 50_000;
    assert.equal(submissionRateFromEvents([], now).allowed, true);
    assert.equal(submissionRateFromEvents([now - 1000], now).allowed, false);
    assert.equal(submissionRateFromEvents([now - 20_000], now).allowed, true);
    assert.equal(
      submissionRateFromEvents([now - 50_000, now - 40_000, now - 30_000], now).allowed,
      false,
    );
  });
});

describe("input sanitization", () => {
  it("trims, collapses whitespace and caps length", () => {
    assert.equal(cleanArtistName("  Nia   Rivers\u0007 "), "Nia Rivers");
    assert.equal(cleanTitle(" Night  Bus "), "Night Bus");
    assert.equal(cleanNote(" line one  \n  line two "), "line one\n  line two");
    assert.equal(cleanEmail(" Atman@Hall.net "), "atman@hall.net");
    assert.equal(cleanEmail("not-mail"), null);
    assert.equal(cleanEmail(""), null);
    assert.equal(cleanInviteCode(" ab cd "), "abcd");
  });

  it("rejects missing rights, mood, artist, title, and bad email", () => {
    assert.throws(() => buildSubmissionRecord(baseInput({ rightsConfirmed: false })), /rights/);
    assert.throws(() => buildSubmissionRecord(baseInput({ mood: "jazz" })), /mood/);
    assert.throws(() => buildSubmissionRecord(baseInput({ artistName: "A" })), /Artist/);
    assert.throws(() => buildSubmissionRecord(baseInput({ title: "  " })), /title/);
    assert.throws(() => buildSubmissionRecord(baseInput({ contactEmail: "nope" })), /email/);
  });
});

describe("file validation", () => {
  it("accepts MP3 and WAV under the cap, rejects other types and oversize", () => {
    assert.equal(
      validateAudioFile({ filename: "Song.MP3", contentType: "audio/mpeg", sizeBytes: 5_000_000 }).ok,
      true,
    );
    assert.equal(
      validateAudioFile({ filename: "Song.wav", contentType: "audio/wav", sizeBytes: 20_000_000 }).ok,
      true,
    );
    assert.equal(
      validateAudioFile({ filename: "song.flac", contentType: "audio/flac", sizeBytes: 10 }).ok,
      false,
    );
    assert.equal(
      validateAudioFile({ filename: "song.mp3", contentType: "image/png", sizeBytes: 10 }).ok,
      false,
    );
    assert.equal(
      validateAudioFile({
        filename: "song.mp3",
        contentType: "audio/mpeg",
        sizeBytes: MAX_AUDIO_BYTES + 1,
      }).ok,
      false,
    );
    assert.ok(AUDIO_CONTENT_TYPES.includes("audio/mpeg"));
    assert.ok(AUDIO_CONTENT_TYPES.includes("audio/wav"));
  });

  it("accepts jpg/png/webp covers only, capped", () => {
    assert.equal(
      validateCoverFile({ filename: "c.PNG", contentType: "image/png", sizeBytes: 10 }).ok,
      true,
    );
    assert.equal(
      validateCoverFile({ filename: "c.gif", contentType: "image/gif", sizeBytes: 10 }).ok,
      false,
    );
    assert.equal(
      validateCoverFile({
        filename: "c.jpg",
        contentType: "image/jpeg",
        sizeBytes: MAX_COVER_BYTES + 1,
      }).ok,
      false,
    );
    assert.ok(COVER_CONTENT_TYPES.includes("image/webp"));
  });
});

describe("blob pathnames stay private and unguessable", () => {
  it("are submissions/<uuid> and never carry the original filename", () => {
    assert.equal(submissionBlobPath("audio", ID, "My Secret Song.mp3"), `submissions/${ID}.mp3`);
    assert.equal(submissionBlobPath("audio", ID, "take.wav"), `submissions/${ID}.wav`);
    assert.equal(submissionBlobPath("cover", ID, "image/png"), `submissions/${ID}-cover.png`);
    assert.equal(submissionBlobPath("audio", "not-a-uuid", "x.mp3"), null);
    assert.equal(isSubmissionBlobPath(`submissions/${ID}.mp3`, "audio", ID), true);
  });

  it("token gate rejects masters/, streams/, queue/ and traversal paths", () => {
    assert.deepEqual(validateSubmissionBlobPathname(`submissions/${ID}.wav`), {
      ok: true,
      kind: "audio",
    });
    assert.deepEqual(validateSubmissionBlobPathname(`submissions/${ID}-cover.webp`), {
      ok: true,
      kind: "cover",
    });
    assert.equal(validateSubmissionBlobPathname("masters/the-sleepers-waking.mp3").ok, false);
    assert.equal(validateSubmissionBlobPathname("streams/x.mp3").ok, false);
    assert.equal(validateSubmissionBlobPathname("queue/x.mp3").ok, false);
    assert.equal(validateSubmissionBlobPathname(`submissions/../masters/x.mp3`).ok, false);
    assert.equal(validateSubmissionBlobPathname(`submissions/${ID}.exe`).ok, false);
  });

  it("buildSubmissionRecord refuses paths outside submissions/<id>", () => {
    assert.throws(
      () => buildSubmissionRecord(baseInput({ audioPathname: "masters/x.mp3" })),
      /Invalid audio/,
    );
    assert.throws(
      () => buildSubmissionRecord(baseInput({ audioPathname: "streams/x.mp3" })),
      /Invalid audio/,
    );
    assert.throws(
      () =>
        buildSubmissionRecord(
          baseInput({
            id: "123e4567-e89b-42d3-a456-426614174001",
            audioPathname: `submissions/${ID}.mp3`,
          }),
        ),
      /Invalid audio/,
    );
  });
});

describe("pending records never become catalogue tracks", () => {
  it("starts pending with the submitter's artist credit", () => {
    const rec = buildSubmissionRecord(baseInput());
    assert.equal(rec.status, "pending");
    assert.equal(rec.artistName, "Nia Rivers");
    assert.equal(rec.title, "Night Bus");
    assert.equal(rec.mood, "chill");
    assert.equal(rec.rightsConfirmed, true);
    assert.equal(
      SOUNDCLOUD_TRACKS.some((t) => t.id === rec.id || t.slug === rec.id),
      false,
    );
  });

  it("does not collide with the 130-track catalogue when approved", () => {
    const rec = buildSubmissionRecord(baseInput());
    const approved = buildApprovedFields(
      { id: rec.id, title: rec.title, artistName: rec.artistName, mood: rec.mood, note: rec.note },
      { title: "Night Bus (edit)", artistName: "Nia Rivers", mood: "dreamy" },
    );
    assert.equal(approved.slug, guestTrackId(ID));
    assert.equal(isGuestTrackId(approved.slug), true);
    assert.equal(SOUNDCLOUD_TRACKS.some((t) => t.id === approved.slug || t.slug === approved.slug), false);
    assert.equal(SOUNDCLOUD_TRACKS.length >= 130, true);
  });
});

describe("guest track mapping", () => {
  it("credits the artist, tags guest, and uses private-until-approved media paths", () => {
    const track = guestTrackFromRow({
      id: ID,
      title: "Night Bus",
      artistName: "Nia Rivers",
      mood: "chill",
      note: "Written on the top deck.",
      slug: guestTrackId(ID),
      coverPathname: `submissions/${ID}-cover.jpg`,
      createdAt: "2026-12-24T12:00:00.000Z",
    });
    assert.equal(track.guest, true);
    assert.equal(track.artist, "Nia Rivers");
    assert.equal(track.soundId, "");
    assert.equal(track.streamSrc, guestStreamPath(ID));
    assert.equal(track.image, guestCoverPath(ID));
    assert.match(track.permalink, /tablet=guest-/);
    assert.equal(track.note, "Written on the top deck.");
    assert.equal(adminSubmissionMediaPath(ID, "audio").startsWith("/api/admin/"), true);
  });

  it("uses the fallback cover when none was uploaded", () => {
    const track = guestTrackFromRow({
      id: ID,
      title: "Night Bus",
      artistName: "Nia Rivers",
      mood: "chill",
      note: null,
      slug: null,
      coverPathname: null,
    });
    assert.equal(track.image, GUEST_FALLBACK_COVER);
    assert.match(track.note, /Nia Rivers/);
  });

  it("round-trips guest id to the submission uuid", () => {
    assert.equal(isSubmissionId(ID), true);
    assert.equal(submissionIdFromGuestTrackId(guestTrackId(ID)), ID);
    assert.equal(submissionIdFromGuestTrackId("warehouse-drive"), null);
  });

  it("overlays on the wall without mutating TRACKS or the song wheel", () => {
    const rooms = readFileSync(new URL("./rooms.ts", import.meta.url), "utf8");
    assert.match(rooms, /export const TRACKS: Track\[] = SOUNDCLOUD_TRACKS/);
    assert.match(rooms, /Never mutates TRACKS/);
    assert.match(rooms, /Wheel still uses TRACKS/);
    assert.match(rooms, /export function wallTracks\(\): Track\[]/);
    assert.match(rooms, /export function registerExtraTracks/);
    assert.match(rooms, /extraTracks = tracks\.filter\(\(t\) => t\.guest\)/);
    assert.match(rooms, /return extraTracks\.length > 0 \? \[\.\.\.extraTracks, \.\.\.TRACKS] : TRACKS/);
    assert.match(rooms, /const i = TRACKS\.findIndex/);
    assert.equal(SOUNDCLOUD_TRACKS.length >= 130, true);
  });

  it("player keeps guest tablets on the native guest stream, never SoundCloud", () => {
    const src = readFileSync(new URL("./player-store.ts", import.meta.url), "utf8");
    assert.match(src, /if \(track\.guest\) return "native"/);
    assert.doesNotMatch(src, /if \(track\.guest\)[\s\S]{0,180}return "sc"/);
  });
});

describe("helpers", () => {
  it("generates an invite code and hashes ips without storing the raw address", () => {
    const code = generateInviteCode(() => new Uint8Array([1, 2, 3, 4, 5]));
    assert.equal(code.length, 10);
    const hashed = hashIp("203.0.113.9");
    assert.equal(hashed.includes("203.0.113.9"), false);
    assert.equal(hashed.length, 32);
    assert.equal(hashIp("203.0.113.9"), hashed);
  });

  it("closed copy is friendly", () => {
    assert.match(submitClosedCopy("closed").body, /paused/);
    assert.match(submitClosedCopy("invite").title, /Invite/i);
  });
});
