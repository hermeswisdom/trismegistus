/**
 * Server-only submissions store. Never import from client code.
 *
 * Public create is rate-limited and gated by submission_settings.mode.
 * Pending media is private (Blob or local .data/) until approve; reject
 * deletes the files. Approved rows are guest/featured tablets on the wall.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env.server";
import { blobHostFromToken, sameOriginSubmissionPath } from "@/lib/stream-proxy";
import { extractClientIp } from "@/lib/visitor-key";
import {
  AUDIO_CONTENT_TYPES,
  COVER_CONTENT_TYPES,
  MAX_AUDIO_BYTES,
  MAX_COVER_BYTES,
  buildApprovedFields,
  buildSubmissionRecord,
  generateInviteCode,
  guestTrackFromRow,
  hashIp,
  honeypotFilled,
  isSubmissionId,
  isSubmissionMode,
  publicSubmitAccess,
  submissionRateFromEvents,
  submitAccessDecision,
  type GuestTrackShape,
  type ReviewEdits,
  type SubmissionInput,
  type SubmissionMode,
  type SubmissionRecord,
} from "@/lib/submissions";
import {
  contentTypeForPathname,
  resolveLocalMediaPath,
  submissionFilePaths,
} from "@/lib/submission-media";
import {
  APPROVE_SUBMISSION_SQL,
  GET_SETTINGS_SQL,
  GET_SUBMISSION_SQL,
  INSERT_RATE_EVENT_SQL,
  INSERT_SUBMISSION_SQL,
  LIST_APPROVED_GUESTS_SQL,
  LIST_RATE_EVENTS_SQL,
  LIST_SUBMISSIONS_SQL,
  PRUNE_RATE_EVENTS_SQL,
  REJECT_SUBMISSION_SQL,
  UPSERT_SETTINGS_SQL,
  type SettingsRow,
  type SubmissionRow,
} from "@/lib/submissions-sql";

export type { GuestTrackShape, SubmissionRow };

async function sqlClient() {
  const { getSql } = await import("@/lib/db");
  return getSql();
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashClientIp(ip: string): string {
  return hashIp(ip, sha256Hex);
}

export function blobConfigured(): boolean {
  return Boolean(env("BLOB_READ_WRITE_TOKEN") || env("BLOB_STORE_ID"));
}

function blobAuth(): { token?: string } | null {
  const token = env("BLOB_READ_WRITE_TOKEN");
  if (token) return { token };
  if (env("BLOB_STORE_ID")) return {};
  return null;
}

async function defaultSettings(): Promise<SettingsRow> {
  return { mode: "open", inviteCode: null, updatedAt: new Date().toISOString() };
}

export async function getSubmissionSettings(): Promise<SettingsRow> {
  try {
    const sql = await sqlClient();
    const rows = await sql.query<SettingsRow>(GET_SETTINGS_SQL);
    const row = rows[0];
    if (!row) return defaultSettings();
    return {
      mode: isSubmissionMode(row.mode) ? row.mode : "open",
      inviteCode: row.inviteCode ?? null,
      updatedAt:
        typeof row.updatedAt === "string"
          ? row.updatedAt
          : new Date(row.updatedAt as never).toISOString(),
    };
  } catch {
    return defaultSettings();
  }
}

export async function getPublicSubmitState(): Promise<{
  mode: SubmissionMode;
  access: ReturnType<typeof publicSubmitAccess>;
  blobConfigured: boolean;
}> {
  const settings = await getSubmissionSettings();
  return {
    mode: settings.mode,
    access: publicSubmitAccess(settings.mode),
    blobConfigured: blobConfigured(),
  };
}

export async function updateSubmissionSettings(input: {
  mode: unknown;
  inviteCode?: unknown;
}): Promise<SettingsRow> {
  if (!isSubmissionMode(input.mode)) throw new Error("Invalid submission mode.");
  let invite =
    typeof input.inviteCode === "string" ? input.inviteCode.replace(/\s+/g, "").trim() : "";
  if (input.mode === "invite" && !invite) invite = generateInviteCode();
  if (invite.length > 64) throw new Error("Invite code is too long.");
  const sql = await sqlClient();
  const rows = await sql.query<SettingsRow>(UPSERT_SETTINGS_SQL, [
    input.mode,
    input.mode === "invite" ? invite : invite || null,
  ]);
  const row = rows[0];
  return row
    ? {
        mode: row.mode,
        inviteCode: row.inviteCode ?? null,
        updatedAt:
          typeof row.updatedAt === "string"
            ? row.updatedAt
            : new Date(row.updatedAt as never).toISOString(),
      }
    : { mode: input.mode, inviteCode: invite || null, updatedAt: new Date().toISOString() };
}

function normalizeRow(row: SubmissionRow): SubmissionRow {
  return {
    ...row,
    audioSizeBytes: row.audioSizeBytes == null ? null : Number(row.audioSizeBytes),
    coverSizeBytes: row.coverSizeBytes == null ? null : Number(row.coverSizeBytes),
    durationSeconds: row.durationSeconds == null ? null : Number(row.durationSeconds),
    createdAt:
      typeof row.createdAt === "string" ? row.createdAt : new Date(row.createdAt as never).toISOString(),
    reviewedAt:
      row.reviewedAt == null
        ? null
        : typeof row.reviewedAt === "string"
          ? row.reviewedAt
          : new Date(row.reviewedAt as never).toISOString(),
  };
}

export async function listSubmissions(status: "pending" | "approved" | "rejected"): Promise<SubmissionRow[]> {
  const sql = await sqlClient();
  const rows = await sql.query<SubmissionRow>(LIST_SUBMISSIONS_SQL, [status]);
  return rows.map(normalizeRow);
}

export async function getSubmission(id: string): Promise<SubmissionRow | null> {
  if (!isSubmissionId(id)) return null;
  const sql = await sqlClient();
  const rows = await sql.query<SubmissionRow>(GET_SUBMISSION_SQL, [id]);
  return rows[0] ? normalizeRow(rows[0]) : null;
}

export async function listPublishedGuests(): Promise<GuestTrackShape[]> {
  try {
    const sql = await sqlClient();
    const rows = await sql.query<SubmissionRow>(LIST_APPROVED_GUESTS_SQL);
    return rows.map((r) => guestTrackFromRow(normalizeRow(r)));
  } catch {
    return [];
  }
}

export function clientIpFromHeaders(headers: Headers | null | undefined): string {
  if (!headers) return "anon";
  return extractClientIp(headers) || "anon";
}

async function assertWithinRateLimit(ipHash: string): Promise<void> {
  const sql = await sqlClient();
  const rows = await sql.query<{ createdAt: string }>(LIST_RATE_EVENTS_SQL, [ipHash]);
  const times = rows.map((r) => new Date(r.createdAt).getTime());
  const decision = submissionRateFromEvents(times, Date.now());
  if (!decision.allowed) {
    const err = new Error("Please wait before sending another track.") as Error & { status?: number };
    err.status = 429;
    throw err;
  }
}

async function recordRateEvent(ipHash: string): Promise<void> {
  const sql = await sqlClient();
  await sql.query(INSERT_RATE_EVENT_SQL, [ipHash]);
  try {
    await sql.query(PRUNE_RATE_EVENTS_SQL);
  } catch {
    /* next submit retries */
  }
}

