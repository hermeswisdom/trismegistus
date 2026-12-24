import { createFileRoute } from "@tanstack/react-router";
import { parseKindParam, parseSubmissionIdParam } from "@/lib/submissions-http";

/**
 * GET /api/admin/submission-media/<uuid>?kind=audio|cover
 * Admin-only preview of pending (or approved) submission files.
 * Non-admins get 404, same as the rest of /admin. Never masters/.
 */
async function handle(id: string | undefined, request: Request) {
  const { getAdminUser } = await import("@/lib/upload-queue.server");
  const admin = await getAdminUser(request.headers);
  if (!admin) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const submissionId = parseSubmissionIdParam(id);
  if (!submissionId) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const kind = parseKindParam(new URL(request.url).searchParams);
  const { mediaForAdmin, rangeFileResponse } = await import("@/lib/submissions.server");
  const media = await mediaForAdmin(submissionId, kind);
  if (!media) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return rangeFileResponse(media.pathname, media.contentType, request);
}

export const Route = createFileRoute("/api/admin/submission-media/$id")({
  server: {
    handlers: {
      GET: async ({ params, request }) => handle(params.id, request),
      HEAD: async ({ params, request }) => handle(params.id, request),
    },
  },
});
