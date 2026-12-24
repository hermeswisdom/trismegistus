/**
 * Pure logic for public track submissions + the admin review queue.
 * No server/client imports, so `node --test` can load this directly
 * (same split as upload-queue.ts).
 *
 * Pending/rejected files live under submissions/<uuid> and are never wall
 * catalogue tracks. Approved rows become guest/featured tablets via
 * guestTrackFromRow — SOUNDCLOUD_TRACKS is not mutated.
 */

import { MOODS, isMood, type Mood } from "./automix/types.ts";
import { SOUNDCLOUD_TRACKS } from "./soundcloud-tracks.ts";
import { evaluateMarkRate, type RateWindow } from "./mark-rate-limit.ts";

export const SUBMISSION_MODES = ["open", "invite", "closed"] as const;
export type SubmissionMode = (typeof SUBMISSION_MODES)[number];

export const SUBMISSION_STATUSES = ["pending", "approved", "rejected"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_MOODS = MOODS;
export type SubmissionMood = Mood;

export const MAX_AUDIO_BYTES = 40 * 1024 * 1024;
export const MAX_COVER_BYTES = 8 * 1024 * 1024;
export const MAX_ARTIST_LENGTH = 80;
export const MAX_TITLE_LENGTH = 120;
export const MAX_NOTE_LENGTH = 2000;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_FILENAME_LENGTH = 255;
export const MAX_INVITE_CODE_LENGTH = 64;
export const MIN_ARTIST_LENGTH = 2;
export const MIN_TITLE_LENGTH = 1;

export const SUBMISSION_WINDOW_MS = 60 * 60 * 1000;
export const SUBMISSION_WINDOW_MAX = 3;
export const SUBMISSION_MIN_GAP_MS = 15_000;

export const HONEYPOT_FIELD = "company";

export const GUEST_FALLBACK_COVER = "/images/guest-fallback.svg";
export const GUEST_BADGE_LABEL = "Guest";
export const GUEST_FEATURED_LABEL = "Featured";

export const AUDIO_CONTENT_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/x-mp3",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/vnd.wave",
] as const;

