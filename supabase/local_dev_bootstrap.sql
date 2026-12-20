-- Local PostgreSQL dev bootstrap (NOT for production Supabase!).
-- Provides the minimal `auth` schema, `auth.users` table, and `auth.uid()`
-- helper referenced by `migrations/0001_initial_schema.sql` so all Supabase
-- migrations apply verbatim against a standalone local `psql` database.

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  is_anonymous boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
