import { Link, createFileRoute } from "@tanstack/react-router";
import { SiteMark } from "@/components/site-mark";
import { SubmitTrackForm } from "@/components/submit-track-form";
import { getSubmitState } from "@/lib/submissions-fn";
import { SUBMISSION_MOODS, publicSubmitAccess } from "@/lib/submissions";
import { jsonLdMeta, pageBreadcrumbJsonLd, pageCanonical } from "@/lib/seo";
import { SITE_ORIGIN } from "@/lib/tablet-link";

const TITLE = "Submit a track · Atman Music";
const DESCRIPTION =
  "Send a track to Atman Music. If it is chosen, it appears on the wall as a guest / featured tablet, credited to you.";
const PAGE_URL = `${SITE_ORIGIN}/submit`;

export const Route = createFileRoute("/submit")({
  loader: async () => {
    try {
      return await getSubmitState();
    } catch {
      return {
        mode: "open" as const,
        access: publicSubmitAccess("open"),
        blobConfigured: false,
        moods: [...SUBMISSION_MOODS],
      };
    }
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: PAGE_URL },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Atman Music" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
      jsonLdMeta(pageBreadcrumbJsonLd("Submit a track", "/submit")),
    ],
    links: [{ rel: "canonical", href: pageCanonical("/submit") }],
  }),
  component: SubmitPage,
});

function SubmitPage() {
  const state = Route.useLoaderData();
  return (
    <main className="min-h-dvh px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto max-w-xl py-8 sm:py-14">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center gap-2 font-display text-sm tracking-[0.16em] text-fg uppercase"
        >
          <SiteMark />
          Atman Music
        </Link>
        <p className="mt-12 text-xs font-medium tracking-[0.32em] text-accent uppercase">
          The hall
        </p>
        <h1 className="mt-3 font-display text-section text-fg">Submit a track</h1>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-muted sm:text-base">
          A guest tablet for the wall. Atman listens first. Nothing is public until
          it is chosen — then it plays here, credited to you, marked featured.
        </p>
        <SubmitTrackForm
          access={state.access}
          blobConfigured={state.blobConfigured}
          moods={state.moods}
        />
        <Link
          to="/"
          className="mt-14 inline-flex h-12 items-center text-xs font-medium tracking-[0.2em] text-muted uppercase transition-colors duration-150 hover:text-accent"
        >
          ← Back to the wall
        </Link>
      </div>
    </main>
  );
}
