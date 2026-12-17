import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultMerchFor, cleanMerchName, merchOfOrder, merchBoard, nextMerchChoice} from '../src/merchandisers.ts';
test('north goes to אליה, everything else to נתי',()=>{
 assert.equal(defaultMerchFor('north'),'אליה');
 for (const z of ['center','south','far','sharon','jer']) assert.equal(defaultMerchFor(z),'נתי');
});
test('a name picked on the order wins over the zone default; unknown names are ignored',()=>{
 assert.equal(merchOfOrder({merchBy:'אליה'},'center'),'אליה');
 assert.equal(merchOfOrder({},'center'),'נתי');
 assert.equal(merchOfOrder({merchBy:'משה'},'north'),'אליה');
 assert.equal(cleanMerchName(' נתי '),'נתי');
 assert.equal(cleanMerchName(''),undefined);
});
test('board groups by merchandiser, then by day in week order, empty days left out',()=>{
 const s=(id,day,merch,city='חיפה')=>({id,day,merch,branchName:'סניף '+id,city,pallets:1,done:false,contractor:false});
 const b=merchBoard([s('1','ג','נתי'),s('2','א','אליה'),s('3','א','נתי','אשדוד'),s('4','א','נתי','אור יהודה')],['א','ב','ג','ד','ה']);
 assert.equal(b[0].name,'אליה'); assert.equal(b[0].count,1); assert.deepEqual(b[0].days.map(d=>d.day),['א']);
 assert.deepEqual(b[1].days.map(d=>d.day),['א','ג']);
 assert.deepEqual(b[1].days[0].stops.map(x=>x.id),['4','3']);
 assert.equal('merch' in b[1].days[0].stops[0],false);
});

test('branch pick comes before the zone default, order pick before both', () => {
  assert.equal(merchOfOrder({}, 'center', 'אליה'), 'אליה');
  assert.equal(merchOfOrder({ merchBy: 'נתי' }, 'north', 'אליה'), 'נתי');
  assert.equal(merchOfOrder({}, 'north', 'מישהו'), 'אליה');
});

test('one button cycles none, אליה, נתי, none', () => {
  assert.equal(nextMerchChoice(null), 'אליה');
  assert.equal(nextMerchChoice('אליה'), 'נתי');
  assert.equal(nextMerchChoice('נתי'), null);
});
