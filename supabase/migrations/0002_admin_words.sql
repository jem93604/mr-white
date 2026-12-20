-- Mr. White — Phase 1 Admin Word Catalog Schema
-- Run after 0001_initial_schema.sql in the Supabase SQL Editor (or via `supabase db push`).
--
-- Stores managed word pairs so admins can add, edit, deactivate, or delete
-- words from the Backoffice without redeploying the server or app.
-- Built-in words use deterministic UUIDs and can be toggled/restored safely.

create table if not exists public.word_pairs (
  id uuid primary key,
  category text not null check (char_length(trim(category)) between 1 and 40),
  word_a text not null check (char_length(trim(word_a)) between 1 and 40),
  word_b text not null check (char_length(trim(word_b)) between 1 and 40),
  is_builtin boolean not null default false,
  is_active boolean not null default true,
  pack_id uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint word_pairs_distinct_words check (lower(trim(word_a)) <> lower(trim(word_b)))
);

create index if not exists word_pairs_category_idx
  on public.word_pairs (category);

create index if not exists word_pairs_active_idx
  on public.word_pairs (is_active);

-- Row Level Security: public can read active word pairs; writes go through the server service_role key.
alter table public.word_pairs enable row level security;

drop policy if exists "word_pairs_public_read_active" on public.word_pairs;
create policy "word_pairs_public_read_active" on public.word_pairs
  for select using (is_active = true);
