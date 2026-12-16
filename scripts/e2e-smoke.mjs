// End-to-end smoke test: two real browser clients play one online turn, reconnect, and finish via forfeit.
// Usage:
//   Terminal 1: npm run dev      (or: npm run build && npm start)
//   Terminal 2: npm run test:e2e
// Env:
//   GAME_URL=http://localhost:5173   (default; use http://localhost:2567 for the single-service production build)
//   CHROME_PATH=/path/to/chrome      (defaults to macOS Google Chrome)
import { chromium } from 'playwright-core';

const BASE_URL = (process.env.GAME_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
const CHROME_PATH = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function assert(cond, message) {
  if (!cond) throw new Error(`E2E assertion failed: ${message}`);
}

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
const errors = [];
try {
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  for (const [name, page] of [['A', pageA], ['B', pageB]]) {
    page.on('pageerror', (e) => errors.push(`[${name}] pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[${name}] console: ${m.text()}`);
    });
  }

  // 1. Create a private room
  await pageA.goto(BASE_URL, { waitUntil: 'networkidle' });
  await pageA.fill('#input-nickname', 'SmokeAlice');
  await pageA.click('#btn-create-game');
  await pageA.waitForSelector('#screen-lobby.active', { timeout: 8000 });
  const code = (await pageA.locator('#lobby-room-code').innerText()).trim();
  assert(/^[A-Z2-9]{4}$/.test(code), `room code format (${code})`);

  // 2. Join through the invitation link
  await pageB.goto(`${BASE_URL}/?room=${code}`, { waitUntil: 'networkidle' });
  assert(await pageB.locator('#invite-banner').isVisible(), 'invite banner visible');
  await pageB.fill('#input-nickname', 'SmokeBob');
  await pageB.click('#btn-invite-join');
  await pageB.waitForSelector('#screen-lobby.active', { timeout: 8000 });
  await pageA.waitForFunction(() => document.querySelectorAll('.player-card:not(.empty)').length === 2, null, { timeout: 4000 });

  // 3. Ready up and start
  await pageA.click('#btn-lobby-ready');
  await pageB.click('#btn-lobby-ready');
  await pageA.waitForFunction(() => !document.querySelector('#btn-lobby-start')?.disabled, null, { timeout: 3000 });
  await pageA.click('#btn-lobby-start');
  await pageA.waitForSelector('#screen-game.active', { timeout: 8000 });
  await pageB.waitForSelector('#screen-game.active', { timeout: 8000 });
  await pageA.waitForTimeout(1500);

  // 4. Exactly one client is active; the other cannot fire
  const aActive = (await pageA.locator('#hud-turn-badge').innerText()).includes('YOUR');
  const bActive = (await pageB.locator('#hud-turn-badge').innerText()).includes('YOUR');
  assert(aActive !== bActive, 'exactly one active player');
  const active = aActive ? pageA : pageB;
  const other = aActive ? pageB : pageA;
  assert(await other.locator('#btn-fire').isDisabled(), 'inactive player fire button disabled');

  // 5. Aim with the mouse, fire with the keyboard, wait for the authoritative turn advance
  const box = await active.locator('#game-canvas canvas').boundingBox();
  assert(box, 'game canvas rendered');
  await active.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.35);
  await active.waitForTimeout(200);
  await active.keyboard.press('f');
  await active.waitForFunction(() => document.querySelector('#hud-turn')?.textContent === '2', null, { timeout: 12000 });
  await other.waitForFunction(() => document.querySelector('#hud-turn')?.textContent === '2', null, { timeout: 4000 });

  // 6. Reload the non-active client: it reconnects automatically and restores the match
  const reloading = active === pageA ? pageB : pageA;
  const reloadingName = active === pageA ? 'B' : 'A';
  await reloading.reload({ waitUntil: 'domcontentloaded' });
  await reloading.waitForSelector('#screen-game.active', { timeout: 10000 });
  await reloading.waitForFunction(() => document.querySelector('#game-loading')?.classList.contains('hidden'), null, { timeout: 8000 });
  assert((await reloading.locator('#hud-turn').innerText()).trim() === '2', 'reconnected client is on turn 2');
  assert((await reloading.locator('.roster-team').count()) === 2, 'reconnected client restored both teams');
  console.log(`  reconnect ok (${reloadingName})`);

  // 7. One player leaves -> the other wins, sees the post-game panel, and can return to the lobby
  const stayer = reloading;
  const leaver = active;
  await leaver.click('#btn-game-leave');
  await leaver.waitForSelector('#modal-confirm:not(.hidden)', { timeout: 3000 });
  await leaver.click('#btn-confirm-yes');
  await stayer.waitForSelector('#gameover-panel:not(.hidden)', { timeout: 6000 });
  const title = await stayer.locator('#gameover-title').innerText();
  assert(/WINS!/.test(title), `game over title (${title})`);
  assert(await stayer.locator('#btn-back-lobby').isVisible(), 'host can return to lobby');
  await stayer.click('#btn-back-lobby');
  await stayer.waitForSelector('#screen-lobby.active', { timeout: 5000 });
  assert((await stayer.locator('.player-card:not(.empty)').count()) === 1, 'lobby keeps the remaining host');

  assert(errors.length === 0, `no browser errors: ${errors.join(' | ')}`);
  console.log(`E2E smoke test passed against ${BASE_URL} (room ${code})`);
} finally {
  await browser.close();
}
