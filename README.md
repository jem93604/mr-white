# Mr. White — secret agent party game

A small offline pass-and-play party game for 3–12 players on one phone. Most players are
Civilians with the same secret word, some are Undercover with a similar word, and Mr. White gets
no word at all. Players deal their cards, discuss clues round by round, and vote one player out
at a time; each voted-out card is revealed publicly, and the game ends when a side wins. Built
with Vite + React + TypeScript, styled with plain CSS, and packaged as an Android app with
Capacitor. The pass-and-play mode works completely offline with no accounts; **Play online** adds
a .NET 10 + SignalR multiplayer backend hosted on Render with the web app on Vercel.

## How a game runs

1. **Deal** — pass the phone around; each player privately flips their card.
2. **Discussion** — the starter gives the first clue, then everyone gives one clue each.
3. **Vote** — the group talks it out and the phone holder taps the player voted out.
4. **Reveal** — that player's role is shown to everyone. A voted-out Mr. White gets one guess at
   the Civilians' word: correct means Mr. White wins immediately, wrong means play continues.
5. **Win check** — Civilians win when every special is out. If surviving specials equal or
   outnumber surviving Civilians, the specials win (Undercover if any Undercover is alive,
   otherwise Mr. White).
6. Otherwise the next discussion round begins. When a side wins, the final screen shows every
   role and saves the round to the leaderboard.


## Online multiplayer

Online mode is wired into the React/Capacitor app: from the title screen tap **Play online**
to create a room or join one by its 4-character code (or shareable `?room=XXXX` link / lobby QR
code), then play lobby → deal → discussion → voting → elimination/results on each player's own
phone. A saved session makes the title button read **Resume online**; tapping it revalidates the
saved room and rejoins its current phase. The offline pass-and-play game, leaderboard and history
described in this README are unchanged.

### Online features
- **Shareable invite links (`?room=XXXX`)** — opening an invite URL jumps straight to the Join form
  prefilled with the room code (without clobbering a saved session for a different room), then
  strips `room` from the URL bar.
- **Lobby QR code** — `InviteQrCode.tsx` renders a scannable QR code for the invite link alongside
  the copy-link button.
- **Session scoreboard** — cumulative points (`gamesPlayed`, `players[].score`) persist across
  restarts inside the same room and are shown in both Lobby and Results.
- **Host kick & AFK removal** — hosts can remove players in the lobby or mid-game
  (`POST /api/rooms/{code}/kick`) during dealing, discussion, voting, and Mr. White's guess; the
  server purges their connections, emits a SignalR `Kicked` event so they return to the entry screen
  immediately, clears their votes, advances stalled phases, and checks win conditions.
- **Leave room & host migration** — `POST /api/rooms/{code}/leave` removes the player on the
  server, deletes empty rooms immediately, and migrates host controls to the earliest-joined
  connected remaining player (or earliest remaining player) if the host leaves.
- **Sound effects & haptics** — synthesized Web Audio API sound effects (`src/sound.ts`) with a
  persisted mute toggle (`mrwhite.soundEnabled`) and Capacitor Haptics on joins, kicks, flips,
  votes, eliminations, and wins.
- **Fresh web deploys** — the generated Service Worker (`dist/sw.js`) uses **network-first**
  navigation with offline `./index.html` fallback and `{ updateViaCache: 'none' }` registration so
  returning browsers don't get stuck on stale bundles.

The backend is a separate .NET 10 server under `server/` with JSON REST commands, a SignalR
hub at `/hubs/game` that pushes personalized state (`StateMessage`, `Kicked`), and an in-memory room
store. See [`server/README.md`](server/README.md) and the protocol reference
[`docs/online-protocol.md`](docs/online-protocol.md).

### Production deployment
- **Frontend (Vercel):** `https://impostor-nine-gray.vercel.app`
- **Backend (Render, Docker):** `https://mr-white-server.onrender.com` — configured via
  [`render.yaml`](render.yaml) and [`server/Dockerfile`](server/Dockerfile) with `plan: free`,
  health check `/api/health`, `UseForwardedHeaders()` for proxy client IPs, and CORS `AllowedOrigins`
  for the Vercel domains and Capacitor origins (`https://localhost`, `capacitor://localhost`).
- **Keep-alive:** an external HTTP monitor (e.g. UptimeRobot) pings `/api/health` every 5 minutes
  to keep Render's free web service awake.
- **API URL config:** [`.env.production`](.env.production) sets
  `VITE_ONLINE_API_URL=https://mr-white-server.onrender.com`, so plain `npm run build` bakes it into
  both web and Android builds (`npm run dev` still proxies same-origin to `localhost:5080`).

