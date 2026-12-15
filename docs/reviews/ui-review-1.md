# Mr. White — UI review #1 (ui-reviewer)

Date: 2026-12-16 · Viewport 390×844 @2x · Chromium (same profile as `scripts/screenshots.mjs`)

## Scope & method

Reviewed all 47 PNGs in `screenshots/` plus artwork in `src/assets/renders/`, and re-verified every
claim three ways, because still frames alone are not evidence:

1. **Pixel/OCR probes** — ImageMagick diffs, bounding boxes, colour histograms; `tesseract` OCR of
   all 47 screenshots (`/tmp/opencode/ocr/all.txt`).
2. **Live DOM audits** — Playwright against `dist/` (`/tmp/opencode/audit.mjs`, `script6–14.mjs`),
   23 UI states: title, lobby (default / invalid / rename-error / 12-long), pass (face-down,
   revealed, Mr. White, reduced-motion), discussion (+armed), result (stagger / chosen / saved /
   12-player), leaderboard (scores / empty / two-scored / 12-long / reset-confirm), history
   (default / expanded / delete-confirm / empty).
3. **Direct viewing** of the screenshots (content cross-checked against OCR so no image is
   misattributed).

Contrast = WCAG ratio of computed text colour vs the composited ancestor background stack
(threshold 4.5, or 3.0 for ≥24px / ≥18.66px bold). Tap targets = every visible
`button, input, a, [role=button]` vs 48×48. Scripts are throwaway and live in `/tmp/opencode/`;
no application code, CSS, or asset was modified.

**Coverage gap:** `scripts/screenshots.mjs` never writes `pass-word.png`; the revealed civilian
word is only visible inside `pass-flip-3-end.png` / `pass-reduced-motion.png`. Not a UI defect,
but the shot list has a hole.

---

## 1. Screen-by-screen

### Title — `title.jpg`
Content: wordmark "MR.WHITE?" (326×119), mascot (232×269), pill "WHO IS THE IMPOSTOR?", big yellow
**PLAY**, secondary **Scores** / **History**, tagline "3–12 spies · one phone · zero clues wasted".
**Game feel — looks like a mobile game, not a form? YES**
- Custom hand-drawn wordmark + a branded mascot character, not a font-only `<h1>`.
- Chunky 3px-ink-bordered yellow CTA with a solid 5px offset shadow — arcade/menu language.
- Decorative background shapes (rings, question marks, sparkles) fill the frame; nothing is a bare input.
Layout audit: clean (no overflow, no clipped text, all targets ≥48px).

### Lobby — `lobby.jpg`, `lobby-default-full.jpg`, `lobby-12-long.jpg`, `lobby-invalid.jpg`, `lobby-rename-error.jpg`
Content: crew grid with tappable avatars ("Tap a name to rename"), "Roles & heads" steppers
(Players 6 → "4 Civilians"), role chips mirroring the counts, category chip grid with an active
yellow chip, full-width **Deal the words**. Invalid state shows inline "Too many special roles";
rename sheet shows "CODE NAME", char counter `3/20`, and "anu is already taken."
**Game feel — YES**
- Steppers are giant yellow keycaps (±) with a live count between them — toy-like, not form-like.
- Role chips ("4 Civilians / 1 Undercover / 1 Mr. White") recolour as counts change: instant feedback.
- Dotted-underline names signal "tap to rename" like a party-game roster, not an admin table.
12-player run: crew cells 75×26, names wrap to 2 lines, `scrollWidth == clientWidth` (no clipping).

### Pass / Reveal — `pass-hidden.jpg`, `pass-flip-1/2/3-end.jpg`, `pass-reduced-motion.jpg`, `pass-mrwhite.jpg`
Content: "TOP SECRET / Player 1 of 6", 6-segment progress bar, "Pass the phone to Anu" card,
card back with "?" medallion and "Tap to reveal" chip, instruction "Tap the card to see your word";
revealed = cream card, "YOUR SECRET WORD", category chip, huge word, ★★★; Mr. White = mascot +
"NO WORD FOR YOU / You are Mr. White." + "You have no word.", footer "Keep a straight face…",
CTA **Hide and pass on**.
**Game feel — YES**
- A physical playing-card metaphor (back pattern, medallion, cream front) is the centrepiece.
- Progress bar segments turn green/yellow as players finish — reads as a game round, not a wizard step.
- Secret-word typography is poster-sized; the reveal is the payoff moment.
Verified: real 3D flip — live sampling of `.flip-card__inner` shows width 277px → **10px edge-on at
~116ms** → back to 277px, rotateY 0→49→98→147→**196° (overshoot)**→180°, transition
`transform 580ms cubic-bezier(0.3,0.9,0.3,1.05)`. Reduced motion: `transition: none`, front face
mounted immediately, word appears instantly.
Findings: see **MINOR-2** (screenshot timing) and **POLISH-3** (headline wrap).