export const COVER_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const COVER_EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const COVER_EXTS = new Set(["jpg", "jpeg", "png", "webp"]);
const AUDIO_EXTS = new Set(["mp3", "wav"]);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isSubmissionId(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

export function isSubmissionMode(v: unknown): v is SubmissionMode {
  return typeof v === "string" && (SUBMISSION_MODES as readonly string[]).includes(v);
}

export function isSubmissionStatus(v: unknown): v is SubmissionStatus {
  return typeof v === "string" && (SUBMISSION_STATUSES as readonly string[]).includes(v);
}

export function isSubmissionMood(v: unknown): v is SubmissionMood {
  return typeof v === "string" && isMood(v);
}

export function extensionOf(filename: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(filename.trim());
  return m ? m[1].toLowerCase() : "";
}

export function guestTrackId(submissionId: string): string {
  return `guest-${submissionId.replace(/-/g, "").toLowerCase()}`;
}

export function isGuestTrackId(id: string | null | undefined): boolean {
  return typeof id === "string" && /^guest-[0-9a-f]{32}$/.test(id);
}

export function submissionIdFromGuestTrackId(id: string): string | null {
  const m = /^guest-([0-9a-f]{32})$/.exec(id.trim().toLowerCase());
  if (!m) return null;
  const hex = m[1]!;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Unguessable Blob pathname: submissions/<uuid>.<ext> — never the original name. */
export function submissionBlobPath(
  kind: "audio" | "cover",
  id: string,
  filenameOrType: string,
): string | null {
  if (!isSubmissionId(id)) return null;
  if (kind === "audio") {
    const ext = extensionOf(filenameOrType) || (filenameOrType.includes("wav") ? "wav" : "mp3");
    if (!AUDIO_EXTS.has(ext)) return null;
    return `submissions/${id}.${ext}`;
  }
  const ext =
    COVER_EXT_BY_TYPE[filenameOrType] ?? extensionOf(filenameOrType).replace("jpeg", "jpg");
  if (!COVER_EXTS.has(ext)) return null;
  return `submissions/${id}-cover.${ext === "jpeg" ? "jpg" : ext}`;
}

export function isSubmissionBlobPath(
  pathname: unknown,
  kind: "audio" | "cover",
  id: string,
): boolean {
  if (typeof pathname !== "string" || !isSubmissionId(id)) return false;
  if (kind === "audio") return new RegExp(`^submissions/${id}\\.(mp3|wav)$`).test(pathname);
  return new RegExp(`^submissions/${id}-cover\\.(jpg|png|webp)$`).test(pathname);
}

export function validateSubmissionBlobPathname(
  pathname: string,
): { ok: true; kind: "audio" | "cover" } | { ok: false; error: string } {
  const m = /^submissions\/([0-9a-f-]{36})(-cover)?\.(mp3|wav|jpg|png|webp)$/i.exec(pathname);
  if (!m || !isSubmissionId(m[1])) return { ok: false, error: "Invalid submission pathname." };
  const isCover = Boolean(m[2]);
  const ext = m[3]!.toLowerCase();
  if (!isCover && ext !== "mp3" && ext !== "wav") return { ok: false, error: "Invalid submission pathname." };
  if (isCover && (ext === "mp3" || ext === "wav")) return { ok: false, error: "Invalid submission pathname." };
  return { ok: true, kind: isCover ? "cover" : "audio" };
}

export type FileMeta = { filename: string; contentType?: string | null; sizeBytes: number };
export type Validation = { ok: true } | { ok: false; error: string };

export function validateAudioFile(meta: FileMeta): Validation {
  const ext = extensionOf(meta.filename);
  if (!AUDIO_EXTS.has(ext)) return { ok: false, error: "Choose an MP3 or WAV file." };
  const type = (meta.contentType ?? "").toLowerCase();
  if (type && !(AUDIO_CONTENT_TYPES as readonly string[]).includes(type) && !type.startsWith("audio/"))
    return { ok: false, error: "That file is not an audio file." };
  if (ext === "mp3" && type && type.startsWith("audio/") && type.includes("wav"))
    return { ok: false, error: "That file is not an audio file." };
  if (ext === "wav" && type && (type.includes("mpeg") || type.includes("mp3")))
    return { ok: false, error: "That file is not an audio file." };
  if (!Number.isFinite(meta.sizeBytes) || meta.sizeBytes <= 0)
    return { ok: false, error: "That audio file looks empty." };
  if (meta.sizeBytes > MAX_AUDIO_BYTES)
    return { ok: false, error: `Audio is over the ${Math.round(MAX_AUDIO_BYTES / 1024 / 1024)} MB limit.` };
  return { ok: true };
}

export function validateCoverFile(meta: FileMeta): Validation {
  const ext = extensionOf(meta.filename);
  const type = (meta.contentType ?? "").toLowerCase();
  const typeOk = (COVER_CONTENT_TYPES as readonly string[]).includes(type);
  if (!typeOk && !COVER_EXTS.has(ext))
    return { ok: false, error: "Cover must be a JPG, PNG or WebP image." };
  if (type && type.startsWith("image/") && !typeOk)
    return { ok: false, error: "Cover must be a JPG, PNG or WebP image." };
  if (!Number.isFinite(meta.sizeBytes) || meta.sizeBytes <= 0)
    return { ok: false, error: "That cover image looks empty." };
  if (meta.sizeBytes > MAX_COVER_BYTES)
    return { ok: false, error: `Cover is over the ${Math.round(MAX_COVER_BYTES / 1024 / 1024)} MB limit.` };
  return { ok: true };
}

function stripControls(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return stripControls(v).replace(/\s+/g, " ").trim().slice(0, max);
}

export function cleanMultiline(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return stripControls(v).replace(/[ \t]+\n/g, "\n").trim().slice(0, max);
}

export function cleanArtistName(v: unknown): string {
  return cleanText(v, MAX_ARTIST_LENGTH);
}

export function cleanTitle(v: unknown): string {
  return cleanText(v, MAX_TITLE_LENGTH);
}

export function cleanNote(v: unknown): string {
  return cleanMultiline(v, MAX_NOTE_LENGTH);
}

export function cleanEmail(v: unknown): string | null {
  if (v == null || v === "") return null;
  const email = cleanText(v, MAX_EMAIL_LENGTH).toLowerCase();
  if (!email) return null;
  if (!EMAIL_RE.test(email)) return null;
  return email;
}

export function cleanInviteCode(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/\s+/g, "").trim().slice(0, MAX_INVITE_CODE_LENGTH);
}

export function honeypotFilled(v: unknown): boolean {
  return typeof v === "string" && v.trim().length > 0;
}

export type SubmitAccess =
  | { kind: "open" }
  | { kind: "invite"; inviteRequired: true }
  | { kind: "closed" };

export function publicSubmitAccess(mode: SubmissionMode): SubmitAccess {
  if (mode === "closed") return { kind: "closed" };
  if (mode === "invite") return { kind: "invite", inviteRequired: true };
  return { kind: "open" };
}

export function submitAccessDecision(
  mode: SubmissionMode,
  providedInvite: string,
  expectedInvite: string | null | undefined,
): { ok: true } | { ok: false; error: string; status: 403 | 409 } {
  if (mode === "closed") {
    return { ok: false, error: "Submissions are paused for now.", status: 403 };
  }
  if (mode === "invite") {
    const expected = cleanInviteCode(expectedInvite ?? "");
    const got = cleanInviteCode(providedInvite);
    if (!expected) {
      return { ok: false, error: "Submissions are paused for now.", status: 403 };
    }
    if (!got || got !== expected) {
      return { ok: false, error: "That invite code is not valid.", status: 403 };
    }
  }
  return { ok: true };
}

export function evaluateSubmissionRate(current: RateWindow | null, now: number) {
  return evaluateMarkRate(current, now, {
    windowMs: SUBMISSION_WINDOW_MS,
    max: SUBMISSION_WINDOW_MAX,
    minGapMs: SUBMISSION_MIN_GAP_MS,
  });
}

export function submissionRateFromEvents(
  timestamps: readonly number[],
  now: number,
): { allowed: boolean; reason?: "gap" | "window" } {
  const recent = timestamps.filter((t) => now - t < SUBMISSION_WINDOW_MS).sort((a, b) => a - b);
  if (recent.length === 0) return { allowed: true };
  const last = recent[recent.length - 1]!;
  if (now - last < SUBMISSION_MIN_GAP_MS) return { allowed: false, reason: "gap" };
  if (recent.length >= SUBMISSION_WINDOW_MAX) return { allowed: false, reason: "window" };
  return { allowed: true };
}

export type SubmissionInput = {
  id: unknown;
  artistName: unknown;
  title: unknown;
  mood: unknown;
  note?: unknown;
  contactEmail?: unknown;
  originalFilename: unknown;
  audioPathname: unknown;
  audioUrl?: unknown;
  audioSizeBytes?: unknown;
  audioContentType?: unknown;
  coverPathname?: unknown;
  coverUrl?: unknown;
  coverSizeBytes?: unknown;
  durationSeconds?: unknown;
  rightsConfirmed: unknown;
  inviteCode?: unknown;
  honeypot?: unknown;
};

export type SubmissionRecord = {
  id: string;
  artistName: string;
  title: string;
  mood: SubmissionMood;
  note: string | null;
  contactEmail: string | null;
  originalFilename: string;
  audioPathname: string;
  audioUrl: string | null;
  audioSizeBytes: number | null;
  audioContentType: string;
  coverPathname: string | null;
  coverUrl: string | null;
  coverSizeBytes: number | null;
  durationSeconds: number | null;
  rightsConfirmed: true;
  status: "pending";
};

function sizeOrThrow(v: unknown, max: number, label: string): number | null {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`Invalid ${label} size.`);
  return Math.round(n);
}

