# Mr. White Online — Phase 2 React/Capacitor Client Integration Design

Date: 2026-12-17
Status: approved by user ("yea do it")

## Goal

Wire the real React/Capacitor app to the Phase 1 online backend while leaving offline
pass-and-play, leaderboard and history untouched. A player can open Online from the title screen,
create/join a room by code, play through dealing → discussion → voting → elimination /
mr-white-guess → results on their own phone, survive reloads/lock/reconnects with their saved
session, and restart from the lobby.

## Client architecture

- `src/online/onlineTypes.ts` — TypeScript mirrors of the server `PlayerView`, `Settings`, phases,
  roles, outcomes, plus pure helpers: `votingTargets(view)`, `isStaleVersion`, labels.
- `src/online/onlineApi.ts` — base URL = `VITE_ONLINE_API_URL` (trimmed trailing slash, default
  `''` = same origin). Fetch wrappers for health/categories/create/join/getState/commands with
  `X-Player-Token`, `{ error }` parsing (including empty-body malformed-JSON fallback), timeouts.
  Vite dev server proxies `/api` and `/hubs` (ws) to `http://localhost:5080` (override with
  `VITE_DEV_PROXY_TARGET`) so local dev needs no CORS; Capacitor builds set `VITE_ONLINE_API_URL`.
- `src/online/onlineStorage.ts` — saved session `{ roomCode, playerId, token, name }` and display
  name in `@capacitor/preferences` under `mrwhite.onlineSession` / `mrwhite.onlineName`; validates
  stored JSON and swallows corrupt data.
- `src/online/useOnlineGame.ts` — hook owning:
  - restore-on-enter: if saved session, `GET state`; on success open hub + `JoinRoom`; on auth/404
    failure clear session and show entry with a note;
  - `createRoom(name)` / `joinRoom(code, name)` → save session + open hub;
  - hub lifecycle: `withAutomaticReconnect()`, subscribe `StateMessage` before `JoinRoom`, version
    guard, re-invoke `JoinRoom` on `onreconnected`, status `connecting|connected|reconnecting|offline`,
    manual `reconnect()`;
  - `sendCommand(action, body?)` with pending flag, error message from server, and state refresh if
    the hub is down; `leave()` stops the hub, clears Preferences, resets to entry;
  - fetches `GET /api/categories` and loads `name` from Preferences.
- `src/screens/OnlineEntryScreen.tsx` — name + Create room / room-code + Join / back; shows server
  errors and a restore-expired note.
- `src/screens/OnlineGameScreen.tsx` (plus phase subcomponents under `src/screens/online/`):
  header (room code, your name, connection pill, leave control), error banner, phase views:
  - `OnlineLobby` — code, join count, roster with host/connected/seen badges, host settings edit
    form (playerCount / undercoverCount / mrWhiteCount / category from API) + save + Start;
  - `OnlineDealing` — pass-card style own card: tap to reveal, role + own word (Mr. White: "No
    word"), "I've seen my card" (`card-seen`), seen progress; hides card when app goes to
    background/tab hidden, matching offline phone behavior;
  - `OnlineDiscussion` — round, starter, alive/out lists, host Open voting;
  - `OnlineVoting` — eligible targets = other living players (revote: only candidates, minus self),
    tap to vote/change, show own vote highlight, voters progress;
  - `OnlineElimination` — public eliminated player + role reveal, host Continue;
  - `OnlineMrWhiteGuess` — guesser text input + submit when `you.canGuess`, otherwise waiting;
  - `OnlineResults` — outcome/reason, both words, all entries with names/roles/points, host Back to
    lobby.
  Every controls honours `you.can*` flags; commands disabled while pending; result saving to the
  local offline leaderboard is out of scope (online history/leaderboard is a later phase).
- `src/App.tsx` — new screen `'online'`, `onOnline` from `TitleScreen`; online session presence
  check on load so the title button reads "Play online" or "Resume online". Offline back/hide
  behavior unchanged; online back button returns to entry/title without dropping the saved
  session mid-game (or leaves room explicitly via Leave).
- `vite.config.ts` — dev proxy for `/api` and `/hubs`; generated service worker skips `/api/` and
  `/hubs/` so online responses are never served from the offline cache.
- Dependencies: add `@microsoft/signalr`; reuse `@capacitor/preferences`, `@capacitor/app`,
  existing components (`GameButton`, `RoleIcon`, `Avatar`) and CSS tokens/classes; add only the
  CSS needed for online screens, with existing reduced-motion rules.

## Testing

- Vitest pure tests: session parse/validation, version guard, voting target filtering (normal and
  revote/self exclusion), result/role labels, API URL normalization/error fallback.
- Existing offline tests stay green (`npm test`).
- `scripts/online-app-smoke.mjs`: Playwright opens separate browser contexts (isolated
  Preferences/localStorage) for 4 player phones against a real backend (chosen free port) through
  a Vite dev server using the proxy; plays create → join → host settings change → deal/privacy
  check (each page sees only own role/word) → mark seen → reload mid-game reconnect with same card
  → discussion → voting with a deliberate tie revote → continue → results → restart to lobby;
  asserts no unexpected console/page errors. A second short run covers Mr. White elimination +
  wrong guess or correct guess if cheap (at least server tests already cover the rule).
- `npm run build` + `npm test` + existing `node scripts/online-smoke.mjs` + `dotnet test`.
- Verification note (2026-12-17): `npm test` (208 tests), `npm run build`,
  `node scripts/online-app-smoke.mjs` (multiple seeded/random runs including a host-Undercover
  round), `node scripts/online-smoke.mjs` and `dotnet test server/MrWhite.slnx` (89 tests) all
  passed; real-device/Capacitor serving and production HTTPS/CORS remain unverified.

## Out of scope

- Online leaderboard/history persistence, accounts, host migration, real Android device build
  verification (documented as unverified like Phase 1's device notes).
