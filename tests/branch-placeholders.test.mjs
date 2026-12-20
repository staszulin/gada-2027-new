import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EMPTY_PLACEHOLDERS, removeEmptyPlaceholders } from '../src/branchFixes.ts';
const builtIn=JSON.parse(readFileSync(new URL('../src/branches.json',import.meta.url),'utf8'));
const ids=new Set(builtIn.map(b=>b.id));
const ph=[['p1','מקס סטוק מירון'],['p2','זול סטוק דימונה']];
const p1={id:'p1',name:'מקס סטוק מירון',address:''};
const p2={id:'p2',name:'זול סטוק דימונה',address:'  '};
const real={id:'r',name:'מקס סטוק כרמיאל',address:'מעלה כמון 1'};
test('built-in list holds none of the placeholders',()=>{
 assert.equal(EMPTY_PLACEHOLDERS.length,115);
 for(const [id] of EMPTY_PLACEHOLDERS) assert.ok(!ids.has(id),id);
});
test('placeholders with no address are dropped, and a second run does nothing',()=>{
 const r=removeEmptyPlaceholders([real,p1,p2],[],ph);
 assert.deepEqual(r.map(b=>b.id),['r']);
 assert.equal(removeEmptyPlaceholders(r,[],ph),null);
});
test('a placeholder with an open order stays; a delivered or marked order does not keep it',()=>{
 const r=removeEmptyPlaceholders([p1,p2],[{branchId:'p1',delivered:false}],ph);
 assert.deepEqual(r.map(b=>b.id),['p1']);
 const r2=removeEmptyPlaceholders([p1,p2],[{branchId:'p1',delivered:true},{branchId:'p2',delivered:false,status:'failed'}],ph);
 assert.deepEqual(r2,[]);
});
test('a placeholder edited by hand (address or name) is left alone',()=>{
 assert.equal(removeEmptyPlaceholders([{...p1,address:'הגליל 3'}],[],ph),null);
 assert.equal(removeEmptyPlaceholders([{...p1,name:'מקס סטוק מירון חדש'}],[],ph),null);
});