function httpsUrl(v: unknown): string | null {
  return typeof v === "string" && v.startsWith("https://") && v.length <= 2048 ? v : null;
}

function audioContentTypeOf(filename: string, provided?: unknown): string {
  const ext = extensionOf(filename);
  const type = typeof provided === "string" ? provided.toLowerCase() : "";
  if (ext === "wav") return type.includes("wav") ? type : "audio/wav";
  return type.includes("mpeg") || type.includes("mp3") ? type : "audio/mpeg";
}

/**
 * Build + validate the DB record from a public submit. Throws Error with a
 * user-safe message on any invalid field. Pathnames must be exactly
 * submissions/<id> — arbitrary URLs/paths (including masters/ and streams/)
 * are rejected.
 */
export function buildSubmissionRecord(input: SubmissionInput): SubmissionRecord {
  if (honeypotFilled(input.honeypot)) {
    throw new Error("HONEYPOT");
  }
  if (!isSubmissionId(input.id)) throw new Error("Invalid submission id.");
  const id = input.id;
  const artistName = cleanArtistName(input.artistName);
  if (artistName.length < MIN_ARTIST_LENGTH) throw new Error("Artist name is required.");
  const title = cleanTitle(input.title);
  if (title.length < MIN_TITLE_LENGTH) throw new Error("Track title is required.");
  if (!isSubmissionMood(input.mood)) throw new Error("Choose a mood from the list.");
  if (input.rightsConfirmed !== true && input.rightsConfirmed !== "true") {
    throw new Error("Confirm you own the rights to this track.");
  }
  const originalFilename =
    typeof input.originalFilename === "string" ? input.originalFilename.trim() : "";
  if (!originalFilename || originalFilename.length > MAX_FILENAME_LENGTH) {
    throw new Error("Original filename is required.");
  }
  const audioCheck = validateAudioFile({
    filename: originalFilename,
    contentType: typeof input.audioContentType === "string" ? input.audioContentType : null,
    sizeBytes: Number(input.audioSizeBytes ?? 1),
  });
  if (!audioCheck.ok) throw new Error(audioCheck.error);
  if (!isSubmissionBlobPath(input.audioPathname, "audio", id)) {
    throw new Error("Invalid audio blob pathname.");
  }
  const audioExt = extensionOf(input.audioPathname as string);
  const fileExt = extensionOf(originalFilename);
  if (audioExt !== fileExt) throw new Error("Audio file type does not match the upload.");
  let coverPathname: string | null = null;
  if (input.coverPathname != null && input.coverPathname !== "") {
    if (!isSubmissionBlobPath(input.coverPathname, "cover", id)) {
      throw new Error("Invalid cover blob pathname.");
    }
    coverPathname = input.coverPathname as string;
  }
  let durationSeconds: number | null = null;
  if (input.durationSeconds != null) {
    const n = Number(input.durationSeconds);
    if (Number.isFinite(n) && n > 0 && n < 24 * 3600) durationSeconds = Math.round(n * 10) / 10;
  }
  const note = cleanNote(input.note);
  const contactEmail = cleanEmail(input.contactEmail);
  if (input.contactEmail != null && String(input.contactEmail).trim() && !contactEmail) {
    throw new Error("That email does not look right.");
  }
  return {
    id,
    artistName,
    title,
    mood: input.mood,
    note: note || null,
    contactEmail,
    originalFilename,
    audioPathname: input.audioPathname as string,
    audioUrl: httpsUrl(input.audioUrl),
    audioSizeBytes: sizeOrThrow(input.audioSizeBytes, MAX_AUDIO_BYTES, "audio"),
    audioContentType: audioContentTypeOf(originalFilename, input.audioContentType),
    coverPathname,
    coverUrl: coverPathname ? httpsUrl(input.coverUrl) : null,
    coverSizeBytes: coverPathname ? sizeOrThrow(input.coverSizeBytes, MAX_COVER_BYTES, "cover") : null,
    durationSeconds,
    rightsConfirmed: true,
    status: "pending",
  };
}

