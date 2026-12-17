import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanShift,
  cleanShiftLog,
  endShift,
  expiredShiftKeys,
  fmtDur,
  mergeShiftLogs,
  reopenShift,
  shiftKey,
  shiftMinutes,
  startShift,
  totalsByDriver,
  weekStartOf,
} from '../src/driverShift.ts';

const M = 60000;
const T0 = Date.UTC(2026, 11, 17, 4, 0); // 06:00 Israel

test('a day counts from start to end, or to now while it runs', () => {
  const sh = startShift('2026-12-17', 'main', ' משה ', T0);
  assert.equal(sh.driver, 'משה');
  assert.equal(shiftMinutes(sh, T0 + 95 * M), 95);
  const done = endShift(sh, T0 + 9 * 60 * M + 30 * M);
  assert.equal(shiftMinutes(done, T0 + 99999 * M), 570);
  assert.equal(fmtDur(570), '9:30');
  const again = reopenShift(done, T0 + 600 * M);
  assert.equal(again.end, null);
  assert.equal(again.start, T0);
});

test('totals per driver over a range', () => {
  const log = {
    [shiftKey('2026-12-14', 'main')]: endShift(startShift('2026-12-14', 'main', 'משה', T0 - 3 * 86400000), T0 - 3 * 86400000 + 480 * M),
    [shiftKey('2026-12-15', 'main')]: endShift(startShift('2026-12-15', 'main', 'משה', T0 - 2 * 86400000), T0 - 2 * 86400000 + 500 * M),
    [shiftKey('2026-12-15', 'contractor')]: endShift(startShift('2026-12-15', 'contractor', 'דני', T0 - 2 * 86400000), T0 - 2 * 86400000 + 300 * M),
    [shiftKey('2026-12-17', 'main')]: startShift('2026-12-17', 'main', 'משה', T0),
  };
  const t = totalsByDriver(log, '2026-12-13', '2026-12-17', T0 + 60 * M);
  assert.deepEqual(t.map((x) => [x.driver, x.days, x.minutes, x.open]), [
    ['משה', 3, 480 + 500 + 60, 1],
    ['דני', 1, 300, 0],
  ]);
  assert.equal(weekStartOf('2026-12-17'), '2026-12-13');
});

test('cleaning and merging two copies keeps the newest change', () => {
  assert.equal(cleanShift(null), null);
  assert.equal(cleanShift({ date: 'x', start: 1 }), null);
  assert.equal(cleanShift({ date: '2026-12-17', start: T0, end: T0 - 1 }).end, null); // end before start is dropped
  const phone = { a: { date: '2026-12-17', truck: 'main', driver: 'משה', start: T0, end: null, u: T0 } };
  const cloud = { x: { date: '2026-12-17', truck: 'main', driver: 'משה', start: T0, end: T0 + 500 * M, u: T0 + 500 * M }, bad: 5 };
  const merged = mergeShiftLogs(cleanShiftLog(phone), cleanShiftLog(cloud));
  assert.deepEqual(Object.keys(merged), ['2026-12-17_main']);
  assert.equal(merged['2026-12-17_main'].end, T0 + 500 * M);
  assert.deepEqual(expiredShiftKeys({ k: { ...merged['2026-12-17_main'], date: '2025-01-01' } }, '2026-12-17'), ['k']);
});

test('a forgotten end is shown as open, and Stas can set the times by hand in Israel time', async () => {
  const { forgotEnd, fixShiftTimes, ilToMs, hhmmIL } = await import('../src/driverShift.ts');
  const sh = startShift('2026-12-16', 'main', 'משה', Date.UTC(2026, 11, 16, 4, 10));
  assert.equal(forgotEnd(sh, '2026-12-17'), true);
  assert.equal(forgotEnd(sh, '2026-12-16'), false);
  assert.equal(ilToMs('2026-12-16', '06:10'), Date.UTC(2026, 11, 16, 4, 10)); // winter, +2
  assert.equal(ilToMs('2026-07-16', '06:10'), Date.UTC(2026, 6, 16, 3, 10)); // summer, +3
  const f = fixShiftTimes(sh, '06:10', '15:40', 1);
  assert.equal(hhmmIL(f.end), '15:40');
  assert.equal(shiftMinutes(f, 0), 570);
  assert.equal(f.fix, true);
  assert.equal(fixShiftTimes(sh, '22:00', '01:00', 1).end - ilToMs('2026-12-16', '22:00'), 3 * 3600000); // past midnight
  assert.equal(fixShiftTimes(sh, 'x', '', 1), null);
});

test('a forgotten day adds no hours to the totals', () => {
  const log = { a: startShift('2026-12-16', 'main', 'משה', Date.UTC(2026, 11, 16, 4, 0)) };
  const [t] = totalsByDriver(log, '2026-12-13', '2026-12-17', Date.UTC(2026, 11, 17, 8, 0));
  assert.equal(t.minutes, 0);
  assert.equal(t.open, 1);
});