### Discussion — `discussion.jpg`, `discussion-armed.jpg`
Content: "DISCUSSION TIME / Who is the impostor?", star-flanked subtitle "Everyone knows their
role. Start talking!", dashed starter card (big avatar, "Zoya gives the first clue"), "HOUSE
RULES" card with 3 bulleted rules, sticky **Reveal roles**; armed state changes the sub-copy to
"Tap again to show every card and end the round." + **Tap again to confirm**.
**Game feel — YES**
- The starter-card "you go first" flourish is pure party-game ritual.
- Two-tap arming ("Tap again to confirm") is arcade-danger language, not a `<form submit>`.
- Diamond bullets + house-rules card read like a game manual, not help text.
Finding: **POLISH-1** (dead space in the lower third).

### Result — `result-1/2/3-*.jpg`, `result-confetti.jpg`, `result-chosen.jpg`, `result-saved.jpg`
Content: "CARDS UP / The roles are out!", both word tiles (green church / pink temple), role grid
with avatar + role badge, staggered `role-flip-in` reveal (320ms + i·130ms), "Who won?" + three
outcome buttons with "+2/+4/+6 PTS EACH" + **Discard round**; on choice: winner rows get gold
outline + score pill (+2 / 0), green "Civilians win! 4 players × 2 pts = 8 pts" summary, **Save
round** / **Change winner** / **Discard round**; confetti visible; saved = "Round saved!" panel
with **Play again** / **Back to lobby**.
**Game feel — YES**
- Colour-coded role cards (mint/coral/white edge stripes) + score pills popping in = scoreboard feel.
- Confetti burst on win (verified: 32 particle blobs vs the unchosen frame, colours incl.
  #C77DFF/#6C8CFF, present ≥1s in a live timeline).
- Winner summary banner + gold halo on scoring rows is a clear "round over" celebration.
Findings: **MAJOR-1** (truncated role label), **POLISH-2** (confetti density).

### Leaderboard — `leaderboard.jpg`, `leaderboard-empty.jpg`, `leaderboard-two-scored.jpg`, `leaderboard-12-long-one-scored.jpg`, `leaderboard-reset-confirm.jpg`
Content: "HALL OF FAME / Top scorers", segmented **All time / This session** tabs (active = yellow
with offset shadow), "4 rounds on record", podium with crowns/avatars (1st centred & tallest),
"The chase pack" rows with rank badge, avatar, "4 rounds · 1 win", per-role tallies, PTS column;
empty state = mascot (138×161) + podium art (190×116) + "No scores yet! Deal a round, crown a
winner, and the podium fills up."; reset confirm sheet present.
**Game feel — YES**
- A literal podium with a crown on the leader is the strongest game screen in the app.
- CSS-only count-up verified live: `--count` animates 0→1→2, staggered per place, 1000ms.
- Segmented tabs look like a console UI toggle, not radio buttons.
- Two-scored state degrades correctly: 3rd stand keeps a "?" ghost + "Open spot" instead of breaking.

### History — `history.jpg`, `history-expanded.jpg`, `history-empty.jpg`, `history-delete-confirm.jpg`
Content: "CASE FILES / Round history", helper copy "Tap a card for the full breakdown. Only the
latest round can be deleted.", round cards with date, winner badge ("UNDERCOVER WON" /
"MR. WHITE WON" / "CIVILIANS WON"), word-pair tiles (scooter vs bicycle), "8 pts to 4 players",
**Details ▾**; expanded = per-player rows ("Zoya (3) UNDERCOVER +4"); delete sheet = "Delete the
latest round? Scores are recalculated for everyone. This can't be undone." with Cancel / Yes;
empty = mascot (139×162) + "No rounds yet!…".
**Game feel — YES**
- "Case files" framing with word-pair tiles turns a data list into a dossier stack.
- Winner badges reuse the exact role colours from the result screen — one visual language.
- Destructive delete is behind an explicit confirm with consequences spelled out.

---

## 2. DESIGN / acceptance checklist

