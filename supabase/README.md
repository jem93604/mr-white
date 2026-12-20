# Supabase Persistence Setup

The .NET 10 backend talks to Supabase using its REST APIs (PostgREST `/rest/v1/*` and GoTrue `/auth/v1/*`) via `HttpClient`. No extra NuGet or npm packages are required, and the `service_role` key stays strictly server-side.

## 1. Create the schema

1. Open your Supabase project → **SQL Editor**.
2. Paste and run [`migrations/0001_initial_schema.sql`](migrations/0001_initial_schema.sql).

This creates:
- `public.profiles` — player display names linked to `auth.users`
- `public.online_matches` & `public.online_match_entries` — immutable online match history
- `public.player_leaderboard` — view recomputed from `online_match_entries`
- `public.active_rooms` — active online room snapshots surviving server restarts
- `public.offline_backups` — per-account backups of offline pass-and-play roster, settings, rounds, and used words

## 2. Enable anonymous sign-ins

In Supabase Dashboard → **Authentication** → **Providers** (or **Sign In / Providers**), enable **Allow anonymous sign-ins** so players can opt into a persistent guest cloud profile without email/password.

## 3. Configure environment variables on the backend (Render / local)

```bash
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
SUPABASE_ANON_KEY=<your-anon-key>
SUPABASE_ENABLED=true
```

When these are unset, the server runs cleanly with in-memory rooms and `GET /api/persistence/status` returns `{ "enabled": false }`.
