// Headless rules/flow test. Does not depend on real-time frame rate.
import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/seewo/AppData/Local/ms-playwright/chromium-1169/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
const errors=[]; page.on('pageerror', e=>{errors.push('PAGEERROR '+e.message);console.log('PAGEERROR',e.message)}); page.on('console', m=>{if(m.type()==='error'){errors.push(m.text());console.log('CONSOLEERR',m.text())}});
await page.goto('http://127.0.0.1:5178/?autostart=1&quality=low', { waitUntil:'load', timeout:120000 });
await page.waitForFunction(() => window.__READY__ === true, null, {timeout:120000});
const out = await page.evaluate(() => {
  const cs = window.__CS__; const g = cs.game; const res = {};
  const snap = () => ({ state:g.state, q:g.quarter, clock:+g.clock.toFixed(1), shot:+g.shotClock.toFixed(1), home:g.teams.home.score, away:g.teams.away.score, poss:g.possession, owner:g.ball.owner?.name||null, ballState:g.ball.state, shotMeter:document.getElementById('shot-meter')?.className });
  res.initial = snap();
  cs.advance(2.0);
  res.afterTip = snap();
  // force live home possession
  cs.setHomeBall(8.0, 0);
  cs.advance(0.4);
  res.afterSet = snap();
  // movement
  const beforeX = g.controlled.pos.x;
  cs.drive(1, 0, 0.8);
  res.moved = { from:+beforeX.toFixed(2), to:+g.controlled.pos.x.toFixed(2) };
  // pass
  const beforePass = cs.getEvents().length;
  g.requestPass(g.controlled, g.teams.home.players[1]);
  cs.advance(1.6);
  res.pass = { owner:g.ball.owner?.name||null, events: cs.getEvents().slice(beforePass).map(e=>e.type) };
  // shot attempt
  cs.setHomeBall(8.0, 0);
  g.teams.away.players.forEach(p=>{p.ai.stealCd=999; p.setPosition(-8, -6 + g.teams.away.players.indexOf(p));});
  const beforeShots = g.stats.shots;
  g.userShoot(0.95);
  cs.advance(3.4);
  res.shot = { shots:g.stats.shots-beforeShots, score:g.teams.home.score, state:g.state };
  // free throws (direct rules check)
  g.state = 'live'; g.clock = 100; g.shotClock=20;
  const beforeFT = g.teams.home.score;
  const pg = g.teams.home.players[0];
  g.startFreeThrows('home', 2, pg);
  res.ftStart = snap();
  cs.advance(9.0);
  res.ftEnd = { state:g.state, score:g.teams.home.score, ftm:pg.stats.ftm, fta:pg.stats.fta };
  // force a fresh live possession for quarter-end test
  g.state='live'; g.clock=0.12; g.possession='home'; g.shotClock=20; g.ball.state='dribble';
  cs.advance(0.5);
  res.quarterEnd = { state:g.state, overlay:!document.getElementById('screen-break').classList.contains('hidden'), title:document.getElementById('break-title').textContent };
  g.continueAfterBreak();
  res.continue = { state:g.state, q:g.quarter, clock:+g.clock.toFixed(1) };
  cs.advance(2.0);
  res.q2live = { state:g.state, q:g.quarter, clock:+g.clock.toFixed(1) };
  // end game
  g.state='live'; g.quarter=4; g.clock=0.08; g.shotClock=20; g.teams.home.score=88; g.teams.away.score=80; g.ball.state='dead'; g.possession='home';
  cs.advance(0.3);
  res.end = { state:g.state, overlay:!document.getElementById('screen-end').classList.contains('hidden'), title:document.getElementById('end-title').textContent, boxRows:document.querySelectorAll('#boxscore tbody tr').length };
  res.eventsTail = cs.getEvents().slice(-12).map(e=>e.type);
  return res;
});
console.log(JSON.stringify(out, null, 2));
console.log('ERRORS', errors.length, errors.slice(0,5));
await page.screenshot({path:'test-output/logic-end.png'});
await browser.close();
if (errors.length) process.exitCode=1;
