#!/usr/bin/env node
/**
 * Validates every SVG in src/assets and renders 2x PNG previews into
 * src/assets/renders/, plus a labelled contact sheet for visual review.
 *
 * Usage: node scripts/render-assets.mjs
 */
import { chromium } from 'playwright-core';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'src', 'assets');
const rendersDir = path.join(assetsDir, 'renders');

const PAGE_BG = '#15122B';
const PANEL_BG = '#221D44';
const CREAM = '#FFF6E5';
const INK = '#0B0919';
const LAVENDER = '#B9AEFA';

const EXPECTED = [
  'logo.svg',
  'mascot.svg',
  'mascot-shush.svg',
  'mascot-win.svg',
  'mascot-caught.svg',
  'mascot-lose.svg',
  'role-mrwhite.svg',
  'podium.svg',
  'card-back.svg',
  'bg-shapes.svg',
  'crown.svg',
  'burst-star.svg',
];

const PNG_ASSETS = [
  'undercover.png',
  'undercover-shush.png',
  'undercover-win.png',
  'undercover-caught.png',
  'undercover-lose.png',
  'role-undercover.png',
  'civilian.png',
  'civilian-shush.png',
  'civilian-win.png',
  'civilian-caught.png',
  'civilian-lose.png',
  'role-civilian.png',
];

