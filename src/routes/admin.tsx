import { useState } from "react";
import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { getAdminAccess, getAdminQueue } from "@/lib/admin-queue";
import { getAdminSubmissions } from "@/lib/submissions-fn";
import { getAdminAlertStats } from "@/lib/listener-prefs";
import { AdminUploadQueue } from "@/components/admin-upload-queue";
import { AdminSubmissions } from "@/components/admin-submissions";
import { NOINDEX_META } from "@/lib/seo";

/**
 * /admin — Phase 1 upload queue. Server-side gated in the loader: the
 * getAdminQueue server function re-verifies the session + ADMIN_EMAILS
 * allowlist on the server, and a signed-in non-admin (wrong account, auth
 * off) gets a 404 here — the page, its data and its existence are not
 * revealed. There is no client-side gate to bypass.
 *
 * A visitor with no session at all is the one exception: they are sent to
 * the site's sign-in (/login?next=/admin) and back, instead of a bare 404
 * they cannot act on. That reveals nothing a signed-in probe could not —
 * /login is already the site's public account door.
 */
export const Route = createFileRoute("/admin")({
  loader: async () => {
    let kind: string;
    try {
      ({ kind } = await getAdminAccess());
    } catch {
      throw notFound();
    }
    if (kind === "signed_out") {
      throw redirect({ to: "/login", search: { next: "/admin" } });
    }
    if (kind !== "admin") throw notFound();
    try {
      const [queue, submissions] = await Promise.all([getAdminQueue(), getAdminSubmissions()]);
      let alerts = { optedIn: 0, emails: [] as string[] };
      try {
        alerts = await getAdminAlertStats();
      } catch {
        /* New-Drop Alerts count is optional; the queue still loads. */
      }
      return { ...queue, submissions, alerts };
    } catch {
      throw notFound();
    }
  },
  component: AdminPage,
  head: () => ({ meta: [{ title: "Admin — Atman Music" }, NOINDEX_META] }),
});

function AdminPage() {
  const { items, submissions, alerts } = Route.useLoaderData();
  const [tab, setTab] = useState<"queue" | "submissions">("submissions");
  return (
    <main className="min-h-dvh px-5 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-medium tracking-[0.32em] text-accent uppercase">Admin</p>
        <h1 className="mt-3 font-display text-section text-fg">
          {tab === "submissions" ? "Submissions" : "Upload queue"}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
          {tab === "submissions"
            ? "Guest tracks wait here — private, off the wall — until you approve and publish, or reject and delete."
            : "Drop a track here and it waits — private, off the wall — until it is picked up and published by hand."}
        </p>
        <p className="mt-4 text-sm text-muted">
          New-Drop Alerts: {alerts.optedIn} opted in
          {alerts.emails.length > 0 ? ` · ${alerts.emails.join(", ")}` : ""}.
        </p>
        <div className="mt-8 flex gap-2">
          <button
            type="button"
            aria-pressed={tab === "submissions"}
            onClick={() => setTab("submissions")}
            className={
              tab === "submissions"
                ? "rounded-md bg-accent px-3 py-1.5 text-xs font-medium tracking-[0.16em] text-bg uppercase"
                : "rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium tracking-[0.16em] text-fg uppercase"
            }
          >
            Submissions
          </button>
          <button
            type="button"
            aria-pressed={tab === "queue"}
            onClick={() => setTab("queue")}
            className={
              tab === "queue"
                ? "rounded-md bg-accent px-3 py-1.5 text-xs font-medium tracking-[0.16em] text-bg uppercase"
                : "rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium tracking-[0.16em] text-fg uppercase"
            }
          >
            Upload queue
          </button>
        </div>
        {tab === "submissions" ? (
          <AdminSubmissions
            pending={submissions.pending}
            approved={submissions.approved}
            settings={submissions.settings}
          />
        ) : (
          <AdminUploadQueue initialItems={items} />
        )}
      </div>
    </main>
  );
}
