# Online Backend Phase 1 — Implementation Plan

Spec: `docs/superpowers/specs/2026-12-17-online-multiplayer-backend-design.md`

Execution method: subagent-driven with narrow briefs; main agent integrates and verifies.
All backend files live under `server/` in this repo. C# must stay beginner-readable.

## Tasks

- [x] **0. SDK setup (main agent)** — install .NET 10 SDK to `~/.dotnet` with `dotnet-install.sh`,
      confirm `dotnet --version` prints a 10.x SDK, create solution layout under `server/`.
- [x] **1. Word export + GameCore (subagent)** — `scripts/export-words.mjs` → `GameCore/Data/words.json`
      embedded resource; plain C# classes Constants, WordPair, Words, GameTypes (Role enum, Settings,
      RoleAssignment, WordChoice, Deal, RoundEntry, WinState, PlayerTotals...), Scoring, Deal,
      Voting. Port all deal/voting/scoring tests from Vitest to xUnit with seeded RNG; add word
      integrity tests. `dotnet test` green.
- [x] **2. Server (subagent)** — ASP.NET Core Minimal APIs + SignalR:
      room store, room state machine, personalization, hub `JoinRoom`, endpoints, cleanup service,
      CORS, rate limiter, options, JSON error shape. `Server.Tests`: state-machine unit tests +
      WebApplicationFactory HTTP/SignalR integration tests (full games, revote, mrwhite guess,
      privacy, reconnect, rate limit, CORS). `dotnet test` green.
- [x] **3. Test client + docs (subagent)** — `server/wwwroot/test.html` multi-tab client,
      `scripts/online-smoke.mjs` Playwright smoke, `server/README.md` (run + C# tour),
      `docs/online-protocol.md` contract.
- [x] **4. Integration verification (main agent)** — full `dotnet test`, build, run server,
      run smoke script, review for privacy leaks/beginner readability, fix issues.
- [x] **5. Final** — git status clean of junk, summary of what was built and how to run.

## Notes

- If Playwright browser binary missing, use the existing repo setup (`npm run screenshots` used
  `CHROMIUM_PATH` override); smoke script should read `CHROMIUM_PATH` like the existing screen
  script. If a browser cannot be launched, fall back to an HTTP + SignalR Node/.NET verification
  and document it.
- Don't modify offline app source (`src/`), only add scripts/docs/server.
- Commit at the end with a descriptive message.
