# Mr. White Online — Multi-Device Backend (Phase 1) Design

Date: 2026-12-17
Status: approved by user (autonomous execution authorized)

## Goal

Add an online, one-phone-per-player mode to the existing offline pass-and-play Mr. White app,
without touching the offline flow. Phase 1 delivers a .NET backend, tests, a protocol contract,
and a throwaway browser test client. React/Capacitor integration is Phase 2.

Learning goal: the user is new to C#, so the server code favours plain classes, explicit loops,
small files and comments over framework cleverness. No MediatR, AutoMapper, records, source
generators, or extra abstraction layers.

## Stack

- .NET 10 SDK (fresh install to `~/.dotnet` via `dotnet-install.sh`; repo-local `server/`).
- ASP.NET Core Minimal APIs for commands, SignalR for server→client state pushes.
- In-memory singleton room store; no database. A `BackgroundService` cleans idle rooms.
- xUnit tests; Playwright smoke test reusing the repo's existing Playwright setup.

## Layout

```
server/
  MrWhite.slnx
  GameCore/               pure rules library (port of src/logic/{deal,voting,scoring}.ts)
  GameCore.Tests/         ported unit tests + word-list integrity tests
  Server/                 Minimal APIs, SignalR hub, rooms, hardening
  Server.Tests/           room state-machine unit tests + HTTP integration tests
  Server/wwwroot/test.html  throwaway multi-tab test client
scripts/export-words.mjs  exports src/data/words.ts to server/GameCore/Data/words.json
```

`src/data/words.ts` remains the single source of truth for words. The JSON file is generated and
embedded in `GameCore`; a test verifies 125 pairs, unique words, no identical pairs.

## Identity and rooms

- `POST /api/rooms` `{ name, settings }` → `{ roomCode, playerId, token }`; creator is host.
- `POST /api/rooms/{code}/join` `{ name }` → same shape; 404 unknown room, 409 not in lobby or full.
- `playerId` is a server GUID; `token` is 32 random bytes base64url, stored on the server player
  record and sent by the client on every command as `X-Player-Token`.
- Names trimmed, 1–20 chars, non-empty; duplicate names allowed (ids are authoritative).
- Room codes: 4 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, retried on collision.
- Settings defaults: 6 players / 1 Undercover / 1 Mr. White / category `All`;
  validation identical to `validateSettings` (3–12 players, Undercover 0–3, Mr. White 0–2,
  at least 1 special, civilians outnumber specials, category valid).
- Host is the creator; host role persists across disconnects. No host transfer in Phase 1.
- **Reconnect:** SignalR client connects to `/hubs/game` then invokes `JoinRoom(roomCode, token)`.
  Server attaches the connection to the player, marks connected and pushes their state. A player
  may have multiple connections. Disconnect removes the connection; the player is marked
  disconnected only when none remain. Test client stores token in `sessionStorage` per tab.
- **Cleanup:** every minute, remove rooms with zero connected players for 10 minutes, or no
  activity for 60 minutes. Cleanup constants live in one config/options class.
- `restart` (host, results phase) returns the room to lobby with the same players and settings.

## Game state machine

Phases: `lobby → dealing → discussion → voting → elimination → (mrwhite-guess) → results`,
with `discussion` looping between rounds and `mrwhite-guess` returning to discussion or results.

1. **Lobby**: host can edit settings; players join until `playerCount`. Host `start` requires
   joined player count to equal `playerCount` (extra joins rejected once full).
2. **Dealing**: `dealRound` with a per-room RNG and per-room used word list. Each player sees only
   their own role and word (`civilian` → civilian word, `undercover` → undercover word,
   `mrwhite` → no word). Players send `card-seen`; when every player has seen their card, the
   server moves to discussion automatically.
3. **Discussion**: round number and starter (`activeStarter` from ported voting logic). Host
   `open-voting` moves to voting.
4. **Voting**: each living player casts/updates one vote for another living player (not self).
   When every living player has voted, tally. Unique top → eliminated → elimination phase.
   Tie for top → votes are cleared and voting reopens restricted to the tied candidates (revote
   rounds repeat until a unique top). Eliminated players stay connected as spectators and cannot
   vote.
