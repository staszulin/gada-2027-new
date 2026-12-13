import test from 'node:test';
import assert from 'node:assert/strict';
import { optimizeRoute, evaluate, readyAt } from '../src/routeOptimizer.ts';
const stop=(id,opening='08:00',earlyDropoff=false)=>({id,city:id,opening,earlyDropoff,stopMinutes:15});
const leg=(a,b)=>({km:a===b?0:10,min:a===b?0:20});
const input={home:'home',departMins:360,fixed:[],early:[],free:[],leg};
test('pinned stops and early delivery order',()=>{
 const first=stop('first'),last=stop('last'),fixed=stop('fixed'),early=stop('early','09:00',true),free=stop('free');
 const result=optimizeRoute({...input,first,last,fixed:[fixed],early:[early],free:[free]});
 assert.deepEqual(result.ordered.map(x=>x.id),['first','fixed','early','free','last']);
});
test('opening and explicit earliest arrival',()=>{
 assert.equal(readyAt(stop('a','09:30')),570);
 assert.equal(readyAt({...stop('a','09:30',true),arriveFrom:'07:15'}),435);
});
test('small route matches brute force including last stop waiting',()=>{
 const nodes=[stop('a','08:00'),stop('b','11:00'),stop('c','09:00'),stop('d','07:00')],last=stop('last','12:00');
 const distance=(a,b)=>({km:a===b?0:5+Math.abs(a.charCodeAt(0)-b.charCodeAt(0)),min:a===b?0:10+Math.abs(a.charCodeAt(0)-b.charCodeAt(0))*2});
 const perms=a=>a.length?a.flatMap((x,i)=>perms(a.filter((_,j)=>i!==j)).map(p=>[x,...p])):[[]];
 const score=o=>{const e=evaluate(o,'home',360,distance);return e.km+e.waitMins;};
 const result=optimizeRoute({...input,free:nodes,last,leg:distance});
 assert.equal(score(result.ordered),Math.min(...perms(nodes).map(p=>score([...p,last]))));
 assert.equal(result.exact,true);
});
test('nine movable stops do not claim exact optimization',()=>{
 const result=optimizeRoute({...input,free:Array.from({length:9},(_,i)=>stop(String(i)))});
 assert.equal(result.exact,false);assert.equal(new Set(result.ordered.map(x=>x.id)).size,9);
});
