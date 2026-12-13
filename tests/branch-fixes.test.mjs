import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixHastokModiin } from '../src/branchFixes.ts';
const builtIn=JSON.parse(readFileSync(new URL('../src/branches.json',import.meta.url),'utf8'));
const defaults={einav:builtIn.find(b=>b.id==='b-545'),azrieli:builtIn.find(b=>b.id==='b-hastok-modiin-azrieli')};
// the records as the synced list holds them today
const einavOld={id:'b-545',name:'הסטוק סניף מודיעין - עינב',city:'מודיעין-מכבים-רעות',address:'קניון עזריאלי מודיעין',addressSource:'קובץ אקסל שהעלית',verified:true,opening:'09:00',earlyDropoff:true,pallets:1};
const b324={id:'b-324',name:'הסטוק מודיעין מתחם רמי לוי',city:'מודיעין',address:'א.ת מודיעין, מודיעין',verified:true,earlyDropoff:true};
test('built-in list has both corrected records',()=>{
 assert.equal(defaults.einav.address,'מרכז עינב, מתחם רמי לוי, מודיעין');
 assert.equal(defaults.azrieli.address,'ערער 17, מרכז עזריאלי, מודיעין');
});
test('old Einav address is corrected, Azrieli added, nothing else changes',()=>{
 const other={id:'b-1',name:'אחר',address:'x',verified:true};
 const out=fixHastokModiin([other,einavOld,b324],defaults);
 assert.equal(out.length,4);
 assert.deepEqual(out[0],other); assert.deepEqual(out[2],b324);
 assert.deepEqual(out[1],{...einavOld,address:'מרכז עינב, מתחם רמי לוי, מודיעין',addressSource:defaults.einav.addressSource,verified:false});
 assert.equal(out[3].id,'b-hastok-modiin-azrieli'); assert.equal(out[3].supplierGps,undefined); assert.equal(out[3].arriveFrom,undefined);
});
test('runs once: the fixed list needs nothing more',()=>{
 const out=fixHastokModiin([einavOld,b324],defaults);
 assert.equal(fixHastokModiin(out,defaults),null);
});
test('a manual edit of b-545 is never overwritten',()=>{
 for(const edit of [{address:'כתובת שהוזנה ידנית'},{name:'הסטוק מודיעין - שם חדש'},{address:''}])
  assert.equal(fixHastokModiin([{...einavOld,...edit},b324],defaults),null);
});
test('an existing Azrieli record is not duplicated or replaced',()=>{
 const mine={...defaults.azrieli,supplierGps:'31.9,35.0'};
 const out=fixHastokModiin([einavOld,mine],defaults);
 assert.equal(out.filter(b=>b.id==='b-hastok-modiin-azrieli').length,1); assert.equal(out[1],mine);
});
test('b-324 alone is never touched',()=>{ assert.equal(fixHastokModiin([b324],defaults),null); });
