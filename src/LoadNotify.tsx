import { useCallback, useState } from 'react';
import { branchContact, coordinationMessage, whatsappUrl, whenWord, type BranchContact } from './driverLinks';

// Loading screen: a WhatsApp message to each branch's contact person (storekeeper or branch manager)
// that the delivery is coordinated and arrives tomorrow. Opens WhatsApp with the text ready; the
// sender presses Send there. Nothing is sent from the app. "Sent" marks are kept on this phone only.

type NotifyBranch = { id: string; name: string; phone?: string; contactName?: string; contactPhone?: string; contactRole?: string };

const KEY = 'gada_notify_sent_v1';

function israelDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

function readSent(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/** Which branches got the message today for this delivery day (kept a few days on this phone). */
export function useNotifySent(scope: string) {
  const [sent, setSent] = useState<Record<string, string>>(() => readSent());
  const today = israelDate();
  const keyOf = (branchId: string) => `${today}|${scope}|${branchId}`;
  const isSent = (branchId: string) => !!sent[keyOf(branchId)];
  const markSent = useCallback(
    (branchId: string) => {
      setSent(() => {
        const cur = readSent();
        const next: Record<string, string> = {};
        const cutoff = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
        for (const [k, v] of Object.entries(cur)) if (k.slice(0, 10) >= cutoff) next[k] = v;
        next[`${israelDate()}|${scope}|${branchId}`] = new Date().toISOString();
        try {
          localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          /* storage full or blocked: the mark just won't stay */
        }
        return next;
      });
    },
    [scope]
  );
  return { isSent, markSent };
}

const mobileUA = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function linkFor(b: NotifyBranch, c: BranchContact, deliveryDay: number, today: number): string {
  const text = coordinationMessage(b.name, c.name, whenWord(deliveryDay, today), deliveryDay);
  return whatsappUrl(text, c.phone, mobileUA());
}

/** The small button under one stop in the loading list. */
export function NotifyButton({
  branch,
  deliveryDay,
  today,
  sent,
  onSent,
}: {
  branch: NotifyBranch;
  deliveryDay: number;
  today: number;
  sent: boolean;
  onSent: () => void;
}) {
  const c = branchContact(branch);
  if (!c) return <small className="notify-none">אין טלפון נייד של איש קשר. אפשר להוסיף בעריכת הסניף.</small>;
  const who = c.fromBranchPhone ? 'לטלפון הסניף' : `ל${c.role}${c.name ? ` ${c.name}` : ''}`;
  const extra = mobileUA() ? {} : { target: '_blank', rel: 'noreferrer' };
  return (
    <a className={`btn btn-xs notify-btn ${sent ? 'sent' : ''}`} href={linkFor(branch, c, deliveryDay, today)} onClick={onSent} {...extra}>
      {sent ? '✓ נשלח, לשלוח שוב' : '📲 הודעת תיאום'} {who}
    </a>
  );
}

/** "Send to everyone on this line", one WhatsApp at a time. */
export function NotifyAllBar({
  branches,
  deliveryDay,
  today,
  isSent,
  onSent,
}: {
  branches: NotifyBranch[];
  deliveryDay: number;
  today: number;
  isSent: (id: string) => boolean;
  onSent: (id: string) => void;
}) {
  const [on, setOn] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const reachable = branches.filter((b) => branchContact(b));
  const missing = branches.length - reachable.length;
  const left = reachable.filter((b) => !isSent(b.id) && !skipped.includes(b.id));
  const doneCount = reachable.filter((b) => isSent(b.id)).length;
  const next = left[0];
  const extra = mobileUA() ? {} : { target: '_blank', rel: 'noreferrer' };

  if (!on) {
    return (
      <div className="notify-all">
        <button type="button" className="btn btn-sm notify-btn" disabled={reachable.length === 0} onClick={() => { setSkipped([]); setOn(true); }}>
          📲 הודעת תיאום לכל הסניפים בקו
        </button>
        <small>
          {reachable.length} עם טלפון, נשלח ל-{doneCount}
          {missing > 0 ? ` • ${missing} בלי טלפון נייד` : ''}
        </small>
      </div>
    );
  }
  const c = next ? branchContact(next) : null;
  return (
    <div className="notify-all on">
      {next && c ? (
        <>
          <div>
            הבא: <b>{next.name}</b> ({doneCount + 1} מתוך {reachable.length})
          </div>
          <div className="notify-all-btns">
            <a className="btn btn-sm btn-done" href={linkFor(next, c, deliveryDay, today)} onClick={() => onSent(next.id)} {...extra}>
              📲 פתח וואטסאפ ל{c.fromBranchPhone ? 'סניף' : c.name || c.role}
            </a>
            <button type="button" className="btn btn-sm" onClick={() => setSkipped((s) => [...s, next.id])}>
              דלג
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setOn(false)}>
              סגור
            </button>
          </div>
          <small>שולחים בוואטסאפ, חוזרים לכאן, ועוברים לבא בתור.</small>
        </>
      ) : (
        <div className="notify-all-btns">
          <span>✓ עברת על כל הסניפים בקו.</span>
          <button type="button" className="btn btn-sm" onClick={() => setOn(false)}>
            סגור
          </button>
        </div>
      )}
    </div>
  );
}