| # | Item | Result | Evidence |
|---|------|--------|----------|
| 1 | All 7 screens present & reachable in one flow | **PASS** | Playwright run title→lobby→pass→discussion→result→leaderboard→history; 47 screenshots |
| 2 | Chunky button/panel style (thick ink borders, solid offset shadows, radius ≥18px) | **PASS** | Computed styles: `button` 3px solid #0B0919, `0 5px 0` shadow, radius 18px; `.btn--primary` radius 22px, `0 6px 0`; `.flip-card__face` radius 26px, 4px border, `0 8px 0` — consistent, zero blur shadows |
| 3 | Card flip is a real 3D rotation | **PASS** | Width 277→10→277px, rotateY 0→196°→180°, 580ms cubic-bezier (live rAF sampling) |
| 4 | Confetti on win | **PASS** | `result-confetti.png`: 32 particle blobs vs `result-chosen.png`, bbox 741×762+13+451; live timeline still visible at 1000ms, cleared by 1600ms; `display:none` under reduced motion |
| 5 | Podium + count-up | **PASS** | `.count-up --count` sampled 0→1→2 staggered over ~700ms (1000ms animation); reduced-motion jumps straight to target |
| 6 | Reduced-motion path | **PASS** | `transition: none`, front face mounted at first sample, confetti hidden, count-up static — `script3/6` |
| 7 | WCAG AA text contrast | **PASS** | 0 failures in all 23 states (computed ratio vs composited background, 4.5/3.0 thresholds) |
| 8 | Tap targets ≥ 48×48 | **PASS** | 0 failures across every `button/input/a/[role=button]` in 23 states |
| 9 | No horizontal overflow at 390px | **PASS** | `scrollWidth == innerWidth == 390` in every state |
| 10 | No clipped / occluded text | **FAIL** | See MAJOR-1: `.role-card__role` "UNDERCOVER" sw=91 vs cw=63, tail painted under the score pill; visible in `result-chosen.png`, `result-confetti.png`, OCR of `result-saved.png` |
| 11 | No text below 12px | **FAIL** | See MINOR-1: measured 10 / 10.5 / 11 / 11.5px on 9 selector families |
| 12 | No emoji / system glyphs as art | **PASS** | 0 emoji matches in 23 states; all art is inline/original SVG |
| 13 | Empty states include mascot + actionable copy | **PASS** | leaderboard-empty: mascot 138×161 + podium 190×116; history-empty: mascot 139×162; copy verified by OCR |
| 14 | 20-char player names don't break layout | **PASS** | Podium names wrap 2 lines (sw==cw, 103–116px boxes), rank rows 181px fit, history rows 320px fit, 12-long crew cells no clip |
| 15 | Commit/destructive actions are two-tap | **PASS** | `discussion-armed.png` ("Tap again to confirm"), delete & reset confirm sheets |
| 16 | Artwork cohesion (logo/mascot/roles/podium/card) | **PASS** | Contact sheet: 10 self-contained SVGs, 120-unit badges; logo OCR "MR.WHITE?"; title composition verified visually |
| 17 | Error states are readable | **PASS** | `lobby-invalid` "Too many special roles"; `lobby-rename-error` "anu is already taken." + 3/20 counter |
| 18 | 12-player stress | **PASS** | lobby-12-long / discussion-12 / result-12 / leaderboard-12 captured; no clip, no overflow |

---

## 3. Findings (prioritised)

**BLOCKER — none.**

### MAJOR-1 — Role label "UNDERCOVER" is truncated under the score pill (result screen)
- **Screenshots:** `result-chosen.png`, `result-confetti.png` (Dev's card, right column, middle
  row); OCR of `result-saved.png` reads the same row as garbled `uun:nco.`.
- **Location:** `.role-card` → `.role-card__role` next to `.role-card__points`.
- **Problem (measured):** the label's box is 63px (`clientWidth` 63) but its content is 91px
  (`scrollWidth` 91) — "UNDERCOVER" is one unbreakable word, so it overflows its box by 28px with
  `overflow: visible`. The text ends at x≈168 while the opaque score pill starts at x=148, so the
  pill paints over the last ~20px: the player reads **"UNDERCO" + a sliced glyph**. Sibling role
  "Mr. White" handles the same width differently — it wraps to two lines ("MR." / "WHITE"), so the
  row is also typographically inconsistent. This is the screen where the Undercover player learns
  their identity, and it is the one role whose name doesn't fit.
- **Fix:** in `src/styles.css` give the label a shrinkable box and let it wrap or ellipsise
  deliberately, e.g. `.role-card__role { min-width: 0; overflow-wrap: anywhere; }` (and keep
  `.role-card__body { min-width: 0 }`), **or** move `.role-card__points` out of the text row (top
  -right corner of the card) so nothing can ever paint over the role name. Re-shoot
  `result-chosen`/`result-saved` to confirm.

### MINOR-1 — Text below 12px in nine label families
- **Screenshots:** visible in `lobby.jpg` (crew names), `result-*.jpg` (role badges),
  `history.jpg` (word-tile labels), `leaderboard.jpg` (pts labels).
