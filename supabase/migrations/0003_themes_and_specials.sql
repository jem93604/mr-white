-- Mr. White — Phase 2 Themes & Festival Specials Schema
-- Run after 0002_admin_words.sql in the Supabase SQL Editor (or via `supabase db push`).

create table if not exists public.themes (
  id uuid primary key,
  name text not null check (char_length(trim(name)) between 1 and 50),
  slug text not null unique check (char_length(trim(slug)) between 1 and 60),
  description text not null default '',
  mode text not null default 'standard' check (mode in ('standard', 'festival')),
  tokens_json jsonb not null default '{}'::jsonb,
  particle_style text not null default 'none' check (particle_style in ('none', 'confetti', 'lanterns', 'snow', 'hearts', 'petals', 'sparks')),
  banner_text text not null default '',
  accent_emoji text not null default '',
  is_builtin boolean not null default false,
  is_active boolean not null default false,
  priority int not null default 0,
  starts_at timestamptz null,
  ends_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists themes_active_priority_idx
  on public.themes (is_active, priority desc);

create table if not exists public.special_packs (
  id uuid primary key,
  title text not null check (char_length(trim(title)) between 1 and 50),
  slug text not null unique check (char_length(trim(slug)) between 1 and 60),
  category text not null check (char_length(trim(category)) between 1 and 40),
  badge_label text not null default 'Special',
  description text not null default '',
  emoji text not null default '',
  accent_color text not null default '#ffc93c',
  theme_id uuid null references public.themes(id) on delete set null,
  is_builtin boolean not null default false,
  is_active boolean not null default true,
  is_featured boolean not null default false,
  starts_at timestamptz null,
  ends_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists special_packs_active_featured_idx
  on public.special_packs (is_active, is_featured desc);

-- Row Level Security: public can read active themes and special packs.
alter table public.themes enable row level security;
alter table public.special_packs enable row level security;

drop policy if exists "themes_public_read" on public.themes;
create policy "themes_public_read" on public.themes
  for select using (true);

drop policy if exists "special_packs_public_read" on public.special_packs;
create policy "special_packs_public_read" on public.special_packs
  for select using (is_active = true);
