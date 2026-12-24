import { Bell, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useAlerts } from "@/lib/alerts-store";
import {
  listenerSignedIn,
  pushAlertsPrefsIfSignedIn,
  pushListenerPrefsIfSignedIn,
} from "@/lib/listener-client";
import { newDropsFeed } from "@/lib/new-drops";
import { extraTrackList, TRACKS, type Track } from "@/lib/rooms";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { usePlayer } from "@/lib/player-store";
import { noteUserGesture } from "@/lib/sc-widget";
import { cn } from "@/lib/utils";

export function AlertsBell({ className }: { className?: string }) {
  const newIds = useAlerts((s) => s.newIds);
  const openPanel = useAlerts((s) => s.openPanel);
  const count = newIds.length;
  return (
    <button
      type="button"
      onClick={openPanel}
      aria-label={count > 0 ? `${count} new drops` : "New drops"}
      className={cn(
        "relative inline-flex size-11 items-center justify-center text-muted transition-colors duration-150 hover:text-accent",
        className,
      )}
    >
      <Bell className="size-4" />
      {count > 0 ? (
        <span className="absolute top-2 right-2 size-2 rounded-full bg-accent" />
      ) : null}
    </button>
  );
}

export function AlertsPanel() {
  const open = useAlerts((s) => s.panelOpen);
  const close = useAlerts((s) => s.closePanel);
  const newIds = useAlerts((s) => s.newIds);
  const markSeen = useAlerts((s) => s.markSeen);
  const prefs = useAlerts((s) => s.prefs);
  const setPrefs = useAlerts((s) => s.setPrefs);
  const { user } = useCurrentUserState();
  const signedIn = listenerSignedIn(user);
  const play = usePlayer((s) => s.play);
  const wall: Track[] = [...extraTrackList(), ...TRACKS];
  const drops = newDropsFeed(wall, newIds);

  function dismissFeed() {
    markSeen();
    const visit = useAlerts.getState().visit;
    if (visit) {
      void pushListenerPrefsIfSignedIn({
        lastVisitAt: visit.at,
        seenTrackIds: visit.seenIds,
      });
    }
    close();
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60]">
      <button type="button" aria-label="Close new drops" onClick={close} className="absolute inset-0 bg-bg/70" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="alerts-title"
        className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto border-t border-border bg-surface px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-5 sm:px-8"
      >
        <div className="mx-auto max-w-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs tracking-[0.28em] text-accent uppercase">New drops</p>
              <h2 id="alerts-title" className="mt-2 font-display text-2xl text-fg">
                What arrived since you were last here.
              </h2>
            </div>
            <button
              type="button"
              onClick={dismissFeed}
              aria-label="Close"
              className="flex size-11 items-center justify-center text-muted hover:text-fg"
            >
              <X className="size-5" />
            </button>
          </div>

          {drops.length === 0 ? (
            <p className="mt-8 text-sm leading-relaxed text-muted">
              Nothing new on the wall since your last visit. The next tablet will light this bell.
            </p>
          ) : (
            <ul className="mt-8 divide-y divide-border border-t border-border">
              {drops.map((track) => (
                <li key={track.id}>
                  <button
                    type="button"
                    onPointerDown={noteUserGesture}
                    onClick={() => {
                      play(track.id, { markEntered: true });
                      dismissFeed();
                    }}
                    className="flex w-full items-center gap-3 py-3 text-left hover:text-accent"
                  >
                    <img src={track.image} alt="" className="size-12 object-cover" />
                    <span className="min-w-0">
                      <span className="block truncate font-display text-lg text-fg">{track.title}</span>
                      {track.guest && track.artist ? (
                        <span className="block text-xs tracking-[0.16em] text-accent uppercase">
                          {track.artist}
                        </span>
                      ) : (
                        <span className="block text-xs tracking-[0.16em] text-subtle uppercase">
                          {track.recorded}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-10 border-t border-border pt-6">
            <p className="text-xs tracking-[0.28em] text-subtle uppercase">Email alerts</p>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Opt in and we keep your address for New-Drop mail. No paid mailer is wired yet —
              the in-app feed works now. Atman can later set a free{" "}
              <code className="text-fg">RESEND_API_KEY</code> to send the blast.
            </p>
            {signedIn ? (
              <label className="mt-5 flex items-center gap-3 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={prefs.optedIn}
                  onChange={(e) => {
                    const next = { ...prefs, optedIn: e.target.checked, email: user?.primaryEmail ?? prefs.email };
                    setPrefs(next);
                    void pushAlertsPrefsIfSignedIn(next);
                  }}
                  className="size-4 accent-[var(--color-accent)]"
                />
                Send me New-Drop Alerts
                {prefs.optedIn ? (
                  <button
                    type="button"
                    className="text-xs tracking-[0.16em] text-subtle uppercase underline-offset-4 hover:text-accent hover:underline"
                    onClick={() => {
                      const next = { optedIn: false, email: prefs.email };
                      setPrefs(next);
                      void pushAlertsPrefsIfSignedIn(next);
                    }}
                  >
                    Unsubscribe
                  </button>
                ) : null}
              </label>
            ) : (
              <p className="mt-5 text-sm text-muted">
                <Link to="/login" className="text-accent underline-offset-4 hover:underline">
                  Keep a name
                </Link>{" "}
                to store an email opt-in. The in-app bell works either way.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
