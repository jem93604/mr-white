# Mr. White Online — Client Protocol Reference (Phase 2 contract)

This document describes the Phase 1 server exactly as implemented in `server/Server/`.
It is the reference for the Phase 2 React/Capacitor integration.

**The server is authoritative.** Clients render the latest `PlayerView` and send commands; they
never decide who is eliminated, who wins, or how many points anyone gets. Every command response
is just `{ "ok": true }` (or an error); the updated game state always arrives separately as a
`StateMessage` push over SignalR.

---

## 1. Base URL and connection model

- The server is a single ASP.NET Core app (Minimal APIs + SignalR). Choose one base URL, for
  example `http://localhost:5080` for local dev or `https://your-host` in production.
- REST endpoints all live under `/api/...`; the SignalR hub lives at `/hubs/game`.
- The browser test page (`/test.html`) is same-origin, so it uses relative URLs. For the
  Capacitor app, make the base URL configurable (for example a build-time
  `VITE_ONLINE_API_URL` or a setting stored with `@capacitor/preferences`) — do not hardcode
  `localhost`, because a phone's `localhost` is the phone itself.
- Identity is a per-player secret **token** (32 random bytes, base64url). The server returns it
  once when a room is created or joined. Store it on the device and never show/log it.
  `playerId` is a server-generated GUID string and is public inside the room.
- Room codes are 4 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, case-insensitive on input
  (the server trims and uppercases them).
- All request/response JSON uses **camelCase** property names. SignalR JSON is configured with the
  same camelCase naming policy.

### Required headers

| Header | When |
| --- | --- |
| `Content-Type: application/json` | On requests with a JSON body |
| `X-Player-Token: <token>` | On `GET /api/rooms/{code}/state` and on **every** room command (`settings`, `start`, `card-seen`, `open-voting`, `vote`, `continue`, `guess`, `kick`, `leave`, `restart`, `GET state`) |

Create and join do not take a token. Missing token → `401 { "error": "Missing player token." }`;
unknown token for that room → `401 { "error": "Invalid player token." }`.

### Error shape

All domain errors and the rate limiter use a JSON body:

```json
{ "error": "Readable message for the player." }
```

Unexpected exceptions return `500 { "error": "Unexpected server error." }`.
Malformed/unparseable JSON is rejected by ASP.NET Core with `400` and an **empty body** (not the
`{ error }` shape), so clients should fall back to a generic message when the body has no `error`
field. An empty request body where a JSON body is required is treated as `null` (for example
`POST /api/rooms` with no body returns `400 { "error": "Name must be 1-20 characters." }`).

---

## 2. REST endpoints

All endpoints are JSON in / JSON out. `Settings` object shape everywhere:

```json
{ "playerCount": 6, "undercoverCount": 1, "mrWhiteCount": 1, "category": "All" }
```

Validation rules (same as offline `validateSettings`, enforced on create/update):
`playerCount` 3–12, `undercoverCount` 0–3, `mrWhiteCount` 0–2, at least one special
(`undercoverCount + mrWhiteCount >= 1`), civilians strictly outnumber specials
(`playerCount - specials > specials`), and `category` is `"All"` or one of `GET /api/categories`.
Defaults are 6 / 1 / 1 / `All`. **If you send a `settings` object, send all four fields**:
omitted numeric fields become `0` and omitted category becomes `""`, which fails validation.

### `GET /api/health`

- Response `200`: `{ "status": "ok" }`. Not rate limited. Used for readiness checks/smoke tests.

### `GET /api/categories`

- Response `200`:
  ```json
  {
    "categories": ["Food", "Places", "Things", "Animals", "Activities", "Jobs", "Nature", "School and home", "Travel", "Fun"],
    "allCategory": "All"
  }
  ```
- Not rate limited. Use it to populate the category picker; prepend `allCategory` (`"All"`) as the
  default option. Never hardcode the category list in the client.

### `POST /api/rooms` — create room (creator becomes host)

- Body: `{ "name": "Asha", "settings": { ... } }`
  - `settings` may be omitted/null to use defaults (6 / 1 / 1 / All).
  - `name` is trimmed; must be 1–20 characters after trimming. Duplicate names are allowed (ids
    are authoritative).
