-- Guest track submissions + public submit access mode.
-- Pending/rejected audio and covers stay off the wall (private Blob under
-- submissions/). Approve publishes a guest/featured tablet; reject deletes
-- the files. Idempotent (IF NOT EXISTS throughout): applied by
-- scripts/migrate.mjs on Vercel build / PGLite on boot, like 0011.
-- Do not run by hand against production.
create table if not exists submission_settings (
  id integer primary key check (id = 1),
  mode text not null default 'open'
    check (mode in ('open', 'invite', 'closed')),
  invite_code text,
  updated_at timestamptz not null default now()
);

insert into submission_settings (id, mode)
  values (1, 'open')
  on conflict (id) do nothing;

create table if not exists track_submissions (
  id uuid primary key,
  artist_name text not null,
  title text not null,
  mood text not null,
  note text,
  contact_email text,
  original_filename text not null,
  audio_pathname text not null unique,
  audio_url text,
  audio_size_bytes bigint,
  audio_content_type text not null,
  cover_pathname text unique,
  cover_url text,
  cover_size_bytes bigint,
  duration_seconds double precision,
  rights_confirmed boolean not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  slug text unique,
  published_title text,
  published_artist text,
  published_mood text,
  published_note text,
  ip_hash text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

create index if not exists track_submissions_status_created_idx
  on track_submissions (status, created_at desc);

create table if not exists submission_rate_events (
  id bigserial primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists submission_rate_events_ip_created_idx
  on submission_rate_events (ip_hash, created_at desc);
