import { useEffect, useMemo, useState } from 'react';
import {
  fixShiftTimes,
  fmtDur,
  forgotEnd,
  hhmmIL,
  LONG_DAY_MIN,
  monthStart,
  shiftMinutes,
  totalsByDriver,
  weekStartOf,
  type Shift,
  type ShiftLog,
} from './driverShift';

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    const onVis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [running]);
  return running ? now : Date.now();
}

/** Top of the driver screen. The day starts by itself on the first ניווט press; the driver ends it at home. */
export function ShiftBar({
  shift,
  driver,
  onDriver,
  onEnd,
  onReopen,
  allDone,
  isToday,
}: {
  shift: Shift | null;
  driver: string;
  onDriver: (name: string) => void;
  isToday: boolean;
  onEnd: () => void;
  onReopen: () => void;
  allDone: boolean;
}) {
  const now = useNow(!!shift && shift.end === null);
  const [confirmEnd, setConfirmEnd] = useState(false);

  if (!shift) {
    return (
      <div className="shift-bar shift-idle">
        <div className="shift-title">⏱ שעון עבודה</div>
        <small>
          {isToday
            ? 'השעון מתחיל לבד כשלוחצים 🧭 ניווט לעצירה הראשונה, ונעצר כשלוחצים "סיים יום עבודה" בבית. נשמרות רק השעות, בלי מיקום.'
            : 'השעון עובד רק בקו של היום.'}
        </small>
        <input className="shift-name" placeholder="שם הנהג" value={driver} onChange={(e) => onDriver(e.target.value)} />
        {!driver.trim() && <small className="shift-note">כותבים שם פעם אחת, והטלפון זוכר.</small>}
      </div>
    );
  }

  if (shift.end === null) {
    return (
      <div className="shift-bar shift-run">
        <div className="shift-row">
          <span className="shift-live" aria-hidden />
          <b>השעון רץ · {fmtDur(shiftMinutes(shift, now))} שעות</b>
          <small>מ-{hhmmIL(shift.start)} · {shift.driver}</small>
        </div>
        {!confirmEnd ? (
          <button type="button" className={`btn shift-end ${allDone ? 'shift-end-hot' : ''}`} onClick={() => setConfirmEnd(true)}>
            🏠 הגעתי הביתה · סיים יום עבודה
          </button>
        ) : (
          <div className="shift-confirm">
            <span>לסיים את יום העבודה עכשיו ({hhmmIL(now)})?</span>
            <button type="button" className="btn shift-end-hot" onClick={() => { setConfirmEnd(false); onEnd(); }}>
              כן, סיים
            </button>
            <button type="button" className="btn btn-xs" onClick={() => setConfirmEnd(false)}>
              ביטול
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="shift-bar shift-ended">
      <div className="shift-row">
        <b>✓ היום הסתיים · {fmtDur(shiftMinutes(shift, now))} שעות</b>
        <small>
          {hhmmIL(shift.start)}–{hhmmIL(shift.end)} · {shift.driver}
        </small>
      </div>
      <button type="button" className="btn btn-xs" onClick={onReopen}>
        לחצתי בטעות, המשך את היום
      </button>
    </div>
  );
}

const TRUCK_LABEL: Record<string, string> = { main: 'משאית חברה', contractor: 'קבלן' };
const WD = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** For Stas: hours per driver and per day. */
export function ShiftReport({
  log,
  today,
  note,
  onSave,
}: {
  log: ShiftLog;
  today: string;
  note?: string;
  onSave: (sh: Shift) => void;
}) {
  const [editKey, setEditKey] = useState<string | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editErr, setEditErr] = useState('');
  const [range, setRange] = useState<'week' | 'month' | 'last'>('week');
  const anyRunning = Object.values(log).some((s) => s.end === null);
  const now = useNow(anyRunning);
  const [from, to] = useMemo(() => {
    if (range === 'week') return [weekStartOf(today), today];
    if (range === 'month') return [monthStart(today), today];
    const lastEnd = addDaysIso(monthStart(today), -1);
    return [monthStart(lastEnd), lastEnd];
  }, [range, today]);
  const totals = useMemo(() => totalsByDriver(log, from, to, now), [log, from, to, now]);
  const days = useMemo(
    () =>
      Object.values(log)
        .filter((s) => s.date >= from && s.date <= to)
        .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? 1 : -1)),
    [log, from, to]
  );

  return (
    <div className="card shift-report">
      <h2>⏱ שעות עבודה של הנהגים</h2>
      <div className="shift-ranges">
        {(
          [
            ['week', 'השבוע'],
            ['month', 'החודש'],
            ['last', 'חודש קודם'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" className={range === k ? 'on' : ''} onClick={() => setRange(k)}>
            {l}
          </button>
        ))}
      </div>
      {note && <p className="run-hint">{note}</p>}
      {totals.length === 0 ? (
        <p className="run-hint">אין ימי עבודה רשומים בתקופה הזאת. השעון מתחיל כשהנהג לוחץ "התחל יום" במסך הנהג.</p>
      ) : (
        <>
          <div className="shift-totals">
            {totals.map((t) => (
              <div key={t.driver}>
                <b>{fmtDur(t.minutes)}</b>
                <small>
                  {t.driver} · {t.days} ימים{t.open ? ' · יום פתוח' : ''}
                </small>
              </div>
            ))}
          </div>
          <div className="shift-days">
            {days.map((s) => {
              const min = shiftMinutes(s, now);
              const wd = WD[new Date(`${s.date}T12:00:00Z`).getUTCDay()];
              const key = `${s.date}_${s.truck}`;
              const forgot = forgotEnd(s, today);
              return (
                <div key={key} className={`shift-day ${s.end === null ? 'open' : ''} ${forgot ? 'forgot' : ''}`}>
                  <span className="shift-date">
                    {wd} {s.date.slice(8, 10)}/{s.date.slice(5, 7)}
                  </span>
                  <span className="shift-who">
                    <b>{s.driver || 'בלי שם'}</b>
                    <small>{TRUCK_LABEL[s.truck] || s.truck}</small>
                  </span>
                  <span className="shift-times">
                    {hhmmIL(s.start)}–{s.end !== null ? hhmmIL(s.end) : forgot ? '?' : 'רץ'}
                  </span>
                  <b className="shift-sum">{forgot ? '—' : fmtDur(min)}</b>
                  <button
                    type="button"
                    className="btn btn-xs shift-fix-btn"
                    onClick={() => {
                      if (editKey === key) return setEditKey(null);
                      setEditKey(key);
                      setEditStart(hhmmIL(s.start));
                      setEditEnd(s.end !== null ? hhmmIL(s.end) : '');
                      setEditErr('');
                    }}
                  >
                    ✏️
                  </button>
                  {forgot && <small className="shift-warn">⚠ לא נלחץ "סיים יום עבודה". צריך לכתוב שעת סיום ביד.</small>}
                  {!forgot && min > LONG_DAY_MIN && <small className="shift-warn">יום ארוך מאוד, אולי שכח ללחוץ סיים</small>}
                  {s.fix && <small className="shift-fixed">תוקן ביד</small>}
                  {editKey === key && (
                    <div className="shift-edit">
                      <label>
                        התחלה
                        <input type="time" value={editStart} onChange={(e) => setEditStart(e.target.value)} />
                      </label>
                      <label>
                        סיום
                        <input type="time" value={editEnd} onChange={(e) => setEditEnd(e.target.value)} />
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-gold"
                        onClick={() => {
                          const next = fixShiftTimes(s, editStart, editEnd, Date.now());
                          if (!next) return setEditErr('שעה לא תקינה');
                          onSave(next);
                          setEditKey(null);
                        }}
                      >
                        שמור
                      </button>
                      {editErr && <small className="shift-warn">{editErr}</small>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
