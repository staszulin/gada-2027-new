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
  // Akko has both a Zol Stock and a Max Stock (Zol Stock Afula was a placeholder with no store behind it)
  assert.equal(top('לקוח: זול סטוק עכו'), 'b-039');
  assert.equal(top('לקוח: מקס סטוק עכו'), 'b-040');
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
test('a real note that writes the chain in English ("BOOM קרית גת") finds בום קרית גת', () => {
  // as read on a real phone photo with Hebrew and English
  const t = 'טלפון:\nחשבונית מס\n855 \u200fלכבוד: ל.משלם:\u200e ,\n2\n\u200fקרית גת\u200e BOOM ww\np Ke';
  const found = findBranchesInText(t, branches).map((m) => m.branch.name);
  assert.ok(found.length >= 1);
  assert.ok(found.every((n) => n.startsWith('בום')), found.join(','));
});
test('when only the city is read, that city\'s branches are offered', async () => {
  const { branchesInCityOf } = await import('../src/noteScan.ts');
  // the same note read in Hebrew only: "BOOM" came out as letters that mean nothing
  const t = '/ חשבונית מס\n, לכבוד: ל.משלם: ₪55\n2\n277 חוססם קרית גת';
  assert.deepEqual(findBranchesInText(t, branches), []);
  const inCity = branchesInCityOf(t, branches).map((b) => b.name);
  // the two Boom Kiryat Gat records were merged into the one spelled "קריית גת"
  assert.ok(inCity.some((n) => flatHe(n) === flatHe('בום קרית גת')), inCity.join(','));
  assert.ok(inCity.every((n) => /גת/.test(n)), inCity.join(','));
  assert.deepEqual(branchesInCityOf('תעודת משלוח בלי עיר', branches), []);
});
test('the payer account "ל.משלם: 855" is not taken as the customer name', async () => {
  const { noteCustomerName } = await import('../src/noteScan.ts');
  assert.equal(noteCustomerName('לכבוד: ל.משלם: 855\nBOOM קרית גת'), 'קרית גת');
});
test('a real note "(L) מקס נתיבות 2018 בע"מ" finds מקס סטוק נתיבות; the size tag is not part of the name', async () => {
  const { noteCustomerName } = await import('../src/noteScan.ts');
  // as read on the real photo, once with English and once in Hebrew only, where (L) came out as (-1)
  for (const t of ['תעודת משלוח\nלכבוד :\n\u200e(L) |\u200f מקס נתיבות 2018 בע"מ\n\u200fיוסף סמא וס .ב אבש',
                   'תעודת משלוח\nלכבוד :\n, (-1) מקס נתיבות 2018 בע"מ\nיוסף סמא וס .ב אבש']) {
    assert.deepEqual(findBranchesInText(t, branches).map((m) => m.branch.id), ['b-176']);
    assert.equal(noteCustomerName(t), 'מקס נתיבות');
  }
  // "מקס" alone, away from a city, is not enough
  assert.deepEqual(findBranchesInText('מקסים כהן\nנתיבות', branches).map((m) => m.branch.chain).filter((c) => c === 'מקס סטוק'), []);
});