- Success `201 Created` (with `Location: /api/rooms/{code}`):
  ```json
  {
    "roomCode": "W7WC",
    "playerId": "4c26a29b52c740e38f0611019dc6e59a",
    "token": "yA1OYz6Iz1jCyGRW5HzpVnnLbWzTaB7tUTq-aAuPTC8",
    "state": { /* PlayerView for the host, phase "lobby" */ }
  }
  ```
- Errors: `400` bad name/settings, `429` create rate limit. The room starts in phase `lobby`
  with the host as the only player.

### `POST /api/rooms/{code}/join` — join a lobby

- Body: `{ "name": "Ravi" }`.
- Success `200 OK` with the same shape as create (`roomCode`, `playerId`, `token`, `state`).
- Errors: `400` bad name, `404 Room not found.`, `409 Room is not in the lobby.`,
  `409 Room is full.` (already has `settings.playerCount` players), `429` join rate limit.
- A room can only be joined while in `lobby`. New joiners get a fresh `playerId` and `token`.

### `GET /api/rooms/{code}/state` — fetch current personalized state

- Header: `X-Player-Token`.
- Success `200 OK`: `PlayerView` for that token's player (see §3).
- Errors: `401` missing/invalid token, `404 Room not found.`, `429` command rate limit.
- Used on app start / restore to confirm a saved session is still valid before opening the hub.
  It does **not** mark the player connected and does not bump `version` or room activity.

### `POST /api/rooms/{code}/settings` — host edits lobby settings

- Header: `X-Player-Token` (host).
- Body: `{ "settings": { "playerCount": 5, "undercoverCount": 1, "mrWhiteCount": 0, "category": "Food" } }`
  — note the extra `settings` wrapper compared with create/join.
- Success `200 OK`: `{ "ok": true }`. Pushes a new state to all connected players.
- Errors: `400` invalid settings (or `"Invalid settings."` when the wrapper/settings is missing),
  `401`, `403 Only the host can do that.`, `404`, `409 Settings can only be changed in the lobby.`,
  `409 Player count cannot be lower than the number of players already in the room.`, `429`.

### `POST /api/rooms/{code}/start` — host starts the game

- Header: `X-Player-Token` (host). No body.
- Precondition: phase `lobby`, and the number of joined players equals `settings.playerCount`
  (`you.canStart` is true exactly when both hold for the host).
- Success `200 { "ok": true }`; phase becomes `dealing`; each player receives their private role
  and word; round number becomes `1`; starter is picked (never Mr. White).
- Errors: `401`, `403` not host, `404`, `409 The game has already started.`,
  `409 Need exactly {N} players to start.`, `400` if stored settings somehow fail validation, `429`.

### `POST /api/rooms/{code}/card-seen` — mark own card as seen

- Header: `X-Player-Token`. No body. Any player (not host-only).
- Success `200 { "ok": true }`. When **every** player has marked seen, the server automatically
  moves the room to `discussion` and publishes the state.
- Errors: `409 You can only mark your card during dealing.`,
  `409 You have already seen your card.`, `401`, `404`, `429`.

### `POST /api/rooms/{code}/open-voting` — host opens voting

- Header: `X-Player-Token` (host). No body.
- Precondition: phase `discussion`.
- Success `200 { "ok": true }`; phase becomes `voting`, votes and revote candidates cleared.
- Errors: `401`, `403` not host, `404`, `409 Voting can only be opened during discussion.`, `429`.

### `POST /api/rooms/{code}/vote` — cast or change your vote

- Header: `X-Player-Token` (any living player). Body: `{ "targetId": "<playerId>" }`.
- Preconditions: phase `voting`, voter is alive, target exists and is alive, target is not self,
  and during a revote target is one of `voting.revoteCandidateIds`.
- Success `200 { "ok": true }`. A living player may vote again to change their choice until
  everyone living has voted. When every living player has a vote, the server tallies:
  - unique top count → that player is eliminated (`isAlive=false`), their role is recorded, phase
    becomes `elimination`, votes/revote candidates are cleared;
  - tie for top → votes are cleared, `voting.revoteCandidateIds` is set to the tied players, the
    phase **stays `voting`**, and the revote repeats until a unique top exists.
  Eliminated players stay connected as spectators and can never vote again this game.
