# Online Client Phase 2 — Implementation Plan

Spec: `docs/superpowers/specs/2026-12-17-online-client-phase2-design.md`

## Tasks

- [x] **0. Setup (main)** — `npm install @microsoft/signalr`, verify build/tests baseline.
- [x] **1. Online core (subagent)** — `onlineTypes.ts` pure helpers + tests, `onlineApi.ts`,
      `onlineStorage.ts`, `useOnlineGame.ts`; vite proxy + SW bypass; `npm test` green.
- [x] **2. Online UI (subagent)** — entry + game screens/phases, Title/App integration, CSS;
      `npm run build` and existing tests green; visual sanity vs existing style tokens.
- [x] **3. E2E + docs (subagent)** — `scripts/online-app-smoke.mjs` multi-context Playwright,
      README/docs updates, run smoke to pass.
- [x] **4. Verification (main)** — npm test, npm run build, online-app smoke, existing online
      smoke, dotnet test; review code; commit (two commits: client code, then smoke/docs if
      convenient).
