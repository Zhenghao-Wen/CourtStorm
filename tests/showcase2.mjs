import { chromium } from 'playwright-core';
import fs from 'node:fs';
const CHROME='C:/Users/seewo/AppData/Local/ms-playwright/chromium-1169/chrome-win/chrome.exe';
const browser=await chromium.launch({executablePath:CHROME,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('ERR',e.message)});page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log('CERR',m.text())}});
await page.goto('http://127.0.0.1:5178/?quality=high',{waitUntil:'domcontentloaded',timeout:120000});
await page.waitForFunction(()=>window.__READY__===true,null,{timeout:180000});
await page.waitForTimeout(700);
await page.screenshot({path:'test-output/show-menu.png'});
await page.click('#btn-start');
await page.evaluate(()=>{
  const cs=window.__CS__;const g=cs.game;const app=cs.app;
  app.running=false; g.ai.update=()=>{};
  cs.advance(2.0);
  cs.setHomeBall(6.8,-0.8);
  cs.advance(1.0);
  document.getElementById('toast').classList.remove('show');
  g.announce('陈昊 运球推进，风暴队落位进攻。');
  app.ui.updateHUD(g);app.render();
});
await page.waitForTimeout(250);
await page.screenshot({path:'test-output/show-live.png'});
// charge
await page.keyboard.down('Space');
await page.evaluate(()=>{const cs=window.__CS__;cs.advance(0.55);cs.app.ui.updateHUD(cs.game);cs.app.render();});
await page.waitForTimeout(200);
await page.screenshot({path:'test-output/show-charge.png'});
await page.keyboard.up('Space');
await page.evaluate(()=>{const cs=window.__CS__;cs.advance(1.2);cs.app.ui.updateHUD(cs.game);cs.app.render();});
// stepback
await page.evaluate(()=>{const cs=window.__CS__;const g=cs.game;cs.setHomeBall(6.5,0);cs.advance(.3);cs.app.ui.updateHUD(g);cs.app.render();});
await page.keyboard.press('v');
await page.evaluate(()=>{const cs=window.__CS__;cs.advance(.28);cs.app.ui.updateHUD(cs.game);cs.app.render();});
await page.waitForTimeout(200);
await page.screenshot({path:'test-output/show-stepback.png'});
// replay overlay
await page.evaluate(()=>{
  const cs=window.__CS__;const g=cs.game;const app=cs.app;
  g.state='live';g.clock=120;g.ball.state='dead';g.possession='home';
  cs.setHomeBall(6,0);cs.advance(.6);
  const clip=g.replay.capture({label:'三分回放 · 陈昊',highlight:true,sign:1,speed:0.85});
  g.startReplay(clip);
  cs.advance(.15);app.ui.updateHUD(g);app.render();
});
await page.waitForTimeout(250);
await page.screenshot({path:'test-output/show-replay.png'});
// end with highlight
await page.evaluate(()=>{
  const cs=window.__CS__;const g=cs.game;
  if(g.state==='replay')g.skipReplay();
  g.state='gameover';g.quarter=4;g.clock=0;g.teams.home.score=88;g.teams.away.score=81;
  g.teams.home.players[0].stats.points=31;g.teams.home.players[0].stats.assists=8;g.teams.home.players[0].stats.rebounds=5;
  g.teams.home.players[1].stats.points=22;g.teams.home.players[2].stats.points=14;
  g.teams.away.players[0].stats.points=26;g.teams.away.players[1].stats.points=21;
  g.replay.capture({label:'本场最佳镜头',highlight:true,sign:1,speed:1});
  cs.app.ui.showEnd(g.getSummary());
});
await page.waitForTimeout(250);
await page.screenshot({path:'test-output/show-end.png'});
await page.close();
// mobile game + menu
const m=await browser.newPage({viewport:{width:844,height:390},hasTouch:true});
m.on('pageerror',e=>console.log('MERR',e.message));
await m.goto('http://127.0.0.1:5178/?autostart=1&quality=low&touch=1',{waitUntil:'domcontentloaded',timeout:120000});
await m.waitForFunction(()=>window.__READY__===true,null,{timeout:180000});
await m.evaluate(()=>{const cs=window.__CS__;cs.app.running=false;const g=cs.game;g.ai.update=()=>{};cs.setHomeBall(6,0);cs.advance(1.0);document.getElementById('toast').classList.remove('show');cs.app.ui.updateHUD(g);cs.app.render();});
await m.waitForTimeout(250);
await m.screenshot({path:'test-output/show-mobile.png'});
await m.goto('http://127.0.0.1:5178/?touch=1&quality=low',{waitUntil:'domcontentloaded',timeout:120000});
await m.waitForFunction(()=>window.__READY__===true,null,{timeout:180000});
await m.waitForTimeout(400);
const sm=await m.evaluate(()=>{const r=document.getElementById('btn-start').getBoundingClientRect();return {start:[r.x,r.y,r.width,r.height],vh:innerHeight};});
console.log('mobile menu start',sm);
await m.screenshot({path:'test-output/show-mobile-menu.png'});
await browser.close();
console.log('errors',errors.slice(0,5));
