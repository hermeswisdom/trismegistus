import { createFileRoute } from "@tanstack/react-router";
import {
  MAX_AUDIO_BYTES,
  MAX_COVER_BYTES,
  submissionBlobPath,
  validateAudioFile,
  validateCoverFile,
} from "@/lib/submissions";
import { jsonError, parseSubmitBody } from "@/lib/submissions-http";

/**
 * POST /api/submit — create a pending guest submission.
 *
 * JSON: after a private Blob upload (pathname + metadata).
 * multipart/form-data: local/preview fallback that writes under .data/.
 */
export const Route = createFileRoute("/api/submit/")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { createSubmission, putLocalSubmissionFile, blobConfigured } = await import(
          "@/lib/submissions.server"
        );
        const contentType = request.headers.get("content-type") ?? "";
        try {
          if (contentType.includes("multipart/form-data")) {
            if (blobConfigured()) {
              return jsonError("Use the page form to upload (Blob is configured).", 400);
            }
            const form = await request.formData();
            const audio = form.get("audio");
            if (!(audio instanceof File)) return jsonError("Choose an MP3 or WAV file.", 400);
            const audioCheck = validateAudioFile({
              filename: audio.name,
              contentType: audio.type,
              sizeBytes: audio.size,
            });
            if (!audioCheck.ok) return jsonError(audioCheck.error, 400);
            if (audio.size > MAX_AUDIO_BYTES) return jsonError("Audio is over the size limit.", 400);
            const id = String(form.get("id") ?? "").trim() || crypto.randomUUID();
            const audioPath = submissionBlobPath("audio", id, audio.name);
            if (!audioPath) return jsonError("Choose an MP3 or WAV file.", 400);
            await putLocalSubmissionFile(audioPath, new Uint8Array(await audio.arrayBuffer()));
            let coverPathname: string | undefined;
            let coverSizeBytes: number | undefined;
            const cover = form.get("cover");
            if (cover instanceof File && cover.size > 0) {
              const coverCheck = validateCoverFile({
                filename: cover.name,
                contentType: cover.type,
                sizeBytes: cover.size,
              });
              if (!coverCheck.ok) return jsonError(coverCheck.error, 400);
              if (cover.size > MAX_COVER_BYTES) return jsonError("Cover is over the size limit.", 400);
              const path = submissionBlobPath("cover", id, cover.type || cover.name);
              if (!path) return jsonError("Cover must be a JPG, PNG or WebP image.", 400);
              await putLocalSubmissionFile(path, new Uint8Array(await cover.arrayBuffer()));
              coverPathname = path;
              coverSizeBytes = cover.size;
            }
            const result = await createSubmission(
              parseSubmitBody({
                id,
                artistName: form.get("artistName"),
                title: form.get("title"),
                mood: form.get("mood"),
                note: form.get("note"),
                contactEmail: form.get("contactEmail"),
                originalFilename: audio.name,
                audioPathname: audioPath,
                audioSizeBytes: audio.size,
                audioContentType: audio.type,
                coverPathname,
                coverSizeBytes,
                durationSeconds: form.get("durationSeconds"),
                rightsConfirmed: form.get("rightsConfirmed") === "true" || form.get("rightsConfirmed") === "on",
                inviteCode: form.get("inviteCode"),
                company: form.get("company"),
              }),
              request.headers,
            );
            if (!result.ok) return jsonError(result.error, result.status);
            return Response.json({ ok: true, id: result.id });
          }
          const body = parseSubmitBody(await request.json());
          const result = await createSubmission(body, request.headers);
          if (!result.ok) return jsonError(result.error, result.status);
          return Response.json({ ok: true, id: result.id });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Could not save that submission.";
          return jsonError(message, 400);
        }
      },
    },
  },
});
