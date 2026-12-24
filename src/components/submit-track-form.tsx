import { useState } from "react";
import { upload } from "@vercel/blob/client";
import {
  HONEYPOT_FIELD,
  MAX_AUDIO_BYTES,
  MAX_COVER_BYTES,
  MAX_NOTE_LENGTH,
  submissionBlobPath,
  submitClosedCopy,
  validateAudioFile,
  validateCoverFile,
  type SubmissionMood,
} from "@/lib/submissions";

type Access = { kind: "open" } | { kind: "invite"; inviteRequired: true } | { kind: "closed" };

type Props = {
  access: Access;
  blobConfigured: boolean;
  moods: SubmissionMood[];
};

async function audioDurationSeconds(file: File): Promise<number | null> {
  try {
    const url = URL.createObjectURL(file);
    try {
      return await new Promise<number | null>((resolve) => {
        const audio = new Audio();
        audio.preload = "metadata";
        audio.onloadedmetadata = () =>
          resolve(Number.isFinite(audio.duration) ? audio.duration : null);
        audio.onerror = () => resolve(null);
        audio.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

const inputCls =
  "mt-1 w-full rounded-md border border-white/15 bg-white/5 px-3 py-2 text-sm text-fg file:mr-3 file:rounded file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-sm file:text-fg";

export function SubmitTrackForm({ access, blobConfigured, moods }: Props) {
  const [artistName, setArtistName] = useState("");
  const [title, setTitle] = useState("");
  const [mood, setMood] = useState<SubmissionMood>(moods[0] ?? "chill");
  const [note, setNote] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [audio, setAudio] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [rights, setRights] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (access.kind === "closed") {
    const copy = submitClosedCopy("closed");
    return (
      <section className="mt-10 rounded-lg border border-white/10 p-6">
        <h2 className="font-display text-lg text-fg">{copy.title}</h2>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted">{copy.body}</p>
      </section>
    );
  }

  if (done) {
    return (
      <section className="mt-10 rounded-lg border border-white/10 p-6">
        <h2 className="font-display text-lg text-fg">Received</h2>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted">
          The track is with Atman now. It stays private until it is reviewed. If it is
          chosen, it will appear on the wall as a guest / featured tablet, credited to you.
        </p>
        <button
          type="button"
          className="mt-6 text-xs font-medium tracking-[0.2em] text-accent uppercase"
          onClick={() => {
            setDone(false);
            setArtistName("");
            setTitle("");
            setNote("");
            setContactEmail("");
            setAudio(null);
            setCover(null);
            setRights(false);
          }}
        >
          Send another
        </button>
      </section>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!audio) return setError("Choose an MP3 or WAV file.");
    const audioCheck = validateAudioFile({
      filename: audio.name,
      contentType: audio.type,
      sizeBytes: audio.size,
    });
    if (!audioCheck.ok) return setError(audioCheck.error);
    if (cover) {
      const coverCheck = validateCoverFile({
        filename: cover.name,
        contentType: cover.type,
        sizeBytes: cover.size,
      });
      if (!coverCheck.ok) return setError(coverCheck.error);
    }
    if (!artistName.trim() || !title.trim()) return setError("Artist name and title are required.");
    if (!rights) return setError("Confirm you own the rights to this track.");
    if (access.kind === "invite" && !inviteCode.trim()) {
      return setError("An invite code is required just now.");
    }
    setBusy(true);
    try {
      const id = crypto.randomUUID();
      const durationSeconds = await audioDurationSeconds(audio);
      if (blobConfigured) {
        const audioPath = submissionBlobPath("audio", id, audio.name);
        if (!audioPath) throw new Error("Choose an MP3 or WAV file.");
        const payload = JSON.stringify({ inviteCode: inviteCode.trim() || undefined });
        const uploadUrl = `/api/submit/blob-upload${inviteCode.trim() ? `?invite=${encodeURIComponent(inviteCode.trim())}` : ""}`;
        const audioBlob = await upload(audioPath, audio, {
          access: "private",
          handleUploadUrl: uploadUrl,
          contentType: audio.type || undefined,
          clientPayload: payload,
        });
        let coverBlob: { pathname: string; url: string } | null = null;
        if (cover) {
          const coverPath = submissionBlobPath("cover", id, cover.type || cover.name);
          if (!coverPath) throw new Error("Cover must be a JPG, PNG or WebP image.");
          coverBlob = await upload(coverPath, cover, {
            access: "private",
            handleUploadUrl: uploadUrl,
            contentType: cover.type || undefined,
            clientPayload: payload,
          });
        }
        const res = await fetch("/api/submit/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id,
            artistName,
            title,
            mood,
            note,
            contactEmail,
            originalFilename: audio.name,
            audioPathname: audioBlob.pathname,
            audioUrl: audioBlob.url,
            audioSizeBytes: audio.size,
            audioContentType: audio.type,
            coverPathname: coverBlob?.pathname,
            coverUrl: coverBlob?.url,
            coverSizeBytes: cover?.size,
            durationSeconds,
            rightsConfirmed: true,
            inviteCode: inviteCode.trim() || undefined,
            [HONEYPOT_FIELD]: honeypot,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not send the track.");
      } else {
        const form = new FormData();
        form.set("id", id);
        form.set("artistName", artistName);
        form.set("title", title);
        form.set("mood", mood);
        form.set("note", note);
        form.set("contactEmail", contactEmail);
        form.set("rightsConfirmed", "true");
        form.set("inviteCode", inviteCode);
        form.set(HONEYPOT_FIELD, honeypot);
        if (durationSeconds != null) form.set("durationSeconds", String(durationSeconds));
        form.set("audio", audio);
        if (cover) form.set("cover", cover);
        const res = await fetch("/api/submit/", { method: "POST", body: form });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || "Could not send the track.");
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the track.");
    } finally {
      setBusy(false);
    }
  }

  const inviteCopy = access.kind === "invite" ? submitClosedCopy("invite") : null;

  return (
    <form onSubmit={onSubmit} className="mt-10 rounded-lg border border-white/10 p-5 sm:p-6" noValidate>
      {inviteCopy ? (
        <p className="mb-6 text-sm leading-relaxed text-muted">{inviteCopy.body}</p>
      ) : null}
      <label className="block text-sm text-fg">
        Artist name
        <input
          className={inputCls}
          required
          maxLength={80}
          value={artistName}
          onChange={(e) => setArtistName(e.target.value)}
          autoComplete="name"
        />
      </label>
      <label className="mt-4 block text-sm text-fg">
        Track title
        <input
          className={inputCls}
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="mt-4 block text-sm text-fg">
        Mood
        <select
          className={inputCls}
          value={mood}
          onChange={(e) => setMood(e.target.value as SubmissionMood)}
        >
          {moods.map((m) => (
            <option key={m} value={m}>
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-4 block text-sm text-fg">
        Note / story
        <textarea
          className={inputCls}
          rows={4}
          maxLength={MAX_NOTE_LENGTH}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="A few lines about the track, if you like"
        />
      </label>
      <label className="mt-4 block text-sm text-fg">
        Contact email <span className="text-muted">(optional)</span>
        <input
          className={inputCls}
          type="email"
          maxLength={254}
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          autoComplete="email"
        />
      </label>
      {access.kind === "invite" ? (
        <label className="mt-4 block text-sm text-fg">
          Invite code
          <input
            className={inputCls}
            required
            maxLength={64}
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            autoComplete="off"
          />
        </label>
      ) : null}
      <label className="mt-4 block text-sm text-fg">
        Audio — MP3 or WAV, max {Math.round(MAX_AUDIO_BYTES / 1024 / 1024)} MB
        <input
          className={inputCls}
          type="file"
          required
          accept=".mp3,.wav,audio/mpeg,audio/wav"
          onChange={(e) => setAudio(e.target.files?.[0] ?? null)}
        />
      </label>
      <label className="mt-4 block text-sm text-fg">
        Cover image <span className="text-muted">(optional, JPG/PNG/WebP, max {Math.round(MAX_COVER_BYTES / 1024 / 1024)} MB)</span>
        <input
          className={inputCls}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          onChange={(e) => setCover(e.target.files?.[0] ?? null)}
        />
      </label>
      <label className="sr-only" aria-hidden="true">
        Company
        <input
          tabIndex={-1}
          autoComplete="off"
          name={HONEYPOT_FIELD}
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </label>
      <label className="mt-6 flex items-start gap-3 text-sm text-fg">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-accent"
          checked={rights}
          onChange={(e) => setRights(e.target.checked)}
          required
        />
        <span>
          I own the rights to this track and grant Atman Music permission to review it
          and to stream it on atmanmusic.app if it is approved.
        </span>
      </label>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-red-300">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className="mt-6 inline-flex h-12 items-center bg-accent px-7 text-xs font-medium tracking-[0.2em] text-bg uppercase transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.96] disabled:opacity-50"
      >
        {busy ? "Sending…" : "Submit the track"}
      </button>
    </form>
  );
}
