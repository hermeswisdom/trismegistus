import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteMark } from "@/components/site-mark";
import { LoginForm } from "@/components/login-form";
import { getAuthDoors } from "@/lib/auth/doors";
import { parseLoginSearch } from "@/lib/auth/login-return";
import { NOINDEX_META } from "@/lib/seo";

export const Route = createFileRoute("/login")({
  validateSearch: parseLoginSearch,
  loader: async () => {
    try {
      return await getAuthDoors();
    } catch {
      return { oauthEnabled: false };
    }
  },
  component: LoginPage,
  head: () => ({
    meta: [{ title: "Keep a name — Atman Music" }, NOINDEX_META],
  }),
});

function LoginPage() {
  const { oauthEnabled } = Route.useLoaderData();
  const { next } = Route.useSearch();
  return (
    <main className="min-h-dvh px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto flex min-h-dvh max-w-6xl flex-col justify-center py-12">
        <Link
          to="/"
          className="inline-flex items-center gap-2 font-display text-sm tracking-[0.16em] text-fg uppercase"
        >
          <SiteMark />
          Atman Music
        </Link>
        <p className="mt-12 text-xs font-medium tracking-[0.32em] text-accent uppercase">
          The name
        </p>
        <h1 className="mt-3 max-w-xl font-display text-section text-fg">
          Keep a name. Or remain unnamed.
        </h1>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-muted sm:text-base">
          Accounts are optional. The wall plays either way. A name carries
          hearts, named lists, the daily-rite streak, and New-Drop Alerts
          across devices. Email and a password are enough — no paid identity
          service required.
        </p>
        <div className="mt-10">
          <LoginForm oauthEnabled={oauthEnabled} returnTo={next} />
        </div>
      </div>
    </main>
  );
}