### Run online locally

```bash
export DOTNET_ROOT="$HOME/.dotnet"; export PATH="$HOME/.dotnet:$PATH"
dotnet run --project server/Server --urls http://localhost:5080   # terminal 1: backend
npm run dev                                                      # terminal 2: Vite dev server
```

Open the printed Vite URL (usually `http://localhost:5173`). Vite proxies `/api` and `/hubs`
(WebSocket) to `http://localhost:5080`, so local play is same-origin and needs no CORS setup;
override the target with `VITE_DEV_PROXY_TARGET`. Use a separate browser profile/window (or
device) per player — on web `@capacitor/preferences` uses `localStorage`, which is shared
between tabs of one profile and holds the one saved session.

For non-proxied production or Capacitor builds, `.env.production` provides `VITE_ONLINE_API_URL`
(override per environment as needed; trimmed trailing slash; default `''` means same origin).
Capacitor builds must point at a reachable HTTPS server, not `localhost` (on a phone that is
the phone itself), and the WebView origins (`https://localhost`, `capacitor://localhost`, or
your custom origin) must be allowed in the server's `AllowedOrigins`. See
[`server/README.md`](server/README.md) and `docs/online-protocol.md` §6.

Online sessions live in `@capacitor/preferences` under `mrwhite.onlineSession`
(`{ roomCode, playerId, token, name }`) and `mrwhite.onlineName`. Online results are **not**
saved to the local offline leaderboard/history yet.

```bash
node scripts/online-app-smoke.mjs   # E2E: 4 isolated browser contexts + real server + Vite proxy
node scripts/online-smoke.mjs       # backend smoke: 4 tabs of the /test.html test page
dotnet test server/MrWhite.slnx     # server unit + integration tests (94 tests)
npm test                            # client unit tests (224 tests)
```

`scripts/online-app-smoke.mjs` builds the server, starts it directly on a free port, starts
Vite with the proxy, and plays create → join → settings validation → deal/privacy → reload and
resume → tie revote → eliminate a civilian → eliminate the Undercover → results → restart →
leave in four isolated browser contexts (Chromium via `CHROMIUM_PATH` or `/usr/bin/chromium`).

## Run in the browser

```bash
npm install
npm run dev        # Vite dev server, open the printed http://localhost URL
```

Production build (static files in `dist/`):

```bash
npm run build
npm run preview    # optional: serve dist locally
```

## Android (Capacitor)

The native project lives in `android/` and is already added. After changing web code:

```bash
npm run build            # picks up VITE_ONLINE_API_URL from .env.production
npx cap sync android
npx cap run android      # build & install on connected device/emulator
# or: npx cap open android
```

Capacitor 9 requires **Java 21+** for Gradle. If your system default `java` is older (e.g. JDK 17),
point Gradle at Android Studio's bundled JBR in `~/.gradle/gradle.properties`:

```properties
org.gradle.java.home=/opt/android-studio/jbr
```

`capacitor.config.ts` uses app id `com.example.mrwhite`, app name `Mr. White`, web dir `dist`.
The main activity is locked to portrait in `android/app/src/main/AndroidManifest.xml`, with
`INTERNET` permission enabled for online mode.

## Where things live

| What | Where |
| --- | --- |
| Scoring constants (points per outcome, labels) | `src/logic/scoring.ts` — `SCORING` |
| Word pairs (125 pairs, 10 categories) | `src/data/words.ts` — `WORDS` |
| Game rules helpers (validation, dealing, word-pair rotation) | `src/logic/deal.ts` |
| Voting, elimination win checks, survivor scoring | `src/logic/voting.ts` |
| Leaderboard ranking, tie-breaks, latest-round deletion | `src/logic/leaderboard.ts` |
| Roster, rename rules, stable avatar colors | `src/logic/players.ts`, `src/logic/constants.ts` |
| Storage wrapper (JSON + error handling) | `src/storage.ts` |
| Storage keys, schema version, validation/defaults | `src/logic/persistence.ts` |
| Screens | `src/screens/*.tsx`, flow + phone behavior in `src/App.tsx` |
| Original SVG artwork | `src/assets/*.svg` (+ PNG previews in `src/assets/renders/`) |
| Styles / all CSS motion | `src/styles.css` |
| Online client | `src/online/*`, `src/screens/Online*.tsx`, `src/screens/online/*` |
| Lobby QR code component | `src/components/InviteQrCode.tsx` |
| Online backend | `server/` — see [`server/README.md`](server/README.md) |
| Deployment config | `render.yaml`, `server/Dockerfile`, `.env.production` |
| Haptics & sound effects | `src/haptics.ts`, `src/sound.ts` |

