import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try {
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Never contact the real cloud database during a smoke test.
  await page.route('**/*.firebasedatabase.app/**',route=>route.abort());
  await page.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'לוח שבועי',exact:true}).click();
  await page.locator('.tt-board').waitFor();
  await page.locator('.tt-day-picker button').filter({hasText:'צ׳יטה'}).click();
  assert.equal(await page.locator('.tt-board thead th').count(),2);
  await page.getByRole('button',{name:'כל השבוע',exact:true}).click();
  assert.equal(await page.locator('.tt-board thead th').count(),7);
  assert.deepEqual(errors,[]);
  await page.close();
 }
} finally {await browser.close();}
