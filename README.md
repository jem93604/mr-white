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


## Online multiplayer backend (Phase 1)

A separate .NET 10 online mode lives under `server/`: JSON REST commands, a SignalR hub that
pushes personalized state to each player's phone, and an in-memory room store. The offline
pass-and-play game described here is unchanged; wiring the React/Capacitor app to the online
server is Phase 2.

- Server details, guided C# tour and quick start: [`server/README.md`](server/README.md)
- Client contract for Phase 2: [`docs/online-protocol.md`](docs/online-protocol.md)

```bash
export DOTNET_ROOT="$HOME/.dotnet"; export PATH="$HOME/.dotnet:$PATH"
dotnet run --project server/Server --urls http://localhost:5080   # open /test.html in several tabs
dotnet test server/MrWhite.slnx                                   # 89 server tests
node scripts/online-smoke.mjs                                     # Playwright 4-tab smoke test
```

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
