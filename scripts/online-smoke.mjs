// End-to-end smoke test for the online multiplayer backend and test page.
//
// It builds the .NET server, starts it on a free local port, opens four tabs of
// /test.html (one tab = one player), and plays a 4-player game with 1 Undercover
// and 0 Mr. White: lobby -> deal -> privacy check -> reconnect -> voting ->
// elimination -> discussion loop -> results -> restart.
//
// Usage: node scripts/online-smoke.mjs
// Requires: .NET 10 SDK at ~/.dotnet, playwright-core + Chromium (CHROMIUM_PATH
// or /usr/bin/chromium, same as scripts/screenshots.mjs).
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
const PLAYER_NAMES = ['Host', 'Player 2', 'Player 3', 'Player 4'];

const log = (...args) => console.log('[smoke]', ...args);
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
  return text.split(/\r?\n/).slice(-lines).join('\n');
}

async function waitPhase(page, phases, timeout = 10000) {
  const list = Array.isArray(phases) ? phases : [phases];
  await page.waitForFunction(
    (allowed) => allowed.includes(document.body.dataset.phase),
    list,
    { timeout }
  );
}

// Reads the latest state from the debug "Raw state" block in the test page.
async function readState(page) {
  const text = await page.locator('#raw-json').textContent();
  return JSON.parse(text);
}

async function waitHubJoined(page, timeout = 15000) {
  await page.waitForFunction(() => {
    const status = document.querySelector('[data-testid="connection-status"]');
    if (!status || status.dataset.status !== 'connected') return false;
    const raw = document.querySelector('#raw-json');
    if (!raw) return false;
    try {
      const state = JSON.parse(raw.textContent);
      const me = state.players.find((p) => p.id === state.you.playerId);
      return !!(me && me.isConnected);
    } catch {
      return false;
    }
  }, null, { timeout });
}

async function waitAllConnected(page, timeout = 10000) {
  await page.waitForFunction(() => {
    const raw = document.querySelector('#raw-json');
    if (!raw) return false;
    try {
      const state = JSON.parse(raw.textContent);
      return state.players.every((p) => p.isConnected);
    } catch {
      return false;
    }
  }, null, { timeout });
}

// Deterministic voting helper. pickTarget decides the target from the current
// living players; in a revote it is restricted to the tied candidates. Every
// voter votes for the target, except the target who votes for another eligible
// player.
async function runVotingRound(pages, pickTarget) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const hostState = await readState(pages[0]);
    assert(hostState.phase === 'voting', `Expected voting phase, got ${hostState.phase}`);

    const aliveIds = hostState.players.filter((p) => p.isAlive).map((p) => p.id);
    const revote = hostState.voting.revoteCandidateIds || [];
    let eligible = aliveIds;
    if (revote.length > 0) eligible = aliveIds.filter((id) => revote.includes(id));

    let target = pickTarget(hostState, eligible);
    if (!eligible.includes(target)) target = eligible[0];
    const backup = eligible.find((id) => id !== target);
    assert(target, 'No eligible voting target found.');
    assert(backup, 'No backup voting target found.');

    let votedSoFar = 0;
    for (const page of pages) {
      const state = await readState(page);
      if (!state.you.isAlive) continue;

      const voterId = state.you.playerId;
      const voteTarget = voterId === target ? backup : target;
      // Wait until this tab's voting view has the button for the chosen target.
      const button = page.locator(`[data-testid="vote-btn"][data-player-id="${voteTarget}"]`);
      await button.waitFor({ state: 'visible', timeout: 10000 });
      await button.click();

      votedSoFar += 1;
      const expectedVotes = votedSoFar;
      await page.waitForFunction(
        ({ voteTarget: chosen, expected }) => {
          // The final vote can move the whole page straight to elimination.
          if (document.body.dataset.phase !== 'voting') return true;
          const selected = document.querySelector('[data-testid="vote-btn"].selected');
          if (selected && selected.dataset.playerId === chosen) return true;
          const countEl = document.querySelector('[data-testid="voted-count"]');
          const match = countEl && countEl.textContent.match(/^\s*(\d+)/);
          return !!(match && Number(match[1]) >= expected);
        },
        { voteTarget, expected: expectedVotes },
        { timeout: 10000 }
      );
    }

    // All living players voted. Either someone is eliminated or a tie starts a revote.
    await pages[0].waitForFunction(
      () => document.body.dataset.phase !== 'voting',
      null,
      { timeout: 10000 }
    );
    const phase = await pages[0].evaluate(() => document.body.dataset.phase);
    if (phase === 'elimination' || phase === 'results') return target;
    if (phase !== 'voting') throw new Error(`Unexpected phase after voting: ${phase}`);
    log(`revote ${attempt + 1}: votes tied, voting again between tied candidates`);
  }
  throw new Error('Voting did not produce an elimination after several revotes.');
}

