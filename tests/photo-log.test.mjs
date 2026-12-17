import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPhotoLog, dayOfKey, expiredKeys, galleryIndex, branchPhotos } from '../src/photoLog.ts';

test('cleanPhotoLog keeps only well-formed entries', () => {
  const log = cleanPhotoLog({
    'p20261217-abc123': { b: '7', n: 'מקס חיפה', c: 'חיפה', ch: 'מקס סטוק', at: '2026-12-17 09:30' },
    'p20261216-zz': { b: '8', at: 'yesterday' },
    'bad-key': { b: '1', at: '2026-12-17 09:00' },
    'p20261215-nob': { n: 'no branch' },
  });
  assert.deepEqual(Object.keys(log).sort(), ['p20261216-zz', 'p20261217-abc123']);
  assert.equal(log['p20261216-zz'].at, '2026-12-16'); // bad time falls back to the key's day
  assert.equal(dayOfKey('p20261217-abc123'), '2026-12-17');
});

test('expiredKeys drops photos older than the keeping time', () => {
  const log = cleanPhotoLog({
    'p20260901-a': { b: '1', at: '2026-09-01 10:00' },
    'p20261201-b': { b: '1', at: '2026-12-01 10:00' },
  });
  assert.deepEqual(expiredKeys(log, '2026-12-17', 90), ['p20260901-a']);
});

test('galleryIndex groups by chain and branch; branchPhotos by day, newest first', () => {
  const log = cleanPhotoLog({
    'p20261217-a': { b: '7', n: 'old name', c: 'חיפה', ch: 'מקס סטוק', at: '2026-12-17 09:30' },
    'p20261217-b': { b: '7', n: 'old name', c: 'חיפה', ch: 'מקס סטוק', at: '2026-12-17 11:00' },
    'p20261210-c': { b: '7', n: 'old name', c: 'חיפה', ch: 'מקס סטוק', at: '2026-12-10 08:00' },
    'p20261215-d': { b: '9', n: 'בום נתניה', c: 'נתניה', ch: 'בום', at: '2026-12-15 12:00' },
  });
  const idx = galleryIndex(log, [{ id: '7', name: 'מקס חיפה', city: 'חיפה', chain: 'מקס סטוק' }]);
  assert.deepEqual(idx.map((c) => [c.chain, c.count]), [['בום', 1], ['מקס סטוק', 3]]);
  assert.equal(idx[1].branches[0].name, 'מקס חיפה'); // current name wins
  assert.equal(idx[1].branches[0].last, '2026-12-17 11:00');
  assert.equal(idx[0].branches[0].name, 'בום נתניה'); // deleted branch keeps the saved name
  const days = branchPhotos(log, '7');
  assert.deepEqual(days.map((d) => d.day), ['2026-12-17', '2026-12-10']);
  assert.deepEqual(days[0].photos.map((p) => p.key), ['p20261217-b', 'p20261217-a']);
});