- **Problem (measured):** `.role-card__role` **10px**, `.word-tile__label` 10.5px,
  `.history-entry__role` 10.5px, `.kicker` 11px, `.crew-chip__name` 11.5px,
  `.rank-row__pts-label` 11px, `.podium-place__pts-label` 11px, `.rule-card__tag` 11px.
  All pass contrast, but10–11.5px uppercase-with-letter-spacing is at the edge of legibility for a
  phone held at arm's length during a party.
- **Fix:** bump the floor to 12–13px (they're labels, not footnotes); the layout has slack —
  `role-card` and `rank-row` both measured `scrollWidth == clientWidth`.

### MINOR-2 — The "middle" flip screenshot doesn't contain a flip
- **Screenshots:** `pass-flip-2-middle.png` already shows the finished cream front (OCR: "YOUR
  SECRET WORD" present at the 300ms capture); pixel bbox 577×1234 at +81+69 ≈ the end frame
  (`pass-flip-3-end.png`).
- **Problem:** the animation is fine (see checklist #3) — the capture in `scripts/screenshots.mjs`
  samples at ~300ms, but the card is edge-on at **~116ms** and visually settled by ~250ms. The shot
  meant to prove the 3D flip proves nothing.
- **Fix:** in `scripts/screenshots.mjs`, screenshot the middle frame at 60–120ms after the tap
  (or drive `animation-play-state`/`currentTime` for a deterministic mid-flip frame).

### MINOR-3 — No dedicated revealed-word screenshot
- **Problem:** `pass-word.png` is listed in the review scope but never written by the shot script;
  the civilian reveal is only documented incidentally.
- **Fix:** add one shot after the reveal transition completes.

### POLISH-1 — Discussion screen has a dead lower third
- **Screenshot:** `discussion.jpg` — after the HOUSE RULES card there is ~250px of empty
  background before the sticky **Reveal roles**.
- **Fix:** let the rules card flex to fill, or add a compact round-status line (players remaining /
  "armed" hint) to occupy the gap.

### POLISH-2 — Confetti is sparse and short-lived
- **Screenshots:** `result-confetti.png` vs `result-chosen.png`: only **32** particle blobs
  (area >250px) differ, confined to a middle band (bbox 741×762+13+451 of 780×1688); live timeline
  shows everything gone by ~1.6s.
- **Fix:** denser burst (2× pieces), full-height spawn, slightly longer fall for the win moment.

### POLISH-3 — Mr. White headline wraps as "You are Mr." / "White."
- **Screenshot:** `pass-mrwhite.png`.
- **Fix:** `text-wrap: balance` on the headline, or a non-breaking space in "Mr. White".

### POLISH-4 — Leaderboard chase-pack rows wrap the role tally onto a second line
- **Screenshot:** `leaderboard.jpg` (Kabir/Dev/Meera rows: "Mr. White 0" drops to its own line).
- **Fix:** tighten the tally row (smaller gap / shorter labels) so all three fit one line, or accept
  as intentional and left-align consistently.

---

## 4. What genuinely works

- **One coherent visual language.** Mint/coral/white role colours, yellow CTAs with ink borders and
  solid 5-6px offset shadows, radius 18–26px — every screen is unmistakably the same game.
- **Zero accessibility failures** on contrast (23 states), emoji, horizontal overflow, and a
  48px tap-target floor that nothing violates — including the tiny stepper and tab controls.
- **The card flip is real 3D** with an overshoot curve, and reduced-motion users get an instant,
  fully functional reveal (front mounted, confetti off, count-up static).
- **State coverage is unusually thorough:** empty leaderboard/history with mascot art, rename
  error, "too many special roles" validation, two-tap arm, delete/reset confirm sheets, a 3rd-place
  podium that degrades to "Open spot" instead of breaking.
- **Long-name resilience:** 20-character names wrap cleanly everywhere I measured (podium, rank
  rows, history, 12-player crew grid) with `scrollWidth == clientWidth`.
- **Staggered role reveal reserves its layout** — `result-1-start.png` shows an empty row band, so
  the grid never jumps while cards flip in.
- **Copy is on-theme and specific** ("Sniff out the fake — then vote!", "Keep a straight face.",
  "Deal a round, crown a winner, and the podium fills up.").
- **Podium count-up** is CSS-only via `@property` and degrades correctly under reduced motion.

## 5. Not verified

- Haptics, Android back button, backgrounding (code paths only; headless desktop Chromium).
- APK / real WebView rendering (no Android SDK in this environment).
- Screenshots are Chromium at 390×844 @2x; physical-device safe-area behaviour not observed.

**Verdict:** ship-blocking issues: 0 · must-fix before next pass: 1 (MAJOR-1) · polish: 6.
