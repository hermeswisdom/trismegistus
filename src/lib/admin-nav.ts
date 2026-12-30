import { createServerFn } from "@tanstack/react-start";

/**
 * Boolean-only admin check for the wall header. Reuses the same session +
 * ADMIN_EMAILS gate as /admin (resolveAdminAccess). The email never leaves
 * the server: the client only receives `{ showAdmin: boolean }`.
 */
export const getShowAdminNav = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { resolveAdminAccess } = await import("@/lib/upload-queue.server");
    const { showAdminNav } = await import("@/lib/upload-queue");
    const access = await resolveAdminAccess();
    return { showAdmin: showAdminNav(access.kind) };
  } catch {
    return { showAdmin: false };
  }
});