- Errors: `409 Voting is not open.`, `409 Eliminated players cannot vote.`,
  `400 Pick a player to vote for.`, `400 That player is not available.`,
  `400 You cannot vote for yourself.`, `400 You can only vote for a tied candidate.`,
  `401`, `404`, `429`.

### `POST /api/rooms/{code}/continue` — host advances past elimination

- Header: `X-Player-Token` (host). No body. Precondition: phase `elimination`.
- Success `200 { "ok": true }`, then:
  - eliminated player is **Mr. White** → phase becomes `mrwhite-guess` (Mr. White gets the guess
    before any win check, even though they are out);
  - otherwise `checkWin` runs: if a side has won → `results`; if not → next `discussion` round
    (`roundNumber + 1`, starter = `activeStarter`: the dealt starter if still alive, otherwise the
    next surviving player in roster order).
- Errors: `401`, `403` not host, `404`, `409 You can only continue after an elimination.`, `429`.

### `POST /api/rooms/{code}/guess` — eliminated Mr. White guesses the word

- Header: `X-Player-Token` (only the eliminated Mr. White; `you.canGuess` is true only for them).
  Body: `{ "guess": "coffee" }`.
- The server trims the guess and compares it case-insensitively with the civilian word.
- Success `200 { "ok": true }`:
  - correct → `results`, `outcome: "mrwhite"`, `reason: "mrwhite-guess"`; the guesser scores 6
    even though eliminated, and any still-surviving Mr. White also scores 6;
  - wrong → `checkWin` runs: a winner → `results` (civilians or undercover/Mr. White parity);
    no winner → next `discussion` round. Votes are always cleared.
- Errors: `409 There is no Mr. White guess right now.`,
  `403 Only the eliminated Mr. White can guess.`, `400 Enter a guess.`, `401`, `404`, `429`.

### `POST /api/rooms/{code}/leave` — leave a room

- Header: `X-Player-Token`. No body.
- Available in any phase.
- Success `200 { "ok": true }`; removes the player from the room and deletes their session score,
  invalidates their token (`401` on subsequent `/state` and command requests), and detaches all of
  their SignalR connections (without emitting `Kicked`).
- If the leaving player was the host, host controls migrate automatically to the earliest-joined
  remaining connected player (or the earliest remaining player if all are disconnected).
- If the room becomes empty, it is removed immediately.
- During active phases, leaving applies the same removal rules as mid-game kick (updates starter,
  clears votes, collapses a broken revote, advances dealing/voting/Mr. White guess, and checks win
  conditions immediately).
- Errors: `401` missing/invalid token, `404 Room not found.`, `429`.

### `POST /api/rooms/{code}/kick` — host removes a player

- Header: `X-Player-Token` (host). Body: `{ "targetId": "<playerId>" }`.
- Preconditions: target exists in the room and target is not the host. Allowed in **any** phase so
  the host can remove disconnected/AFK players who would otherwise stall the game.
- Success `200 { "ok": true }`; removes the player from the room and deletes their session score,
  invalidates their token (`401` on subsequent `/state` and command requests), detaches all of
  their SignalR connections, pushes `Kicked` (`{ "message": "You were removed from the room by the host." }`)
  to those connections, and publishes updated state to the remaining players.
- During active phases:
  - Adds the removed player to `eliminatedIds` and removes them from `votes` (both as voter and
    as target) and `revoteCandidateIds`.
  - Runs win checks immediately when appropriate (preserving Mr. White's guess in `elimination` if
    the eliminated Mr. White is still in the room).
  - Recomputes `starterId` if the starter was removed.
  - Advances `dealing` → `discussion` if all remaining living players have seen their card.
  - Tallies `voting` immediately if all remaining living players have voted; if removing a tied
    candidate leaves ≤ 1 revote candidate, clears the revote and votes so living players vote freely.
  - Advances `mrwhite-guess` (checking win or starting the next round) if the guesser is removed.
  - Excludes removed players from `results.entries` and skips awarding them session score.
- Errors: `401` missing/invalid token, `403 Only the host can do that.`,
  `404 Room not found.` / `404 Player not found.`,
  `400 Pick a player to kick.` / `400 You cannot kick yourself.`, `429`.

### `POST /api/rooms/{code}/restart` — host returns to lobby

