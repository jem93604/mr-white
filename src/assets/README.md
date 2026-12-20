# Mr. White artwork

Original, self-contained SVG assets for the Mr. White party game. Every file is valid XML, has `xmlns`, matching `width`/`height` and `viewBox`, and uses only paths and geometric shapes (no `<text>`, fonts, scripts, embedded raster images or external references).

| File | viewBox | Intended usage |
| --- | --- | --- |
| `logo.svg` | `0 0 520 190` | Chunky cream "MR. WHITE" wordmark with ink outline, flat shadow and tilted yellow question mark. Use on home/header screens over dark or cream panels. |
| `mascot.svg` | `0 0 240 280` | Mr. White (smug default): slick silver-haired spy in a tailored white three-piece suit with turned-up crimson cuffs, dark dress shirt, crimson tie with white X pin, amber square sunglasses, arched brow and arrogant lopsided smirk beside a big yellow question mark. |
| `mascot-shush.svg` | `0 0 240 280` | Mr. White (secret reveal): conspiratorial shushing gesture with index finger held vertically over a sly half-smirk, cocked brow, knowing sidelong glint behind amber shades and floating yellow question mark. |
| `mascot-win.svg` | `0 0 240 280` | Mr. White (arrogant win): tilted gold crown, blinding gleaming shades, wicked gloating smirk and golden victory sparkles. |
| `mascot-caught.svg` | `0 0 240 280` | Mr. White (found out): slipped askew shades revealing shocked eyes, sweat drop, clenched grimace, startled hand and coral/yellow exclamation mark. |
| `mascot-lose.svg` | `0 0 240 280` | Mr. White (irritated loss): brooding brow shadow, popping anger vein, cracked shades, scowl, clenched fist and cracked question mark. |
| `role-civilian.png` | `240x240` | Mint rounded-square badge featuring the innocent Civilian character (mint knit beanie, flat-hood hoodie, round wide white eyes, waving hand). Civilian role card/reveal icon. |
| `civilian.png` | `283x420` | Civilian (default idle): transparent PNG of the innocent character in a mint knit beanie, flat-hood zip hoodie over cream tee with yellow shield badge, giving a welcoming wave. |
| `civilian-shush.png` | `213x320` | Civilian (secret reveal): wide-eyed shush pose with `...` dots for online role reveal. |
| `civilian-win.png` | `259x320` | Civilian (win): cheering with happy curved eyes, sparkles and magnifying glass. |
| `civilian-caught.png` | `227x320` | Civilian (caught): startled innocent shock pose with `!!` when wrongly voted out. |
| `civilian-lose.png` | `220x320` | Civilian (lose): sad drooping eyes scratching the beanie with purple gloom lines. |
| `role-undercover.png` | `240x240` | Coral rounded-square badge featuring the Undercover noir spy bust (fedora with red band, glowing white eyes, red tie). Undercover role card/reveal icon. |
| `undercover.png` | `241x420` | Undercover (default idle): transparent PNG of the noir spy in a charcoal trench coat, black fedora with red band, red tie and white eyes, hands in pockets. |
| `undercover-shush.png` | `221x320` | Undercover (secret reveal): quiet `...` pose for online role reveal. |
| `undercover-win.png` | `194x320` | Undercover (win): confident hat-tip pose for victory banners. |
| `undercover-caught.png` | `200x320` | Undercover (caught): shocked `!!` pose when voted out. |
| `undercover-lose.png` | `196x320` | Undercover (lose): head-down defeated pose with purple gloom lines. |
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
