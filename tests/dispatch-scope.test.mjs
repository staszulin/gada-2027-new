import test from 'node:test';
import assert from 'node:assert/strict';
import {belongsToDispatch,canChangeLoading} from '../src/dispatchScope.ts';
const base={branchId:'a',day:'א'};
test('separate trucks and days',()=>{
 assert.equal(belongsToDispatch(base,'a','א','main'),true);
 assert.equal(belongsToDispatch({...base,truck:'contractor'},'a','א','main'),false);
 assert.equal(belongsToDispatch(base,'a','ב','main'),false);
 assert.equal(belongsToDispatch(base,'b','א','main'),false);
});
test('exclude cartons and held orders',()=>{
 for(const flags of [{cheetah:true},{jerHold:true}]) assert.equal(belongsToDispatch({...base,...flags},'a','א','main'),false);
});
test('completed orders cannot change loading',()=>{
 for(const flags of [{status:'done'},{status:'failed'},{delivered:true}]) assert.equal(canChangeLoading({...base,...flags},'a','א','main'),false);
 assert.equal(canChangeLoading(base,'a','א','main'),true);
});