- Header: `X-Player-Token` (host). No body. Precondition: phase `results`.
- Success `200 { "ok": true }`; phase becomes `lobby`, round 0, deal/roles/words/elimination/
  results/votes cleared, every player alive again and `hasSeenCard=false`. The same players and
  settings are kept, previously used word pairs are remembered so the next game avoids them, and
  cumulative session scores (`gamesPlayed` and `players[].score`) are preserved.
- Errors: `401`, `403` not host, `404`, `409 You can only restart after the game ends.`, `429`.

---

## 3. `PlayerView` — the state object

`StateMessage` and `GET /api/rooms/{code}/state` both deliver this exact shape. Each player gets
their **own personalized copy**; there is no shared broadcast payload.

```json
{
  "roomCode": "W7WC",
  "version": 17,
  "phase": "voting",
  "hostId": "4c26...e59a",
  "roundNumber": 2,
  "starterId": "9a01...",
  "gamesPlayed": 1,
  "settings": { "playerCount": 5, "undercoverCount": 1, "mrWhiteCount": 1, "category": "All" },
  "players": [
    { "id": "4c26...e59a", "name": "Asha", "isHost": true, "isAlive": true, "isConnected": true, "hasSeenCard": true, "score": 2 }
  ],
  "voting": {
    "votedPlayerIds": ["4c26...e59a"],
    "revoteCandidateIds": [],
    "totalLivingPlayers": 4
  },
  "elimination": null,
  "guess": null,
  "results": null,
  "you": {
    "playerId": "4c26...e59a",
    "isHost": true,
    "isAlive": true,
    "hasSeenCard": true,
    "hasVoted": true,
    "votedFor": "9a01...",
    "role": "civilian",
    "word": "coffee",
    "canEditSettings": false,
    "canStart": false,
    "canMarkCardSeen": false,
    "canOpenVoting": false,
    "canVote": true,
    "canContinue": false,
    "canGuess": false,
    "canRestart": false
  }
}
```

### Top-level fields

| Field | Meaning |
| --- | --- |
| `roomCode` | 4-char room code. |
| `version` | Integer bumped on every room mutation, including connect/disconnect attach/detach. **Ignore any `StateMessage` whose `version` is lower than the last one you have seen.** (Equal versions can happen; accepting them is harmless.) |
| `phase` | One of `lobby`, `dealing`, `discussion`, `voting`, `elimination`, `mrwhite-guess`, `results`. |
| `hostId` | `playerId` of the current host (creator initially; migrates to the earliest-joined connected remaining player, or earliest remaining player, if the host leaves). |
| `roundNumber` | `0` in lobby, `1` after start, increments each time a new discussion round begins. |
| `starterId` | `null` in lobby; otherwise the player who gives the first clue in the current round (dealt starter, or `activeStarter` after eliminations). |
| `gamesPlayed` | Number of games completed in this room session (starts at `0`; increments once when transitioning to `results`; kept across restarts). |
| `settings` | `{ playerCount, undercoverCount, mrWhiteCount, category }`. |
| `players` | Public roster in join order: `{ id, name, isHost, isAlive, isConnected, hasSeenCard, score }`. Contains **no** roles, words, or votes. `isAlive` is false once eliminated; `isConnected` is true when the player has at least one open hub connection; `score` is the player's cumulative session score across games in this room (starts at `0`, removed if kicked). |
| `voting` | `{ votedPlayerIds: string[], revoteCandidateIds: string[], totalLivingPlayers: number }`. `votedPlayerIds` lists living players who have voted (not whom they voted for). `revoteCandidateIds` is non-empty only during a tie revote and restricts targets to those players. `totalLivingPlayers` is the alive count. |
| `elimination` | `null` until an elimination has happened; present during `elimination`, `mrwhite-guess`, and `results` as `{ playerId, role }`, where `role` is `"civilian"`, `"undercover"`, or `"mrwhite"`. This is the only public role reveal before `results`. |
| `guess` | `null` except in `mrwhite-guess`, where it is `{ guesserId }` (the eliminated Mr. White). The guessed text is **never** sent to clients. |
| `results` | `null` except in `results`: `{ outcome, reason, civilianWord, undercoverWord, entries }`. See below. |
| `you` | The viewer's private block — the only place the viewer's own role, word, and vote appear. |

