import test from 'node:test';
import assert from 'node:assert/strict';
import { auditAddresses } from '../src/addressAudit.ts';
const b=(id,chain,name,city,address,gps)=>({id,chain,name,city,address,supplierGps:gps});
test('same chain and same target is a likely duplicate',()=>{
 const r=auditAddresses([b('b-214','גוד פארם','גוד פארם בית שמש','בית שמש','יגאל אלון 6, בית שמש'),b('b-568','גוד פארם','גוד פארם בית שמש','בית שמש',"שד' יגאל אלון 6, בית שמש")]);
 assert.match(r.get('b-214')[0],/כפילות אפשרית.*b-568/); assert.match(r.get('b-568')[0],/b-214/);
});
test('different chains in the same mall are not duplicates',()=>{
 const r=auditAddresses([b('a','זול סטוק','זול סטוק נשר','נשר','דרך בר יהודה 147, נשר'),b('c','מקס סטוק','מקס סטוק נשר','נשר','דרך בר יהודה 147, נשר')]);
 assert.equal(r.size,0);
});
test('same name, same city, different addresses',()=>{
 const r=auditAddresses([b('x','זול שופ','זול שופ טבריה','טבריה','יהודה הלוי 3'),b('y','זול שופ','זול שופ טבריה','טבריה','המשור 9')]);
 assert.match(r.get('x')[0],/שם זהה.*המשור 9/);
});
test('same name in different cities is fine',()=>{
 assert.equal(auditAddresses([b('1','קרלברג','קרלברג סניף הרצל','ראשון לציון',"הרצל 103"),b('2','קרלברג','קרלברג סניף הרצל','רמת גן','הרצל 75')]).size,0);
});
test('missing or vague address, unless a GPS point is saved',()=>{
 const r=auditAddresses([b('e','',"הסטוק מעלה אדומים",'מעלה אדומים','קניון עופר אדומים'),b('f','','ס','חיפה',''),b('g','','ג','חיפה','קניון',' 32.8, 35.0')]);
 assert.match(r.get('e')[0],/בלי מספר בית/); assert.match(r.get('f')[0],/חסרה כתובת/); assert.equal(r.has('g'),false);
});
test('two empty addresses are not called duplicates',()=>{
 const r=auditAddresses([b('p','רשת','א','עיר',''),b('q','רשת','ב','עיר','')]);
 assert.ok([...r.values()].flat().every(t=>!t.includes('כפילות')));
});