export type ReviewEdits = {
  title?: unknown;
  artistName?: unknown;
  mood?: unknown;
  note?: unknown;
};

export type ApprovedFields = {
  title: string;
  artistName: string;
  mood: SubmissionMood;
  note: string | null;
  slug: string;
};

export function buildApprovedFields(
  current: { title: string; artistName: string; mood: string; note: string | null; id: string },
  edits: ReviewEdits,
): ApprovedFields {
  const title = cleanTitle(edits.title ?? current.title);
  if (title.length < MIN_TITLE_LENGTH) throw new Error("Track title is required.");
  const artistName = cleanArtistName(edits.artistName ?? current.artistName);
  if (artistName.length < MIN_ARTIST_LENGTH) throw new Error("Artist name is required.");
  const moodRaw = edits.mood ?? current.mood;
  if (!isSubmissionMood(moodRaw)) throw new Error("Choose a mood from the list.");
  const note = cleanNote(edits.note ?? current.note ?? "");
  const slug = guestTrackId(current.id);
  const catalogIds = new Set(SOUNDCLOUD_TRACKS.map((t) => t.id));
  const catalogSlugs = new Set(SOUNDCLOUD_TRACKS.map((t) => t.slug));
  if (catalogIds.has(slug) || catalogSlugs.has(slug)) {
    throw new Error("That guest id collides with the catalogue.");
  }
  return { title, artistName, mood: moodRaw, note: note || null, slug };
}