async function main() {
  const env = { ...process.env, DOTNET_ROOT };
  env.PATH = `${DOTNET_ROOT}:${process.env.PATH || ''}`;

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

  if (!existsSync(CHROMIUM)) {
    throw new Error(`Chromium binary not found at ${CHROMIUM} (set CHROMIUM_PATH)`);
  }

  const port = await pickFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  log(`starting server on ${baseUrl}`);
  const server = spawn(
    'dotnet',
    ['run', '--project', 'server/Server', '--no-build', '--no-launch-profile', '--urls', baseUrl],
    {
      cwd: ROOT,
      env: { ...env, ASPNETCORE_URLS: baseUrl, ASPNETCORE_ENVIRONMENT: 'Production' },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });
  let serverExited = false;
  server.on('exit', () => { serverExited = true; });

  let browser = null;
  let passed = false;

  try {
    // Wait for /api/health (up to 60s).
    let healthy = false;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      if (serverExited) {
        throw new Error('Server exited before becoming healthy.\n' + tail(serverLog));
      }
      try {
        const response = await fetch(`${baseUrl}/api/health`);
        if (response.ok) {
          healthy = true;
          break;
        }
      } catch {
        // Not listening yet.
      }
      await sleep(300);
    }
    if (!healthy) throw new Error('Server did not become healthy within 60s.\n' + tail(serverLog));
    log('server healthy');

    browser = await chromium.launch({
      executablePath: CHROMIUM,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext();
    const pages = [];
    const errors = [];
    // Chromium logs a console error for every non-2xx fetch. The settings test
    // below intentionally sends one invalid request; allow exactly that one 400.
    let expectedConsoleErrors = 0;

    for (let i = 0; i < PLAYER_COUNT; i++) {
      const page = await context.newPage();
      const label = `tab${i + 1}(${PLAYER_NAMES[i]})`;
      page.on('pageerror', (err) => errors.push(`${label} pageerror: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (expectedConsoleErrors > 0 && text.includes('status of 400')) {
          expectedConsoleErrors -= 1;
          return;
        }
        errors.push(`${label} console: ${text}`);
      });
      await page.goto(`${baseUrl}/test.html`, { waitUntil: 'domcontentloaded' });
      await waitPhase(page, 'entry');
      pages.push(page);
    }
    log('4 tabs loaded /test.html');

    // ---- Lobby: host creates a 4-player, 1 Undercover, 0 Mr. White room ----
    const host = pages[0];
    await host.locator('[data-testid="name-input"]').fill(PLAYER_NAMES[0]);
    await host.locator('[data-testid="settings-player-count"]').fill('4');
    await host.locator('[data-testid="settings-undercover"]').fill('1');
    await host.locator('[data-testid="settings-mrwhite"]').fill('0');
    await host.locator('[data-testid="settings-category"]').selectOption('All');
    await host.locator('[data-testid="create-btn"]').click();
    await waitPhase(host, 'lobby');
    await waitHubJoined(host);

    const roomCode = (await host.locator('[data-testid="room-code"]').innerText()).trim();
    assert(/^[A-Z0-9]{4}$/.test(roomCode), `Unexpected room code: "${roomCode}"`);
    log('room created:', roomCode);

    for (let i = 1; i < PLAYER_COUNT; i++) {
      const page = pages[i];
      await page.locator('[data-testid="name-input"]').fill(PLAYER_NAMES[i]);
      await page.locator('[data-testid="join-code-input"]').fill(roomCode);
      await page.locator('[data-testid="join-btn"]').click();
      await waitPhase(page, 'lobby');
      await waitHubJoined(page);
    }
    await host.waitForFunction(
      (count) => {
        const el = document.querySelector('[data-testid="lobby-count"]');
        return el && el.textContent.trim() === `${count} / ${count}`;
      },
      PLAYER_COUNT,
      { timeout: 10000 }
    );
    log('all 4 joined the lobby');

    // ---- Host settings: validation error banner, then a valid save ----
    const versionBeforeSave = (await readState(host)).version;
    await host.locator('[data-testid="settings-undercover"]').fill('3');
    expectedConsoleErrors += 1;
    await host.locator('[data-testid="save-settings-btn"]').click();
    await host.locator('[data-testid="error-banner"]').waitFor({ state: 'visible', timeout: 5000 });
    const bannerText = await host.locator('[data-testid="error-banner"]').innerText();
    assert(bannerText.includes('Civilians must outnumber'),
      `Unexpected settings error banner: "${bannerText}"`);

    await host.locator('[data-testid="settings-undercover"]').fill('1');
    await host.locator('[data-testid="save-settings-btn"]').click();
    await host.waitForFunction(
      (previousVersion) => {
        const raw = document.querySelector('#raw-json');
        try {
          return JSON.parse(raw.textContent).version > previousVersion;
        } catch {
          return false;
        }
      },
      versionBeforeSave,
      { timeout: 10000 }
    );
    assert(await host.locator('[data-testid="error-banner"]').isHidden(),
      'Error banner should be hidden after a successful command');
    log('host settings save + error banner ok');

    // ---- Deal ----
    await host.locator('[data-testid="start-btn"]').click();
    const cards = [];
    for (let i = 0; i < PLAYER_COUNT; i++) {
      const page = pages[i];
      await waitPhase(page, 'dealing');
      const role = await page.locator('[data-testid="your-card"]').getAttribute('data-role');
      const word = (await page.locator('[data-testid="card-word"]').innerText()).trim();
      const state = await readState(page);
      const me = state.players.find((p) => p.id === state.you.playerId);
      cards.push({ index: i, role, word, id: state.you.playerId, name: me.name });
    }

    const civilians = cards.filter((c) => c.role === 'civilian');
    const undercovers = cards.filter((c) => c.role === 'undercover');
    assert(civilians.length === 3, `Expected 3 civilians, got ${civilians.length}`);
    assert(undercovers.length === 1, `Expected 1 undercover, got ${undercovers.length}`);
    const civWord = civilians[0].word;
    const ucWord = undercovers[0].word;
    assert(civWord && ucWord && civWord.toLowerCase() !== ucWord.toLowerCase(),
      `Expected two different words, got "${civWord}" and "${ucWord}"`);
    for (const card of cards) {
      assert(card.word === (card.role === 'civilian' ? civWord : ucWord),
        `${card.name} sees the wrong word for role ${card.role}`);
    }
    log(`dealt: civilians word="${civWord}" (x3), undercover word="${ucWord}" (x1)`);

    // ---- Privacy: a tab only sees its own word, never the other side's ----
    for (const card of cards) {
      const page = pages[card.index];
      const bodyText = await page.evaluate(() => document.body.textContent || '');
      const otherWord = card.role === 'civilian' ? ucWord : civWord;
      const otherPattern = new RegExp(`\\b${escapeRegex(otherWord)}\\b`, 'i');
      assert(!otherPattern.test(bodyText),
        `${card.name}'s tab exposes the other side's secret word "${otherWord}"`);
      const ownPattern = new RegExp(`\\b${escapeRegex(card.word)}\\b`, 'i');
      assert(ownPattern.test(bodyText), `${card.name}'s tab does not show their own word`);

      const state = await readState(page);
      for (const player of state.players) {
        assert(!('role' in player) && !('word' in player),
          `Public player row for ${player.name} leaks role/word`);
      }
      assert(state.results == null, 'Results leaked before the game ended');
      if (card.role === 'civilian') assert(state.you.word !== ucWord, 'Civilian state contains undercover word');
      if (card.role === 'undercover') assert(state.you.word !== civWord, 'Undercover state contains civilian word');
    }
    log('privacy check ok (no tab sees the other word)');

    // ---- Mark all cards seen -> discussion ----
    for (const page of pages) {
      await page.locator('[data-testid="card-seen-btn"]').click();
    }
    for (const page of pages) await waitPhase(page, 'discussion');
    log('all cards seen -> discussion');

    // ---- Reconnect: reload one tab mid-flow and verify restoration ----
    const reloadIndex = 2;
    const reloadCard = cards[reloadIndex];
    await pages[reloadIndex].reload({ waitUntil: 'domcontentloaded' });
    await waitPhase(pages[reloadIndex], 'discussion');
    await waitHubJoined(pages[reloadIndex]);
    await waitAllConnected(host); // host sees the other tab reconnected

    const restoredPage = pages[reloadIndex];
    const restoredRoom = (await restoredPage.locator('[data-testid="room-code"]').innerText()).trim();
    assert(restoredRoom === roomCode, `Reloaded tab shows room "${restoredRoom}", expected "${roomCode}"`);
    const headerCard = (await restoredPage.locator('[data-testid="header-card"]').innerText()).trim();
    const roleText = reloadCard.role === 'civilian' ? 'Civilian' : 'Undercover';
    assert(headerCard.includes(roleText) && headerCard.includes(reloadCard.word),
      `Reloaded tab did not restore card in header (got "${headerCard}")`);
    const restoredState = await readState(restoredPage);
    assert(restoredState.phase === 'discussion', `Reloaded tab phase is ${restoredState.phase}`);
    assert(restoredState.you.role === reloadCard.role && restoredState.you.word === reloadCard.word,
      'Reloaded tab did not restore role/word from sessionStorage');
    const savedSession = await restoredPage.evaluate(() => sessionStorage.getItem('mrwhite.test.session'));
    assert(savedSession && savedSession.includes(roomCode), 'sessionStorage session missing after reload');
    log(`reload check ok (${reloadCard.name}'s tab restored ${roleText} "${reloadCard.word}")`);

    // ---- Voting / elimination loop until results ----
    const roleById = new Map(cards.map((c) => [c.id, c.role]));
    let phase = 'discussion';
    let firstRound = true;

    for (let round = 1; round <= 8 && phase === 'discussion'; round++) {
      await host.locator('[data-testid="open-voting-btn"]').click();
      for (const page of pages) await waitPhase(page, 'voting');

      let target;
      if (firstRound) {
        // First vote: pick a player who is NOT the host.
        target = await runVotingRound(pages, (hostState, eligible) => {
          return eligible.find((id) => id !== hostState.hostId) || eligible[0];
        });
        firstRound = false;
      } else {
        // Later rounds: first living player in shared order; target votes second.
        target = await runVotingRound(pages, (hostState, eligible) => eligible[0]);
      }

      for (const page of pages) await waitPhase(page, ['elimination', 'results']);
      const hostState = await readState(host);
      assert(hostState.phase === 'elimination', `Expected elimination, got ${hostState.phase}`);
      assert(hostState.elimination && hostState.elimination.playerId === target,
        `Elimination player mismatch: ${JSON.stringify(hostState.elimination)} vs ${target}`);
      const targetPlayer = hostState.players.find((p) => p.id === target);
      const expectedRole = roleById.get(target);

      for (const page of pages) {
        const box = page.locator('[data-testid="elimination-result"]');
        await box.waitFor({ state: 'visible', timeout: 10000 });
        assert((await box.getAttribute('data-player-id')) === target, 'Elimination view shows wrong player id');
        assert((await box.getAttribute('data-role')) === expectedRole, 'Elimination view shows wrong role');
        const text = await box.innerText();
        assert(text.includes(targetPlayer.name), `Elimination view does not name ${targetPlayer.name}`);
      }
      log(`round ${round}: eliminated ${targetPlayer.name} (${expectedRole})`);

      await host.locator('[data-testid="continue-btn"]').click();
      for (const page of pages) await waitPhase(page, ['discussion', 'mrwhite-guess', 'results']);
      phase = await host.evaluate(() => document.body.dataset.phase);
      assert(phase !== 'mrwhite-guess', 'Unexpected mrwhite-guess phase with 0 Mr. White');
      for (const page of pages) await waitPhase(page, phase);
      if (phase === 'discussion') log(`round ${round}: next discussion started`);
    }
    assert(phase === 'results', `Game did not reach results (ended in ${phase})`);
    log('game reached results');

    // ---- Results ----
    const resultsState = await readState(host);
    const results = resultsState.results;
    assert(results, 'Results block missing');
    assert(results.civilianWord === civWord && results.undercoverWord === ucWord,
      `Results words "${results.civilianWord}"/"${results.undercoverWord}" do not match dealt words`);
    assert(results.entries.length === PLAYER_COUNT, `Expected ${PLAYER_COUNT} result entries`);

    const playerById = new Map(resultsState.players.map((p) => [p.id, p]));
    let expectedPoints = 0;
    for (const entry of results.entries) {
      const player = playerById.get(entry.playerId);
      if (results.outcome === 'civilians') {
        if (entry.role === 'civilian' && player.isAlive) expectedPoints += 2;
      } else if (results.outcome === 'undercover') {
        if (entry.role === 'undercover' && player.isAlive) expectedPoints += 4;
      } else {
        throw new Error(`Unexpected outcome in this 0-Mr.-White game: ${results.outcome}`);
      }
    }
    assert(expectedPoints > 0, 'Expected the winning side to score points');

    for (const page of pages) {
      await waitPhase(page, 'results');
      const rows = page.locator('[data-testid="result-row"]');
      assert((await rows.count()) === PLAYER_COUNT, 'Results table does not have 4 rows');
      assert((await page.locator('[data-testid="civilian-word"]').innerText()).trim() === civWord,
        'Civilian word not shown on results');
      assert((await page.locator('[data-testid="undercover-word"]').innerText()).trim() === ucWord,
        'Undercover word not shown on results');
      const pointTexts = await page.locator('[data-testid="result-points"]').allInnerTexts();
      const domTotal = pointTexts.reduce((sum, text) => sum + Number(text.trim()), 0);
      const shownTotal = Number((await page.locator('[data-testid="points-total"]').innerText()).trim());
      assert(Number.isFinite(domTotal) && domTotal === shownTotal,
        `Results rows sum ${domTotal} != shown total ${shownTotal}`);
      assert(shownTotal === expectedPoints,
        `Points total ${shownTotal} != expected ${expectedPoints} for ${results.outcome}`);
    }
    log(`results ok: ${results.outcome} (${results.reason}), total points ${expectedPoints}`);

    // ---- Restart returns all tabs to the lobby ----
    await host.locator('[data-testid="restart-btn"]').click();
    for (const page of pages) {
      await waitPhase(page, 'lobby');
      const countText = (await page.locator('[data-testid="lobby-count"]').innerText()).trim();
      assert(countText === `${PLAYER_COUNT} / ${PLAYER_COUNT}`, `Lobby count after restart was "${countText}"`);
      const code = (await page.locator('[data-testid="room-code"]').innerText()).trim();
      assert(code === roomCode, 'Room code changed after restart');
    }
    log('restart ok: all 4 tabs back in lobby');

    assert(errors.length === 0, 'Unexpected browser errors:\n  ' + errors.join('\n  '));
    passed = true;
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
    }
    if (server && server.exitCode === null) {
      try { process.kill(-server.pid, 'SIGTERM'); } catch { /* ignore */ }
      await Promise.race([once(server, 'exit'), sleep(3000)]).catch(() => {});
      if (server.exitCode === null) {
        try { process.kill(-server.pid, 'SIGKILL'); } catch { /* ignore */ }
      }
    }
  }

  return passed;
}

try {
  const ok = await main();
  log(ok ? 'PASS' : 'FAIL');
  process.exit(ok ? 0 : 1);
} catch (error) {
  console.error('[smoke] FAIL:', error && error.stack ? error.stack : error);
  process.exit(1);
}
