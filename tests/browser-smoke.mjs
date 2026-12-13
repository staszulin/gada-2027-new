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
 // Regression: switching screens while the route map is still zooming threw inside Leaflet (_leaflet_pos).
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*.firebasedatabase.app/**',route=>route.abort());
  // test-only branches and orders, kept in this browser page's local storage
  await page.addInitScript(()=>{
   if(sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded','1');
   const br=(id,city)=>({id,chain:'בדיקה',name:'בדיקה '+id,city,address:'רחוב בדיקה 1',phone:'',region:'',day:'ה',dayLabel:'',priority:1,opening:'08:00',pallets:2,verified:false,note:'',earlyDropoff:false,requiresEuroPallet:false,needsMerchandiser:false,hasReturns:false,returnsNote:'',activeToday:true,delivered:false});
   localStorage.setItem('gada_branches_live_v5',JSON.stringify([br('t1','מודיעין'),br('t2','לוד')]));
   localStorage.setItem('gada_weekly_orders_v5',JSON.stringify(['t1','t2'].map((b,i)=>({id:'o'+i,branchId:b,branchName:'',city:'',day:'ה',pallets:2,hasReturns:false,returnsNote:'',orderNote:'',delivered:false}))));
  });
  await page.goto('http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
  const tab=name=>page.getByRole('button',{name,exact:true}).click();
  for(const name of ['מסלול','סניפים','מסלול','לוח שבועי','מסלול']){
   await tab(name);
   if(name==='מסלול') await page.locator('.day-chip').filter({hasText:'חמישי'}).click();
  }
  await page.waitForTimeout(800);
  assert.deepEqual(errors,[]);
  await page.close();
 }
} finally {await browser.close();}
