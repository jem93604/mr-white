// Captures every screen at 390x844 (2x) into ./screenshots, plus the card-flip
// and result animations at start / middle / end.
//
// Usage:  npm run build && npm run screenshots
// Requires: playwright-core + a Chromium binary (CHROMIUM_PATH or /usr/bin/chromium).
import { createServer } from 'node:http';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'screenshots');
const CHROMIUM = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/index.html not found — run "npm run build" first.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = normalize(urlPath === '/' ? '/index.html' : urlPath).replace(/^(\.\.[/\\])+/, '');
    const file = join(DIST, rel);
    if (!file.startsWith(DIST)) throw new Error('forbidden');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROMIUM,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--hide-scrollbars'],
});

const log = (...args) => console.log('[shots]', ...args);
const shot = async (page, name, { fullPage = false } = {}) => {
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage });
  log('saved', `${name}.png`);
};
const wait = (page, ms) => page.waitForTimeout(ms);
const clickBtn = async (page, name, { exact = true, nth = 0 } = {}) => {
  const loc = page.getByRole('button', { name, exact }).nth(nth);
  await loc.waitFor({ state: 'visible', timeout: 8000 });
  await loc.click();
};

async function newPage() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => console.error('[pageerror]', err.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('.title-screen').waitFor({ timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  await wait(page, 650); // let the title entrance animation settle
  return { context, page };
}

async function assertNoHorizontalOverflow(page, label) {
  const info = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  if (info.scrollW > info.innerW + 1) {
    console.error(`[overflow] ${label}: scrollWidth ${info.scrollW} > innerWidth ${info.innerW}`);
  }
}

async function renamePlayerAt(page, index, name) {
  await page.locator('.crew-chip').nth(index).click();
  await page.locator('#rename-input').waitFor({ state: 'visible' });
  await wait(page, 300);
  await page.locator('#rename-input').fill(name);
  await clickBtn(page, 'Save name');
  await wait(page, 350);
}

/** Flip the current card, wait for the flip to finish, hide, and pass on. */
async function revealAndPass(page, { settle = 700, pass = 520 } = {}) {
  await page.locator('.flip-card').click();
  await wait(page, settle);
  await clickBtn(page, 'Hide and pass on');
  await wait(page, pass);
}

/** Play through every player until the Discussion screen appears. */
async function playToDiscussion(page, perPlayer) {
  let guard = 0;
  while ((await page.locator('.pass-screen').count()) > 0 && guard < 20) {
    await perPlayer?.(guard);
    await revealAndPass(page);
    guard += 1;
  }
  await page.locator('.discussion-screen').waitFor({ timeout: 8000 });
  await wait(page, 600);
}

async function voteFirst(page) {
  await clickBtn(page, 'Start voting');
  await page.locator('.vote-screen').waitFor({ timeout: 8000 });
  await wait(page, 280);
  await page.locator('.vote-card').first().click();
  await wait(page, 180);
  const confirm = page.locator('.vote-actions .btn').first();
  await confirm.waitFor({ state: 'visible' });
  const label = (await confirm.innerText()).trim();
  await clickBtn(page, label);
  await page.locator('.elimination-screen').waitFor({ timeout: 8000 });
  await wait(page, 450);
  const isMrWhite = (await page.getByRole('button', { name: 'Enter secret guess' }).count()) > 0;
  if (isMrWhite) {
    await clickBtn(page, 'Enter secret guess');
    await page.locator('.guess-form input').fill('zzzznotaword');
    await clickBtn(page, 'Submit guess');
    await page.getByRole('button', { name: 'Continue' }).waitFor({ timeout: 8000 });
  }
  await clickBtn(page, 'Continue');
  await wait(page, 450);
  return { isMrWhite };
}

/** Keep voting out the first remaining player until the result screen appears. */
async function playToResult(page, maxVotes = 10) {
  let guard = 0;
  while ((await page.locator('.result-screen').count()) === 0 && guard < maxVotes) {
    await page.locator('.discussion-screen').waitFor({ timeout: 8000 });
    await voteFirst(page);
    guard += 1;
  }
  await page.locator('.result-screen').waitFor({ timeout: 8000 });
}

async function saveResult(page) {
  await clickBtn(page, 'Save round');
  await page.locator('.saved-panel').waitFor({ timeout: 8000 });
  await wait(page, 550);
}

async function goHomeFromSaved(page) {
  await clickBtn(page, 'Back to lobby');
  await page.locator('.lobby-screen').waitFor();
  await wait(page, 420);
  await clickBtn(page, 'Back to title');
  await page.locator('.title-screen').waitFor();
  await wait(page, 420);
}

/* ────────────────────────────────────────────────────────────────────
   A. Empty states (fresh install)
   ──────────────────────────────────────────────────────────────────── */
{
  const { context, page } = await newPage();
  await shot(page, 'title');
  await assertNoHorizontalOverflow(page, 'title');

  await clickBtn(page, 'Scores');
  await page.locator('.leaderboard-screen').waitFor();
  await wait(page, 650);
  await shot(page, 'leaderboard-empty');
  await shot(page, 'leaderboard-empty-full', { fullPage: true });
  await clickBtn(page, 'Back to title');
  await wait(page, 450);

  await clickBtn(page, 'History');
  await page.locator('.history-screen').waitFor();
  await wait(page, 650);
  await shot(page, 'history-empty');
  await context.close();
}

/* ────────────────────────────────────────────────────────────────────
   B. Invalid lobby + rename errors
   ──────────────────────────────────────────────────────────────────── */
{
  const { context, page } = await newPage();
  await clickBtn(page, 'Play');
  await page.locator('.lobby-screen').waitFor();
  await wait(page, 600);
  await shot(page, 'lobby-default');
  await shot(page, 'lobby-default-full', { fullPage: true });

  // Invalid: 3 players with 2 Undercover → civilians (1) don't outnumber specials (2).
  await clickBtn(page, 'Fewer Players');
  await clickBtn(page, 'Fewer Players');
  await clickBtn(page, 'Fewer Players');
  await clickBtn(page, 'More Undercover');
  await wait(page, 350);
  await shot(page, 'lobby-invalid');
  await shot(page, 'lobby-invalid-full', { fullPage: true });
  await context.close();
}

/* ────────────────────────────────────────────────────────────────────
   C. Full game (6 players), animations, result, leaderboard, history
   ──────────────────────────────────────────────────────────────────── */
{
  const { context, page } = await newPage();
  await clickBtn(page, 'Play');
  await page.locator('.lobby-screen').waitFor();
  await wait(page, 600);

  const names = ['Anu', 'Ravi', 'Meera', 'Dev', 'Zoya', 'Kabir'];
  for (let i = 0; i < names.length; i++) await renamePlayerAt(page, i, names[i]);

  // Duplicate-name error inside the rename sheet ("anu" clashes with "Anu").
  await page.locator('.crew-chip').nth(1).click();
  await page.locator('#rename-input').waitFor({ state: 'visible' });
  await wait(page, 320);
  await page.locator('#rename-input').fill('anu');
  await clickBtn(page, 'Save name');
  await wait(page, 500);
  await shot(page, 'lobby-rename-error');
  await clickBtn(page, 'Cancel');
  await wait(page, 350);

  await wait(page, 300);
  await shot(page, 'lobby');
  await shot(page, 'lobby-full', { fullPage: true });
  await assertNoHorizontalOverflow(page, 'lobby');

  // Deal.
  await clickBtn(page, 'Deal the words');
  await page.locator('.pass-screen').waitFor();
  await wait(page, 650);
  await shot(page, 'pass-hidden');
  await assertNoHorizontalOverflow(page, 'pass-hidden');

  // Card flip animation: start / middle / end. The flip is a CSS transition, so
  // pause it and seek to fixed times — screenshots taken "after a wait" would
  // race the 580ms transition and capture the finished card.
  await page.locator('.flip-card').click();
  const seekFlip = (ms) =>
    page.evaluate((time) => {
      for (const anim of document.getAnimations()) {
        const el = anim.effect && anim.effect.target;
        if (el && el.classList && el.classList.contains('flip-card__inner')) {
          anim.pause();
          anim.currentTime = time;
        }
      }
    }, ms);
  await seekFlip(0);
  await page.screenshot({ path: join(OUT, 'pass-flip-1-start.png') });
  log('saved', 'pass-flip-1-start.png');
  await seekFlip(110);
  await shot(page, 'pass-flip-2-middle');
  await seekFlip(700);
  await shot(page, 'pass-flip-3-end');
  await page.evaluate(() => {
    for (const anim of document.getAnimations()) {
      const el = anim.effect && anim.effect.target;
      if (el && el.classList && el.classList.contains('flip-card__inner')) anim.play();
    }
  });
  await wait(page, 450);

  const firstFrontIsWhite = (await page.locator('.flip-card__front--white').count()) > 0;
  let capturedWord = false;
  let capturedWhite = false;
  if (firstFrontIsWhite) {
    await shot(page, 'pass-mrwhite');
    capturedWhite = true;
  } else {
    await shot(page, 'pass-word');
    capturedWord = true;
  }
  await clickBtn(page, 'Hide and pass on');
  await wait(page, 560);

  // Walk the rest of the crew; capture whichever reveal we are still missing
  // (Mr. White, or a plain word card if the first player was Mr. White).
  const total = 6;
  for (let i = 1; i < total && !(capturedWhite && capturedWord); i++) {
    await page.locator('.flip-card').click();
    await wait(page, 760);
    const white = (await page.locator('.flip-card__front--white').count()) > 0;
    if (white && !capturedWhite) {
      await shot(page, 'pass-mrwhite');
      capturedWhite = true;
    } else if (!white && !capturedWord) {
      await shot(page, 'pass-word');
      capturedWord = true;
    }
    await clickBtn(page, 'Hide and pass on');
    await wait(page, 560);
  }
  if (!capturedWhite || !capturedWord) log('note: reveal coverage white=' + capturedWhite + ' word=' + capturedWord);

  // Finish remaining players.
  let guard = 0;
  while ((await page.locator('.pass-screen').count()) > 0 && guard < 14) {
    await revealAndPass(page);
    guard += 1;
  }
  await page.locator('.discussion-screen').waitFor({ timeout: 8000 });
  await wait(page, 650);
  await shot(page, 'discussion');
  await assertNoHorizontalOverflow(page, 'discussion');

  // Voting round 1: vote screen, selection, public role reveal.
  await clickBtn(page, 'Start voting');
  await page.locator('.vote-screen').waitFor();
  await wait(page, 450);
  await shot(page, 'vote');
  await shot(page, 'vote-full', { fullPage: true });
  await assertNoHorizontalOverflow(page, 'vote');

  await page.locator('.vote-card').first().click();
  await wait(page, 260);
  await shot(page, 'vote-selected');

  const firstConfirm = page.locator('.vote-actions .btn').first();
  const firstVoteLabel = (await firstConfirm.innerText()).trim();
  await clickBtn(page, firstVoteLabel);
  await page.locator('.elimination-screen').waitFor();
  await wait(page, 600);
  const firstElimIsWhite = (await page.getByRole('button', { name: 'Enter secret guess' }).count()) > 0;
  await shot(page, firstElimIsWhite ? 'elimination-mrwhite' : 'elimination');
  await shot(page, firstElimIsWhite ? 'elimination-mrwhite-full' : 'elimination-full', { fullPage: true });
  await assertNoHorizontalOverflow(page, 'elimination');
  if (firstElimIsWhite) {
    await clickBtn(page, 'Enter secret guess');
    await page.locator('.guess-form input').fill('zzzznotaword');
    await clickBtn(page, 'Submit guess');
    await page.getByRole('button', { name: 'Continue' }).waitFor({ timeout: 8000 });
  }
  await clickBtn(page, 'Continue');
  await wait(page, 450);

  // Keep voting out the first remaining player until the game ends, capturing
  // the other elimination state if it comes up.
  let votes = 1;
  let sawWhite = firstElimIsWhite;
  let sawNormal = !firstElimIsWhite;
  while ((await page.locator('.result-screen').count()) === 0 && votes < 10) {
    await page.locator('.discussion-screen').waitFor({ timeout: 8000 });
    await clickBtn(page, 'Start voting');
    await page.locator('.vote-screen').waitFor();
    await wait(page, 250);
    await page.locator('.vote-card').first().click();
    await wait(page, 150);
    const confirm = page.locator('.vote-actions .btn').first();
    const label = (await confirm.innerText()).trim();
    await clickBtn(page, label);
    await page.locator('.elimination-screen').waitFor();
    await wait(page, 500);
    const white = (await page.getByRole('button', { name: 'Enter secret guess' }).count()) > 0;
    if (white && !sawWhite) {
      await shot(page, 'elimination-mrwhite');
      sawWhite = true;
    } else if (!white && !sawNormal) {
      await shot(page, 'elimination');
      sawNormal = true;
    }
    if (white) {
      await clickBtn(page, 'Enter secret guess');
      await page.locator('.guess-form input').fill('zzzznotaword');
      await clickBtn(page, 'Submit guess');
      await page.getByRole('button', { name: 'Continue' }).waitFor({ timeout: 8000 });
    }
    await clickBtn(page, 'Continue');
    await wait(page, 450);
    votes += 1;
  }
  await page.locator('.result-screen').waitFor();

  // Result role-reveal + confetti animation: start / middle / end.
  const resStart = Date.now();
  await page.screenshot({ path: join(OUT, 'result-1-start.png') });
  log('saved', 'result-1-start.png');
  await wait(page, Math.max(0, 340 - (Date.now() - resStart)));
  await shot(page, 'result-confetti');
  await wait(page, Math.max(0, 680 - (Date.now() - resStart)));
  await shot(page, 'result-2-middle');
  await wait(page, Math.max(0, 2000 - (Date.now() - resStart)));
  await shot(page, 'result-3-end');
  await shot(page, 'result-3-end-full', { fullPage: true });
  log('result timings were', Date.now() - resStart, 'ms until end shots');
  await assertNoHorizontalOverflow(page, 'result');

  await saveResult(page);
  await shot(page, 'result-saved');
  await shot(page, 'result-saved-full', { fullPage: true });

  // Two more quick rounds via "Play again".
  for (let i = 0; i < 2; i++) {
    if ((await page.locator('.saved-panel').count()) === 0) break;
    await clickBtn(page, 'Play again');
    await page.locator('.pass-screen').waitFor();
    await wait(page, 400);
    await playToDiscussion(page);
    await playToResult(page);
    await wait(page, 300);
    await saveResult(page);
  }
  await goHomeFromSaved(page);

  // Leaderboard.
  await clickBtn(page, 'Scores');
  await page.locator('.leaderboard-screen').waitFor();
  await wait(page, 1500); // count-up finished
  await shot(page, 'leaderboard');
  await shot(page, 'leaderboard-full', { fullPage: true });
  await assertNoHorizontalOverflow(page, 'leaderboard');

  await clickBtn(page, 'This session');
  await wait(page, 1400);
  await shot(page, 'leaderboard-session');
  await clickBtn(page, 'All time');
  await wait(page, 300);

  await clickBtn(page, 'Reset all scores');
  await wait(page, 500);
  await shot(page, 'leaderboard-reset-confirm');
  await shot(page, 'leaderboard-reset-confirm-full', { fullPage: true });
  await clickBtn(page, 'Cancel');
  await wait(page, 300);
  await clickBtn(page, 'Back to title');
  await wait(page, 450);

  // History.
  await clickBtn(page, 'History');
  await page.locator('.history-screen').waitFor();
  await wait(page, 650);
  await shot(page, 'history');
  await shot(page, 'history-full', { fullPage: true });
  await assertNoHorizontalOverflow(page, 'history');

  await page.locator('.history-card__main').first().click();
  await wait(page, 500);
  await shot(page, 'history-expanded');
  await shot(page, 'history-expanded-full', { fullPage: true });

  await clickBtn(page, 'Delete latest round');
  await wait(page, 500);
  await shot(page, 'history-delete-confirm');
  await shot(page, 'history-delete-confirm-full', { fullPage: true });
  await context.close();
}

/* ────────────────────────────────────────────────────────────────────
   D. 12 players, 20-character names, only ONE player scored
   ──────────────────────────────────────────────────────────────────── */
{
  const { context, page } = await newPage();
  await clickBtn(page, 'Play');
  await page.locator('.lobby-screen').waitFor();
  await wait(page, 500);
  for (let i = 0; i < 6; i++) {
    await clickBtn(page, 'More Players');
    await wait(page, 80);
  }
  await wait(page, 300);
  const longNames = ['Alexandria Montgomer', 'Wolfeschlegelstein', 'Krishnamurthy Iyer', 'Maximilian von Doom'];
  for (let i = 0; i < longNames.length; i++) await renamePlayerAt(page, i, longNames[i]);
  await wait(page, 300);
  await shot(page, 'lobby-12-long');
  await shot(page, 'lobby-12-long-full', { fullPage: true });

  await clickBtn(page, 'Deal the words');
  await page.locator('.pass-screen').waitFor();
  await wait(page, 450);
  await playToDiscussion(page);
  // 12 players: play the voting loop to a natural finish and save the round.
  await playToResult(page);
  await wait(page, 600);
  await saveResult(page);
  await goHomeFromSaved(page);

  await clickBtn(page, 'Scores');
  await page.locator('.leaderboard-screen').waitFor();
  await wait(page, 1500);
  await shot(page, 'leaderboard-12-long-one-scored');
  await shot(page, 'leaderboard-12-long-one-scored-full', { fullPage: true });
  await assertNoHorizontalOverflow(page, 'leaderboard-12');
  await clickBtn(page, 'Back to title');
  await wait(page, 450);

  await clickBtn(page, 'History');
  await page.locator('.history-screen').waitFor();
  await wait(page, 600);
  await page.locator('.history-card__main').first().click();
  await wait(page, 500);
  await shot(page, 'history-expanded-12-long');
  await shot(page, 'history-expanded-12-long-full', { fullPage: true });
  await context.close();
}

/* ────────────────────────────────────────────────────────────────────
   E. 5 players, TWO players scored (one empty podium stand)
   ──────────────────────────────────────────────────────────────────── */
{
  const { context, page } = await newPage();
  await clickBtn(page, 'Play');
  await page.locator('.lobby-screen').waitFor();
  await wait(page, 500);
  await clickBtn(page, 'Fewer Players'); // 6 → 5
  await wait(page, 300);
  await clickBtn(page, 'Deal the words');
  await page.locator('.pass-screen').waitFor();
  await wait(page, 400);
  await playToDiscussion(page);
  await playToResult(page);
  await wait(page, 600);
  await saveResult(page);
  await clickBtn(page, 'Play again');
  await page.locator('.pass-screen').waitFor();
  await wait(page, 400);
  await playToDiscussion(page);
  await playToResult(page);
  await wait(page, 600);
  await saveResult(page);
  await goHomeFromSaved(page);

  await clickBtn(page, 'Scores');
  await page.locator('.leaderboard-screen').waitFor();
  await wait(page, 1500);
  await shot(page, 'leaderboard-two-scored');
  await shot(page, 'leaderboard-two-scored-full', { fullPage: true });
  await context.close();
}

/* ────────────────────────────────────────────────────────────────────
   F. Reduced motion: the flip should be instant and confetti hidden
   ──────────────────────────────────────────────────────────────────── */
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('.title-screen').waitFor();
  await clickBtn(page, 'Play');
  await page.locator('.lobby-screen').waitFor();
  await wait(page, 300);
  await clickBtn(page, 'Deal the words');
  await page.locator('.pass-screen').waitFor();
  await wait(page, 300);
  await page.locator('.flip-card').click();
  await wait(page, 120);
  const revealedImmediately = (await page.locator('.flip-card__front').count()) > 0;
  log('reduced motion flip revealed immediately:', revealedImmediately);
  await shot(page, 'pass-reduced-motion');
  await context.close();
}

await browser.close();
server.close();
log('done. Output:', OUT);
