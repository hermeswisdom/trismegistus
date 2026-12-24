import {
  HONEYPOT_FIELD,
  isSubmissionId,
  type SubmissionInput,
} from "./submissions.ts";

export function parseKindParam(search: URLSearchParams | string): "audio" | "cover" {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  return params.get("kind") === "cover" ? "cover" : "audio";
}

export function parseSubmissionIdParam(id: string | undefined): string | null {
  return isSubmissionId(id) ? id : null;
}

export function jsonError(error: string, status: number): Response {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } },
  );
}

export function parseSubmitBody(body: unknown): SubmissionInput {
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return {
    id: rec.id,
    artistName: rec.artistName ?? rec.artist,
    title: rec.title,
    mood: rec.mood,
    note: rec.note,
    contactEmail: rec.contactEmail ?? rec.email,
    originalFilename: rec.originalFilename,
    audioPathname: rec.audioPathname,
    audioUrl: rec.audioUrl,
    audioSizeBytes: rec.audioSizeBytes,
    audioContentType: rec.audioContentType,
    coverPathname: rec.coverPathname,
    coverUrl: rec.coverUrl,
    coverSizeBytes: rec.coverSizeBytes,
    durationSeconds: rec.durationSeconds,
    rightsConfirmed: rec.rightsConfirmed,
    inviteCode: rec.inviteCode,
    honeypot: rec[HONEYPOT_FIELD] ?? rec.honeypot,
  };
}

export function clientPayloadInvite(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as { inviteCode?: unknown };
    return typeof parsed.inviteCode === "string" ? parsed.inviteCode : "";
  } catch {
    return "";
  }
}