export async function assertCanSubmit(
  headers: Headers | null | undefined,
  inviteCode: unknown,
): Promise<{ ipHash: string; mode: SubmissionMode }> {
  const settings = await getSubmissionSettings();
  const access = submitAccessDecision(
    settings.mode,
    typeof inviteCode === "string" ? inviteCode : "",
    settings.inviteCode,
  );
  if (!access.ok) {
    const err = new Error(access.error) as Error & { status?: number };
    err.status = access.status;
    throw err;
  }
  const ipHash = hashClientIp(clientIpFromHeaders(headers));
  await assertWithinRateLimit(ipHash);
  return { ipHash, mode: settings.mode };
}

async function headBlob(pathname: string): Promise<boolean> {
  const auth = blobAuth();
  if (!auth) {
    const local = resolveLocalMediaPath(pathname);
    if (!local) return false;
    try {
      await stat(local);
      return true;
    } catch {
      return false;
    }
  }
  try {
    const { head } = await import("@vercel/blob");
    await head(pathname, auth);
    return true;
  } catch {
    return false;
  }
}

export async function putLocalSubmissionFile(pathname: string, bytes: Uint8Array): Promise<void> {
  const dest = resolveLocalMediaPath(pathname);
  if (!dest) throw new Error("Invalid submission pathname.");
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, bytes);
}

