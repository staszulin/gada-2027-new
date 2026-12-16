// Browser check: south on Thursday only with approval; Jerusalem too. Run against `vite preview` on port 4173 (DESK=1 for desktop).
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const br=(id,name,city)=>({id,chain:'בדיקה',name,city,address:'רחוב 1',phone:'',region:'',day:'ג',dayLabel:'',priority:1,opening:'08:00',pallets:1,verified:false,note:'',earlyDropoff:false,requiresEuroPallet:false,needsMerchandiser:false,hasReturns:false,returnsNote:'',activeToday:true,delivered:false});
const NM={s1:['סניף דרום בדיקה','באר שבע'],j1:['סניף ירושלים בדיקה','ירושלים'],c1:['סניף מרכז בדיקה','פתח תקווה']};
const ord=(id,branchId,day,extra={})=>({id,branchId,branchName:NM[branchId][0],city:NM[branchId][1],day,pallets:1,hasReturns:false,returnsNote:'',orderNote:'',delivered:false,...extra});
const db={gadaRoute:{'gada-test1':{b:{s1:br('s1','סניף דרום בדיקה','באר שבע'),j1:br('j1','סניף ירושלים בדיקה','ירושלים'),c1:br('c1','סניף מרכז בדיקה','פתח תקווה')},o:{os:ord('os','s1','ג'),oj:ord('oj','j1','ג'),oc:ord('oc','c1','ה')},meta:{v:'1',bv:'1',lastBackup:'2026-12-16'}}}};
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
await ctx.addInitScript(()=>{ if(!localStorage.getItem('gada_sync_code_v1')){ localStorage.setItem('gada_sync_code_v1','gada-test1'); localStorage.setItem('gada_plan_v1_applied','1'); } });
const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
let answer=false; const dialogs=[]; page.on('dialog',d=>{dialogs.push(d.message()); answer?d.accept():d.dismiss();});
await page.goto(process.env.BASE_URL || 'http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
await page.getByRole('button',{name:'גיבוי',exact:true}).click(); await page.getByText('🟢 מסונכרן').waitFor({timeout:30000});
const openSheet=async name=>{ await page.getByRole('button',{name:'לוח שבועי',exact:true}).click(); await page.locator('.tt-board').waitFor(); await page.getByRole('button',{name:'כל השבוע',exact:true}).click().catch(()=>{}); await page.locator('.tt-stop').filter({hasText:name}).first().click(); };
const thuChip=()=>page.locator('.os-label:text-is("יום") + .os-chips').locator('button').filter({hasText:/חמישי|^ה$/});
const local=id=>page.evaluate(i=>JSON.parse(localStorage.getItem('gada_weekly_orders_v5')).find(o=>o.id===i),id);
// south: Thursday chip enabled, needs approval
await openSheet('סניף דרום בדיקה');
console.log('south thu chip enabled:',await thuChip().isEnabled(),'| title:',await thuChip().getAttribute('title'));
assert.equal(await thuChip().isEnabled(),true);
answer=false; await thuChip().click(); await page.waitForTimeout(300);
assert.equal((await local('os')).day,'ג','declined stays'); console.log('declined → stays on',(await local('os')).day);
answer=true; await thuChip().click(); await page.waitForTimeout(300);
let o=await local('os'); console.log('approved →',o.day,'thuOk',o.thuOk); assert.equal(o.day,'ה'); assert.equal(o.thuOk,true);
assert.match(dialogs[0],/לאשר יציאה חריגה ביום חמישי/);
await page.locator('.order-sheet .sheet-x').click().catch(()=>{});
await page.waitForTimeout(3000);
console.log('cloud order:',JSON.stringify({day:db.gadaRoute['gada-test1'].o.os.day,thuOk:db.gadaRoute['gada-test1'].o.os.thuOk}));
assert.equal(db.gadaRoute['gada-test1'].o.os.thuOk,true);
// reopen: auto-mover must not move it back
await page.reload({waitUntil:'domcontentloaded'}); await page.getByRole('button',{name:'גיבוי',exact:true}).click(); await page.getByText('🟢 מסונכרן').waitFor({timeout:30000}); await page.waitForTimeout(2000);
o=await local('os'); console.log('after reopen →',o.day,'thuOk',o.thuOk); assert.equal(o.day,'ה');
// Jerusalem too on Thursday
await page.locator('.order-sheet .sheet-x').click().catch(()=>{}); await openSheet('סניף ירושלים בדיקה'); console.log('jerusalem thu chip enabled:',await thuChip().isEnabled()); assert.equal(await thuChip().isEnabled(),true);
answer=false; await thuChip().click(); await page.waitForTimeout(300); let oj=await local('oj'); console.log('jerusalem declined →',oj.day,'jerHold',oj.jerHold); assert.notEqual(oj.day==='ה'&&!oj.jerHold,true);
answer=true; await thuChip().click(); await page.waitForTimeout(300); oj=await local('oj'); console.log('jerusalem approved →',oj.day,'thuOk',oj.thuOk,'jerHold',oj.jerHold); assert.equal(oj.day,'ה'); assert.equal(oj.thuOk,true); assert.ok(!oj.jerHold); await page.locator('.order-sheet .sheet-x').click().catch(()=>{});
// move south back to Wednesday clears approval
await openSheet('סניף דרום בדיקה');
await page.locator('.os-label:text-is("יום") + .os-chips').locator('button').filter({hasText:/רביעי|^ד$/}).click(); await page.waitForTimeout(300);
o=await local('os'); console.log('moved to',o.day,'thuOk',o.thuOk); assert.equal(o.day,'ד'); assert.equal(o.thuOk,undefined);
// a south order on Thursday WITHOUT approval (older data) is still moved off Thursday automatically
db.gadaRoute['gada-test1'].o.os2=ord('os2','s1','ה'); db.gadaRoute['gada-test1'].meta.v='2';
await page.reload({waitUntil:'domcontentloaded'}); await page.waitForTimeout(5000);
console.log('unapproved south on Thursday →',(await local('os2'))?.day);
assert.notEqual((await local('os2')).day,'ה');
console.log('cloud after move:',JSON.stringify(db.gadaRoute['gada-test1'].o.os.thuOk),'| branch fixed day:',db.gadaRoute['gada-test1'].b.s1.day); assert.equal(db.gadaRoute['gada-test1'].o.os.thuOk,undefined); assert.equal(db.gadaRoute['gada-test1'].b.s1.day,'ג');
await page.reload({waitUntil:'domcontentloaded'}); await page.waitForTimeout(4000); const oj2=await local('oj'); console.log('jerusalem after reopen →',oj2.day,'thuOk',oj2.thuOk,'jerHold',oj2.jerHold); assert.equal(oj2.day,'ה'); assert.ok(!oj2.jerHold); assert.equal(db.gadaRoute['gada-test1'].b.j1.day,'ג');
assert.deepEqual(errors,[]); console.log('dialogs:',dialogs.length,'OK');
await b.close();
