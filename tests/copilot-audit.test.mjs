import test from 'node:test';
import assert from 'node:assert/strict';
import {destinationKey, sharedDestinations, isReadinessQuestion} from '../src/copilotAudit.ts';
const s=(name,city,address)=>({name,city,address});
test('same street in different cities is not a shared destination',()=>{
 assert.deepEqual(sharedDestinations([s('א','קצרין','הרצל 1'),s('ב','מודיעין','הרצל 1')]),[]);
});
test('two branches sent to the same target are both reported',()=>{
 const a=s('הסטוק מודיעין עזריאלי','מודיעין','לב העיר 2'),b=s('הסטוק מודיעין מתחם רמי לוי','מודיעין','לב העיר 2'),c=s('אחר','מודיעין','עמק החולה 5');
 assert.deepEqual(sharedDestinations([a,b,c]),[a,b]);
});
test('duplicate record with the same name is reported',()=>{
 const a=s('סניף','חיפה','הנמל 10'),b=s('סניף','חיפה','הנמל 10');
 assert.equal(sharedDestinations([a,b]).length,2);
});
test('street prefix, punctuation and spacing are ignored',()=>{
 assert.equal(destinationKey(s('א','תל אביב','רח׳ הרצל 5')),destinationKey(s('ב','תל-אביב','הרצל, 5')));
 assert.equal(destinationKey(s('א','חיפה','רחוב הנמל 3')),destinationKey(s('ב','חיפה','הנמל 3')));
 assert.equal(destinationKey(s('א','בית שמש',"שד' יגאל אלון 6")),destinationKey(s('ב','בית שמש','יגאל אלון 6')));
 assert.equal(destinationKey(s('א','שדרות','שדרות ירושלים 4')),destinationKey(s('ב','שדרות','ירושלים 4')));
 assert.notEqual(destinationKey(s('א','חיפה','הנמל 3')),destinationKey(s('ב','חיפה','הנמל 31')));
});
test('empty addresses are not grouped together',()=>{
 assert.equal(destinationKey(s('א','חיפה','  ')),'');
 assert.deepEqual(sharedDestinations([s('א','חיפה',''),s('ב','חיפה','')]),[]);
});
test('summary button keeps its short answer; readiness questions get the audit',()=>{
 assert.equal(isReadinessQuestion('סיכום לפני יציאה'),false);
 assert.equal(isReadinessQuestion('סיכום'),false);
 for(const q of ['בדיקת מוכנות','מה לבדוק לפני יציאה','סיכונים']) assert.equal(isReadinessQuestion(q),true,q);
});
test('supplier GPS is the navigation target when saved',()=>{
 const a={...s('א','מודיעין','לב העיר 2'),gps:'31.9010, 35.0100'},b={...s('ב','מודיעין','לב העיר 2'),gps:'31.8990,35.0200'};
 assert.deepEqual(sharedDestinations([a,b]),[]);
 const c={...s('ג','מודיעין','כתובת אחרת'),gps:'31.90101,35.01001'};
 assert.deepEqual(sharedDestinations([a,c]),[a,c]);
 assert.equal(destinationKey({...s('ד','חיפה','הנמל 3'),gps:'40.1,10.2'}),destinationKey(s('ה','חיפה','הנמל 3')));
});
