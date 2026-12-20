import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanZoneAgents, zoneAgentsKey, zoneAgentsObject, badZonePhones, agentForBranch} from '../src/zoneAgents.ts';
const Z=['north','sharon','center','jer','south','far'];
test('keeps only zones with a name or phone, trimmed, in zone order',()=>{
 assert.deepEqual(cleanZoneAgents({center:{name:' ליאור ',phone:'050-1111111'},north:{name:'',phone:''},bogus:{name:'x',phone:'1'}},Z),{center:{name:'ליאור',phone:'050-1111111'}});
 assert.deepEqual(cleanZoneAgents(null,Z),{});
 assert.equal(zoneAgentsKey({center:{name:'a',phone:'1'},north:{name:'b',phone:'2'}},Z),zoneAgentsKey({north:{name:'b',phone:'2'},center:{name:'a',phone:'1'}},Z));
 assert.equal(zoneAgentsObject({north:{name:'',phone:''}},Z),null);
});
test('flags phones that are not Israeli numbers',()=>{
 assert.deepEqual(badZonePhones({north:{name:'a',phone:'123'},center:{name:'b',phone:'052-7654321'},jer:{name:'c',phone:''}}),['north']);
});
test('branch card agent wins, otherwise the zone agent',()=>{
 const zone={name:'אריאל',phone:'050-1234567'};
 assert.deepEqual(agentForBranch({agentName:'איציק',agentPhone:'052-7654321'},zone),{agentName:'איציק',agentPhone:'052-7654321'});
 assert.deepEqual(agentForBranch({agentName:'',agentPhone:''},zone),{agentName:'אריאל',agentPhone:'050-1234567'});
 assert.deepEqual(agentForBranch({},undefined),{agentName:'',agentPhone:''});
 assert.deepEqual(agentForBranch({},{name:'אריאל',phone:''}),{agentName:'',agentPhone:''});
});
