// Browser check: manual route order. The arrows move a stop, the order is saved with the orders
// (cloud too) and survives reopening, loading follows it in reverse, and "back to automatic"
// clears it. Run against `vite preview` on port 4173 (DESK=1 for desktop).
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const br=(id,name,city)=>({id,chain:'בדיקה',name,city,address:'רחוב 1',phone:'',region:'',day:'ג',dayLabel:'',priority:1,opening:'08:00',pallets:1,verified:false,note:'',earlyDropoff:false,requiresEuroPallet:false,needsMerchandiser:false,hasReturns:false,returnsNote:'',activeToday:true,delivered:false});
const NM={a1:['תחנה צפת','צפת'],a2:['תחנה חיפה','חיפה'],a3:['תחנה נתניה','נתניה']};
const ord=(id,branchId,day,extra={})=>({id,branchId,branchName:NM[branchId][0],city:NM[branchId][1],day,pallets:1,hasReturns:false,returnsNote:'',orderNote:'',delivered:false,...extra});
const db={gadaRoute:{'gada-test1':{b:{a1:br('a1',NM.a1[0],'צפת'),a2:br('a2',NM.a2[0],'חיפה'),a3:br('a3',NM.a3[0],'נתניה')},o:{o1:ord('o1','a1','ג'),o2:ord('o2','a2','ג'),o3:ord('o3','a3','ג')},meta:{v:'1',bv:'1',lastBackup:'2026-12-16'}}}};
const segs=p=>p.split('/').filter(Boolean);
const get=p=>segs(p).reduce((n,k)=>n==null?null:(n[k]===undefined?null:n[k]),db);
const set=(p,v)=>{const s=segs(p);let n=db;for(const k of s.slice(0,-1)){if(n[k]==null||typeof n[k]!=='object')n[k]={};n=n[k];} if(v===null) delete n[s.at(-1)]; else n[s.at(-1)]=v;};
const sv=x=>x&&typeof x==='object'?(x['.sv']?Date.now():Object.fromEntries(Object.entries(x).map(([k,v])=>[k,sv(v)]))):x;
const b=await chromium.launch();
const ctx=await b.newContext(process.env.DESK?{viewport:{width:1366,height:1000}}:{...devices['Pixel 7']});
await ctx.route('**/*.firebasedatabase.app/**',async r=>{const q=r.request(),u=new URL(q.url()),p=decodeURIComponent(u.pathname).replace(/\.json$/,''),m=q.method();
 if(m==='GET'){let v=get(p);if(u.searchParams.get('shallow')&&v&&typeof v==='object')v=Object.fromEntries(Object.keys(v).map(k=>[k,true]));return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(v)});}
 const body=q.postData()?JSON.parse(q.postData()):null; if(m==='PUT')set(p,sv(body));else if(m==='PATCH')Object.entries(body).forEach(([k,v])=>set(p+'/'+k,sv(v)));else if(m==='DELETE')set(p,null);
 return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});});
await ctx.route('**/tile.openstreetmap.org/**',r=>r.abort());
await ctx.route('**/router.project-osrm.org/**',r=>r.abort());
await ctx.addInitScript(()=>{ if(!localStorage.getItem('gada_sync_code_v1')){ localStorage.setItem('gada_sync_code_v1','gada-test1'); localStorage.setItem('gada_plan_v1_applied','1'); } });
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
const open=async()=>{ await page.getByRole('button',{name:'גיבוי',exact:true}).click(); await page.getByText('🟢 מסונכרן').waitFor({timeout:30000});
  await page.getByRole('button',{name:'מסלול',exact:true}).click(); await page.locator('.day-chip').filter({hasText:'שלישי'}).click(); await page.locator('.tl-item').nth(2).waitFor(); };
const names=()=>page.locator('.tl-item .tl-body b').allInnerTexts();
await page.goto(process.env.BASE_URL || 'http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
await open();
const auto=await names(); console.log('automatic:',auto.join(' → '));
assert.match(await page.locator('.manual-route-bar').innerText(),/החצים/);
// move the last stop to the top, one arrow at a time
const target=auto[2];
await page.getByRole('button',{name:`הקדם את ${target}`}).click();
await page.getByRole('button',{name:`הקדם את ${target}`}).click();
let now=await names(); console.log('manual:',now.join(' → '));
assert.deepEqual(now,[auto[2],auto[0],auto[1]]);
assert.match(await page.locator('.manual-route-bar').innerText(),/סידור ידני שלך/);
assert.equal(await page.getByRole('button',{name:`הקדם את ${target}`}).isDisabled(),true);
await page.waitForTimeout(3000);
const cloud=Object.values(db.gadaRoute['gada-test1'].o).map(o=>[o.branchName,o.seq]).sort((a,b)=>a[1].localeCompare(b[1]));
console.log('cloud seq:',JSON.stringify(cloud));
assert.equal(cloud[0][0],target); assert.ok(cloud.every(([,s])=>/^ג:main:\d$/.test(s)));
// loading order = reverse of the route
await page.getByRole('button',{name:'ביצוע',exact:true}).click();
await page.getByRole('button',{name:/העמסה/}).first().click();
const load=(await page.locator('h2:has-text("סדר העמסה")').locator('xpath=..').innerText());
const li=[auto[1],auto[0],auto[2]].map(n=>load.indexOf(n)); console.log('loading positions:',li);
assert.ok(li.every(x=>x>=0) && li[0]<li[1] && li[1]<li[2]);
// reopen: the order stays
await page.reload({waitUntil:'domcontentloaded'}); await open();
now=await names(); console.log('after reopen:',now.join(' → ')); assert.deepEqual(now,[auto[2],auto[0],auto[1]]);
// back to automatic
await page.getByRole('button',{name:/חזרה לסידור אוטומטי/}).click();
now=await names(); console.log('reset:',now.join(' → ')); assert.deepEqual(now,auto);
await page.waitForTimeout(3000);
assert.ok(Object.values(db.gadaRoute['gada-test1'].o).every(o=>o.seq===undefined)); console.log('cloud seq cleared');
assert.deepEqual(errors,[]); console.log('OK');
await b.close();
