import { createFileRoute } from "@tanstack/react-router";
import { parseSubmissionIdParam } from "@/lib/submissions-http";

/**
 * GET /api/guest-cover/<uuid> — approved guest cover only.
 * Pending/rejected 404 so the wall never leaks unreviewed art.
 */
async function handle(id: string | undefined, request: Request) {
  const submissionId = parseSubmissionIdParam(id);
  if (!submissionId) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const { mediaForPublicGuest, rangeFileResponse } = await import("@/lib/submissions.server");
  const media = await mediaForPublicGuest(submissionId, "cover");
  if (!media) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return rangeFileResponse(media.pathname, media.contentType, request);
}

export const Route = createFileRoute("/api/guest-cover/$id")({
  server: {
    handlers: {
      GET: async ({ params, request }) => handle(params.id, request),
      HEAD: async ({ params, request }) => handle(params.id, request),
    },
  },
});