export type GuestTrackShape = {
  id: string;
  title: string;
  soundId: string;
  slug: string;
  image: string;
  permalink: string;
  recorded: string;
  artist: string;
  guest: true;
  note: string;
  streamSrc: string;
  mood: SubmissionMood;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function recordedMonth(iso: string | Date | null | undefined): string {
  const d = iso instanceof Date ? iso : iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
  }
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function guestStreamPath(submissionId: string): string {
  return `/api/guest-stream/${submissionId}`;
}

export function guestCoverPath(submissionId: string): string {
  return `/api/guest-cover/${submissionId}`;
}

export function adminSubmissionMediaPath(
  submissionId: string,
  kind: "audio" | "cover",
): string {
  return `/api/admin/submission-media/${submissionId}?kind=${kind}`;
}

export function guestTrackFromRow(row: {
  id: string;
  title: string;
  artistName: string;
  mood: string;
  note: string | null;
  slug: string | null;
  coverPathname: string | null;
  publishedTitle?: string | null;
  publishedArtist?: string | null;
  publishedMood?: string | null;
  publishedNote?: string | null;
  reviewedAt?: string | null;
  createdAt?: string | null;
}): GuestTrackShape {
  const title = row.publishedTitle || row.title;
  const artist = row.publishedArtist || row.artistName;
  const mood = isSubmissionMood(row.publishedMood) ? row.publishedMood : isSubmissionMood(row.mood) ? row.mood : "chill";
  const note =
    (row.publishedNote ?? row.note)?.trim() ||
    `A featured guest submission by ${artist}.`;
  const slug = row.slug || guestTrackId(row.id);
  return {
    id: slug,
    title,
    soundId: "",
    slug,
    image: row.coverPathname ? guestCoverPath(row.id) : GUEST_FALLBACK_COVER,
    permalink: `https://atmanmusic.app/?tablet=${encodeURIComponent(slug)}`,
    recorded: recordedMonth(row.reviewedAt || row.createdAt),
    artist,
    guest: true,
    note,
    streamSrc: guestStreamPath(row.id),
    mood,
  };
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function moodLabel(mood: string): string {
  return mood.charAt(0).toUpperCase() + mood.slice(1);
}

export function generateInviteCode(randomBytes: (n: number) => Uint8Array = defaultRandomBytes): string {
  const bytes = randomBytes(5);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex.slice(0, 10);
}

function defaultRandomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

export function hashIp(ip: string, sha256Hex?: (value: string) => string): string {
  const raw = ip.trim().toLowerCase();
  if (sha256Hex) return sha256Hex(raw).slice(0, 32);
  return djb2Hex(raw);
}

function djb2Hex(value: string): string {
  let h = 5381;
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0").repeat(4).slice(0, 32);
}

/** Closed / invite copy shown on the public submit page. */
export function submitClosedCopy(mode: SubmissionMode): { title: string; body: string } {
  if (mode === "invite") {
    return {
      title: "Invite only",
      body: "Atman is taking guest tracks by invite just now. If you have a code, enter it below.",
    };
  }
  return {
    title: "The door is closed",
    body: "Guest submissions are paused. The wall is still open — come listen, and look back here another day.",
  };
}