const dataUri = (svg) =>
  `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;

const pngDataUri = (buffer) =>
  `data:image/png;base64,${buffer.toString('base64')}`;

function parseViewBox(svg, file) {
  const match = svg.match(/\bviewBox="([^"]+)"/);
  if (!match) throw new Error(`${file}: missing viewBox`);
  const parts = match[1].trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`${file}: invalid viewBox "${match[1]}"`);
  }
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function pngDimensions(buffer) {
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function waitForImages(page) {
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.images).map((img) => {
        if (img.complete) {
          if (img.naturalWidth === 0) throw new Error(`Image failed to load: ${img.alt}`);
          return undefined;
        }
        return new Promise((resolve, reject) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', () => reject(new Error(`Image failed to load: ${img.alt}`)), {
            once: true,
          });
        });
      }),
    );
  });
}

async function main() {
  await mkdir(rendersDir, { recursive: true });

  const dirEntries = (await readdir(assetsDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.svg'))
    .map((entry) => entry.name);

  const missing = EXPECTED.filter((name) => !dirEntries.includes(name));
  const extra = dirEntries.filter((name) => !EXPECTED.includes(name));
  if (missing.length) throw new Error(`Missing expected SVG assets: ${missing.join(', ')}`);
  if (extra.length) console.warn(`Note: rendering additional SVG assets: ${extra.join(', ')}`);

  const svgFiles = [...EXPECTED, ...extra.sort()];
  const assets = new Map();

  for (const file of svgFiles) {
    const svg = await readFile(path.join(assetsDir, file), 'utf8');
    const viewBox = parseViewBox(svg, file);
    assets.set(file, { file, svg, viewBox, name: file.replace(/\.svg$/, '') });
  }

  const pngAssets = new Map();
  for (const file of PNG_ASSETS) {
    const buf = await readFile(path.join(assetsDir, file));
    const dims = pngDimensions(buf);
    if (!dims) throw new Error(`${file}: invalid PNG`);
    pngAssets.set(file, { file, buf, dims });
  }

  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });

  const results = [];

  try {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();

    // ---------------------------------------------------------------------
    // 1. Validate XML well-formedness and asset hygiene in Chromium.
    // ---------------------------------------------------------------------
    const validationPage = await context.newPage();
    await validationPage.setContent('<!doctype html><html><body></body></html>');

    for (const asset of assets.values()) {
      const { file, svg, viewBox } = asset;
      const parsed = await validationPage.evaluate((svgText) => {
        const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        const parserError = doc.querySelector('parsererror');
        const root = doc.documentElement;
        const hrefs = Array.from(doc.querySelectorAll('*'))
          .flatMap((el) => ['href', 'xlink:href', 'src'].map((attr) => el.getAttribute(attr)))
          .filter(Boolean);
        return {
          parserError: parserError ? parserError.textContent.trim() : null,
          rootName: root.localName,
          hasXmlns: root.getAttribute('xmlns') === 'http://www.w3.org/2000/svg',
          hasViewBox: Boolean(root.getAttribute('viewBox')),
          width: root.getAttribute('width'),
          height: root.getAttribute('height'),
          textCount: doc.querySelectorAll('text').length,
          scriptCount: doc.querySelectorAll('script').length,
          imageCount: doc.querySelectorAll('image').length,
          foreignObjectCount: doc.querySelectorAll('foreignObject').length,
          externalRefs: hrefs.filter((href) => !href.startsWith('#')),
        };
      }, svg);

      const problems = [];
      if (parsed.parserError) problems.push(`XML parser error: ${parsed.parserError}`);
      if (parsed.rootName !== 'svg') problems.push(`root element is <${parsed.rootName}>`);
      if (!parsed.hasXmlns) problems.push('missing SVG xmlns');
      if (!parsed.hasViewBox) problems.push('missing viewBox');
      if (Number(parsed.width) !== viewBox.width || Number(parsed.height) !== viewBox.height) {
        problems.push(
          `width/height (${parsed.width}x${parsed.height}) do not match viewBox (${viewBox.width}x${viewBox.height})`,
        );
      }
      if (parsed.textCount) problems.push(`contains ${parsed.textCount} <text> element(s)`);
      if (parsed.scriptCount) problems.push(`contains ${parsed.scriptCount} <script> element(s)`);
      if (parsed.imageCount) problems.push(`contains ${parsed.imageCount} embedded <image>(s)`);
      if (parsed.foreignObjectCount) problems.push('contains <foreignObject>');
      if (parsed.externalRefs.length) {
        problems.push(`external reference(s): ${parsed.externalRefs.join(', ')}`);
      }
      if (/\p{Extended_Pictographic}/u.test(svg)) problems.push('contains emoji/pictographic character');
      if (/font-family\s*:/i.test(svg)) problems.push('uses font-family (artwork must not rely on fonts)');
      if (problems.length) throw new Error(`${file}: ${problems.join('; ')}`);

      console.log(`VALID  ${file.padEnd(22)} ${viewBox.width}x${viewBox.height}  (well-formed XML, self-contained)`);
    }
    await validationPage.close();

    // ---------------------------------------------------------------------
    // 2. Render each SVG individually at 2x into renders/<name>.png.
    // ---------------------------------------------------------------------
    for (const asset of assets.values()) {
      const { file, svg, viewBox, name } = asset;
      // Roughly 1.5x the viewBox, capped at 720 CSS px wide, matching the
      // aspect ratio exactly so the element screenshot has no stray margins.
      const cssWidth = Math.min(Math.round(viewBox.width * 1.5), 720);
      const cssHeight = Math.round((cssWidth * viewBox.height) / viewBox.width);

      await page.setViewportSize({ width: cssWidth + 40, height: cssHeight + 40 });
      const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body { margin: 0; padding: 0; background: ${PAGE_BG}; }
      #asset { display: inline-block; line-height: 0; background: ${PAGE_BG}; }
      #asset img { display: block; width: ${cssWidth}px; height: ${cssHeight}px; }
    </style>
  </head>
  <body>
    <div id="asset"><img src="${dataUri(svg)}" width="${cssWidth}" height="${cssHeight}" alt="${escapeHtml(file)}" /></div>
  </body>
</html>`;
      await page.setContent(html, { waitUntil: 'load' });
      await waitForImages(page);

      const outPath = path.join(rendersDir, `${name}.png`);
      await page.locator('#asset').screenshot({ path: outPath, type: 'png' });

      const png = await readFile(outPath);
      const dims = pngDimensions(png);
      if (!dims) throw new Error(`${name}.png is not a valid PNG`);
      if (png.length < 1000) throw new Error(`${name}.png is trivially small (${png.length} bytes)`);

      results.push({ name, file, outPath, pngBytes: png.length, pngWidth: dims.width, pngHeight: dims.height });
    }

    // ---------------------------------------------------------------------
    // 3. Build the labelled contact sheet (all labels are HTML, outside SVGs).
    // ---------------------------------------------------------------------
    const img = (file, cssWidth, className = '', style = '') => {
      if (pngAssets.has(file)) {
        const a = pngAssets.get(file);
        const cssHeight = (cssWidth * a.dims.height) / a.dims.width;
        return `<img class="${className}" src="${pngDataUri(a.buf)}" width="${cssWidth}" height="${Math.round(cssHeight)}" style="width:${cssWidth}px;height:auto;${style}" alt="${escapeHtml(file)}" />`;
      }
      const a = assets.get(file);
      const cssHeight = (cssWidth * a.viewBox.height) / a.viewBox.width;
      return `<img class="${className}" src="${dataUri(a.svg)}" width="${cssWidth}" height="${Math.round(cssHeight)}" style="width:${cssWidth}px;height:auto;${style}" alt="${escapeHtml(file)}" />`;
    };

    const moodTiles = [
      { file: 'mascot.svg', note: 'Smug default · arrogant smirk' },
      { file: 'mascot-shush.svg', note: 'Secret reveal · conspiratorial shush' },
      { file: 'mascot-win.svg', note: 'Victory · unbearable gloating' },
      { file: 'mascot-caught.svg', note: 'Found out · busted & sweating' },
      { file: 'mascot-lose.svg', note: 'Loss · deeply irritated' },
    ]
      .map(
        ({ file, note }) => `
          <div class="tile">
            <div class="tile-img">${img(file, 165)}</div>
            <div class="tile-copy">
              <div class="label">${escapeHtml(file)}</div>
              <div class="sub">${escapeHtml(note)}</div>
            </div>
          </div>`,
      )
      .join('\n');

    const roleTiles = [
      { file: 'role-civilian.png', note: 'Mint badge · innocent civilian', width: 154 },
      { file: 'role-undercover.png', note: 'Coral badge · spy in disguise', width: 154 },
      { file: 'role-mrwhite.svg', note: 'Panel badge · pure white mark', width: 154 },
      { file: 'crown.svg', note: '1st-place avatar accent', width: 118 },
      { file: 'burst-star.svg', note: 'Decorative star / empty states', width: 88 },
    ]
      .map(({ file, note, width }) => {
        const meta = pngAssets.has(file)
          ? `${pngAssets.get(file).dims.width}×${pngAssets.get(file).dims.height}`
          : `${assets.get(file).viewBox.width}×${assets.get(file).viewBox.height}`;
        return `
          <div class="tile small-tile">
            <div class="tile-img">${img(file, width)}</div>
            <div class="tile-copy">
              <div class="label">${escapeHtml(file)}</div>
              <div class="sub">${escapeHtml(note)} · ${meta}</div>
            </div>
          </div>`;
      })
      .join('\n');

    const undercoverMoodTiles = [
      { file: 'undercover.png', note: 'Idle · standing cool' },
      { file: 'undercover-shush.png', note: 'Secret reveal · quiet' },
      { file: 'undercover-win.png', note: 'Victory · tipping hat' },
      { file: 'undercover-caught.png', note: 'Found out · shocked' },
      { file: 'undercover-lose.png', note: 'Loss · defeated' },
    ]
      .map(
        ({ file, note }) => `
          <div class="tile">
            <div class="tile-img">${img(file, 145)}</div>
            <div class="tile-copy">
              <div class="label">${escapeHtml(file)}</div>
              <div class="sub">${escapeHtml(note)}</div>
            </div>
          </div>`,
      )
      .join('\n');

    const civilianMoodTiles = [
      { file: 'civilian.png', note: 'Idle · friendly wave' },
      { file: 'civilian-shush.png', note: 'Secret reveal · wide-eyed shush' },
      { file: 'civilian-win.png', note: 'Victory · cheering' },
      { file: 'civilian-caught.png', note: 'Found out · innocent shock' },
      { file: 'civilian-lose.png', note: 'Loss · sad & helpless' },
    ]
      .map(
        ({ file, note }) => `
          <div class="tile">
            <div class="tile-img">${img(file, 145)}</div>
            <div class="tile-copy">
              <div class="label">${escapeHtml(file)}</div>
              <div class="sub">${escapeHtml(note)}</div>
            </div>
          </div>`,
      )
      .join('\n');

    const sheetHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: ${PAGE_BG}; }
      body {
        width: 1480px;
        color: ${CREAM};
        font-family: "Nunito", "Fredoka", "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .sheet { padding: 30px 28px 34px; display: flex; flex-direction: column; gap: 20px; }
      .top { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding: 2px 4px 2px; }
      .eyebrow { color: ${LAVENDER}; font-size: 12px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; margin-bottom: 6px; }
      h1 { margin: 0; font-size: 32px; line-height: 1.05; font-weight: 900; letter-spacing: -0.01em; }
      .meta { color: ${LAVENDER}; font-size: 12.5px; font-weight: 700; text-align: right; line-height: 1.45; padding-bottom: 3px; }
      .meta code { color: ${CREAM}; background: rgba(185, 174, 250, 0.14); padding: 2px 6px; border-radius: 6px; font-size: 12px; }
      .hero { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
      .panel { border-radius: 26px; padding: 16px 20px 20px; border: 3px solid ${INK}; box-shadow: 0 7px 0 ${INK}; }
      .panel.dark { background: ${PANEL_BG}; color: ${CREAM}; }
      .panel.cream { background: ${CREAM}; color: ${INK}; }
      .panel-head { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 800; letter-spacing: 0.01em; margin-bottom: 10px; }
      .panel-head .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; border: 2px solid ${INK}; }
      .panel.dark .dot { background: #FFC93C; }
      .panel.cream .dot { background: #6C4CF1; }
      .panel-head code { margin-left: auto; font-size: 12px; font-weight: 800; opacity: 0.8; padding: 2px 7px; border-radius: 999px; background: rgba(185, 174, 250, 0.16); }
      .panel.cream .panel-head code { background: rgba(21, 18, 43, 0.09); }
      .hero-row { display: flex; align-items: center; justify-content: center; gap: 28px; min-height: 190px; }
      .hero-row .logo { width: 392px; height: auto; }
      .hero-row .mascot { width: 137px; height: auto; }
      .section-head { display: flex; align-items: baseline; gap: 10px; padding: 4px 4px 0; }
      .section-head h2 { margin: 0; font-size: 18px; font-weight: 900; letter-spacing: 0.01em; }
      .section-head span { color: ${LAVENDER}; font-size: 12.5px; font-weight: 700; }
      .grid-moods { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
      .grid-roles { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
      .tile { background: ${PANEL_BG}; border: 2px solid rgba(185, 174, 250, 0.22); border-radius: 22px; padding: 14px 14px 14px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-width: 0; }
      .tile-img { display: flex; align-items: center; justify-content: center; }
      .tile-img img { display: block; height: auto; }
      .tile-copy { text-align: center; display: flex; flex-direction: column; gap: 3px; }
      .label { font-size: 13.5px; font-weight: 900; color: ${CREAM}; letter-spacing: 0.005em; }
      .sub { font-size: 11.5px; font-weight: 700; color: ${LAVENDER}; line-height: 1.35; }
      .grid-showcase { display: grid; grid-template-columns: 1.45fr 1fr 1fr; gap: 16px; align-items: stretch; }
      .grid-showcase .tile { justify-content: center; padding: 18px 16px 16px; gap: 14px; }
      .podium-img { width: 520px; }
      .cardback-img { width: 318px; border-radius: 24px; }
      .bgframe { width: 270px; border-radius: 28px; border: 2px solid rgba(185, 174, 250, 0.3); background: ${PAGE_BG}; overflow: hidden; line-height: 0; }
      .bgframe img { display: block; width: 100%; height: auto; }
      .footer { display: flex; justify-content: space-between; gap: 20px; color: ${LAVENDER}; font-size: 11.5px; font-weight: 700; padding: 0 4px; line-height: 1.45; }
      .footer code { color: ${CREAM}; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <header class="top">
        <div>
          <div class="eyebrow">Secret agent party game · original vector artwork</div>
          <h1>Asset contact sheet</h1>
        </div>
        <div class="meta">${svgFiles.length} self-contained SVGs · no &lt;text&gt; in artwork · PNG previews at 2×<br />page background <code>${PAGE_BG}</code></div>
      </header>

      <section class="hero">
        <div class="panel dark">
          <div class="panel-head"><span class="dot"></span>Logo + mascot on dark panel<code>${PANEL_BG}</code></div>
          <div class="hero-row">
            ${img('logo.svg', 392, 'logo')}
            ${img('mascot.svg', 137, 'mascot')}
          </div>
        </div>
        <div class="panel cream">
          <div class="panel-head"><span class="dot"></span>Logo + mascot on cream panel<code>${CREAM}</code></div>
          <div class="hero-row">
            ${img('logo.svg', 392, 'logo')}
            ${img('mascot.svg', 137, 'mascot')}
          </div>
        </div>
      </section>

      <div class="section-head"><h2>Mr. White moods</h2><span>idle smirk, secret shush, arrogant victory, busted &amp; irritated loss · 240×280</span></div>
      <section class="grid-moods">
        ${moodTiles}
      </section>

      <div class="section-head"><h2>Undercover moods</h2><span>idle, secret quiet, hat-tip win, shocked caught &amp; defeated loss · transparent PNGs</span></div>
      <section class="grid-moods">
        ${undercoverMoodTiles}
      </section>

      <div class="section-head"><h2>Civilian moods</h2><span>idle wave, wide-eyed shush, cheering win, innocent shock &amp; sad loss · transparent PNGs</span></div>
      <section class="grid-moods">
        ${civilianMoodTiles}
      </section>

      <div class="section-head"><h2>Roles &amp; accents</h2><span>matching 120-unit badges + 96/64-unit accents</span></div>
      <section class="grid-roles">
        ${roleTiles}
      </section>

      <div class="section-head"><h2>Illustrations &amp; card furniture</h2><span>empty-state podium, card back, decorative background layer</span></div>
      <section class="grid-showcase">
        <div class="tile">
          <div class="tile-img">${img('podium.svg', 520, 'podium-img')}</div>
          <div class="tile-copy">
            <div class="label">podium.svg</div>
            <div class="sub">Empty-state winners' podium · ${assets.get('podium.svg').viewBox.width}×${assets.get('podium.svg').viewBox.height}</div>
          </div>
        </div>
        <div class="tile">
          <div class="tile-img">${img('card-back.svg', 318, 'cardback-img')}</div>
          <div class="tile-copy">
            <div class="label">card-back.svg</div>
            <div class="sub">Face-down secret-agent card · ${assets.get('card-back.svg').viewBox.width}×${assets.get('card-back.svg').viewBox.height}</div>
          </div>
        </div>
        <div class="tile">
          <div class="tile-img"><div class="bgframe">${img('bg-shapes.svg', 270)}</div></div>
          <div class="tile-copy">
            <div class="label">bg-shapes.svg</div>
            <div class="sub">Full-screen low-contrast layer · ${assets.get('bg-shapes.svg').viewBox.width}×${assets.get('bg-shapes.svg').viewBox.height}</div>
          </div>
        </div>
      </section>

      <div class="footer">
        <div>Individual previews: <code>src/assets/renders/&lt;name&gt;.png</code> · element captures on <code>${PAGE_BG}</code> (full-bleed and self-contained assets keep their own artwork background).</div>
        <div>Labels on this sheet are HTML, outside the SVGs.</div>
      </div>
    </div>
  </body>
</html>`;

    await page.setViewportSize({ width: 1480, height: 1000 });
    await page.setContent(sheetHtml, { waitUntil: 'load' });
    await waitForImages(page);
    await page.evaluate(() => document.fonts.ready);

    const sheetPath = path.join(rendersDir, 'contact-sheet.png');
    await page.screenshot({ path: sheetPath, fullPage: true, type: 'png' });

    const sheetPng = await readFile(sheetPath);
    const sheetDims = pngDimensions(sheetPng);
    if (!sheetDims) throw new Error('contact-sheet.png is not a valid PNG');
    if (sheetPng.length < 10000) throw new Error(`contact-sheet.png is trivially small (${sheetPng.length} bytes)`);
    results.push({
      name: 'contact-sheet',
      file: 'contact-sheet.png',
      outPath: sheetPath,
      pngBytes: sheetPng.length,
      pngWidth: sheetDims.width,
      pngHeight: sheetDims.height,
    });

    await context.close();
  } finally {
    await browser.close();
  }

  // -----------------------------------------------------------------------
  // 4. Report generated files with real byte sizes from disk.
  // -----------------------------------------------------------------------
  console.log('\nRendered PNGs (2x device scale):');
  for (const result of results) {
    const info = await stat(result.outPath);
    console.log(
      `  ${result.file.padEnd(24)} ${String(info.size).padStart(8)} bytes (${formatBytes(info.size)})  ${result.pngWidth}x${result.pngHeight}px`,
    );
  }

  console.log('\nSVG sources:');
  for (const asset of assets.values()) {
    const info = await stat(path.join(assetsDir, asset.file));
    console.log(`  ${asset.file.padEnd(24)} ${String(info.size).padStart(8)} bytes`);
  }

  console.log(`\nDone. ${results.length} PNG files written to ${path.relative(rootDir, rendersDir)}/`);
}

main().catch((error) => {
  console.error(`\nAsset rendering failed: ${error.message}`);
  process.exitCode = 1;
});
