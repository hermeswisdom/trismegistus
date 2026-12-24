import type { SubmissionMode, SubmissionStatus } from "./submissions.ts";

export const GET_SETTINGS_SQL = `
  select mode, invite_code as "inviteCode", updated_at as "updatedAt"
  from submission_settings where id = 1
`;

export const UPSERT_SETTINGS_SQL = `
  insert into submission_settings (id, mode, invite_code, updated_at)
  values (1, $1, $2, now())
  on conflict (id) do update set
    mode = excluded.mode,
    invite_code = excluded.invite_code,
    updated_at = now()
  returning mode, invite_code as "inviteCode", updated_at as "updatedAt"
`;

const SUBMISSION_COLUMNS = `
  id, artist_name as "artistName", title, mood, note,
  contact_email as "contactEmail", original_filename as "originalFilename",
  audio_pathname as "audioPathname", audio_url as "audioUrl",
  audio_size_bytes as "audioSizeBytes", audio_content_type as "audioContentType",
  cover_pathname as "coverPathname", cover_url as "coverUrl",
  cover_size_bytes as "coverSizeBytes", duration_seconds as "durationSeconds",
  rights_confirmed as "rightsConfirmed", status, slug,
  published_title as "publishedTitle", published_artist as "publishedArtist",
  published_mood as "publishedMood", published_note as "publishedNote",
  ip_hash as "ipHash", created_at as "createdAt",
  reviewed_at as "reviewedAt", reviewed_by as "reviewedBy"
`;

export const INSERT_SUBMISSION_SQL = `
  insert into track_submissions (
    id, artist_name, title, mood, note, contact_email, original_filename,
    audio_pathname, audio_url, audio_size_bytes, audio_content_type,
    cover_pathname, cover_url, cover_size_bytes, duration_seconds,
    rights_confirmed, status, ip_hash
  ) values (
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18
  )
  returning ${SUBMISSION_COLUMNS}
`;

export const GET_SUBMISSION_SQL = `
  select ${SUBMISSION_COLUMNS} from track_submissions where id = $1
`;

export const GET_SUBMISSION_BY_SLUG_SQL = `
  select ${SUBMISSION_COLUMNS} from track_submissions
  where slug = $1 and status = 'approved'
`;

export const LIST_SUBMISSIONS_SQL = `
  select ${SUBMISSION_COLUMNS} from track_submissions
  where status = $1
  order by created_at desc, id desc
  limit 200
`;

export const LIST_APPROVED_GUESTS_SQL = `
  select ${SUBMISSION_COLUMNS} from track_submissions
  where status = 'approved'
  order by reviewed_at desc nulls last, created_at desc
  limit 200
`;

export const APPROVE_SUBMISSION_SQL = `
  update track_submissions set
    status = 'approved',
    title = $2,
    artist_name = $3,
    mood = $4,
    note = $5,
    published_title = $2,
    published_artist = $3,
    published_mood = $4,
    published_note = $5,
    slug = $6,
    reviewed_at = now(),
    reviewed_by = $7
  where id = $1 and status = 'pending'
  returning ${SUBMISSION_COLUMNS}
`;

export const REJECT_SUBMISSION_SQL = `
  delete from track_submissions
  where id = $1 and status in ('pending', 'rejected')
  returning id, audio_pathname as "audioPathname",
    cover_pathname as "coverPathname", status
`;

export const INSERT_RATE_EVENT_SQL = `
  insert into submission_rate_events (ip_hash) values ($1)
`;

export const LIST_RATE_EVENTS_SQL = `
  select created_at as "createdAt" from submission_rate_events
  where ip_hash = $1 and created_at > now() - interval '1 hour'
  order by created_at desc
`;

export const PRUNE_RATE_EVENTS_SQL = `
  delete from submission_rate_events
  where created_at < now() - interval '2 days'
`;

export type SettingsRow = {
  mode: SubmissionMode;
  inviteCode: string | null;
  updatedAt: string;
};

export type SubmissionRow = {
  id: string;
  artistName: string;
  title: string;
  mood: string;
  note: string | null;
  contactEmail: string | null;
  originalFilename: string;
  audioPathname: string;
  audioUrl: string | null;
  audioSizeBytes: number | null;
  coverPathname: string | null;
  coverUrl: string | null;
  coverSizeBytes: number | null;
  audioContentType: string;
  durationSeconds: number | null;
  rightsConfirmed: boolean;
  status: SubmissionStatus;
  slug: string | null;
  publishedTitle: string | null;
  publishedArtist: string | null;
  publishedMood: string | null;
  publishedNote: string | null;
  ipHash: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
};
