// ---------------------------------------------------------------------------
// README screenshot generator.
//
// Builds on the production bundle (run `npm run build` first), boots the game
// in hidden Chromium with the default third-person camera and writes the
// screenshots used by docs/screenshots/*.jpg.
//
//   npm run build && node tests/showcase.mjs
// ---------------------------------------------------------------------------
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs/screenshots');
const PORT = 5181;
const URL_BASE = `http://127.0.0.1:${PORT}/`;

function chromiumPath() {
  const candidates = [
    process.env.CHROME_PATH,
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1169/chrome-win/chrome.exe'),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

async function waitForServer(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

fs.mkdirSync(OUT, { recursive: true });
const server = spawn(
  process.execPath,
  [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'],
  { cwd: ROOT, stdio: 'ignore' }
);

const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 86 });

// Staged screenshots look bad when a teammate happens to stand between the
// camera and the ball-handler, so slide anyone on the camera ray aside.
const clearView = (page) =>
  page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    const app = cs.app;
    const c = g.controlled;
    if (!c) return;
    const cam = app.camera.position;
    const dx = c.pos.x - cam.x;
    const dz = c.pos.z - cam.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    for (const p of g.allPlayers) {
      if (p === c) continue;
      const px = p.pos.x - cam.x;
      const pz = p.pos.z - cam.z;
      const along = px * nx + pz * nz;
      const perp = px * nz - pz * nx;
      if (along > -1.5 && along < len - 0.6 && Math.abs(perp) < 1.6) {
        const side = perp >= 0 ? -1 : 1;
        p.setPosition(p.pos.x - nz * 2.8 * side, p.pos.z + nx * 2.8 * side);
      }
    }
    app.ui.updateHUD(g);
    app.render();
  });

let browser;
async function main() {
  await waitForServer(URL_BASE);
  browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto(`${URL_BASE}?quality=high`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 180000 });
  await page.waitForTimeout(700);
  await shot(page, 'menu.jpg');

  await page.click('#btn-start');
  await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    const app = cs.app;
    app.running = false;
    g.teams.away.players.forEach((p) => {
      p.ai.stealCd = 999;
    });
    cs.advance(2.0);
    cs.setHomeBall(6.8, -0.8);
    cs.advance(1.2);
    document.getElementById('toast').classList.remove('show');
    app.ui.updateHUD(g);
    app.render();
  });
  await clearView(page);
  await page.waitForTimeout(250);
  await shot(page, 'gameplay.jpg');

  await page.keyboard.down('Space');
  await page.evaluate(() => {
    const cs = window.__CS__;
    cs.advance(0.55);
    cs.app.ui.updateHUD(cs.game);
    cs.app.render();
  });
  await clearView(page);
  await page.waitForTimeout(200);
  await shot(page, 'charge.jpg');
  await page.keyboard.up('Space');
  await page.evaluate(() => {
    const cs = window.__CS__;
    cs.advance(0.55);
    cs.app.ui.updateHUD(cs.game);
    cs.app.render();
  });
  await clearView(page);
  await page.waitForTimeout(200);
  await shot(page, 'shot.jpg');

  // Desktop touch layout, still in the third-person view.
  await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    cs.app.setSetting('inputMode', 'touch');
    g.state = 'live';
    g.clock = 200;
    g.ball.state = 'dead';
    cs.setHomeBall(6.5, 0);
    cs.advance(1.4);
    document.getElementById('toast').classList.remove('show');
    cs.app.ui.updateHUD(g);
    cs.app.render();
  });
  await clearView(page);
  await page.waitForTimeout(250);
  await shot(page, 'touch-desktop.jpg');

  await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    g.state = 'live';
    g.clock = 0.1;
    g.ball.state = 'dead';
    g.possession = 'home';
    cs.advance(0.3);
    cs.app.ui.updateHUD(g);
    cs.app.render();
  });
  await page.waitForTimeout(200);
  await shot(page, 'break.jpg');

  await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    g.state = 'live';
    g.quarter = 4;
    g.clock = 0.1;
    g.ball.state = 'dead';
    g.possession = 'home';
    g.teams.home.score = 88;
    g.teams.away.score = 81;
    g.teams.home.players[0].stats.points = 31;
    g.teams.home.players[0].stats.assists = 8;
    g.teams.home.players[0].stats.rebounds = 5;
    g.teams.home.players[1].stats.points = 22;
    g.teams.home.players[2].stats.points = 14;
    g.teams.away.players[0].stats.points = 26;
    g.teams.away.players[1].stats.points = 21;
    cs.advance(0.3);
    cs.app.ui.updateHUD(g);
    cs.app.render();
  });
  await page.waitForTimeout(200);
  await shot(page, 'end.jpg');
  await page.close();

  // Mobile landscape touch layout.
  const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  mobile.on('pageerror', (e) => errors.push(`mobile: ${e.message}`));
  await mobile.goto(`${URL_BASE}?autostart=1&quality=low&touch=1`, { waitUntil: 'domcontentloaded' });
  await mobile.waitForFunction(() => window.__READY__ === true, null, { timeout: 180000 });
  await mobile.evaluate(() => {
    const cs = window.__CS__;
    cs.app.running = false;
    const g = cs.game;
    g.ai.update = () => {};
    cs.setHomeBall(6, 0);
    cs.advance(1.4);
    document.getElementById('toast').classList.remove('show');
    cs.app.ui.updateHUD(g);
    cs.app.render();
  });
  await clearView(mobile);
  await mobile.waitForTimeout(250);
  await shot(mobile, 'mobile.jpg');
  await mobile.close();

  if (errors.length) {
    console.error('page errors:', errors.slice(0, 5));
    process.exitCode = 1;
  }
  console.log(`showcase screenshots written to ${path.relative(ROOT, OUT)}`);
}

try {
  await main();
} finally {
  await browser?.close();
  server.kill();
}