5. **Elimination**: eliminated player's role is revealed publicly (and to the player). Host
   `continue`:
   - eliminated player is Mr. White → `mrwhite-guess`;
   - else `checkWin`: win → `results`; no win → next `discussion` (starter via `activeStarter`).
6. **Mr. White guess**: only the eliminated Mr. White may `guess`. Server compares the guess
   trimmed and case-insensitively to the civilian word. Correct → `guessWin` → `results`.
   Wrong → `checkWin`: win → `results`; else next `discussion`.
7. **Results**: reveal all roles, both words, outcome, reason, per-player points. Host `restart`
   → lobby.

Every command validates phase, actor (host / alive / eliminated Mr. White), and targets before
mutating; failure returns 4xx `{ "error": "readable message" }` with no state change.

Note on Mr. White elimination: per existing rules, a voted-out Mr. White always gets the guess
before the win check decides anything; `checkWin` runs only after a wrong guess.

## Protocol and privacy

- REST commands, SignalR pushes only (hub has one client method: `JoinRoom`).
- All command endpoints accept JSON; token in `X-Player-Token`.
- `StateMessage` is a full personalized snapshot sent to each connected player from the hub
  context after every mutation; `version` increments per room mutation and clients ignore older
  versions.
- Public view: roomCode, version, hostId, settings, phase, roundNumber, starterId, players
  (`id, name, isHost, isAlive, isConnected, hasSeenCard`), voting state (who has voted, revote
  candidate ids, yourVote is private inside `you`), elimination reveal (`eliminatedPlayerId,
  role`), guess state (only whether guessing is pending, never the guess), results (outcome,
  reason, words, entries with roles/points).
- `you` block: playerId, role, word (null in lobby and always null for Mr. White — words are
  revealed publicly only in Results), isAlive, hasSeenCard,
  yourVote, canAct flags for the UI (isHost, canStart, canOpenVoting, canVote, canContinue,
  canGuess, canRestart), pending guess target info.
- Privacy invariants tested: before results, no player's payload contains another player's role
  or word, and Mr. White's payload contains no words. During elimination/guess only the
  eliminated role is public; words stay hidden until results.

## Hardening

- CORS policy from config `AllowedOrigins`, default: `http://localhost:5173`,
  `http://localhost:4173`, `https://localhost` (Capacitor Android), `capacitor://localhost`.
  Credentials allowed (required by SignalR).
- Built-in ASP.NET Core rate limiter, partitioned by client IP, fixed window:
  room create 5/min, join 20/min, other room commands 120/min, hub negotiate 60/min.
  429 returns JSON `{ "error": "Too many requests. Please wait a moment." }`.
- Request bodies validated; malformed JSON → 400. Global exception handler → generic 500.
- Test page served from `wwwroot` at `/test.html` (same origin, no CORS needed).

## Testing and verification

- `dotnet test server/MrWhite.slnx`:
  - `GameCore.Tests`: ported deal/voting/scoring cases + word-list integrity.
  - `Server.Tests`: deterministic state-machine tests (injectable RNG seed) and
    `WebApplicationFactory` HTTP integration tests for full games: civilian win, parity win, tie
    revote, Mr. White correct and wrong guesses, settings validation, join errors, reconnect via
    SignalR, privacy assertions, rate limiting, CORS headers.
- `scripts/online-smoke.mjs`: Playwright opens multiple tabs of `/test.html`, plays a game
  through dealing/discussion/voting/mrwhite-guess/results against a real server, checks each
  player only sees their own card.
- `server/README.md`: run/test instructions, guided C# tour tied to real files, protocol summary.
  `docs/online-protocol.md`: endpoint and payload reference for Phase 2 client work.

## Out of scope for Phase 1

- React/Capacitor app changes, `@capacitor/preferences` integration, online leaderboard/history,
  database persistence, host migration, timers, spectating outside the room, accounts.
