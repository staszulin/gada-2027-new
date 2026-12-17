import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findBranchesInText, flatHe } from '../src/noteScan.ts';
const branches = JSON.parse(readFileSync(new URL('../src/branches.json', import.meta.url), 'utf8'));
const aliases = { 'b-052': ['מקס קרית אליעזר', 'קרית אליעזר'], 'b-336': ['ביג מקס חיפה', 'חלוצי התעשייה'] };
const top = (t) => findBranchesInText(t, branches, aliases)[0]?.branch.id;

test('spacing, quotes and final letters do not matter', () => {
  assert.equal(flatHe('מקס  סטוק בע"מ'), flatHe('מקססטוק בעמ'));
});
test('a clear note finds its branch first', () => {
  const t = 'גדה גרופ בע"מ קצרין\nתעודת משלוח 10234\nלכבוד: מקס סטוק עפולה\nשד׳ יצחק רבין 20 עפולה\nפריט כמות';
  assert.equal(top(t), 'b-062');
});
test('OCR spacing slips still match', () => {
  assert.equal(top('לכבוד מק ס סטו ק עפו לה'), 'b-062');
});
test('a nickname or street picks the right one of two branches in one city', () => {
  assert.equal(top('תעודת משלוח מקס סטוק חיפה חלוצי התעשייה 71'), 'b-336');
  assert.equal(top('תעודת משלוח מקס סטוק חיפה רוטשילד 16'), 'b-052');
});
test('another chain in the same city is not confused', () => {
  assert.equal(top('לקוח: זול סטוק עפולה'), 'b-061');
});
test('text with no chain gives nothing', () => {
  assert.deepEqual(findBranchesInText('תעודת משלוח עפולה כמות 3', branches, aliases), []);
  assert.deepEqual(findBranchesInText('', branches, aliases), []);
});
test('a real note that names the franchise company is found by street and city', () => {
  // the customer block as the phone read it from a real note (Dec 17)
  const t = 'לכבוד: סוכן: ליאור לסרי\n() מקס פולג 2018 בע"מ ניר אטיאס\nבני גאון 5 טלפון:\nנתניה, מיקוד 581';
  const found = findBranchesInText(t, branches, aliases);
  assert.equal(found[0]?.branch.id, 'b-012');
  assert.equal(found.length, 1);
});
test('a street alone, without its city, is not enough', () => {
  assert.deepEqual(findBranchesInText('חברה בע"מ בני גאון 5', branches, aliases), []);
});
test('a short street with the city is not enough without the chain', () => {
  // "הרצל" is the street of סיטי מרקט פתח תקווה; on its own it could be any shop on that street
  assert.deepEqual(findBranchesInText('חברה בע"מ הרצל 10 פתח תקווה', branches, aliases), []);
});
test('the nickname "מקס פולג" finds מקס סטוק נתניה even without its street', () => {
  const found = findBranchesInText('לכבוד: מקס פולג 2018 בע"מ נתניה', branches, { 'b-012': ['מקס פולג'] });
  assert.equal(found[0]?.branch.id, 'b-012');
});
test('the customer name is taken from the "לכבוד" block of a real note', async () => {
  const { noteCustomerName, nameKnown } = await import('../src/noteScan.ts');
  const t = 'לכבוד: סוכן: ליאור לסרי 8153 ספ\n() מקס פולג 2018 בע"מ ניר אטיאס\nבני גאון 5 טלפון:\nנתניה, מיקוד 581';
  assert.equal(noteCustomerName(t), 'מקס פולג');
  assert.equal(noteCustomerName('לכבוד: זול סטוק עפולה בע"מ'), 'זול סטוק עפולה');
  assert.equal(noteCustomerName('תעודת משלוח בלי לקוח'), '');
  assert.equal(nameKnown('מקס פולג', 'מקס סטוק נתניה', ['מקס פולג']), true);
  assert.equal(nameKnown('מקס פולג', 'מקס סטוק נתניה'), false);
  assert.equal(nameKnown('מקס סטוק נתניה', 'מקס סטוק נתניה'), true);
});
