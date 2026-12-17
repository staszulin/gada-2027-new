// Driver work clock: the day starts by itself when the driver presses ניווט to his first stop, and ends when he
// is back home and presses "סיים יום עבודה". Only these two times are kept (plus his name and the truck).
// No location is recorded. A day he forgot to end is shown as open, never guessed; Stas can set the time by hand.
// Pure functions, no network, no browser APIs.

export type Shift = {
  date: string; // YYYY-MM-DD, Israel
  truck: string;
  driver: string;
  start: number; // epoch ms
  end: number | null; // null while the day runs
  u: number; // last change, epoch ms (newest copy wins when two phones disagree)
  fix?: boolean; // a time was set by hand in the report
};
export type ShiftLog = Record<string, Shift>;

/** A day longer than this was almost surely left running by mistake; the report flags it. */
export const LONG_DAY_MIN = 16 * 60;
/** Records are kept this long. */
export const SHIFT_KEEP_DAYS = 400;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown, max = 40) => String(v ?? '').trim().slice(0, max);

export function shiftKey(date: string, truck: string): string {
  return `${date}_${truck}`;
}

export function cleanShift(raw: unknown): Shift | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const start = num(r.start);
  const date = txt(r.date, 10);
  if (start === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const end = num(r.end);
  return {
    date,
    truck: txt(r.truck, 20) || 'main',
    driver: txt(r.driver),
    start,
    end: end !== null && end >= start ? end : null,
    u: num(r.u) ?? start,
    ...(r.fix === true ? { fix: true } : {}),
  };
}

/** Only well-formed records, under their proper key. */
export function cleanShiftLog(raw: unknown): ShiftLog {
  const out: ShiftLog = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const v of Object.values(raw as Record<string, unknown>)) {
    const sh = cleanShift(v);
    if (sh) out[shiftKey(sh.date, sh.truck)] = sh;
  }
  return out;
}

/** Two copies of the log (this phone, the cloud): per day and truck, the newest change wins. */
export function mergeShiftLogs(a: ShiftLog, b: ShiftLog): ShiftLog {
  const out: ShiftLog = { ...a };
  for (const [k, sh] of Object.entries(b)) if (!out[k] || sh.u > out[k].u) out[k] = sh;
  return out;
}

export function startShift(date: string, truck: string, driver: string, now: number): Shift {
  return { date, truck, driver: driver.trim(), start: now, end: null, u: now };
}

export function endShift(sh: Shift, now: number): Shift {
  return { ...sh, end: Math.max(now, sh.start), u: now };
}

/** Pressed "סיים" by mistake: the day runs on from the same start. */
export function reopenShift(sh: Shift, now: number): Shift {
  return { ...sh, end: null, u: now };
}

/** Minutes worked: start to end, or start to now while the day runs. */
export function shiftMinutes(sh: Shift, now: number): number {
  return Math.max(0, Math.round(((sh.end ?? now) - sh.start) / 60000));
}

/** Keys older than the keeping time. */
export function expiredShiftKeys(log: ShiftLog, today: string, days = SHIFT_KEEP_DAYS): string[] {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  const from = d.toISOString().slice(0, 10);
  return Object.keys(log).filter((k) => log[k].date < from);
}

export type DriverTotal = { driver: string; days: number; minutes: number; open: number };

/** Hours per driver over the given days (from..to inclusive). Today's running day counts up to now;
 *  an earlier day with no end counts no hours (it is listed as open until Stas sets its end). */
export function totalsByDriver(log: ShiftLog, from: string, to: string, now: number): DriverTotal[] {
  const by = new Map<string, DriverTotal>();
  for (const sh of Object.values(log)) {
    if (sh.date < from || sh.date > to) continue;
    const name = sh.driver || 'בלי שם';
    const t = by.get(name) ?? { driver: name, days: 0, minutes: 0, open: 0 };
    t.days += 1;
    if (sh.end === null) t.open += 1;
    if (sh.end !== null || sh.date >= ilDate(now)) t.minutes += shiftMinutes(sh, now);
    by.set(name, t);
  }
  return [...by.values()].sort((a, b) => b.minutes - a.minutes);
}

/** epoch ms -> "YYYY-MM-DD" in Israel */
export function ilDate(t: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
}

/** 125 -> "2:05" */
export function fmtDur(min: number): string {
  const m = Math.max(0, Math.round(min));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** epoch ms -> "HH:MM" in Israel time */
export function hhmmIL(t: number): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(t)
  );
}

/** "YYYY-MM-DD" -> first day of its month / Sunday of its week */
export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}
export function weekStartOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** Israel wall time ("YYYY-MM-DD", "HH:MM") -> epoch ms. */
export function ilToMs(date: string, hhmm: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!d || !t || Number(t[1]) > 23 || Number(t[2]) > 59) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])
    );
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) - ms;
  };
  let ms = wall - offsetAt(wall);
  ms = wall - offsetAt(ms);
  return ms;
}

/** Stas sets the times of a day by hand (a forgotten "סיים", a wrong start). An end at or before the start is the next day. */
export function fixShiftTimes(sh: Shift, startHHMM: string, endHHMM: string, now: number): Shift | null {
  const start = ilToMs(sh.date, startHHMM);
  if (start === null) return null;
  let end: number | null = null;
  if (endHHMM.trim()) {
    end = ilToMs(sh.date, endHHMM);
    if (end === null) return null;
    if (end <= start) end += 86400000;
  }
  return { ...sh, start, end, u: now, fix: true };
}

/** A day still open on an earlier date: the driver forgot to press "סיים יום עבודה". */
export function forgotEnd(sh: Shift, today: string): boolean {
  return sh.end === null && sh.date < today;
}