### Scoring

Points per role are configured in `SCORING` in `src/logic/scoring.ts`. Only players still in the
game when it ends score:

- Civilians win → every surviving Civilian gets **2** points.
- Specials reach parity with at least one Undercover alive → surviving Undercover get **4**,
  surviving Mr. White get **6**.
- Specials reach parity with only Mr. White alive → surviving Mr. White get **6**.
- A voted-out Mr. White who guesses the Civilians' word correctly gets **6** even though he is
  out; any other surviving Mr. White also gets **6**.
- Everyone else gets 0; nobody ever loses points.

Points are stored per round per player. Leaderboard totals, wins and rounds played are always
recomputed from the stored rounds, never kept as separate drifting numbers.

### Storage

`@capacitor/preferences` (native storage on Android, `localStorage` in a browser) behind the single
wrapper `src/storage.ts` (`get`, `set`, `remove`). Four keys, each holding
`{ schemaVersion: 1, data }`:

- `mrwhite.players` — roster of `{ id, name }` (ids survive renames so history stays linked)
- `mrwhite.settings` — `{ playerCount, undercoverCount, mrWhiteCount, category }`
- `mrwhite.rounds` — saved rounds, newest last
- `mrwhite.usedWords` — word pairs already dealt, so a pair never repeats until its category is exhausted

Missing, corrupt or wrong-version data falls back to clean defaults without throwing.

### Phone behavior

- Safe areas & responsive sizing: `viewport-fit=cover` + `env(safe-area-inset-*)` padding on the
  flex-column `.app` shell (`.app__stage` fills the inner height without double-counting `100dvh`),
  and viewport-height scaling (`clamp()` / `dvh`) on the title screen so it fits short phones
  without unnecessary scrolling.
- Android back button (Capacitor App plugin): on the reveal screen it only hides the current
  player's card (or steps back to the previous hidden card); on the vote result it undoes that
  vote and returns to the vote; elsewhere it goes to the previous screen; on the title screen it
  exits the app.
- Backgrounding: `appStateChange` (App plugin) and `visibilitychange` (browser) flip a showing
  card face down again.
- Haptics (Capacitor Haptics): light tap, card flip, vote lock-in, elimination warning, win
  success, and kick impact. Wrapped in try/catch so browsers ignore it.
- Sound effects (Web Audio API): lightweight synthesized SFX (`src/sound.ts`) with zero audio
  assets and a persisted mute toggle (`mrwhite.soundEnabled`).
- All motion is CSS-only and is switched off under `prefers-reduced-motion: reduce`.

## Tests

```bash
npm test                            # 224 frontend unit tests (12 files)
dotnet test server/MrWhite.slnx     # 94 backend unit + integration tests
```

Vitest covers the pure logic in `src/logic/*`, online helpers (`src/online/*.test.ts`: API
wrapper, room code / invite link parsing, scoreboard sorting, storage), `src/sound.test.ts`, and
the offline storage wrapper: role dealing over many seeded random runs, scoring for each outcome,
voting elimination/win checks (all specials out, parity, mixed specials, survivor-only points,
Mr. White's guess), leaderboard ordering and tie-breaks, latest-round deletion, rename/history
linkage, storage round-trip and corrupt-JSON fallbacks (with a mocked Preferences plugin), and
word-list integrity (≥ 100 pairs, no duplicate words, no identical pairs).

## Screenshots (visual review)

```bash
npm run build
npm run screenshots
```

`scripts/screenshots.mjs` serves `dist/` locally, drives the real app with Playwright
(`playwright-core` + Chromium, override the binary with `CHROMIUM_PATH`), and writes 390×844
screenshots of every screen and state — voting, elimination reveals, Mr. White's guess, and the
card-flip / role-reveal animations at start / middle / end — into `./screenshots/`.
`scripts/render-assets.mjs` renders the SVGs in `src/assets/` to PNG previews and a contact sheet
in `src/assets/renders/`.

## Remaining limitations / follow-ups

- **Online leaderboard/history persistence** — session scores accumulate inside an active room across
  restarts, but are not yet saved into the local offline leaderboard/history.
- **In-memory rooms** — server restarts wipe active rooms and tokens.
- **Real-device testing of every edge case** — the debug APK builds and installs cleanly on Android
  against the Render backend, and the home-screen scroll fix was verified across `320×568`–`412×915`,
  but older Android System WebView versions and full multi-device online games on mobile networks
  still warrant ongoing testing.
