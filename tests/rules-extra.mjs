import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/seewo/AppData/Local/ms-playwright/chromium-1169/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport:{width:900,height:560} });
const errors=[]; page.on('pageerror', e=>{errors.push(e.message);console.log('ERR',e.message)}); page.on('console', m=>{if(m.type()==='error'){errors.push(m.text());console.log('CERR',m.text())}});
await page.goto('http://127.0.0.1:5178/?autostart=1&quality=low', {waitUntil:'domcontentloaded', timeout:120000});
await page.waitForFunction(() => window.__READY__ === true, null, {timeout:180000});
const out = await page.evaluate(() => {
  const cs=window.__CS__; const g=cs.game; const res={};
  const clearDead = () => { g.pendingInbound=null; g.pendingFreeThrows=null; g.state='live'; g.teams.away.players.forEach(p=>p.ai.stealCd=999); };
  // shot clock violation
  cs.setHomeBall(8,0); g.shotClock=0.06; const e0=cs.getEvents().length; cs.advance(0.3);
  res.shotClock={state:g.state, events:cs.getEvents().slice(e0).map(e=>e.type+':'+(e.reason||''))};
  // let the inbound resolve
  cs.advance(2.0);
  // 8 second violation
  clearDead(); const pg=g.teams.home.players[0];
  g.possession='home'; g.ball.reset({x:-8,y:1.2,z:0}); // whatever
  pg.setPosition(-8,0); g.ball.giveTo(pg); g.ball.state='dribble';
  g.frontcourtEstablished=false; g.backcourtTimer=0.06; g.shotClock=20; g.clock=100;
  g.setControlled(pg); const e1=cs.getEvents().length; cs.advance(0.3);
  res.eightSeconds={state:g.state, events:cs.getEvents().slice(e1).map(e=>e.type+':'+(e.reason||''))};
  cs.advance(2.0);
  // backcourt violation
  clearDead(); const pg2=g.teams.home.players[0];
  pg2.setPosition(-6,0); g.ball.reset({x:-6,y:1.2,z:0}); g.ball.giveTo(pg2); g.ball.state='dribble';
  g.possession='home'; g.frontcourtEstablished=true; g.shotClock=20; g.clock=100; g.setControlled(pg2);
  const e2=cs.getEvents().length; cs.advance(0.3);
  res.backcourt={state:g.state, events:cs.getEvents().slice(e2).map(e=>e.type+':'+(e.reason||''))};
  cs.advance(2.0);
  // 3 second violation: user parks in the paint
  clearDead(); const pg3=g.teams.home.players[0];
  pg3.setPosition(10.2,0.6); g.ball.reset({x:10.2,y:1.2,z:0.6}); g.ball.giveTo(pg3); g.ball.state='dribble';
  g.possession='home'; g.frontcourtEstablished=true; g.shotClock=20; g.clock=100; g.paintTimers.clear(); g.setControlled(pg3);
  const e3=cs.getEvents().length; cs.advance(3.4);
  res.threeSeconds={state:g.state, warning:g.uiWarning, events:cs.getEvents().slice(e3).map(e=>e.type+':'+(e.reason||''))};
  return res;
});
console.log(JSON.stringify(out,null,2));
console.log('ERRORS', errors.length, errors.slice(0,6));
await browser.close();
if (errors.length) process.exitCode=1;
