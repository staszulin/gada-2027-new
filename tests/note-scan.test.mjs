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
