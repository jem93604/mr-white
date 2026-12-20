-- Mr. White — Supabase PostgreSQL Schema
-- Run this SQL in the Supabase SQL Editor (or via `supabase db push`).
--
-- The .NET 10 backend talks to Supabase using the `service_role` key so all
-- writes to matches, leaderboard data, room snapshots, and backups remain
-- server-authoritative. Row Level Security (RLS) is enabled on every table
-- so direct anonymous browser access cannot tamper with records.

-- 1. Persistent player profiles linked to Supabase Auth (anonymous or upgraded users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 20),
  is_anonymous boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Completed online matches (immutable record of every finished game)
create table if not exists public.online_matches (
  id uuid primary key,
  room_code text not null check (char_length(room_code) between 1 and 16),
  played_at timestamptz not null default now(),
  outcome text not null check (outcome in ('civilians', 'undercover', 'mrwhite')),
  reason text not null check (reason in ('specials-eliminated', 'parity', 'mrwhite-guess')),
  civilian_word text not null,
  undercover_word text not null,
  category text not null,
  player_count int not null check (player_count between 1 and 12)
);

create index if not exists online_matches_played_at_idx
  on public.online_matches (played_at desc);

-- 3. Per-player entries for each completed online match
create table if not exists public.online_match_entries (
  id uuid primary key,
  match_id uuid not null references public.online_matches(id) on delete cascade,
  account_id uuid references public.profiles(id) on delete set null,
  player_name text not null check (char_length(trim(player_name)) between 1 and 20),
  role text not null check (role in ('civilian', 'undercover', 'mrwhite')),
  points int not null check (points >= 0),
  won boolean not null
);

create index if not exists online_match_entries_match_id_idx
  on public.online_match_entries (match_id);

create index if not exists online_match_entries_account_id_idx
  on public.online_match_entries (account_id)
  where account_id is not null;

-- 4. Global leaderboard view (always recomputed from match entries — never drifts)
create or replace view public.player_leaderboard as
with grouped as (
  select
    coalesce(e.account_id::text, 'name:' || lower(trim(e.player_name))) as player_key,
    e.account_id,
    e.player_name,
    e.role,
    e.points,
    e.won,
    m.played_at,
    row_number() over (
      partition by coalesce(e.account_id::text, 'name:' || lower(trim(e.player_name)))
      order by m.played_at desc, e.id desc
    ) as rn
  from public.online_match_entries e
  inner join public.online_matches m on m.id = e.match_id
),
latest_names as (
  select player_key, player_name as display_name
  from grouped
  where rn = 1
)
select
  g.player_key,
  g.account_id,
  ln.display_name,
  sum(g.points)::int as total_points,
  sum(case when g.won then 1 else 0 end)::int as wins,
  count(*)::int as rounds_played,
  sum(case when g.won and g.role = 'civilian' then 1 else 0 end)::int as civilian_wins,
  sum(case when g.won and g.role = 'undercover' then 1 else 0 end)::int as undercover_wins,
  sum(case when g.won and g.role = 'mrwhite' then 1 else 0 end)::int as mrwhite_wins,
  max(g.played_at) as last_played_at
from grouped g
inner join latest_names ln on ln.player_key = g.player_key
group by g.player_key, g.account_id, ln.display_name
order by total_points desc, wins desc, rounds_played asc, lower(ln.display_name) asc;

-- 5. Active online room snapshots (survive server restarts)
create table if not exists public.active_rooms (
  code text primary key check (char_length(code) between 1 and 16),
  version int not null default 1,
  state_json jsonb not null,
  last_activity_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists active_rooms_last_activity_idx
  on public.active_rooms (last_activity_at);

-- 6. Offline pass-and-play cloud backups (one snapshot per authenticated profile)
create table if not exists public.offline_backups (
  account_id uuid primary key references public.profiles(id) on delete cascade,
  schema_version int not null default 1,
  roster_json jsonb not null default '[]'::jsonb,
  settings_json jsonb not null default '{}'::jsonb,
  rounds_json jsonb not null default '[]'::jsonb,
  used_words_json jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security on every table (server uses service_role key).
alter table public.profiles enable row level security;
alter table public.online_matches enable row level security;
alter table public.online_match_entries enable row level security;
alter table public.active_rooms enable row level security;
alter table public.offline_backups enable row level security;

-- Optional read-only policy for authenticated users viewing their own profile/backup
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "offline_backups_select_own" on public.offline_backups;
create policy "offline_backups_select_own" on public.offline_backups
  for select using (auth.uid() = account_id);

-- Public read policies for completed match history / leaderboard (never writable by clients)
drop policy if exists "online_matches_public_read" on public.online_matches;
create policy "online_matches_public_read" on public.online_matches
  for select using (true);

drop policy if exists "online_match_entries_public_read" on public.online_match_entries;
create policy "online_match_entries_public_read" on public.online_match_entries
  for select using (true);