export async function readLocalSubmissionFile(pathname: string): Promise<{
  bytes: Uint8Array;
  contentType: string;
} | null> {
  const dest = resolveLocalMediaPath(pathname);
  if (!dest) return null;
  try {
    const bytes = await readFile(dest);
    return { bytes: new Uint8Array(bytes), contentType: contentTypeForPathname(pathname) };
  } catch {
    return null;
  }
}

async function deleteStoredFiles(pathnames: string[]): Promise<string[]> {
  const blobErrors: string[] = [];
  const auth = blobAuth();
  const blobPaths: string[] = [];
  for (const pathname of pathnames) {
    const local = resolveLocalMediaPath(pathname);
    if (local) {
      try {
        await unlink(local);
      } catch {
        /* already gone */
      }
    }
    blobPaths.push(pathname);
  }
  if (auth && blobPaths.length) {
    try {
      const { del } = await import("@vercel/blob");
      await del(blobPaths, auth);
    } catch (err) {
      blobErrors.push(err instanceof Error ? err.message : "Blob delete failed");
    }
  }
  return blobErrors;
}

export async function presignSubmissionFile(pathname: string): Promise<string | null> {
  const auth = blobAuth();
  if (!auth) return null;
  try {
    const { issueSignedToken, presignUrl } = await import("@vercel/blob");
    const delegation = await issueSignedToken({
      ...auth,
      pathname,
      operations: ["get"],
      validUntil: Date.now() + 60 * 60 * 1000,
    });
    const { presignedUrl } = await presignUrl(delegation, {
      operation: "get",
      pathname,
      access: "private",
    });
    return presignedUrl;
  } catch {
    return null;
  }
}

function insertParams(record: SubmissionRecord, ipHash: string) {
  return [
    record.id,
    record.artistName,
    record.title,
    record.mood,
    record.note,
    record.contactEmail,
    record.originalFilename,
    record.audioPathname,
    record.audioUrl,
    record.audioSizeBytes,
    record.audioContentType,
    record.coverPathname,
    record.coverUrl,
    record.coverSizeBytes,
    record.durationSeconds,
    record.rightsConfirmed,
    record.status,
    ipHash,
  ];
}

