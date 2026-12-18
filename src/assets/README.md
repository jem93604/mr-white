# Mr. White artwork

Original, self-contained SVG assets for the Mr. White party game. Every file is valid XML, has `xmlns`, matching `width`/`height` and `viewBox`, and uses only paths and geometric shapes (no `<text>`, fonts, scripts, embedded raster images or external references).

| File | viewBox | Intended usage |
| --- | --- | --- |
| `logo.svg` | `0 0 520 190` | Chunky cream "MR. WHITE" wordmark with ink outline, flat shadow and tilted yellow question mark. Use on home/header screens over dark or cream panels. |
| `mascot.svg` | `0 0 240 280` | Mr. White: muscular, Colonel-inspired silver-haired man in a fitted white shirt with rolled sleeves, string bow tie, glasses, goatee, coral pocket square, flexing one arm and holding a big yellow question mark. Transparent background; hero/empty-state mascot. |
| `role-civilian.svg` | `0 0 120 120` | Mint rounded-square badge with cream shield and check mark. Civilian role card/reveal icon. |
| `role-undercover.svg` | `0 0 120 120` | Coral rounded-square badge with tilted dark hat and glasses. Undercover role card/reveal icon. |
| `role-mrwhite.svg` | `0 0 120 120` | Dark panel rounded-square badge with thin white inner ring and pure white question mark. Mr. White role card/reveal icon. |
| `podium.svg` | `0 0 360 220` | Three-step winners' podium (2nd left, 1st center, 3rd right) with crown, stars and floating question marks. Empty-state illustration with empty top faces. |
| `card-back.svg` | `0 0 300 420` | Full-bleed face-down secret-agent card back: deep violet panel, inset borders, lavender question-mark pattern and round central badge with yellow question mark. Sized for a 300:420 DOM card with rounded corners. |
| `bg-shapes.svg` | `0 0 390 844` | Transparent full-screen decorative layer: very low-opacity rings, circles, triangles, question marks, sparkles and dots, kept sparse at the top and center. |
| `crown.svg` | `0 0 96 96` | Chunky yellow crown with ink outline, flat shadow and colored gems. First-place avatar/result accent. |
| `burst-star.svg` | `0 0 64 64` | Chunky rounded cream five-point star with ink outline and flat shadow. Decorative animation / empty-state accent. |

## Palette

Deep ink blue-violet `#15122B`, panel `#221D44`, ink `#0B0919`, card cream `#FFF6E5`, mint `#3DDC97`, coral `#FF5C7A`, white `#FFFFFF`, yellow `#FFC93C`, supporting violet `#6C4CF1` and lavender `#B9AEFA`.

## Rendering previews

```bash
node scripts/render-assets.mjs
```

The script validates every SVG as XML in Chromium (and rejects `<text>`, scripts, embedded images, external refs and emoji), then writes 2x PNG previews to `src/assets/renders/<name>.png` on a `#15122B` page, plus `src/assets/renders/contact-sheet.png` (labelled grid with the logo and mascot shown on dark and cream panels). All preview labels are HTML outside the SVGs.
