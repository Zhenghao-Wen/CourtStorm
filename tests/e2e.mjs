// ---------------------------------------------------------------------------
// CourtStorm end-to-end test.
//
// Runs entirely in hidden headless Chromium (no desktop windows), against the
// production Vite build. It boots the game, plays through the tip-off, charge
// meter, passing, free throws, a quarter break, the final screen and the mobile
// touch layout, asserting that no runtime errors occur.
// ---------------------------------------------------------------------------
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5180;
const GAME_URL = `http://127.0.0.1:${PORT}/`;
const OUT = path.join(ROOT, 'test-output');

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
assert.ok(fs.existsSync(path.join(ROOT, 'dist/index.html')), 'dist/index.html is missing — run npm run build first');
const server = spawn(
  process.execPath,
  [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'],
  { cwd: ROOT, stdio: 'ignore' }
);
let browser;
const errors = [];

async function main() {
  assert.ok(await waitForServer(GAME_URL), 'preview server did not start');
  const exe = chromiumPath();
  assert.ok(exe, 'No Chromium/Chrome executable found');
  browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(120000);
  page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`CONSOLE: ${msg.text()}`);
  });

  await page.goto(`${GAME_URL}?quality=low`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__READY__ === true || window.__COURTSTORM_ERROR__, null, { timeout: 180000 });
  assert.equal(await page.evaluate(() => window.__COURTSTORM_ERROR__ || null), null);

  // ---- menu -----------------------------------------------------------------
  assert.ok(await page.isVisible('#screen-menu'));
  assert.ok(await page.isVisible('#btn-start'));
  assert.equal(await page.evaluate(() => !!document.getElementById('btn-challenges') || !!document.getElementById('panel-challenge')), false);
  const mocap = await page.evaluate(() => ({
    loaded: !!window.__CS__.app.mocap,
    clips: Object.keys(window.__CS__.app.mocap?.clips ?? {}),
    rigs: window.__CS__.app.game.allPlayers.filter((p) => p.mocapRig).length,
  }));
  assert.ok(mocap.loaded, 'CMU mocap pack should be loaded');
  assert.ok(mocap.clips.includes('shoot') && mocap.clips.includes('dribble') && mocap.clips.includes('defense'));
  assert.equal(mocap.rigs, 10, 'every player should have a mocap retarget rig');
  const visuals = await page.evaluate(() => {
    const cs = window.__CS__;
    const players = cs.app.game.allPlayers;
    return {
      loaded: !!cs.app.playerModel,
      avatars: Object.keys(cs.app.playerModel ?? {}),
      visuals: players.filter((p) => p.visual).length,
      hiddenBodies: players.filter((p) => p.visual && p.body.visible === false).length,
      bones: Object.keys(players[0].visual?.bones ?? {}).length,
    };
  });
  assert.ok(visuals.loaded, 'anime VRM player model should be loaded');
  assert.deepEqual(visuals.avatars.sort(), ['away', 'home']);
  assert.equal(visuals.visuals, 10, 'every player should use the anime model');
  assert.equal(visuals.hiddenBodies, 10, 'procedural bodies should be hidden behind the anime models');
  assert.ok(visuals.bones >= 50, `VRM humanoid should have a full anime skeleton, got ${visuals.bones} bones`);
  await page.screenshot({ path: path.join(OUT, 'e2e-menu.png') });
  await page.click('#btn-howto');
  assert.ok(await page.isVisible('#panel-howto'));
  await page.click('[data-close="panel-howto"]');
  assert.ok(!(await page.isVisible('#panel-howto')));

  // Appearance presets preview on the attract game and save.
  await page.click('#btn-appearance');
  assert.ok(await page.isVisible('#panel-appearance'));
  await page.evaluate(() => {
    document.querySelector('[data-setting="kitHome"] [data-value="1"]').click();
    document.querySelector('[data-setting="shoeTone"] [data-value="2"]').click();
  });
  const appearance = await page.evaluate(() => ({
    kitHome: window.__CS__.app.settings.kitHome,
    shoeTone: window.__CS__.app.settings.shoeTone,
    jersey: window.__CS__.app.game.teams.home.players[0].mats.jersey.color.getHexString(),
    shoe: window.__CS__.app.game.teams.home.players[0].mats.shoe.color.getHexString(),
    modelKit: Object.values(
      window.__CS__.app.game.teams.home.players[0].visual?.materials ?? {}
    ).find((m) => m.name.includes('_Tops_') && !m.name.includes('(Outline)'))?.uniforms
      ?.litFactor?.value?.getHexString(),
  }));
  assert.equal(appearance.kitHome, 1);
  assert.equal(appearance.shoeTone, 2);
  assert.equal(appearance.jersey, '141a24');
  assert.equal(appearance.shoe, 'b8ff3a');
  assert.equal(appearance.modelKit, '141a24');
  await page.evaluate(() => {
    document.querySelector('[data-setting="kitHome"] [data-value="0"]').click();
    document.querySelector('[data-setting="shoeTone"] [data-value="0"]').click();
  });
  await page.click('[data-close="panel-appearance"]');

  const halftime = await page.evaluate(() => {
    const arena = window.__CS__.app.arena;
    arena.startHalftimeShow(2);
    return {
      dancers: arena.dancersGroup.visible,
      confetti: arena.confettiPoints.visible,
      count: arena.dancers.length,
    };
  });
  assert.ok(halftime.dancers && halftime.confetti && halftime.count === 4);
  await page.evaluate(() => window.__CS__.app.arena.stopHalftimeShow());

  // Input mode is selectable before tip-off.
  const inputModes = await page.evaluate(() => {
    const out = {};
    for (const mode of ['touch', 'keyboard', 'auto']) {
      document.querySelector(`[data-setting="inputMode"] [data-value="${mode}"]`).click();
      out[mode] = window.__CS__.app.settings.inputMode;
    }
    return out;
  });
  assert.deepEqual(inputModes, { touch: 'touch', keyboard: 'keyboard', auto: 'auto' });

  // Start through the real button, then stop the RAF so the test is
  // deterministic and cheap under software WebGL.
  await page.click('#btn-start');
  await page.evaluate(() => {
    const cs = window.__CS__;
    cs.app.running = false;
    // deterministic logic tests: keep automatic highlight replays out of the
    // way, then exercise the replay system explicitly below.
    cs.game.settings.replays = false;
  });
  const step = async (seconds) =>
    page.evaluate((s) => {
      const cs = window.__CS__;
      cs.advance(s);
      cs.app.ui.updateHUD(cs.game);
      cs.app.render();
      return cs.getState();
    }, seconds);

  await step(2.0);
  let st = await page.evaluate(() => window.__CS__.getState());
  assert.equal(st.state, 'live', 'tip-off should resolve to live play');
  assert.ok(st.players.length === 10);
  const cameraMode = await page.evaluate(() => window.__CS__.app.cameraRig.mode);
  assert.equal(cameraMode, 'third', 'third-person follow should be the default camera');
  const touchOnDesktop = await page.evaluate(() =>
    !document.getElementById('touch-controls').classList.contains('hidden')
  );
  assert.equal(touchOnDesktop, false, 'desktop auto mode should use keyboard hints');
  const inputRuntime = await page.evaluate(() => {
    const cs = window.__CS__;
    const app = cs.app;
    app.setSetting('inputMode', 'touch');
    const touchShown = !document.getElementById('touch-controls').classList.contains('hidden');
    const hintsHidden = document.getElementById('hud').classList.contains('touch-mode');
    app.setSetting('inputMode', 'keyboard');
    const touchHidden = document.getElementById('touch-controls').classList.contains('hidden');
    app.setSetting('inputMode', 'auto');
    return { touchShown, hintsHidden, touchHidden };
  });
  assert.ok(inputRuntime.touchShown && inputRuntime.hintsHidden && inputRuntime.touchHidden);
  await page.screenshot({ path: path.join(OUT, 'e2e-live.png') });

  // ---- pause ---------------------------------------------------------------
  const pauseState = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.app.paused = false;
    cs.app.togglePause(true);
    const table = document.getElementById('pause-boxscore');
    return {
      overlay: !document.getElementById('screen-pause').classList.contains('hidden'),
      paused: cs.app.game.paused,
      statRows: table.querySelectorAll('tbody tr').length,
      headers: [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim()),
    };
  });
  assert.ok(pauseState.overlay && pauseState.paused);
  assert.equal(pauseState.statRows, 12, 'pause screen should list both rosters plus team rows');
  assert.ok(pauseState.headers.includes('+/-'), 'pause stats should include plus/minus');
  assert.ok(pauseState.headers.includes('TO'), 'pause stats should include turnovers');
  await page.evaluate(() => {
    window.__CS__.app.togglePause(false);
    window.__CS__.app.paused = true;
  });

  // ---- force a home possession, movement ----------------------------------
  await page.evaluate(() => {
    const cs = window.__CS__;
    cs.game.teams.away.players.forEach((p, i) => {
      p.ai.stealCd = 999;
      p.setPosition(-4 - i * 1.2, -5 + i * 2.4);
    });
    cs.setHomeBall(7.0, 0);
    cs.advance(0.6);
    cs.app.ui.updateHUD(cs.game);
  });
  st = await page.evaluate(() => window.__CS__.getState());
  assert.equal(st.controlled, '陈昊');
  assert.equal(st.ballOwner, '陈昊');
  const beforeX = st.players.find((p) => p.name === '陈昊').x;
  // In the third-person camera, screen-up means toward the attacked basket.
  await page.evaluate(() => window.__CS__.drive(0, -1, 0.7));
  st = await page.evaluate(() => window.__CS__.getState());
  const afterX = st.players.find((p) => p.name === '陈昊').x;
  assert.ok(afterX > beforeX + 1, 'WASD screen-up should advance the ball-handler');
  const animeWalk = await page.evaluate(() => {
    const g = window.__CS__.game;
    const p = g.teams.home.players.find((q) => q !== g.controlled && !q.hasBall && !q.action);
    return {
      found: !!p,
      model: !!p?.visual,
      bones: Object.keys(p?.visual?.bones ?? {}).length,
      mocap: !!p?.mocapActive,
      key: p?.mocapRig?.currentKey,
    };
  });
  assert.ok(animeWalk.found && animeWalk.model, 'off-ball player should have the anime model');
  assert.ok(animeWalk.bones >= 50, 'off-ball anime player should have the full VRM skeleton');
  assert.ok(animeWalk.mocap, 'off-ball locomotion should be driven by CMU clip retargeting');
  assert.ok(['walk', 'run', 'idle'].includes(animeWalk.key), `unexpected CMU clip ${animeWalk.key}`);

  // A stationary ball-handler must not slowly rotate in place.
  const spin = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    const oldAI = g.ai.update;
    g.ai.update = () => {};
    g.allPlayers.forEach((p, i) => {
      if (p !== g.teams.home.players[0]) p.setPosition(-13 + (i % 2) * 2, -6.5 + (i % 4) * 4);
      p.vel.set(0, 0, 0);
    });
    cs.setHomeBall(7.0, 0.4);
    g.controlled.vel.set(0, 0, 0);
    cs.advance(0.8);
    const pg = g.controlled;
    const f0 = pg.facing;
    cs.advance(1.2);
    const delta = Math.abs(Math.atan2(Math.sin(pg.facing - f0), Math.cos(pg.facing - f0)));
    g.ai.update = oldAI;
    return {
      delta,
      samePlayer: g.controlled === pg,
      possession: g.possession,
      state: g.state,
    };
  });
  assert.ok(spin.samePlayer && spin.possession === 'home' && spin.state === 'live');
  assert.ok(spin.delta < 0.2, `idle ball-handler spin should be near zero, got ${spin.delta}`);

  // Away ball-handlers must face their own attacking basket too. The old
  // mirrored x term pointed them away from the rim while standing still.
  const awayFace = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    const oldAI = g.ai.update;
    g.ai.update = () => {};
    g.allPlayers.forEach((p, i) => {
      if (p !== g.teams.away.players[0]) p.setPosition(-14 + (i % 3) * 4, -8 + (i % 5) * 2);
    });
    const pg = g.teams.away.players[0];
    pg.setPosition(0.5, 3.5);
    g.state = 'live';
    g.possession = 'away';
    g.shotClock = 20;
    g.ball.reset({ x: 0.5, y: 1.2, z: 3.5 });
    g.ball.giveTo(pg);
    cs.advance(0.9);
    const want = Math.atan2(-12.75 - pg.pos.x, -pg.pos.z);
    const delta = Math.abs(Math.atan2(Math.sin(pg.facing - want), Math.cos(pg.facing - want)));
    g.ai.update = oldAI;
    return { delta, hasBall: pg.hasBall };
  });
  assert.ok(awayFace.hasBall, 'away ball-handler should keep possession');
  assert.ok(awayFace.delta < 0.25, `away ball-handler should face its own rim, got ${awayFace.delta}`);

  // ---- charge meter + shot -------------------------------------------------
  await page.evaluate(() => window.__CS__.setHomeBall(7.0, 0));
  await page.keyboard.down('Space');
  await page.evaluate(() => {
    window.__CS__.advance(0.5);
    window.__CS__.app.ui.updateHUD(window.__CS__.game);
  });
  const meter = await page.evaluate(() => ({
    active: window.__CS__.game.charge.active,
    visible: window.__CS__.game.shotMeter?.group.visible === true,
    value: window.__CS__.game.charge.value,
    jump: window.__CS__.game.controlled?.jumpY ?? 0,
    mimed: window.__CS__.game.controlled?.mocapRig?.currentKey,
    domHidden: document.getElementById('shot-meter').classList.contains('hidden'),
  }));
  assert.ok(meter.active && meter.visible && meter.value > 0.55, 'faster in-world shot ring should charge');
  assert.ok(meter.jump > 0.65, 'the charge jump should be near its apex in the green window');
  assert.ok(meter.domHidden, 'the old horizontal meter should stay hidden');
  assert.notEqual(meter.mimed, 'shoot', 'charging uses the procedural shooting pocket');
  await page.screenshot({ path: path.join(OUT, 'e2e-charge.png') });
  await page.keyboard.up('Space');
  const shotState = await page.evaluate(() => {
    const cs = window.__CS__;
    const before = cs.game.stats.shots;
    cs.advance(0.15);
    cs.app.ui.updateHUD(cs.game);
    cs.app.render();
    return {
      shots: cs.game.stats.shots - before,
      action: cs.game.controlled?.action?.type,
      mocap: cs.game.controlled?.mocapRig?.currentKey,
      mocapActive: cs.game.controlled?.mocapActive,
    };
  });
  assert.equal(shotState.shots, 1, 'releasing shoot should register one field-goal attempt');
  assert.equal(shotState.action, 'shoot');
  assert.equal(shotState.mocap, 'shoot', 'released shot should use the mocap jump-shot leg motion');
  await step(3.0);

  // ---- pump fake / step-back / replay --------------------------------------
  const pump = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.setHomeBall(7.0, 0);
    cs.advance(0.3);
    return { shots: cs.game.stats.shots };
  });
  await page.keyboard.press('Space');
  const pumpResult = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.advance(0.1);
    return {
      action: cs.game.controlled?.action?.type ?? null,
      shots: cs.game.stats.shots,
      jump: cs.game.controlled?.jumpY ?? 0,
    };
  });
  assert.equal(pumpResult.action, 'pumpfake', 'a quick tap should pump fake');
  assert.equal(pumpResult.shots, pump.shots, 'a pump fake must not count as a shot');
  assert.ok(pumpResult.jump < 0.05, 'a pump fake must keep the player grounded');
  await page.evaluate(() => window.__CS__.advance(0.8));

  const stepback = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.setHomeBall(6.0, 0);
    cs.advance(0.2);
    const before = cs.game.stats.shots;
    if (cs.game.controlled?.action) return { kind: null };
    cs.game.useSkill(cs.game.controlled);
    cs.advance(0.05);
    return { kind: cs.game.controlled?.action?.kind ?? null, shots: cs.game.stats.shots - before };
  });
  assert.equal(stepback.kind, 'stepback');
  assert.equal(stepback.shots, 1);
  await step(2.2);

  const replay = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    cs.setHomeBall(7.0, 0);
    cs.advance(0.5);
    const clip = g.replay.capture({ label: '测试回放', highlight: false, sign: 1, speed: 1 });
    const ok = g.startReplay(clip);
    cs.app.ui.updateHUD(g);
    cs.app.render();
    return {
      ok,
      state: g.state,
      overlay: !document.getElementById('replay-overlay').classList.contains('hidden'),
      camera: cs.app.cameraRig.mode,
    };
  });
  assert.ok(replay.ok);
  assert.equal(replay.state, 'replay');
  assert.ok(replay.overlay);
  assert.equal(replay.camera, 'replay');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, 'e2e-replay.png') });
  await page.click('#btn-skip-replay');
  const replayDone = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.advance(0.2);
    return {
      state: cs.game.state,
      hidden: document.getElementById('replay-overlay').classList.contains('hidden'),
    };
  });
  assert.ok(replayDone.hidden);
  assert.ok(['inbound', 'live', 'scored'].includes(replayDone.state));
  await step(2.0);

  // ---- pass ----------------------------------------------------------------
  const pass = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    const oldAI = g.ai.update;
    g.ai.update = () => {};
    g.eventLog.length = 0;
    g.allPlayers.forEach((p) => {
      p.action = null;
      p.pendingPass = null;
      p.pendingShot = null;
      p.pendingSteal = null;
      p.input.set(0, 0);
      p.sprint = false;
      p.vel.set(0, 0, 0);
      p.ai.stealCd = 999;
    });
    g.teams.away.players.forEach((p, i) => {
      p.setPosition(-12 + (i % 3) * 1.3, -6.5 + (i % 4) * 2.4);
    });
    cs.setHomeBall(6.5, 1.0);
    const receiver = g.teams.home.players[1];
    g.allPlayers.forEach((p, i) => {
      if (p === g.controlled || p === receiver) return;
      p.setPosition(-12 + (i % 3) * 1.5, -6.5 + (i % 4) * 3);
      p.vel.set(0, 0, 0);
    });
    receiver.setPosition(8.0, 4.0);
    receiver.vel.set(0, 0, 0);
    receiver.action = null;
    g.requestPass(g.controlled, receiver);
    cs.advance(1.8);
    g.ai.update = oldAI;
    cs.app.ui.updateHUD(g);
    cs.app.render();
    const events = cs.getEvents().slice(-14).map((e) => e.type);
    return { owner: g.ball.owner?.name ?? null, events };
  });
  assert.ok(pass.events.includes('passAttempt') && pass.events.includes('passReleased'));
  assert.ok(
    pass.events.includes('catch') || pass.events.includes('interception') || pass.owner !== null,
    `pass should reach a player (events: ${pass.events.join(',')}, owner: ${pass.owner})`
  );

  // ---- inbound pass rule + turnover stat ----------------------------------
  const inbound = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    g.startInbound('home', { x: 0, z: 0 }, 'out');
    cs.advance(1.8);
    const live = g.state === 'live';
    const oldAI = g.ai.update;
    g.ai.update = () => {};
    const before = g.stats.shots;
    const shotBlocked = g.userShoot(1.0) === false && g.stats.shots === before;
    const required = g.inboundPassRequired;
    const p0x = g.controlled.pos.x;
    const p0z = g.controlled.pos.z;
    g.controlled.input.set(1, 0);
    cs.advance(0.45);
    g.controlled.input.set(0, 0);
    const moved = Math.hypot(g.controlled.pos.x - p0x, g.controlled.pos.z - p0z);
    g.ai.update = oldAI;
    const receiver = g.teams.home.players[1];
    g.requestPass(g.controlled, receiver);
    cs.advance(0.8);
    const clearedAfterPass = g.inboundPassRequired === false;
    const victim = g.teams.home.players[2];
    const beforeTO = victim.stats.turnovers;
    g.state = 'live';
    g.turnover('home', 'shotclock', { x: 0, z: 0 }, victim);
    return {
      live,
      shotBlocked,
      required,
      moved,
      clearedAfterPass,
      credited: victim.stats.turnovers - beforeTO,
      teamTO: g.teams.home.turnovers,
    };
  });
  assert.ok(inbound.live, 'inbound should resolve to live play');
  assert.ok(inbound.required && inbound.shotBlocked, 'inbounder must pass before shooting');
  assert.ok(inbound.moved < 0.08, `inbounder must stay put before passing, moved ${inbound.moved}`);
  assert.ok(inbound.clearedAfterPass, 'passing in should clear the inbound restriction');
  assert.equal(inbound.credited, 1, 'turnover should be credited to a player');
  assert.ok(inbound.teamTO >= 1, 'team turnover should be recorded');

  // ---- defensive controls & 5-second inbound rule -------------------------
  const defense = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    cs.setHomeBall(6.0, 0);
    cs.advance(0.25);
    const shooter = g.controlled;
    g.teams.away.players.forEach((p, i) => p.setPosition(-11 + i * 1.5, 6));
    const defender = g.teams.away.players[0];
    defender.setPosition(7.1, 0.3);
    defender.setContest(false);
    const clean = g.evaluateShot(shooter, { releaseQuality: 0.9, kind: 'jumper' }).quality;
    defender.setContest(true);
    const contested = g.evaluateShot(shooter, { releaseQuality: 0.9, kind: 'jumper' }).quality;
    const box = g.teams.home.players[3];
    box.setBoxOut(true);
    const boxOut = box.boxOut;

    g.state = 'live';
    shooter.setPosition(5.0, 0);
    shooter.speed = 4;
    shooter.vel.set(4, 0, 0);
    defender.setPosition(5.7, 0);
    defender.speed = 0;
    defender.setChargeStance(true);
    const beforeTO = shooter.stats.turnovers;
    const beforeTeamTO = g.teams.home.turnovers;
    const charged = g.checkChargeFoul();
    const afterTO = shooter.stats.turnovers;
    const afterTeamTO = g.teams.home.turnovers;

    const oldAI = g.ai.update;
    g.ai.update = () => {};
    g.state = 'live';
    g.clock = 100;
    g.quarter = 1;
    g.app.input.pressed.clear();
    g.app.input.released.clear();
    g.app.input.down.clear();
    g.startInbound('home', { x: 0, z: 0 }, 'out');
    cs.advance(6.2);
    const five = {
      state: g.state,
      pending: g.pendingInbound?.teamId ?? null,
      possession: g.possession,
      flag: g.inboundPassRequired,
      countdown: g.inboundCountdown,
    };
    g.ai.update = oldAI;
    return {
      clean: +clean.toFixed(2),
      contested: +contested.toFixed(2),
      boxOut,
      charged,
      turnoverDelta: afterTO - beforeTO,
      teamDelta: afterTeamTO - beforeTeamTO,
      five,
    };
  });
  assert.ok(defense.contested < defense.clean, 'hands-up contest should lower shot quality');
  assert.ok(defense.boxOut, 'box-out stance should be active');
  assert.ok(defense.charged, 'a set defender should draw a charge');
  assert.equal(defense.turnoverDelta, 1, 'charge should be a player turnover');
  assert.equal(defense.teamDelta, 1, 'charge should be a team turnover');
  assert.equal(
    defense.five.possession,
    'away',
    '5-second inbound should turn the ball over to the defense'
  );

  // ---- dunk hang animation -------------------------------------------------
  const dunk = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    const oldAI = g.ai.update;
    const oldReplays = g.settings.replays;
    g.ai.update = () => {};
    g.settings.replays = false;
    g.pendingReplay = null;
    g.pendingInbound = null;
    g.pendingFreeThrows = null;
    g.inboundPassRequired = false;
    g.inbounder = null;
    g.state = 'live';
    g.clock = 100;
    g.quarter = 1;
    g.possession = 'home';
    g.allPlayers.forEach((p, i) => {
      p.action = null;
      p.pendingShot = null;
      p.pendingPass = null;
      p.pendingSteal = null;
      p.charging = false;
      p.jumping = false;
      p.jumpY = 0;
      p.vel.set(0, 0, 0);
      p.input.set(0, 0);
      if (p !== g.teams.home.players[3]) p.setPosition(-11 + (i % 3) * 1.4, 4.5 + (i % 4));
    });
    const p = g.teams.home.players[3];
    p.setPosition(11.55, 0);
    p.faceToward(12.75, 0, true);
    g.ball.reset(new (g.ball.pos.constructor)(11.55, 1.2, 0));
    g.ball.giveTo(p);
    g.ball.state = 'dribble';
    g.setControlled(p);
    g.updatePlayerFlags();
    g.rng = () => 0.01;
    const ok = g.requestShot(p, { kind: 'dunk', releaseQuality: 1.0 });
    g.rng = Math.random;
    cs.advance(1.45);
    const result = {
      ok,
      action: p.action?.type ?? null,
      state: g.state,
      x: +p.pos.x.toFixed(2),
      z: +p.pos.z.toFixed(2),
      jumpY: +p.jumpY.toFixed(2),
      bodyY: +p.body.position.y.toFixed(2),
    };
    g.ai.update = oldAI;
    g.settings.replays = oldReplays;
    cs.app.render();
    return result;
  });
  assert.ok(dunk.ok, 'dunk shot should start');
  assert.equal(dunk.state, 'scored');
  assert.equal(dunk.action, 'dunkHang');
  assert.ok(dunk.x > 11.8, `dunk hang should move the player to the rim, x=${dunk.x}`);
  assert.ok(dunk.bodyY > 0.35, `dunk hang body should be off the floor, bodyY=${dunk.bodyY}`);
  await page.screenshot({ path: path.join(OUT, 'e2e-dunk-hang.png') });

  // ---- free throws ---------------------------------------------------------
  const ft = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    g.state = 'live';
    g.clock = 100;
    const before = g.teams.home.score;
    const shooter = g.teams.home.players[0];
    g.startFreeThrows('home', 2, shooter);
    cs.advance(9.0);
    cs.app.ui.updateHUD(g);
    return {
      state: g.state,
      score: g.teams.home.score - before,
      fta: shooter.stats.fta,
      ftm: shooter.stats.ftm,
    };
  });
  assert.ok(ft.fta === 2, `expected 2 free throws, got ${ft.fta}`);
  assert.ok(ft.state === 'live' || ft.state === 'inbound' || ft.state === 'dead');
  await page.screenshot({ path: path.join(OUT, 'e2e-after-ft.png') });

  // ---- quarter break -------------------------------------------------------
  const quarter = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    g.state = 'live';
    g.quarter = 1;
    g.clock = 0.1;
    g.shotClock = 20;
    g.ball.state = 'dead';
    g.possession = 'home';
    cs.advance(0.4);
    return {
      state: g.state,
      overlay: !document.getElementById('screen-break').classList.contains('hidden'),
      title: document.getElementById('break-title').textContent,
    };
  });
  assert.equal(quarter.state, 'quarterBreak');
  assert.ok(quarter.overlay);
  await page.screenshot({ path: path.join(OUT, 'e2e-break.png') });
  await page.click('#btn-continue');
  const q2 = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.advance(2.0);
    cs.app.ui.updateHUD(cs.game);
    return { state: cs.game.state, quarter: cs.game.quarter };
  });
  assert.equal(q2.quarter, 2);
  assert.equal(q2.state, 'live');

  // ---- end screen ----------------------------------------------------------
  const end = await page.evaluate(() => {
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
    g.teams.home.players[1].stats.points = 22;
    g.replay.capture({ label: '本场最佳镜头', highlight: true, sign: 1, speed: 1 });
    cs.advance(0.3);
    cs.app.ui.updateHUD(g);
    return {
      state: g.state,
      endVisible: !document.getElementById('screen-end').classList.contains('hidden'),
      title: document.getElementById('end-title').textContent,
      rows: document.querySelectorAll('#boxscore tbody tr').length,
      highlightVisible: !document.getElementById('btn-highlight').classList.contains('hidden'),
    };
  });
  assert.equal(end.state, 'gameover');
  assert.ok(end.endVisible && end.rows === 12);
  assert.ok(end.title.includes('获胜'));
  assert.ok(end.highlightVisible, 'highlight button should appear when replay clips exist');
  await page.screenshot({ path: path.join(OUT, 'e2e-end.png') });
  await page.click('#btn-highlight');
  const highlightPlayback = await page.evaluate(() => {
    const cs = window.__CS__;
    cs.advance(0.4);
    return {
      state: cs.game.state,
      overlay: !document.getElementById('replay-overlay').classList.contains('hidden'),
    };
  });
  assert.equal(highlightPlayback.state, 'replay');
  assert.ok(highlightPlayback.overlay);
  await page.evaluate(() => {
    window.__CS__.game.skipReplay();
  });
  const endAgain = await page.evaluate(() => ({
    state: window.__CS__.game.state,
    endVisible: !document.getElementById('screen-end').classList.contains('hidden'),
  }));
  assert.equal(endAgain.state, 'gameover');
  assert.ok(endAgain.endVisible);

  // ---- rematch -------------------------------------------------------------
  await page.click('#btn-rematch');
  await page.evaluate(() => {
    const cs = window.__CS__;
    cs.app.running = false;
    cs.advance(1.8);
    cs.app.ui.updateHUD(cs.game);
    cs.app.render();
  });
  const rematch = await page.evaluate(() => ({
    state: window.__CS__.game.state,
    quarter: window.__CS__.game.quarter,
    endHidden: document.getElementById('screen-end').classList.contains('hidden'),
    hudVisible: !document.getElementById('hud').classList.contains('hidden'),
  }));
  assert.equal(rematch.state, 'live');
  assert.equal(rematch.quarter, 1);
  assert.ok(rematch.endHidden && rematch.hudVisible);

  // Computer-vs-computer sanity check: the AI must actually generate shots.
  const ai = await page.evaluate(() => {
    const cs = window.__CS__;
    const g = cs.game;
    cs.autoplay(true);
    cs.advance(32);
    const shots = g.eventLog.filter((e) => e.type === 'shotAttempt');
    const scores = g.eventLog.filter((e) => e.type === 'score');
    return {
      shots: g.stats.shots,
      state: g.state,
      quarter: g.quarter,
      badShots: shots
        .filter((e) => e.dist > 9.5 && e.clock > 2.4)
        .map((e) => ({ dist: e.dist, clock: e.clock, player: e.player })),
      earlyScores: scores.filter((e) => e.ballY > 3.0 && !e.goaltending),
    };
  });
  assert.ok(ai.shots >= 2, `AI should generate multiple shots, got ${ai.shots}`);
  assert.equal(ai.badShots.length, 0, `AI should not shoot from logo range: ${JSON.stringify(ai.badShots)}`);
  assert.equal(ai.earlyScores.length, 0, 'scoreboard should update only after the ball is below the rim');

  await page.close();

  // ---- mobile / touch ------------------------------------------------------
  const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  mobile.on('pageerror', (err) => errors.push(`MOBILE PAGEERROR: ${err.message}`));
  await mobile.goto(`${GAME_URL}?autostart=1&quality=low&touch=1`, { waitUntil: 'domcontentloaded' });
  await mobile.waitForFunction(() => window.__READY__ === true, null, { timeout: 180000 });
  const mobileInfo = await mobile.evaluate(() => {
    const cs = window.__CS__;
    cs.app.running = false;
    cs.advance(1.5);
    cs.app.ui.updateHUD(cs.game);
    cs.app.render();
    const r = document.getElementById('joystick-zone').getBoundingClientRect();
    const s = document.getElementById('btn-start');
    return {
      touchVisible: !document.getElementById('touch-controls').classList.contains('hidden'),
      joystick: [r.x, r.y, r.width, r.height],
      buttons: [...document.querySelectorAll('.touch-btn')].map((b) => b.textContent),
    };
  });
  assert.ok(mobileInfo.touchVisible);
  assert.ok(mobileInfo.joystick[2] > 60);
  assert.ok(mobileInfo.buttons.length === 5);
  await mobile.screenshot({ path: path.join(OUT, 'e2e-mobile.png') });
  await mobile.close();

  if (errors.length) {
    console.error('Runtime errors:', errors.slice(0, 10));
    throw new Error(`${errors.length} runtime errors`);
  }
  console.log('E2E PASS — menu, appearance presets, halftime show, tip-off, third-person movement, foot ring, green-window apex jump, instant release, grounded pump fake, step-back, pass, replay + skip, post-game highlight, pause stats with TO/+-, inbound-pass and inbounder-static rule, net-synced scoring, defense contest/box-out/charge, 5s inbound, AI shot-range guard, free throws, quarter break, box score, dunk rim-hang, anime VRM avatars, CMU locomotion/basketball retarget, mobile touch.');
}

try {
  await main();
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill();
}
