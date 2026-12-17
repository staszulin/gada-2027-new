import test from 'node:test';
import assert from 'node:assert/strict';
import {branchContact, whenWord, coordinationMessage, isMobile} from '../src/driverLinks.ts';
test('contact on the card comes first, with its role',()=>{
 const c=branchContact({contactName:'משה',contactPhone:'052-1111111',contactRole:'manager',phone:'050-9999999'});
 assert.deepEqual([c.name,c.role,c.phone,c.fromBranchPhone],['משה','מנהל סניף','0521111111',false]);
 assert.equal(branchContact({contactPhone:'0521111111'}).role,'מחסנאי');
});
test('falls back to the branch phone only when it is a mobile',()=>{
 assert.equal(branchContact({phone:'050-9743318'}).phone,'0509743318');
 assert.equal(branchContact({phone:'050-9743318'}).fromBranchPhone,true);
 assert.equal(branchContact({phone:'04-6324829'}),null);
 assert.equal(branchContact({}),null);
 assert.equal(isMobile('046324829'),false);
});
test('day word and message',()=>{
 assert.equal(whenWord(2,1),'מחר');
 assert.equal(whenWord(1,1),'היום');
 assert.equal(whenWord(0,4),'ביום ראשון');
 assert.equal(coordinationMessage('מקס סטוק נתניה','משה','מחר',2),'שלום משה, כאן גדא י.קרן בע״מ. האספקה לסניף מקס סטוק נתניה תואמה ותגיע מחר (יום שלישי). תודה!');
 assert.equal(coordinationMessage('בום עפולה','','ביום ראשון',0),'שלום, כאן גדא י.קרן בע״מ. האספקה לסניף בום עפולה תואמה ותגיע ביום ראשון. תודה!');
});
