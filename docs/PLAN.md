# Mr. White — build plan (orchestration checklist)

Spec: user prompt "Mr. White offline party game". No design ambiguity; spec is the brief.

## Subagents
- [x] asset-maker — original SVGs in src/assets + PNG renders (src/assets/renders/) — PASS 1, 10 SVGs + contact sheet
- [x] content — audit/fix src/data/words.ts (>=100 pairs, no duplicate words) — PASS 1, 125 pairs, 250 unique words
- [x] ui-reviewer (vision model) — Playwright screenshots at 390x844 in ./screenshots, report vs DESIGN + checklist (up to 3 passes)
  - PASS 1 (docs/reviews/ui-review-1.md): 0 blockers, 1 major (Undercover label clipped on Result), 1 minor (small labels), 6 polish
  - PASS 2: verification of fixes
- [x] logic-tester — Vitest tests for src/logic/* + src/storage.ts — 7 files, 156 tests, all passing

## Build steps
1. [x] Scaffold Vite + React + TS, install deps incl. Capacitor & fonts
2. [x] Logic: types, scoring, deal, leaderboard, words, storage wrapper
3. [x] UI screens: Title, Lobby, Pass/Reveal, Discussion, Result, Leaderboard, History
4. [x] CSS: tokens, chunky buttons, card flip, confetti, podium count-up, reduced motion
5. [x] Phone behavior: safe areas, back button, appState/visibility hide, haptics
6. [x] npm run build; npm test
7. [x] Playwright screenshots script -> ./screenshots (48 PNGs incl. animation start/middle/end)
8. [ ] Fix reports; re-run subagents
9. [x] npx cap add android && npx cap sync android (portrait lock set in AndroidManifest)
10. [x] README.md (+ final summary at end of session)
