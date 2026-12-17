// End-to-end smoke test for the Phase 2 React/Capacitor online mode.
//
// It builds the .NET server, starts it directly from server/Server on a free
// local port, starts the Vite dev server (proxying /api and /hubs to the
// backend), opens four isolated browser contexts (one phone per player, since
// @capacitor/preferences uses localStorage on web) and plays a full 4-player
// game: lobby settings validation -> deal/privacy check -> reload/resume from
// title -> voting tie + revote -> eliminate a civilian -> round 2 eliminate the
// Undercover -> results -> restart to lobby -> leave + back to title.
//
// Usage: node scripts/online-app-smoke.mjs
// Requires: .NET 10 SDK at ~/.dotnet (or DOTNET_ROOT), Node 26, playwright-core
// + Chromium (CHROMIUM_PATH or /usr/bin/chromium).
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHROMIUM = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const DOTNET_ROOT = process.env.DOTNET_ROOT || join(homedir(), '.dotnet');
const PLAYER_COUNT = 4;
const PLAYER_NAMES = ['Host', 'Ravi', 'Meera', 'Dev'];
const LOBBY_PHASE = 'lobby';
const SETTINGS_ERROR_TEXT = 'Civilians must outnumber';

const log = (...args) => console.log('[app-smoke]', ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function tail(text, lines = 25) {
  return String(text).split(/\r?\n/).slice(-lines).join('\n');
}

async function stopProcessGroup(proc) {
  if (!proc || proc.exitCode !== null) return;
  try {
    process.kill(-proc.pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
  await Promise.race([once(proc, 'exit'), sleep(3000)]).catch(() => {});
  if (proc.exitCode === null) {
    try {
      process.kill(-proc.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

async function waitForHttp(url, proc, getLog, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`${label} exited before becoming ready.\n${tail(getLog())}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* not listening yet */
    }
    await sleep(250);
  }
  throw new Error(`${label} did not respond at ${url} within ${timeoutMs / 1000}s.\n${tail(getLog())}`);
}

async function waitPhase(page, phases, timeout = 15000) {
  const allowed = Array.isArray(phases) ? phases : [phases];
  await page.waitForFunction(
    (list) => {
      const screen = document.querySelector('[data-testid="online-screen"]');
      return !!screen && list.includes(screen.dataset.phase);
    },
    allowed,
    { timeout }
  );
}

async function waitHubAttached(page, timeout = 15000) {
  // The lobby row for "You" flips to connected after the server attaches this
  // page's hub connection and pushes fresh state.
  await page.waitForFunction(
    () => {
      const row = document.querySelector('[data-testid="online-player-row"].is-you');
      return !!row && row.dataset.connected === 'true';
    },
    null,
    { timeout }
  );
}

async function waitTitleOnlineLabel(page, label, timeout = 15000) {
  await page.waitForFunction(
    (expected) => {
      const button = document.querySelector('[data-testid="title-online-btn"]');
      return !!button && button.textContent.trim() === expected;
    },
    label,
    { timeout }
  );
}

function roundNumberText(page) {
  return page.locator('[data-testid="online-round-number"]').innerText();
}

async function main() {
  const env = { ...process.env, DOTNET_ROOT };
  env.PATH = `${DOTNET_ROOT}:${process.env.PATH || ''}`;

  if (!existsSync(CHROMIUM)) {
    throw new Error(`Chromium binary not found at ${CHROMIUM} (set CHROMIUM_PATH)`);
  }

  log('building server (dotnet build server/MrWhite.slnx)…');
  const build = spawnSync('dotnet', ['build', 'server/MrWhite.slnx'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
  });
  if (build.status !== 0) {
    console.error(build.stdout || '');
    console.error(build.stderr || '');
    throw new Error('dotnet build failed');
  }
  log('build ok');

  const dotnetPort = await pickFreePort();
  const vitePort = await pickFreePort();
  const dotnetUrl = `http://127.0.0.1:${dotnetPort}`;
  const baseUrl = `http://127.0.0.1:${vitePort}/`;

  let serverLog = '';
  let viteLog = '';
  const server = spawn(
    'dotnet',
    ['bin/Debug/net10.0/MrWhite.Server.dll', '--urls', dotnetUrl],
    {
      cwd: join(ROOT, 'server/Server'),
      env: { ...env, ASPNETCORE_URLS: dotnetUrl, ASPNETCORE_ENVIRONMENT: 'Production' },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  server.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

  const vite = spawn(
    'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'],
    {
      cwd: ROOT,
      env: { ...env, VITE_DEV_PROXY_TARGET: dotnetUrl },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  vite.stdout.on('data', (chunk) => { viteLog += chunk.toString(); });
  vite.stderr.on('data', (chunk) => { viteLog += chunk.toString(); });

  let browser = null;
  let expectedConsoleErrors = 0;
  let passed = false;

  try {
    await waitForHttp(`${dotnetUrl}/api/health`, server, () => serverLog, 60000, 'Server');
    log(`server healthy on ${dotnetUrl}`);
    await waitForHttp(baseUrl, vite, () => viteLog, 30000, 'Vite dev server');
    log(`vite ready on ${baseUrl}`);

    browser = await chromium.launch({
      executablePath: CHROMIUM,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    // Warm the dev server's dependency pre-bundle so the first real page does
    // not get reloaded by Vite while we are clicking through the app.
    {
      const warmContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const warmPage = await warmContext.newPage();
      await warmPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await warmPage
        .locator('[data-testid="title-online-btn"]')
        .waitFor({ state: 'visible', timeout: 15000 });
      await sleep(600);
      await warmContext.close();
    }

    const errors = [];
    const contexts = [];
    const pages = [];

    for (let i = 0; i < PLAYER_COUNT; i++) {
      const label = PLAYER_NAMES[i];
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      contexts.push(context);
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(`${label} pageerror: ${error.message}`));
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (expectedConsoleErrors > 0 && text.includes('status of 400')) {
          expectedConsoleErrors -= 1;
          return;
        }
        errors.push(`${label} console: ${text}`);
      });
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await page
        .locator('[data-testid="title-online-btn"]')
        .waitFor({ state: 'visible', timeout: 15000 });
      pages.push(page);
    }
    log('4 isolated browser contexts loaded the title screen');

    // ---- 1. Host creates a room ----
    const host = pages[0];
    await host.locator('[data-testid="title-online-btn"]').click();
    await host.locator('[data-testid="online-entry"]').waitFor({ state: 'visible', timeout: 15000 });
    await host.locator('[data-testid="online-name-input"]').fill(PLAYER_NAMES[0]);
    await host.locator('[data-testid="online-create-btn"]').click();
    await waitPhase(host, LOBBY_PHASE);
    await waitHubAttached(host);
    const roomCode = (await host.locator('[data-testid="online-room-code"]').innerText()).trim();
    assert(/^[A-Z0-9]{4}$/.test(roomCode), `Unexpected room code: "${roomCode}"`);
    log('room created:', roomCode);

    // ---- 2. Three other players join ----
    for (let i = 1; i < PLAYER_COUNT; i++) {
      const page = pages[i];
      await page.locator('[data-testid="title-online-btn"]').click();
      await page.locator('[data-testid="online-entry"]').waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('[data-testid="online-name-input"]').fill(PLAYER_NAMES[i]);
      await page.locator('[data-testid="online-code-input"]').fill(roomCode);
      await page.locator('[data-testid="online-join-btn"]').click();
      await waitPhase(page, LOBBY_PHASE);
      await waitHubAttached(page);
      const shownCode = (await page.locator('[data-testid="online-room-code"]').innerText()).trim();
      assert(shownCode === roomCode, `${PLAYER_NAMES[i]} sees room "${shownCode}", expected "${roomCode}"`);
    }
    await host.waitForFunction(
      (expected) => {
        const rows = [...document.querySelectorAll('[data-testid="online-player-row"]')];
        return rows.length === expected && rows.every((row) => row.dataset.connected === 'true');
      },
      PLAYER_COUNT,
      { timeout: 15000 }
    );
    const roster = await host
      .locator('[data-testid="online-player-row"]')
      .evaluateAll((rows) =>
        rows.map((row) => ({
          id: row.dataset.playerId,
          name: row.querySelector('.online-player__name')?.textContent?.trim() || '',
          connected: row.dataset.connected,
        }))
      );
    assert(roster.length === PLAYER_COUNT, `Expected ${PLAYER_COUNT} lobby rows, got ${roster.length}`);
    assert(
      roster.every((player, index) => player.name === PLAYER_NAMES[index]),
      `Unexpected roster order/names: ${roster.map((p) => p.name).join(', ')}`
    );
    log('all 4 joined the lobby:', roster.map((p) => p.name).join(', '));

    // ---- 3. Host settings validation, dismiss, then valid save ----
    await host.locator('[data-testid="online-settings-player-count"]').fill('4');
    await host.locator('[data-testid="online-settings-undercover"]').fill('3');
    await host.locator('[data-testid="online-settings-mrwhite"]').fill('0');
    expectedConsoleErrors += 1;
    await host.locator('[data-testid="online-save-settings-btn"]').click();
    const errorBanner = host.locator('[data-testid="online-error-banner"]');
    await errorBanner.waitFor({ state: 'visible', timeout: 15000 });
    const bannerText = (await errorBanner.innerText()).trim();
    assert(
      bannerText.includes(SETTINGS_ERROR_TEXT),
      `Unexpected settings error banner: "${bannerText}"`
    );
    log('invalid settings rejected:', bannerText.split('\n')[0]);
    await errorBanner.locator('button').click();
    await errorBanner.waitFor({ state: 'detached', timeout: 10000 });

    await host.locator('[data-testid="online-settings-player-count"]').fill('4');
    await host.locator('[data-testid="online-settings-undercover"]').fill('1');
    await host.locator('[data-testid="online-settings-mrwhite"]').fill('0');
    await host.locator('[data-testid="online-settings-category"]').selectOption('Food');
    await host.locator('[data-testid="online-save-settings-btn"]').click();
    for (const page of pages) {
      await page.waitForFunction(
        () => {
          const count = document.querySelector('[data-testid="online-lobby-count"]');
          return !!count && /^4\s*\/\s*4\b/.test(count.textContent.trim());
        },
        null,
        { timeout: 15000 }
      );
    }
    assert(
      !(await host.locator('[data-testid="online-error-banner"]').isVisible().catch(() => false)),
      'Error banner should be absent after a successful settings save'
    );
    await host.waitForFunction(
      () => {
        const button = document.querySelector('[data-testid="online-start-btn"]');
        return !!button && !button.disabled;
      },
      null,
      { timeout: 15000 }
    );
    assert(
      (await host.locator('[data-testid="online-settings-category"]').inputValue()) === 'Food',
      'Category select did not keep Food after saving settings'
    );
    const startEnabled = await host.locator('[data-testid="online-start-btn"]').isEnabled();
    assert(startEnabled, 'online-start-btn should be enabled with 4/4 players');
    log('host settings saved (4 players / 1 Undercover / 0 Mr. White / Food), 4 / 4 ready');

    // ---- 4. Deal cards + privacy check ----
    await host.locator('[data-testid="online-start-btn"]').click();
    for (const page of pages) await waitPhase(page, 'dealing');

    const cards = [];
    for (let i = 0; i < PLAYER_COUNT; i++) {
      const page = pages[i];
      await page.locator('[data-testid="online-reveal-card-btn"]').click();
      await page
        .locator('[data-testid="online-card-word"]')
        .waitFor({ state: 'visible', timeout: 10000 });
      const cardEl = page.locator('[data-testid="online-card"]');
      const role = await cardEl.getAttribute('data-role');
      const word = (await page.locator('[data-testid="online-card-word"]').innerText()).trim();
      assert(role === 'civilian' || role === 'undercover', `Unexpected dealt role: "${role}"`);
      assert(word.length > 0, `${PLAYER_NAMES[i]} has an empty dealt word`);
      cards.push({ index: i, id: roster[i].id, name: PLAYER_NAMES[i], page, role, word });
    }

    const civilianCards = cards.filter((card) => card.role === 'civilian');
    const undercoverCards = cards.filter((card) => card.role === 'undercover');
    assert(civilianCards.length === 3, `Expected 3 civilians, got ${civilianCards.length}`);
    assert(undercoverCards.length === 1, `Expected 1 undercover, got ${undercoverCards.length}`);
    const civWord = civilianCards[0].word;
    const ucWord = undercoverCards[0].word;
    assert(
      civilianCards.every((card) => card.word === civWord),
      `Civilians don't share one word: ${civilianCards.map((c) => c.word).join(' | ')}`
    );
    assert(
      civWord.toLowerCase() !== ucWord.toLowerCase(),
      `Civilian and undercover words match: "${civWord}"`
    );
    log(`dealt: civilian word="${civWord}" x3, undercover word="${ucWord}" x1`);

    for (const card of cards) {
      const otherWord = card.role === 'civilian' ? ucWord : civWord;
      const bodyText = await card.page.evaluate(() => document.body.innerText);
      const ownPattern = new RegExp(`\\b${escapeRegex(card.word)}\\b`, 'i');
      const otherPattern = new RegExp(`\\b${escapeRegex(otherWord)}\\b`, 'i');
      assert(ownPattern.test(bodyText), `${card.name}'s page does not show their own word "${card.word}"`);
      assert(
        !otherPattern.test(bodyText),
        `${card.name}'s page leaks the other side's word "${otherWord}"`
      );
      assert(!/\bno word\b/i.test(bodyText), `${card.name}'s page shows "No word" in a 0-Mr.-White game`);
    }
    log('privacy check ok: each page shows only its own word, no "No word" text');

    // ---- 5. Mark every card seen -> discussion round 1 ----
    for (const page of pages) {
      await page.locator('[data-testid="online-card-seen-btn"]').click();
      await page
        .locator('[data-testid="online-card-seen-btn"]')
        .waitFor({ state: 'detached', timeout: 15000 });
    }
    for (const page of pages) {
      await waitPhase(page, 'discussion');
      const roundText = (await roundNumberText(page)).trim();
      assert(/\bRound\s+1\b/.test(roundText), `Expected round 1 after dealing, got "${roundText}"`);
      const starter = (await page.locator('[data-testid="online-starter-name"]').innerText()).trim();
      assert(
        PLAYER_NAMES.includes(starter),
        `Starter "${starter}" is not one of the players`
      );
    }
    log('all cards seen -> discussion round 1');

    // ---- 6. Reload a non-host civilian and resume from the title screen ----
    const reloadCard =
      cards.find((card) => card.index !== 0 && card.role === 'civilian') ||
      cards.find((card) => card.index !== 0);
    assert(reloadCard, 'No non-host card available to reload');
    const reloadPage = reloadCard.page;
    await reloadPage.reload({ waitUntil: 'domcontentloaded' });
    await waitTitleOnlineLabel(reloadPage, 'Resume online');
    await reloadPage.locator('[data-testid="title-online-btn"]').click();
    await waitPhase(reloadPage, 'discussion');
    const restoredCode = (await reloadPage.locator('[data-testid="online-room-code"]').innerText()).trim();
    assert(restoredCode === roomCode, `Reloaded page shows room "${restoredCode}", expected "${roomCode}"`);
    const restoredRole = reloadPage.locator('[data-testid="online-your-role"]');
    await restoredRole.waitFor({ state: 'visible', timeout: 10000 });
    assert(
      (await restoredRole.getAttribute('data-role')) === reloadCard.role,
      `Reloaded page role mismatch: expected ${reloadCard.role}`
    );
    const headerYou = (await reloadPage.locator('.online-head__you').innerText()).trim();
    assert(
      headerYou.includes(reloadCard.name),
      `Reloaded page name "${headerYou}" does not include "${reloadCard.name}"`
    );
    assert(
      (await restoredRole.innerText()).toLowerCase().includes(reloadCard.word.toLowerCase()),
      `Reloaded page does not show ${reloadCard.name}'s word "${reloadCard.word}"`
    );
    log(`reload/resume ok: ${reloadCard.name} (${reloadCard.role}) restored in room ${roomCode}`);

    // ---- 7. Voting tie -> revote candidates ----
    await host.locator('[data-testid="online-open-voting-btn"]').click();
    for (const page of pages) await waitPhase(page, 'voting');

    const [p0, p1] = roster.map((player) => player.id);
    const tieVotes = [
      { page: pages[0], targetId: p1 },
      { page: pages[1], targetId: p0 },
      { page: pages[2], targetId: p1 },
      { page: pages[3], targetId: p0 },
    ];
    for (let i = 0; i < tieVotes.length; i++) {
      const { page, targetId } = tieVotes[i];
      const button = page.locator(
        `[data-testid="online-vote-target"][data-player-id="${targetId}"]`
      );
      await button.waitFor({ state: 'visible', timeout: 10000 });
      await button.click();
      if (i < tieVotes.length - 1) {
        await page.waitForFunction(
          (tid) => {
            const vote = document.querySelector('[data-testid="online-your-vote"]');
            return !!vote && vote.dataset.targetId === tid;
          },
          targetId,
          { timeout: 10000 }
        );
      }
    }
    for (const page of pages) {
      await page.locator('[data-testid="online-revote-note"]').waitFor({ state: 'visible', timeout: 15000 });
      await waitPhase(page, 'voting');
      const vote = page.locator('[data-testid="online-your-vote"]');
      assert(
        (await vote.getAttribute('data-target-id')) === '',
        'Your vote should be cleared during a revote'
      );
    }
    const expectedRevoteCounts = [1, 1, 2, 2];
    for (let i = 0; i < PLAYER_COUNT; i++) {
      const buttons = pages[i].locator('[data-testid="online-vote-target"]');
      const count = await buttons.count();
      assert(
        count === expectedRevoteCounts[i],
        `Expected ${expectedRevoteCounts[i]} revote target(s) on ${PLAYER_NAMES[i]}'s page, got ${count}`
      );
      const targetIds = await buttons.evaluateAll((els) => els.map((el) => el.dataset.playerId));
      if (i === 0) {
        assert(targetIds.length === 1 && targetIds[0] === p1, `Host revote targets were ${targetIds.join(', ')}`);
      } else if (i === 1) {
        assert(targetIds.length === 1 && targetIds[0] === p0, `Ravi revote targets were ${targetIds.join(', ')}`);
      } else {
        assert(
          targetIds.length === 2 && targetIds.includes(p0) && targetIds.includes(p1),
          `${PLAYER_NAMES[i]} revote targets were ${targetIds.join(', ')}`
        );
      }
    }
    log('tie vote -> revote between the host and player 2, votes cleared');

    // ---- 8. Revote: eliminate a known civilian among the tied candidates ----
    const tiedCandidateIds = await pages[2]
      .locator('[data-testid="online-vote-target"]')
      .evaluateAll((els) => els.map((el) => el.dataset.playerId));
    const civTarget = cards.find(
      (card) => tiedCandidateIds.includes(card.id) && card.role === 'civilian'
    );
    assert(civTarget, 'No civilian among the revote candidates');
    const otherCards = cards.filter((card) => card.id !== civTarget.id);
    for (const card of otherCards) {
      const button = card.page.locator(
        `[data-testid="online-vote-target"][data-player-id="${civTarget.id}"]`
      );
      await button.waitFor({ state: 'visible', timeout: 10000 });
      await button.click();
      await card.page.waitForFunction(
        (tid) => {
          const vote = document.querySelector('[data-testid="online-your-vote"]');
          return !!vote && vote.dataset.targetId === tid;
        },
        civTarget.id,
        { timeout: 10000 }
      );
    }
    const civPageButton = civTarget.page
      .locator('[data-testid="online-vote-target"]')
      .first();
    await civPageButton.waitFor({ state: 'visible', timeout: 10000 });
    const civVoteTarget = await civPageButton.getAttribute('data-player-id');
    assert(
      civVoteTarget && civVoteTarget !== civTarget.id,
      `${civTarget.name} should vote for the other tied candidate, got "${civVoteTarget}"`
    );
    await civPageButton.click();
    for (const page of pages) await waitPhase(page, 'elimination');
    for (const page of pages) {
      const result = page.locator('[data-testid="online-elimination-result"]');
      await result.waitFor({ state: 'visible', timeout: 10000 });
      assert(
        (await result.getAttribute('data-player-id')) === civTarget.id,
        'Elimination view shows the wrong player'
      );
      assert(
        (await result.getAttribute('data-role')) === 'civilian',
        'Elimination view shows the wrong role'
      );
    }
    log(`revote eliminated civilian ${civTarget.name}`);

    await host.locator('[data-testid="online-continue-btn"]').click();
    for (const page of pages) {
      await waitPhase(page, 'discussion');
      const roundText = (await roundNumberText(page)).trim();
      assert(/\bRound\s+2\b/.test(roundText), `Expected round 2, got "${roundText}"`);
    }
    log('host continued -> discussion round 2');

    // ---- 9. Round 2: eliminate the known Undercover ----
    const ucCard = undercoverCards[0];
    const livingCards = cards.filter((card) => card.id !== civTarget.id);
    const livingCivilians = livingCards.filter((card) => card.role === 'civilian');
    assert(livingCivilians.length === 2, `Expected 2 living civilians, got ${livingCivilians.length}`);

    await host.locator('[data-testid="online-open-voting-btn"]').click();
    for (const page of pages) await waitPhase(page, 'voting');
    assert(
      (await civTarget.page.locator('[data-testid="online-vote-target"]').count()) === 0,
      `Eliminated player ${civTarget.name} should not get vote targets`
    );

    for (const card of livingCivilians) {
      const button = card.page.locator(
        `[data-testid="online-vote-target"][data-player-id="${ucCard.id}"]`
      );
      await button.waitFor({ state: 'visible', timeout: 10000 });
      await button.click();
      await card.page.waitForFunction(
        (tid) => {
          const vote = document.querySelector('[data-testid="online-your-vote"]');
          return !!vote && vote.dataset.targetId === tid;
        },
        ucCard.id,
        { timeout: 10000 }
      );
    }
    const ucPageButton = ucCard.page.locator('[data-testid="online-vote-target"]').first();
    await ucPageButton.waitFor({ state: 'visible', timeout: 10000 });
    await ucPageButton.click();
    for (const page of pages) await waitPhase(page, 'elimination');
    for (const page of pages) {
      const result = page.locator('[data-testid="online-elimination-result"]');
      await result.waitFor({ state: 'visible', timeout: 10000 });
      assert(
        (await result.getAttribute('data-player-id')) === ucCard.id,
        'Elimination view shows the wrong player in round 2'
      );
      assert(
        (await result.getAttribute('data-role')) === 'undercover',
        'Elimination view does not reveal Undercover in round 2'
      );
    }
    log(`round 2 eliminated undercover ${ucCard.name}`);

    await host.locator('[data-testid="online-continue-btn"]').click();
    for (const page of pages) await waitPhase(page, 'results');
    log('all pages reached results');

    // ---- 10. Results ----
    const expectedPoints = new Map(
      cards.map((card) => [
        card.id,
        card.role === 'civilian' && card.id !== civTarget.id ? '2' : '0',
      ])
    );
    for (let i = 0; i < PLAYER_COUNT; i++) {
      const page = pages[i];
      const results = page.locator('[data-testid="online-results"]');
      await results.waitFor({ state: 'visible', timeout: 10000 });
      assert(
        (await results.getAttribute('data-outcome')) === 'civilians',
        `${PLAYER_NAMES[i]} results outcome was not civilians`
      );
      assert(
        (await results.getAttribute('data-reason')) === 'specials-eliminated',
        `${PLAYER_NAMES[i]} results reason was not specials-eliminated`
      );
      assert(
        (await page.locator('[data-testid="online-civilian-word"]').innerText()).trim() === civWord,
        `${PLAYER_NAMES[i]} results show the wrong civilian word`
      );
      assert(
        (await page.locator('[data-testid="online-undercover-word"]').innerText()).trim() === ucWord,
        `${PLAYER_NAMES[i]} results show the wrong undercover word`
      );
      const rows = page.locator('[data-testid="online-result-row"]');
      assert((await rows.count()) === PLAYER_COUNT, `Expected ${PLAYER_COUNT} result rows on ${PLAYER_NAMES[i]}'s page`);
      const totalText = (await page.locator('[data-testid="online-total-points"]').innerText()).trim();
      assert(totalText.includes('4') && Number(totalText) === 4, `Total points text was "${totalText}"`);
      for (const card of cards) {
        const row = page.locator(
          `[data-testid="online-result-row"][data-player-id="${card.id}"]`
        );
        assert((await row.count()) === 1, `Missing result row for ${card.name}`);
        assert(
          (await row.getAttribute('data-points')) === expectedPoints.get(card.id),
          `Wrong points for ${card.name}: expected ${expectedPoints.get(card.id)}, got ${await row.getAttribute('data-points')}`
        );
        assert(
          (await row.getAttribute('data-role')) === card.role,
          `Wrong revealed role for ${card.name}`
        );
      }
    }
    log('results ok: civilians won (specials eliminated), 2 survivors x2 = 4 points');

    // ---- 11. Restart to lobby ----
    await host.locator('[data-testid="online-restart-btn"]').click();
    for (const page of pages) {
      await waitPhase(page, LOBBY_PHASE);
      await page.waitForFunction(
        (expected) => {
          const rows = [...document.querySelectorAll('[data-testid="online-player-row"]')];
          const count = document.querySelector('[data-testid="online-lobby-count"]');
          return (
            rows.length === expected &&
            !!count &&
            /^4\s*\/\s*4\b/.test(count.textContent.trim())
          );
        },
        PLAYER_COUNT,
        { timeout: 15000 }
      );
    }
    log('restart ok: all 4 pages back in lobby with 4 / 4');

    // ---- 12. Leave room -> entry -> back to title with session cleared ----
    const leaver = pages[1];
    await leaver.locator('[data-testid="online-leave-btn"]').click();
    await leaver.locator('[data-testid="online-entry"]').waitFor({ state: 'visible', timeout: 15000 });
    await leaver.locator('[data-testid="online-entry"] .online-back').click();
    await waitTitleOnlineLabel(leaver, 'Play online');
    log('leave ok: back on title showing "Play online"');

    assert(errors.length === 0, 'Unexpected browser errors:\n  ' + errors.join('\n  '));
    passed = true;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore */
      }
    }
    await stopProcessGroup(vite);
    await stopProcessGroup(server);
  }

  return passed;
}

try {
  const ok = await main();
  log(ok ? 'PASS' : 'FAIL');
  process.exit(ok ? 0 : 1);
} catch (error) {
  console.error('[app-smoke] FAIL:', error && error.stack ? error.stack : error);
  process.exit(1);
}
