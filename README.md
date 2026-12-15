# Mr. White — secret agent party game

A small offline pass-and-play party game for 3–12 players on one phone. Most players are
Civilians with the same secret word, some are Undercover with a similar word, and Mr. White gets
no word at all. Built with Vite + React + TypeScript, styled with plain CSS, and packaged as an
Android app with Capacitor. No backend, no accounts, no network calls, no sound.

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
| Leaderboard ranking, tie-breaks, latest-round deletion | `src/logic/leaderboard.ts` |
| Roster, rename rules, stable avatar colors | `src/logic/players.ts`, `src/logic/constants.ts` |
| Storage wrapper (JSON + error handling) | `src/storage.ts` |
| Storage keys, schema version, validation/defaults | `src/logic/persistence.ts` |
| Screens | `src/screens/*.tsx`, flow + phone behavior in `src/App.tsx` |
| Original SVG artwork | `src/assets/*.svg` (+ PNG previews in `src/assets/renders/`) |
| Styles / all CSS motion | `src/styles.css` |
| Haptics wrappers | `src/haptics.ts` |

### Scoring

All scoring is configured in `SCORING` in `src/logic/scoring.ts`:

- Civilians win → every Civilian gets **2** points.
- Undercover wins → every Undercover gets **4** points.
- Mr. White wins → every Mr. White gets **6** points.
- The losing side gets 0; nobody ever loses points.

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
  player's card (or steps back to the previous hidden card); elsewhere it goes to the previous
  screen; on the title screen it exits the app.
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
seeded random runs, scoring for each outcome, leaderboard ordering and tie-breaks, latest-round
deletion, rename/history linkage, storage round-trip and corrupt-JSON fallbacks (with a mocked
Preferences plugin), and word-list integrity (≥ 100 pairs, no duplicate words, no identical pairs).

## Screenshots (visual review)

```bash
npm run build
npm run screenshots
```

`scripts/screenshots.mjs` serves `dist/` locally, drives the real app with Playwright
(`playwright-core` + Chromium, override the binary with `CHROMIUM_PATH`), and writes 390×844
screenshots of every screen and state — including the card-flip and role-reveal animations at
start / middle / end — into `./screenshots/`. `scripts/render-assets.mjs` renders the SVGs in
`src/assets/` to PNG previews and a contact sheet in `src/assets/renders/`.

## Not verified in this environment

- **APK build / running on an Android device or emulator** — no Android Studio / Android SDK was
  available. `npm run build` and `npx cap sync android` both succeed.
- **Real-device haptics, hardware back button, backgrounding behavior** — the code paths are wired
  to the Capacitor plugins, but they were only exercised in a desktop browser / headless Chromium,
  not on a phone.
- **Android System WebView rendering** — screenshots come from Chromium at 390×844; WebView layout
  and CSS `@property` counter support on older Android WebViews were not tested on device.
