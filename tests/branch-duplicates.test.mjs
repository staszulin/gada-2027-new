import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DUPLICATE_MERGES, mergeDuplicateBranches, moveOrdersOfMergedBranches } from '../src/branchFixes.ts';
const builtIn=JSON.parse(readFileSync(new URL('../src/branches.json',import.meta.url),'utf8'));
const ids=new Set(builtIn.map(b=>b.id));
const m=[{keep:'k',drop:'d',dropName:'דן דיל עכו',dropAddress:'הרצל 20, עכו'}];
const keep={id:'k',name:'דן דיל עכו',address:'רחוב הרצל 20, עכו',phone:'',priority:50,earlyDropoff:false};
const dup={id:'d',name:'דן דיל עכו',address:'הרצל 20, עכו',phone:'04-1',priority:10,earlyDropoff:true};
const other={id:'o',name:'אחר',address:'x'};
test('built-in list: every kept record is there and no duplicate is left',()=>{
 for(const x of DUPLICATE_MERGES){ assert.ok(ids.has(x.keep),x.keep); assert.ok(!ids.has(x.drop),x.drop); }
});
test('duplicate is folded into the kept record',()=>{
 const r=mergeDuplicateBranches([other,dup,keep],m);
 assert.deepEqual(r.list.map(b=>b.id),['o','k']);
 assert.deepEqual(r.list[1],{...keep,phone:'04-1',priority:10,earlyDropoff:true});
 assert.equal(r.moved.get('d'),'k');
 assert.equal(mergeDuplicateBranches(r.list,m),null);
});
test('kept values are not overwritten',()=>{
 const r=mergeDuplicateBranches([{...keep,phone:'050',priority:3},dup],m);
 assert.equal(r.list[0].phone,'050'); assert.equal(r.list[0].priority,3);
});
test('a duplicate edited by hand, or a missing kept record, is left alone',()=>{
 assert.equal(mergeDuplicateBranches([keep,{...dup,address:'הרצל 22, עכו'}],m),null);
 assert.equal(mergeDuplicateBranches([keep,{...dup,name:'דן דיל עכו צפון'}],m),null);
 assert.equal(mergeDuplicateBranches([dup,other],m),null);
});
test('orders move to the kept record, only once the duplicate is gone',()=>{
 const orders=[{id:'1',branchId:'d',branchName:'דן דיל עכו',city:'עכו'},{id:'2',branchId:'o',branchName:'אחר',city:'x'}];
 const kept=new Map([['k',{id:'k',name:'דן דיל עכו',city:'עכו'}],['o',{id:'o',name:'אחר',city:'x'}]]);
 const out=moveOrdersOfMergedBranches(orders,kept,m);
 assert.equal(out[0].branchId,'k'); assert.deepEqual(out[1],orders[1]);
 assert.equal(moveOrdersOfMergedBranches(out,kept,m),null);
 assert.equal(moveOrdersOfMergedBranches(orders,new Map([...kept,['d',{id:'d',name:'x',city:'x'}]]),m),null);
});