export async function createSubmission(
  input: SubmissionInput,
  headers: Headers | null | undefined,
): Promise<{ ok: true; id: string } | { ok: false; error: string; status: number }> {
  if (honeypotFilled(input.honeypot)) {
    return { ok: true, id: isSubmissionId(input.id) ? input.id : "ok" };
  }
  try {
    const { ipHash } = await assertCanSubmit(headers, input.inviteCode);
    const record = buildSubmissionRecord(input);
    const audioOk = await headBlob(record.audioPathname);
    if (!audioOk) return { ok: false, error: "Audio upload did not finish.", status: 400 };
    if (record.coverPathname) {
      const coverOk = await headBlob(record.coverPathname);
      if (!coverOk) return { ok: false, error: "Cover upload did not finish.", status: 400 };
    }
    const sql = await sqlClient();
    await sql.query(INSERT_SUBMISSION_SQL, insertParams(record, ipHash));
    await recordRateEvent(ipHash);
    return { ok: true, id: record.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save that submission.";
    if (message === "HONEYPOT") return { ok: true, id: "ok" };
    const status = (err as { status?: number })?.status;
    if (status === 429) return { ok: false, error: message, status: 429 };
    if (status === 403) return { ok: false, error: message, status: 403 };
    return { ok: false, error: message, status: 400 };
  }
}

export async function approveSubmission(
  id: unknown,
  edits: ReviewEdits,
  adminEmail: string,
): Promise<SubmissionRow> {
  if (!isSubmissionId(id)) throw new Error("Invalid submission id.");
  const existing = await getSubmission(id);
  if (!existing) throw new Error("That submission is gone.");
  if (existing.status !== "pending") throw new Error("That submission is no longer waiting.");
  const fields = buildApprovedFields(existing, edits);
  const sql = await sqlClient();
  const rows = await sql.query<SubmissionRow>(APPROVE_SUBMISSION_SQL, [
    id,
    fields.title,
    fields.artistName,
    fields.mood,
    fields.note,
    fields.slug,
    adminEmail,
  ]);
  if (!rows[0]) throw new Error("That submission is no longer waiting.");
  return normalizeRow(rows[0]);
}

export async function rejectSubmission(
  id: unknown,
): Promise<{ deleted: boolean; blobErrors: string[] }> {
  if (!isSubmissionId(id)) throw new Error("Invalid submission id.");
  const sql = await sqlClient();
  const removed = await sql.query<{
    audioPathname: string;
    coverPathname: string | null;
  }>(REJECT_SUBMISSION_SQL, [id]);
  if (!removed[0]) return { deleted: false, blobErrors: [] };
  const blobErrors = await deleteStoredFiles(submissionFilePaths(removed[0]));
  return { deleted: true, blobErrors };
}

export async function mediaForAdmin(
  id: string,
  kind: "audio" | "cover",
): Promise<{ pathname: string; contentType: string } | null> {
  const row = await getSubmission(id);
  if (!row) return null;
  const pathname = kind === "cover" ? row.coverPathname : row.audioPathname;
  if (!pathname) return null;
  return { pathname, contentType: contentTypeForPathname(pathname) };
}

export async function mediaForPublicGuest(
  id: string,
  kind: "audio" | "cover",
): Promise<{ pathname: string; contentType: string } | null> {
  const row = await getSubmission(id);
  if (!row || row.status !== "approved") return null;
  const pathname = kind === "cover" ? row.coverPathname : row.audioPathname;
  if (!pathname) return null;
  return { pathname, contentType: contentTypeForPathname(pathname) };
}

function bytesBlob(bytes: Uint8Array, contentType: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: contentType });
}

export async function rangeFileResponse(
  pathname: string,
  contentType: string,
  request: Request,
): Promise<Response> {
  const local = await readLocalSubmissionFile(pathname);
  if (local) {
    const bytes = local.bytes;
    const range = request.headers.get("range");
    const size = bytes.length;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Number(m[2]) : size - 1;
        if (start >= 0 && end >= start && start < size) {
          const sliced = bytes.subarray(start, Math.min(end + 1, size));
          return new Response(bytesBlob(sliced, contentType), {
            status: 206,
            headers: {
              "Content-Type": contentType,
              "Content-Length": String(sliced.length),
              "Content-Range": `bytes ${start}-${start + sliced.length - 1}/${size}`,
              "Accept-Ranges": "bytes",
              "Cache-Control": "private, no-store",
              "X-Robots-Tag": "noindex",
            },
          });
        }
      }
    }
    return new Response(bytesBlob(bytes, contentType), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(size),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  }
  const signed = await presignSubmissionFile(pathname);
  if (!signed) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const direct = new URL(request.url).searchParams.get("via") === "direct";
  const location = (!direct && sameOriginSubmissionPath(signed, submissionProxyHost())) || signed;
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Cache-Control": "private, max-age=60",
      "X-Robots-Tag": "noindex",
    },
  });
}

declare const __STREAM_PROXY_HOST__: string;

function submissionProxyHost(): string | null {
  const built = typeof __STREAM_PROXY_HOST__ === "string" ? __STREAM_PROXY_HOST__ : "";
  if (!built || !process.env.VERCEL) return null;
  return built === blobHostFromToken(process.env.BLOB_READ_WRITE_TOKEN) ? built : null;
}

export const SUBMIT_AUDIO_TYPES = [...AUDIO_CONTENT_TYPES];
export const SUBMIT_COVER_TYPES = [...COVER_CONTENT_TYPES];
export const SUBMIT_MAX_AUDIO = MAX_AUDIO_BYTES;
export const SUBMIT_MAX_COVER = MAX_COVER_BYTES;