### `results` object

```json
{
  "outcome": "civilians",
  "reason": "specials-eliminated",
  "civilianWord": "coffee",
  "undercoverWord": "tea",
  "entries": [
    { "playerId": "4c26...e59a", "role": "civilian", "points": 2 }
  ]
}
```

- `outcome`: `"civilians"`, `"undercover"`, or `"mrwhite"`.
- `reason`: `"specials-eliminated"` (no specials left → civilians win),
  `"parity"` (special count ≥ civilian count → specials win; outcome is `"undercover"` if any
  Undercover is alive, otherwise `"mrwhite"`), or `"mrwhite-guess"` (eliminated Mr. White guessed
  correctly → outcome `"mrwhite"`).
- `entries`: one row per dealt player (in deal-assignment order, with 0 for non-scorers)
  containing their revealed `role` and `points`.
- Points: civilians win → each **surviving** civilian gets 2; parity win → each surviving
  Undercover gets 4 and each surviving Mr. White gets 6; correct Mr. White guess → the eliminated
  guesser gets 6 plus any surviving Mr. White gets 6; everyone else gets 0. Nobody loses points.

### `you` object

| Field | Meaning |
| --- | --- |
| `playerId` | Viewer's public id. |
| `isHost` | Viewer is the host. |
| `isAlive` | Viewer has not been eliminated this game. |
| `hasSeenCard` | Viewer marked their card seen in the current deal. |
| `hasVoted` | Viewer currently has a vote recorded (during `voting`). Cleared on tally/revote/round change. |
| `votedFor` | Target `playerId` of the viewer's current vote, or `null`. Private to the viewer. |
| `role` | Viewer's role string (`"civilian"`, `"undercover"`, `"mrwhite"`), or `null` before a deal (lobby / after restart). Stays populated through `results` until restart. |
| `word` | Viewer's word for `civilian` or `undercover` from dealing through `results`; `null` for Mr. White **at all times** (even at results — the words are revealed publicly via `results.civilianWord` / `results.undercoverWord`), and `null` in lobby. |
| `canEditSettings` | Host && `lobby`. |
| `canStart` | Host && `lobby` && joined player count == `settings.playerCount`. |
| `canMarkCardSeen` | `dealing` && alive && `!hasSeenCard`. |
| `canOpenVoting` | Host && `discussion`. |
| `canVote` | `voting` && alive (UI must still exclude self and, during revote, non-candidates). |
| `canContinue` | Host && `elimination`. |
| `canGuess` | `mrwhite-guess` && viewer is the eliminated Mr. White. |
| `canRestart` | Host && `results`. |

### Privacy guarantees (tested on the server)

1. Before `results`, a player's payload contains **no other player's role or word**, and
   Mr. White's payload contains no words at all (their own `word` is `null`).
2. `players[]` rows only expose `id, name, isHost, isAlive, isConnected, hasSeenCard, score`.
3. During `elimination` / `mrwhite-guess` / `results`, only the most recently eliminated player's
   role is public via `elimination`; all other roles and both words stay hidden until `results`.
4. Votes are private: publicly only `voting.votedPlayerIds` (who voted, not for whom) is visible;
   the viewer's own choice is only in `you.votedFor`.
5. A Mr. White guess is never echoed back in `guess` or any other field.
6. Tokens are never present in `PlayerView` or any push payload.

---

## 4. Game phases and transitions

```
lobby ──start (host)──▶ dealing ──all card-seen──▶ discussion ──open-voting (host)──▶ voting
                                                                                     │
                                    ┌──────────── all living voted, unique top ───────┘
                                    ▼
                               elimination ──continue (host)──┬─▶ mrwhite-guess
                                    ▲                          │       │
                                    │                          │       ├─ correct guess ─▶ results
                                    │                          │       └─ wrong guess + no win ─▶ discussion
                            voting (revote on tie)             ├─ win check passed ─▶ results
                                                               └─ no winner ─▶ discussion
results ──restart (host)──▶ lobby
```

Key rules:

- **Settings / host:** a host's role persists across disconnects and elimination; if the host
  leaves, host controls migrate to the earliest-joined connected remaining player (or earliest
  remaining player if none are connected).
