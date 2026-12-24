import { useState } from "react";
import {
  approveAdminSubmission,
  rejectAdminSubmission,
  updateAdminSubmissionSettings,
} from "@/lib/submissions-fn";
import {
  SUBMISSION_MOODS,
  adminSubmissionMediaPath,
  formatBytes,
  formatDuration,
  generateInviteCode,
  moodLabel,
  type SubmissionMode,
} from "@/lib/submissions";
import type { SubmissionRow } from "@/lib/submissions-sql";

type Settings = { mode: SubmissionMode; inviteCode: string | null };

type Props = {
  pending: SubmissionRow[];
  approved: SubmissionRow[];
  settings: Settings;
};

type Draft = {
  title: string;
  artistName: string;
  mood: string;
  note: string;
};

function draftFrom(item: SubmissionRow): Draft {
  return {
    title: item.title,
    artistName: item.artistName,
    mood: item.mood,
    note: item.note ?? "",
  };
}

const inputCls =
  "mt-1 w-full rounded-md border border-white/15 bg-white/5 px-3 py-2 text-sm text-fg";

export function AdminSubmissions({ pending: initialPending, approved: initialApproved, settings: initialSettings }: Props) {
  const [pending, setPending] = useState(initialPending);
  const [approved, setApproved] = useState(initialApproved);
  const [settings, setSettings] = useState(initialSettings);
  const [inviteDraft, setInviteDraft] = useState(initialSettings.inviteCode ?? "");
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(initialPending.map((item) => [item.id, draftFrom(item)])),
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function saveMode(mode: SubmissionMode, inviteCode = inviteDraft) {
    setError(null);
    try {
      const { settings: next } = await updateAdminSubmissionSettings({
        data: { mode, inviteCode: mode === "invite" ? inviteCode : inviteCode || undefined },
      });
      setSettings(next);
      setInviteDraft(next.inviteCode ?? "");
      setNotice(
        next.mode === "open"
          ? "Anyone can submit."
          : next.mode === "closed"
            ? "Submissions are paused."
            : "Invite-code only.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    }
  }

  async function onApprove(item: SubmissionRow) {
    const draft = drafts[item.id] ?? draftFrom(item);
    setError(null);
    setBusyId(item.id);
    try {
      const { item: published } = await approveAdminSubmission({
        data: {
          id: item.id,
          title: draft.title,
          artistName: draft.artistName,
          mood: draft.mood,
          note: draft.note,
        },
      });
      setPending((prev) => prev.filter((p) => p.id !== item.id));
      setApproved((prev) => [published, ...prev].slice(0, 20));
      setNotice(`Published “${published.title}” as a guest / featured tablet.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approve failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function onReject(item: SubmissionRow) {
    if (!window.confirm(`Reject and delete “${item.title}”? This removes the audio and cover.`)) return;
    setError(null);
    setBusyId(item.id);
    try {
      const result = await rejectAdminSubmission({ data: { id: item.id } });
      if (result.deleted) {
        setPending((prev) => prev.filter((p) => p.id !== item.id));
        if (result.blobErrors.length) {
          setNotice("Record removed; a file could not be deleted and may be orphaned.");
        } else {
          setNotice(`Deleted “${item.title}”.`);
        }
      } else {
        setError("That submission is no longer waiting.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reject failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mt-8 grid gap-10">
      <section className="rounded-lg border border-white/10 p-5">
        <h2 className="font-display text-lg text-fg">Submission mode</h2>
        <p className="mt-1 text-sm text-muted">
          Open to anyone, invite-code only, or closed. Pending files stay private until you publish.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {(["open", "invite", "closed"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={settings.mode === mode}
              onClick={() => void saveMode(mode)}
              className={
                settings.mode === mode
                  ? "rounded-md bg-accent px-3 py-1.5 text-xs font-medium tracking-[0.16em] text-bg uppercase"
                  : "rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium tracking-[0.16em] text-fg uppercase"
              }
            >
              {mode === "invite" ? "Invite-code only" : mode}
            </button>
          ))}
        </div>
        {settings.mode === "invite" ? (
          <label className="mt-4 block text-sm text-fg">
            Invite code
            <div className="mt-1 flex gap-2">
              <input
                className={inputCls + " mt-0"}
                value={inviteDraft}
                onChange={(e) => setInviteDraft(e.target.value)}
                maxLength={64}
              />
              <button
                type="button"
                className="shrink-0 rounded-md border border-white/15 px-3 py-2 text-sm text-fg"
                onClick={() => {
                  const next = generateInviteCode();
                  setInviteDraft(next);
                  void saveMode("invite", next);
                }}
              >
                New code
              </button>
              <button
                type="button"
                className="shrink-0 rounded-md bg-white px-3 py-2 text-sm font-medium text-black"
                onClick={() => void saveMode("invite", inviteDraft)}
              >
                Save
              </button>
            </div>
          </label>
        ) : null}
      </section>

      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-300">{notice}</p> : null}

      <section>
        <h2 className="font-display text-lg text-fg">Pending ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nothing waiting. Public submits land here, off the wall.</p>
        ) : (
          <ul className="mt-4 grid gap-6">
            {pending.map((item) => {
              const draft = drafts[item.id] ?? draftFrom(item);
              const audioSrc = adminSubmissionMediaPath(item.id, "audio");
              const coverSrc = item.coverPathname ? adminSubmissionMediaPath(item.id, "cover") : null;
              return (
                <li key={item.id} className="rounded-lg border border-white/10 p-4 sm:p-5">
                  <div className="flex items-start gap-4">
                    {coverSrc ? (
                      <img src={coverSrc} alt="" className="h-16 w-16 shrink-0 rounded object-cover" />
                    ) : (
                      <img
                        src="/images/guest-fallback.svg"
                        alt=""
                        className="h-16 w-16 shrink-0 rounded object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted">
                        {new Date(item.createdAt).toLocaleString("en-GB", { timeZone: "Europe/London" })}{" "}
                        (Europe/London) · {formatDuration(item.durationSeconds)} ·{" "}
                        {formatBytes(item.audioSizeBytes)}
                      </p>
                      {item.contactEmail ? (
                        <p className="mt-0.5 truncate text-xs text-muted">{item.contactEmail}</p>
                      ) : null}
                    </div>
                  </div>
                  <audio
                    className="mt-4 w-full"
                    controls
                    preload="metadata"
                    src={audioSrc}
                    controlsList="nodownload"
                  >
                    Preview
                  </audio>
                  <label className="mt-4 block text-sm text-fg">
                    Title
                    <input
                      className={inputCls}
                      value={draft.title}
                      maxLength={120}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [item.id]: { ...draft, title: e.target.value } }))
                      }
                    />
                  </label>
                  <label className="mt-3 block text-sm text-fg">
                    Artist
                    <input
                      className={inputCls}
                      value={draft.artistName}
                      maxLength={80}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [item.id]: { ...draft, artistName: e.target.value } }))
                      }
                    />
                  </label>
                  <label className="mt-3 block text-sm text-fg">
                    Mood
                    <select
                      className={inputCls}
                      value={draft.mood}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [item.id]: { ...draft, mood: e.target.value } }))
                      }
                    >
                      {SUBMISSION_MOODS.map((m) => (
                        <option key={m} value={m}>
                          {moodLabel(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mt-3 block text-sm text-fg">
                    Note
                    <textarea
                      className={inputCls}
                      rows={3}
                      maxLength={2000}
                      value={draft.note}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [item.id]: { ...draft, note: e.target.value } }))
                      }
                    />
                  </label>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void onApprove(item)}
                      className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50"
                    >
                      {busyId === item.id ? "Working…" : "Approve & publish"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void onReject(item)}
                      className="rounded-md border border-white/15 px-4 py-2 text-sm text-fg disabled:opacity-50"
                    >
                      Reject & delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="font-display text-lg text-fg">Recently published ({approved.length})</h2>
        {approved.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Approved guest tablets appear here, then on the wall.</p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {approved.map((item) => (
              <li key={item.id} className="rounded-lg border border-white/10 px-4 py-3 text-sm">
                <p className="font-medium text-fg">
                  {item.publishedTitle || item.title}{" "}
                  <span className="text-muted">· {item.publishedArtist || item.artistName}</span>
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Guest / featured · {moodLabel(item.publishedMood || item.mood)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
