-- Listener library: named playlists, daily-rite streak, and New-Drop Alerts.
-- Hearts already live in user_favorites (0007). This migration adds the rest
-- of the signed-in listener state so Hearts, lists, and streak merge across
-- devices. Unsigned-in visitors keep the same data in localStorage.
-- Idempotent (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS): applied by
-- scripts/migrate.mjs on Vercel build / PGLite on boot, like 0012.
-- Do not run by hand against production.

create table if not exists listener_playlists (
  id text primary key,
  user_id text not null,
  title text not null,
  slug text not null unique,
  track_ids text not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists listener_playlists_user_idx
  on listener_playlists (user_id, updated_at desc);

create index if not exists listener_playlists_slug_idx
  on listener_playlists (slug);

alter table user_prefs add column if not exists streak_days text;
alter table user_prefs add column if not exists alerts_opted_in boolean not null default false;
alter table user_prefs add column if not exists alerts_email text;
alter table user_prefs add column if not exists last_visit_at timestamptz;
alter table user_prefs add column if not exists seen_track_ids text;