- **Dealing:** roles are shuffled; the starter is any non-Mr. White player. Each player privately
  triggers `card-seen`; when all have, phase moves to `discussion` automatically.
- **Voting:** only living players vote, for another living player. One vote per living player;
  a voter may change their vote while voting is open. A tie triggers a revote restricted to the
  tied candidates (votes cleared, phase remains `voting`) until a unique top exists.
- **Mr. White elimination:** when the voted-out player is Mr. White, `continue` always opens the
  guess first; `checkWin` only runs if the guess is wrong.
- **Discussion loop:** after `continue` (non-Mr. White) or a wrong Mr. White guess with no winner,
  the next discussion round begins with `roundNumber + 1` and the next surviving starter.
- **Restart:** host returns everyone to `lobby` with the same roster/settings; roles are cleared
  until the next `start`.

---

## 5. SignalR hub

- URL: `/hubs/game` (for example `http://localhost:5080/hubs/game`). Negotiate is at
  `/hubs/game/negotiate`.
- JSON protocol, camelCase property names. No auth header/cookie is needed for the hub itself;
  the player's identity is the token passed to `JoinRoom`.
- **Server → client events:**
  - `StateMessage`, with one argument: the personalized `PlayerView`.
  - `Kicked`, with one argument: `{ "message": "You were removed from the room by the host." }` (sent to all hub connections of a kicked player before they are detached; those connections will no longer receive `StateMessage`).
- **Client → server method:** `JoinRoom(roomCode, token)` → returns
  `{ "ok": true, "error": null }` or `{ "ok": false, "error": "..." }`:
  - `"Room not found."` — unknown/cleaned-up room code (or room expired);
  - `"Invalid player token."` — token does not belong to a player in that room.
  On failure the failure object is returned normally (not a thrown hub error) and the connection
  is left unattached. On success the connection is attached to the player, the player is marked
  connected, the room `version` increments, and the server immediately publishes fresh state to
  every connected player in the room (including this one).
- **Multiple connections:** one player may have several hub connections (for example two tabs or
  two devices with the same token). Each connection receives the same personalized pushes. The
  player is shown as `isConnected: false` only after **all** their connections close. A connection
  close detaches only that connection and publishes fresh state.
- **Reconnect flow:** build the connection with `withAutomaticReconnect()`. A reconnected socket
  has a new connection id, so in `onreconnected` you **must call `JoinRoom(roomCode, token)`
  again**. Also handle `onreconnecting` (show "Reconnecting…") and `onclose` (offer manual
  reconnect). If `JoinRoom` fails because the room/token is gone, clear the saved session and
  return to the entry screen.
- **Restore on launch:** if a saved session exists, `GET /api/rooms/{code}/state` with the saved
  token first; if it succeeds, connect the hub and `JoinRoom`; if it fails (401/404), clear the
  saved session and show the entry screen. Subscribe to `StateMessage` before invoking `JoinRoom`.
- **Ordering:** ignore any `StateMessage` with `version < lastSeenVersion`. Apply state only from
  `StateMessage`/`GET state`, not from command responses.
- **Commands over REST, pushes over SignalR:** after a REST command succeeds, wait for the
  `StateMessage` push to update the UI. If the hub connection is down, the REST command still
  changes server state; re-fetch `GET state` or re-`JoinRoom` after reconnecting.
- **Rate limiting on the hub:** the hub endpoint is covered by the `hub` policy (see §7).

---

## 6. CORS and Capacitor origins

CORS is configured from the `AllowedOrigins` array in `server/Server/appsettings.json`:

```json
"AllowedOrigins": [
  "http://localhost:5173",
  "http://localhost:4173",
  "https://localhost",
  "capacitor://localhost"
]
```

The policy is `WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()`.
`AllowCredentials` is required by SignalR. Requests from other origins get no
`Access-Control-Allow-Origin` header and browsers block them. If `AllowedOrigins` is missing/empty
the code falls back to `http://localhost:5173` only.

