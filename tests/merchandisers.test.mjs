import test from 'node:test';
import assert from 'node:assert/strict';
import { merchDays } from '../src/merchandisers.ts';

test('merchandisers board: days in week order, empty days left out, branches by city', () => {
  const s = (id, day, city) => ({ id, day, city, branchName: 'סניף ' + id, pallets: 1, done: false, contractor: false });
  const b = merchDays([s('1', 'ג', 'חיפה'), s('2', 'א', 'עפולה'), s('3', 'א', 'אשדוד')], ['א', 'ב', 'ג', 'ד', 'ה']);
  assert.deepEqual(b.map((d) => d.day), ['א', 'ג']);
  assert.deepEqual(b[0].stops.map((x) => x.id), ['3', '2']);
});

test('merchandisers board: nothing marked gives an empty board', () => {
  assert.deepEqual(merchDays([], ['א', 'ב']), []);
});
