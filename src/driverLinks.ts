// Driver screen: call the branch and a ready WhatsApp "we're running late" message.
// Pure functions, no network. Nothing here sends anything: the links only open the phone's dialer
// or WhatsApp, and the driver presses Send there.

export type ContactPhone = { label: string; phone: string; display: string; merchandiser: boolean };

// Israeli numbers: 05x-xxxxxxx, 0x-xxxxxxx, 07x-xxxxxxx, with +972 / 972 or 0, spaces or dashes allowed.
const PHONE_RE = /(?:\+?972[\s-]?|0)(?:\d[\s-]?){7,8}\d/g;
const MERCH_RE = /סדרנ|סדרן/;

/** Digits only, in local form (0501234567). Null if it doesn't look like an Israeli number. */
export function localPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('972')) d = '0' + d.slice(3);
  if (!d.startsWith('0') || d.length < 9 || d.length > 10) return null;
  return d;
}

/** International digits for WhatsApp (972501234567). */
export function intlPhone(local: string): string {
  return '972' + local.replace(/^0/, '');
}

/**
 * The phone numbers written in a text, each with the words before it as its label
 * ("דני מנהל 050-1234567, סדרן יוסי 052-7654321"). Only numbers that are really in the text.
 */
export function parsePhones(text: string | null | undefined): ContactPhone[] {
  if (!text) return [];
  const out: ContactPhone[] = [];
  const seen = new Set<string>();
  let last = 0;
  for (const m of text.matchAll(PHONE_RE)) {
    const local = localPhone(m[0]);
    const start = m.index ?? 0;
    const before = text.slice(last, start);
    last = start + m[0].length;
    if (!local || seen.has(local)) continue;
    seen.add(local);
    const seg = before.split(/[\n,;|]/).pop() ?? '';
    const label = seg.replace(/[:\-–()\s]+$/g, '').replace(/^[\s:\-–()]+/, '').trim();
    out.push({ label, phone: local, display: m[0].trim(), merchandiser: MERCH_RE.test(label) });
  }
  return out;
}

/** The branch's phone field first, then any number written in its unloading / contact notes. */
export function branchPhones(b: { phone?: string; note?: string }): ContactPhone[] {
  const all = [...parsePhones(b.phone), ...parsePhones(b.note)];
  const seen = new Set<string>();
  return all.filter((p) => (seen.has(p.phone) ? false : (seen.add(p.phone), true)));
}

export function telUrl(local: string): string {
  return `tel:${local}`;
}

/**
 * WhatsApp with the text ready. On a phone go straight to the WhatsApp app (a long Hebrew message is
 * too long for the wa.me page); on a computer use WhatsApp Web. With no number, WhatsApp asks which
 * chat or group to send it to.
 */
export function whatsappUrl(text: string, local: string | null | undefined, mobile: boolean): string {
  const params = `${local ? `phone=${intlPhone(local)}&` : ''}text=${encodeURIComponent(text)}`;
  return mobile ? `whatsapp://send?${params}` : `https://web.whatsapp.com/send?${params}`;
}

/** "HH:MM" in Israel time, now + minutes. */
export function etaIL(minutes: number, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(now.getTime() + minutes * 60000));
}

export function delayText(minutes: number): string {
  if (minutes === 60) return 'כשעה';
  if (minutes === 90) return 'כשעה וחצי';
  if (minutes === 120) return 'כשעתיים';
  return `כ-${minutes} דקות`;
}

/** The ready message. The driver can still change it in WhatsApp before sending. */
export function delayMessage(branchName: string, minutes: number, eta: string): string {
  return `שלום, כאן הנהג של המשלוח ל${branchName}. אנחנו מתעכבים ב${delayText(minutes)}, ונגיע בערך ב-${eta}. סליחה על העיכוב ותודה על הסבלנות.`;
}

/** The sales agent saved on the branch card, or null when no valid phone is saved (then no button shows). */
export function agentContact(b: { agentName?: string; agentPhone?: string }): { name: string; phone: string; display: string } | null {
  const raw = (b.agentPhone || '').trim();
  const phone = raw ? localPhone(raw) : null;
  if (!phone) return null;
  return { name: (b.agentName || '').trim(), phone, display: raw };
}