- `http://localhost:5173` (Vite dev) and `http://localhost:4173` (Vite preview) are for web dev.
- Capacitor WebView origins: Android Capacitor serves the app from `https://localhost` (and some
  configurations use `http://localhost`), iOS uses `capacitor://localhost`. Those origins are
  already listed. If you change the Capacitor scheme/hostname or deploy the web app elsewhere, add
  the exact origin(s) to `AllowedOrigins` (in `appsettings.json`, an environment-specific
  `appsettings.Production.json`, or environment variables like `AllowedOrigins__0`).
- The test page at `/test.html` is served by the same server, so it needs no CORS.
- If a native/WebView build points at a LAN HTTP server, remember Android blocks cleartext HTTP by
  default; use HTTPS or configure cleartext/network security for development only.

---

## 7. Rate limits, cleanup, and persistence

### Rate limits

ASP.NET Core's built-in fixed-window limiter, **per client IP**, 1-minute window, no queue.
Exceeding a limit returns `429` with `{ "error": "Too many requests. Please wait a moment." }`.

| Policy | Default | Applies to |
| --- | --- | --- |
| `create` | 5 / min | `POST /api/rooms` |
| `join` | 20 / min | `POST /api/rooms/{code}/join` |
| `command` | 120 / min | `GET /api/rooms/{code}/state` and every room command (`settings`, `start`, `card-seen`, `open-voting`, `vote`, `continue`, `guess`, `kick`, `leave`, `restart`) |
| `hub` | 60 / min | `/hubs/game` (negotiate/connect/poll requests) |

Values are configurable under `RateLimits` in `appsettings.json` (`CreatePerMinute`,
`JoinPerMinute`, `CommandPerMinute`, `HubPerMinute`) or via environment variables such as
`RateLimits__CommandPerMinute`. All players behind one NAT/proxy share the same IP bucket; when
deployed behind a reverse proxy, forward the real client IP (the app currently reads
`RemoteIpAddress` directly).

### Room cleanup

All rooms live in memory in a singleton `RoomManager`; there is **no database**. A background
`RoomCleanupService` (`BackgroundService`) sweeps immediately on startup and then every
`RoomCleanup:SweepIntervalSeconds` (default 60 s), removing a room when either:

- it has **zero connected players** and has been inactive for `EmptyRoomGraceMinutes`
  (default 10 minutes), or
- it has had **no activity at all** for `IdleRoomMinutes` (default 60 minutes).

Activity is updated on room creation, joins, successful commands, and hub attach/detach.
A removed room's code returns `404 Room not found.` and saved sessions must be discarded.
Restarting the server also clears all rooms/tokens, so clients should handle both `404` and hub
`JoinRoom` failure by returning to the entry screen.

---

## 8. Test page (`/test.html`)

A throwaway vanilla-JS client is served from `server/Server/wwwroot/test.html` with the SignalR
browser client vendored at `server/Server/wwwroot/signalr.min.js`. Use it to learn the protocol
and to test by hand:

1. Start the server: `dotnet run --project server/Server --urls http://localhost:5080`.
2. Open `http://localhost:5080/test.html` in several tabs (one tab = one player).
3. In one tab, enter a name and adjust host settings, then click **Create room**.
4. In the other tabs, enter a name and the room code, then click **Join room**.
5. The host starts the game; each tab shows only its own card. Reloading a tab restores its
   session from `sessionStorage`; **Leave / forget this tab** clears it.

The page stores `{ roomCode, playerId, token, name }` in per-tab `sessionStorage`, connects to
`/hubs/game`, calls `JoinRoom`, listens for `StateMessage`, ignores lower `version`s, and
re-invokes `JoinRoom` on `onreconnected`. Every screen shows the raw latest state under
**Raw state**. For Playwright debugging, `body[data-phase]` holds the current phase (or `entry`),
and controls expose stable `data-testid` attributes: `name-input`, `create-btn`,
`join-code-input`, `join-btn`, `settings-player-count`, `settings-undercover`,
`settings-mrwhite`, `settings-category`, `save-settings-btn`, `start-btn`, `card-seen-btn`,
`open-voting-btn`, `vote-btn` (`data-player-id`), `continue-btn`, `guess-input`, `guess-btn`,
`restart-btn`, `leave-btn`, `error-banner`, plus state readouts such as `room-code`,
`lobby-count`, `your-card` (`data-role`), `card-word`, `seen-count`, `round-number`,
`starter-name`, `voted-count`, `elimination-result` (`data-player-id`, `data-role`),
`results-table`, `result-row`, `result-points`, `points-total`, `civilian-word`,
`undercover-word`, `connection-status` (`data-status`).

