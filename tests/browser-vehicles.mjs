// Browser check: each vehicle of a day keeps its own list. Our truck, the contractor's truck and the
// contractor's van show under their own headings, the van survives the cloud sync, and moving an
// order to another day keeps its vehicle. Run against `vite preview` on port 4173.
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const br=(id,name)=>({id,chain:'בדיקה',name,city:'פתח תקווה',address:'רחוב 1',phone:'',region:'',day:'ה',dayLabel:'',priority:1,opening:'08:00',pallets:1,verified:false,note:'',earlyDropoff:false,requiresEuroPallet:false,needsMerchandiser:false,hasReturns:false,returnsNote:'',activeToday:true,delivered:false});
const NM={c1:'סניף אחד',c2:'סניף שניים',c3:'סניף קבלן',c4:'סניף מסחרי'};
const ord=(id,branchId,day,extra={})=>({id,branchId,branchName:NM[branchId],city:'פתח תקווה',day,pallets:1,hasReturns:false,returnsNote:'',orderNote:'',delivered:false,...extra});
const db={gadaRoute:{'gada-test2':{b:Object.fromEntries(Object.entries(NM).map(([k,n])=>[k,br(k,n)])),o:{o1:ord('o1','c1','ה'),o2:ord('o2','c2','ה'),o3:ord('o3','c3','ה',{truck:'contractor'}),o4:ord('o4','c4','ה',{truck:'van'})},meta:{v:'1',bv:'1',lastBackup:'2026-12-16'}}}};
const segs=p=>p.split('/').filter(Boolean);
const get=p=>segs(p).reduce((n,k)=>n==null?null:(n[k]===undefined?null:n[k]),db);
const set=(p,v)=>{const s=segs(p);let n=db;for(const k of s.slice(0,-1)){if(n[k]==null||typeof n[k]!=='object')n[k]={};n=n[k];} if(v===null) delete n[s.at(-1)]; else n[s.at(-1)]=v;};
const sv=x=>x&&typeof x==='object'?(x['.sv']?Date.now():Object.fromEntries(Object.entries(x).map(([k,v])=>[k,sv(v)]))):x;
const b=await chromium.launch();
const ctx=await b.newContext(process.env.DESK?{viewport:{width:1366,height:900}}:{...devices['Pixel 7']});
await ctx.route('**/*.firebasedatabase.app/**',async r=>{const q=r.request(),u=new URL(q.url()),p=decodeURIComponent(u.pathname).replace(/\.json$/,''),m=q.method();
 if(m==='GET'){let v=get(p);if(u.searchParams.get('shallow')&&v&&typeof v==='object')v=Object.fromEntries(Object.keys(v).map(k=>[k,true]));return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(v)});}
 const body=q.postData()?JSON.parse(q.postData()):null; if(m==='PUT')set(p,sv(body));else if(m==='PATCH')Object.entries(body).forEach(([k,v])=>set(p+'/'+k,sv(v)));else if(m==='DELETE')set(p,null);
 return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});});
await ctx.addInitScript(()=>{ if(!localStorage.getItem('gada_sync_code_v1')){ localStorage.setItem('gada_sync_code_v1','gada-test2'); localStorage.setItem('gada_plan_v1_applied','1'); } });
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message)); page.on('dialog',d=>d.dismiss());
await page.goto(process.env.BASE_URL || 'http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
await page.getByRole('button',{name:'גיבוי',exact:true}).click(); await page.getByText('🟢 מסונכרן').waitFor({timeout:30000});
const local=id=>page.evaluate(i=>JSON.parse(localStorage.getItem('gada_weekly_orders_v5')).find(o=>o.id===i),id);
const thursday=async()=>{ await page.getByRole('button',{name:'לוח שבועי',exact:true}).click(); await page.locator('.tt-board').waitFor(); await page.locator('.tt-day-picker button').filter({hasText:'חמישי'}).click(); };
// the van order came through the sync with its vehicle
assert.equal((await local('o4')).truck,'van','van kept after sync');
// Thursday: three headings, each vehicle's stops under its own
await thursday();
const cells=await page.locator('.tt-board tbody td').allInnerTexts();
const seq=cells.map(t=>t.trim()).filter(Boolean).map(t=>t.includes('משאית ראשית')?'#main':t.includes('משאית קבלן')?'#contractor':t.includes('רכב מסחרי קבלן')?'#van':Object.values(NM).find(n=>t.includes(n)));
console.log('thursday column:',seq.join(' | '));
assert.deepEqual(seq,['#main','סניף אחד','סניף שניים','#contractor','סניף קבלן','#van','סניף מסחרי']);
// moving the contractor's and the van's orders to Monday keeps their vehicle
for (const [id,name,truck] of [['o3','סניף קבלן','contractor'],['o4','סניף מסחרי','van']]) {
  await page.locator('.tt-stop').filter({hasText:name}).first().click();
  await page.locator('.os-label:text-is("יום") + .os-chips').locator('button').filter({hasText:/שני|^ב$/}).first().click(); await page.waitForTimeout(300);
  const o=await local(id); console.log(name,'→',o.day,o.truck); assert.equal(o.day,'ב'); assert.equal(o.truck,truck);
  await page.locator('.order-sheet .sheet-x').click().catch(()=>{});
  await thursday();
}
// the order sheet offers the van
await page.locator('.tt-stop').filter({hasText:'סניף אחד'}).first().click();
await page.locator('.order-sheet .os-chips button').filter({hasText:'רכב מסחרי קבלן'}).click(); await page.waitForTimeout(300);
assert.equal((await local('o1')).truck,'van'); console.log('סניף אחד → van');
await page.locator('.order-sheet .sheet-x').click().catch(()=>{});
await page.waitForTimeout(3000);
assert.equal(db.gadaRoute['gada-test2'].o.o1.truck,'van','van reaches the cloud');
assert.equal(db.gadaRoute['gada-test2'].o.o3.truck,'contractor');
assert.deepEqual(errors,[]); console.log('OK');
await b.close();
