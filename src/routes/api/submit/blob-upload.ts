import { createFileRoute } from "@tanstack/react-router";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { env } from "@/lib/env.server";
import {
  AUDIO_CONTENT_TYPES,
  COVER_CONTENT_TYPES,
  MAX_AUDIO_BYTES,
  MAX_COVER_BYTES,
  validateSubmissionBlobPathname,
} from "@/lib/submissions";
import { clientPayloadInvite, jsonError } from "@/lib/submissions-http";

/**
 * POST /api/submit/blob-upload — client-token endpoint for direct
 * browser → private Blob uploads. Pathnames are pinned to
 * submissions/<uuid> (never masters/ or streams/). Access mode and
 * rate-limit are re-checked before a token is issued.
 */
export const Route = createFileRoute("/api/submit/blob-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!env("BLOB_READ_WRITE_TOKEN") && !env("BLOB_STORE_ID")) {
          return jsonError("Uploads are not configured on this preview.", 503);
        }
        const { assertCanSubmit } = await import("@/lib/submissions.server");
        const body = (await request.json()) as HandleUploadBody & { clientPayload?: string };
        const invite =
          new URL(request.url).searchParams.get("invite") ||
          clientPayloadInvite(
            "clientPayload" in body && typeof body.clientPayload === "string"
              ? body.clientPayload
              : undefined,
          ) ||
          request.headers.get("x-submit-invite") ||
          "";
        try {
          await assertCanSubmit(request.headers, invite);
        } catch (err) {
          const status = (err as { status?: number })?.status ?? 403;
          const message = err instanceof Error ? err.message : "Not allowed.";
          return jsonError(message, status);
        }
        const jsonResponse = await handleUpload({
          body,
          request,
          token: env("BLOB_READ_WRITE_TOKEN"),
          onBeforeGenerateToken: async (pathname, clientPayload) => {
            const check = validateSubmissionBlobPathname(pathname);
            if (!check.ok) throw new Error(check.error);
            const payloadInvite = clientPayloadInvite(
              typeof clientPayload === "string" ? clientPayload : undefined,
            );
            if (payloadInvite) {
              await assertCanSubmit(request.headers, payloadInvite);
            }
            return {
              allowedContentTypes:
                check.kind === "audio" ? [...AUDIO_CONTENT_TYPES] : [...COVER_CONTENT_TYPES],
              maximumSizeInBytes: check.kind === "audio" ? MAX_AUDIO_BYTES : MAX_COVER_BYTES,
              addRandomSuffix: false,
              allowOverwrite: false,
              validUntil: Date.now() + 60 * 60 * 1000,
            };
          },
        });
        return Response.json(jsonResponse);
      },
    },
  },
});
