import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/seewo/AppData/Local/ms-playwright/chromium-1169/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors=[]; page.on('pageerror', e=>{errors.push(e.message);console.log('PAGEERROR', e.message)}); page.on('console', m=>{if(m.type()==='error'){errors.push(m.text());console.log('CONSOLEERR',m.text())}});
await page.goto('http://127.0.0.1:5178/?autostart=1&quality=low&quarter=2', { waitUntil:'load', timeout:120000 });
await page.waitForFunction(() => window.__READY__ === true, null, {timeout:120000});
await page.evaluate(() => { window.__CS__.autoplay(true); });
for (let i=0;i<6;i++){
  const res = await page.evaluate(() => { const s = window.__CS__.simulate(10); return {...s, events: window.__CS__.getEvents().slice(-12)}; });
  console.log('--- chunk', i, 'state', res.state, 'score', res.homeScore, res.awayScore, 'clock', res.clock?.toFixed?.(1), 'shots', res.shots, 'made', res.made);
  console.log(JSON.stringify(res.events));
}
const st = await page.evaluate(() => window.__CS__.getState());
console.log('FINAL', JSON.stringify(st).slice(0,800));
console.log('errors', errors.slice(0,8));
await page.screenshot({ path: 'test-output/autoplay.png' });
await browser.close();
