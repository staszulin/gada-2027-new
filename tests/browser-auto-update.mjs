// Browser check: an open app loads the new version when it comes back to the screen after a
// while, and stays put when nothing changed or while someone is typing. Run against
// `vite preview` on port 4173 (a production build).
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';
const b = await chromium.launch();
async function run(newVersion, typing) {
  const ctx = await b.newContext();
  await ctx.route('**/*.firebasedatabase.app/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
  await ctx.route('**/tile.openstreetmap.org/**', (r) => r.abort());
  const page = await ctx.newPage();
  await page.clock.install();
  // the version check fetches "/" from the page; navigations get the real page
  await page.route(BASE + '/', async (r) => {
    const res = await r.fetch();
    let body = await res.text();
    if (newVersion && r.request().resourceType() === 'fetch') body = body.replace(/index-[\w-]+\.js/, 'index-NEWVERSION.js');
    return r.fulfill({ response: res, body });
  });
  let loads = 0;
  page.on('load', () => loads++);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('nav button');
  if (typing) { await page.locator('input:visible').first().focus(); assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT'); }
  await page.evaluate(() => {
    let state = 'visible';
    Object.defineProperty(document, 'visibilityState', { get: () => state, configurable: true });
    window.__setVis = (s) => { state = s; document.dispatchEvent(new Event('visibilitychange')); };
    window.__setVis('hidden');
  });
  await page.clock.fastForward(31_000);
  await page.evaluate(() => window.__setVis('visible'));
  await page.waitForTimeout(1500);
  await ctx.close();
  return loads - 1;
}
const reloadNew = await run(true, false);
const reloadSame = await run(false, false);
const reloadTyping = await run(true, true);
console.log('new version → reloads:', reloadNew, '| same version:', reloadSame, '| while typing:', reloadTyping);
assert.equal(reloadNew, 1);
assert.equal(reloadSame, 0);
assert.equal(reloadTyping, 0);
console.log('OK');
await b.close();
