# Mr. White — secret agent party game

A small offline pass-and-play party game for 3–12 players on one phone. Most players are
Civilians with the same secret word, some are Undercover with a similar word, and Mr. White gets
no word at all. Players deal their cards, discuss clues round by round, and vote one player out
at a time; each voted-out card is revealed publicly, and the game ends when a side wins. Built
with Vite + React + TypeScript, styled with plain CSS, and packaged as an Android app with
Capacitor. No backend, no accounts, no network calls, no sound.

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


## Online multiplayer (Phase 2)

Online mode is wired into the React/Capacitor app: from the title screen tap **Play online**
to create a room or join one by its 4-character code, then play lobby → deal → discussion →
voting → elimination/results on each player's own phone. A saved session makes the title
button read **Resume online**; tapping it revalidates the saved room and rejoins its current
phase. The offline pass-and-play game, leaderboard and history described in this README are
unchanged.

The backend is a separate .NET 10 server under `server/` with JSON REST commands, a SignalR
hub at `/hubs/game` that pushes personalized state (`StateMessage`), and an in-memory room
store. See [`server/README.md`](server/README.md) and the protocol reference
[`docs/online-protocol.md`](docs/online-protocol.md).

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

For non-proxied production or Capacitor builds, set `VITE_ONLINE_API_URL` at build time to the
reachable online server base URL (trimmed trailing slash; default `''` means same origin).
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
dotnet test server/MrWhite.slnx     # server unit + integration tests (89 tests)
npm test                            # client unit tests
```

`scripts/online-app-smoke.mjs` builds the server, starts it directly on a free port, starts
Vite with the proxy, and plays create → join → settings validation → deal/privacy → reload and
resume → tie revote → eliminate a civilian → eliminate the Undercover → results → restart →
leave in four isolated browser contexts (Chromium via `CHROMIUM_PATH` or `/usr/bin/chromium`).
Real Android device/Capacitor serving and production HTTPS/CORS origin setup remain
unverified.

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
npm run build
npx cap sync android
npx cap open android     # opens Android Studio (needs Android Studio installed)
```

`capacitor.config.ts` uses app id `com.example.mrwhite`, app name `Mr. White`, web dir `dist`.
The main activity is locked to portrait in `android/app/src/main/AndroidManifest.xml`.
Building/installing the APK requires Android Studio or the Android SDK + Gradle, which were not
available in the build environment — see "Not verified" below.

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
| Online client (Phase 2) | `src/online/*`, `src/screens/Online*.tsx`, `src/screens/online/*` |
| Online backend (Phase 1) | `server/` — see [`server/README.md`](server/README.md) |
| Haptics wrappers | `src/haptics.ts` |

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

- Safe areas: `viewport-fit=cover` + `env(safe-area-inset-*)` padding on the app shell.
- Android back button (Capacitor App plugin): on the reveal screen it only hides the current
  player's card (or steps back to the previous hidden card); on the vote result it undoes that
  vote and returns to the vote; elsewhere it goes to the previous screen; on the title screen it
  exits the app.
- Backgrounding: `appStateChange` (App plugin) and `visibilitychange` (browser) flip a showing
  card face down again.
- Haptics (Capacitor Haptics): light tap on button presses, medium impact on the card flip,
  success notification when a round is saved. Wrapped in try/catch so browsers ignore it.
- All motion is CSS-only and is switched off under `prefers-reduced-motion: reduce`.

## Tests

```bash
npm test
```

Vitest covers the pure logic in `src/logic/*` and the storage wrapper: role dealing over many
seeded random runs, scoring for each outcome, voting elimination/win checks (all specials out,
parity, mixed specials, survivor-only points, Mr. White's guess), leaderboard ordering and
tie-breaks, latest-round deletion, rename/history linkage, storage round-trip and corrupt-JSON
fallbacks (with a mocked Preferences plugin), and word-list integrity (≥ 100 pairs, no duplicate
words, no identical pairs).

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

## Not verified in this environment

- **APK build / running on an Android device or emulator** — no Android Studio / Android SDK was
  available. `npm run build` and `npx cap sync android` both succeed.
- **Real-device haptics, hardware back button, backgrounding behavior** — the code paths are wired
  to the Capacitor plugins, but they were only exercised in a desktop browser / headless Chromium,
  not on a phone.
- **Android System WebView rendering** — screenshots come from Chromium at 390×844; WebView layout
  and CSS `@property` counter support on older Android WebViews were not tested on device.
- **Online mode on a real Android device / Capacitor build** — verified only in Chromium through
  the Vite dev proxy; Capacitor server URL configuration, production HTTPS and CORS origin setup
  are documented but not tested on a device.