---

## 9. Phase 2 client implementation notes (React/Capacitor)

The real app now implements the online flow in place of the earlier outline:

- **Files:** `src/online/onlineTypes.ts` (mirrors of `PlayerView`, settings, phases, roles,
  outcomes), `onlineLogic.ts` (`votingTargets`, stale-version guard, labels, session parsing),
  `onlineApi.ts` (base URL and fetch wrapper for health/categories/create/join/state/commands),
  `onlineStorage.ts` (`@capacitor/preferences`), and `useOnlineGame.ts` (session restore, hub
  lifecycle, commands). UI lives in `src/screens/OnlineScreen.tsx`,
  `OnlineEntryScreen.tsx`, `OnlineGameScreen.tsx`, the phase components under
  `src/screens/online/` (`OnlineLobby`, `OnlineDealing`, `OnlineDiscussion`, `OnlineVoting`,
  `OnlineElimination`, `OnlineMrWhiteGuess`, `OnlineResults`) and `src/online.css`, wired into
  `src/App.tsx` and `src/screens/TitleScreen.tsx`.
- **Hook (`useOnlineGame`):** on mount loads the saved name/session and categories; a saved
  session is revalidated with `GET /api/rooms/{code}/state`, then the hub is built with
  `withAutomaticReconnect()`, `StateMessage` is subscribed before `JoinRoom`, stale versions
  are ignored, and `onreconnected` invokes `JoinRoom` again. `onreconnecting`/`onclose` drive
  the connection pill and manual Reconnect. Commands are REST calls; if the hub is down the
  hook re-fetches state after a successful command. `leave()` stops the hub, clears the saved
  session and returns to the entry screen. Online results are **not** persisted to the
  offline leaderboard/history (offline pass-and-play storage is untouched).
- **Storage keys:** `@capacitor/preferences` holds `mrwhite.onlineSession`
  (`{ roomCode, playerId, token, name }` JSON) and `mrwhite.onlineName`. Tokens are never
  displayed or logged. Corrupt/missing values are ignored; a `401`/`404` during restore clears
  the session and shows the entry screen with an expired note.
- **Resume-on-title flow:** the title screen checks for a saved session and labels the button
  **Play online** or **Resume online**. Opening the online screen with a saved session
  automatically revalidates it and rejoins the current phase (e.g. mid-game discussion).
  Backing out of the online screen keeps the saved session so Resume still works; **Leave
  room** clears it explicitly. On web, Preferences uses `localStorage`, so one browser profile
  holds one session — use separate profiles/devices per player.
- **Dev proxy and env vars:** `vite.config.ts` proxies `/api` and `/hubs` (WebSocket) to
  `VITE_DEV_PROXY_TARGET` (default `http://localhost:5080`). Non-proxied/production builds set
  `VITE_ONLINE_API_URL` (trimmed trailing slash, default `''` = same origin). The generated
  offline service worker skips `/api/` and `/hubs/` so online responses are never served from
  the offline precache.
- **CORS/device caveats:** cross-origin builds need their exact origin in `AllowedOrigins`
  (Android Capacitor `https://localhost`/`http://localhost`, iOS `capacitor://localhost`, or a
  custom origin). A Capacitor build must set `VITE_ONLINE_API_URL` to a reachable HTTPS server
  (not `localhost` on a phone) because Android blocks cleartext HTTP by default. Real Android
  device/Capacitor build serving and production HTTPS/CORS origin setup are not yet verified.
- **Verification:** `node scripts/online-app-smoke.mjs` drives the real client in four isolated
  Playwright browser contexts against a compiled server started from `server/Server` through
  the Vite dev proxy (settings validation, deal privacy, reload/resume, tie revote, two
  eliminations, results, restart, leave). `node scripts/online-smoke.mjs` still covers the
  `/test.html` protocol test page; server rules are covered by `dotnet test server/MrWhite.slnx`
  and client logic/API/storage by `npm test`.

## Not covered in Phase 1

Accounts, database persistence across server restarts, turn timers, spectators
outside the room, online leaderboard/history, and push notifications are out of scope.
