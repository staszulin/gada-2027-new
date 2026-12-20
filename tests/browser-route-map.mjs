// Browser check: route map points. A stop with a saved GPS point is drawn there, two stops in
// different cities never hide each other, and a city the app does not know is flagged.
// Run against `vite preview` on port 4173.
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const br=(id,name,city)=>({id,chain:'בדיקה',name,city,address:'רחוב 1',phone:'',region:'',day:'ג',dayLabel:'',priority:1,opening:'08:00',pallets:1,verified:false,note:'',earlyDropoff:false,requiresEuroPallet:false,needsMerchandiser:false,hasReturns:false,returnsNote:'',activeToday:true,delivered:false});
const NM={t1:['מחסן בדיקה תל אביב','תל אביב'],g1:['מחסן בדיקה עם GPS','בני עייש'],u1:['סניף עיר לא מוכרת','כפר דמיוני']};
const ord=(id,branchId,day,extra={})=>({id,branchId,branchName:NM[branchId][0],city:NM[branchId][1],day,pallets:1,hasReturns:false,returnsNote:'',orderNote:'',delivered:false,...extra});
const db={gadaRoute:{'gada-test1':{b:{t1:br('t1',NM.t1[0],'תל אביב'),g1:{...br('g1',NM.g1[0],'בני עייש'),supplierGps:'31.7733, 34.7563'},u1:br('u1',NM.u1[0],'כפר דמיוני')},o:{ot:ord('ot','t1','ג'),og:ord('og','g1','ג'),ou:ord('ou','u1','ג')},meta:{v:'1',bv:'1',lastBackup:'2026-12-16'}}}};
const segs=p=>p.split('/').filter(Boolean);
const get=p=>segs(p).reduce((n,k)=>n==null?null:(n[k]===undefined?null:n[k]),db);
const set=(p,v)=>{const s=segs(p);let n=db;for(const k of s.slice(0,-1)){if(n[k]==null||typeof n[k]!=='object')n[k]={};n=n[k];} if(v===null) delete n[s.at(-1)]; else n[s.at(-1)]=v;};
const sv=x=>x&&typeof x==='object'?(x['.sv']?Date.now():Object.fromEntries(Object.entries(x).map(([k,v])=>[k,sv(v)]))):x;
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:1366,height:1000}});
await ctx.route('**/*.firebasedatabase.app/**',async r=>{const q=r.request(),u=new URL(q.url()),p=decodeURIComponent(u.pathname).replace(/\.json$/,''),m=q.method();
 if(m==='GET'){let v=get(p);if(u.searchParams.get('shallow')&&v&&typeof v==='object')v=Object.fromEntries(Object.keys(v).map(k=>[k,true]));return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(v)});}
 const body=q.postData()?JSON.parse(q.postData()):null; if(m==='PUT')set(p,sv(body));else if(m==='PATCH')Object.entries(body).forEach(([k,v])=>set(p+'/'+k,sv(v)));else if(m==='DELETE')set(p,null);
 return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});});
await ctx.route('**/tile.openstreetmap.org/**',r=>r.abort());
await ctx.route('**/router.project-osrm.org/**',r=>r.abort());
await ctx.addInitScript(()=>{ if(!localStorage.getItem('gada_sync_code_v1')){ localStorage.setItem('gada_sync_code_v1','gada-test1'); localStorage.setItem('gada_plan_v1_applied','1'); } });
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
await page.goto(process.env.BASE_URL || 'http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
await page.getByRole('button',{name:'גיבוי',exact:true}).click(); await page.getByText('🟢 מסונכרן').waitFor({timeout:30000});
await page.locator('nav button').nth(1).click();
await page.locator('.day-chip').filter({hasText:'שלישי'}).click();
await page.locator('.tl-item').nth(2).waitFor();
const warn=(await page.locator('.address-check-note').allInnerTexts()).join(' ');
console.log('warning:',warn);
assert.match(warn,/סניף עיר לא מוכרת/); assert.doesNotMatch(warn,/מחסן בדיקה/);
// markers: three stops, three different places (schematic map, or Leaflet when tiles load)
await page.waitForTimeout(1500);
let pos=await page.locator('svg .map-dot').evaluateAll(es=>es.map(e=>e.getAttribute('cx')+','+e.getAttribute('cy')));
if(!pos.length) pos=await page.locator('.leaflet-marker-icon').evaluateAll(es=>es.map(e=>e.style.transform));
console.log('markers:',pos);
assert.equal(pos.length,3); assert.equal(new Set(pos).size,3);
assert.deepEqual(errors,[]); console.log('OK');
await b.close();
