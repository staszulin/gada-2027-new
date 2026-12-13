// Pure helpers for the GADA Copilot pre-departure readiness check. No data is changed here.
export type AuditStop = {name: string; city: string; address: string};

// The navigation target is "address, city" (see getBranchQuery in App.tsx), so the city is part of the key.
// Street prefixes, punctuation and spacing are ignored. An empty address has no key: it is reported as missing elsewhere.
export function destinationKey(s: AuditStop): string {
  const address = (s.address || '').trim();
  if (!address) return '';
  const norm = (t: string) => t
    .replace(/[֑-ׇ]/g, '')
    .replace(/(^|[\s,])(רחוב|רח['׳.]?)(?=\s)/g, '$1')
    .replace(/[\s,.'"״׳\-–]+/g, '');
  return norm(s.city || '') + '|' + norm(address);
}

// Every stop whose navigation target is shared with another stop on the same route.
export function sharedDestinations<T extends AuditStop>(stops: T[]): T[] {
  const counts = new Map<string, number>();
  for (const s of stops) {
    const k = destinationKey(s);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  return stops.filter(s => (counts.get(destinationKey(s)) || 0) > 1);
}

// A readiness question, but not the existing short "סיכום לפני יציאה" summary button.
export function isReadinessQuestion(q: string): boolean {
  if (/^סיכום( לפני יציאה)?[?？]?$/.test(q)) return false;
  return /בדיקת מוכנות|מוכנות|לפני יציאה|סיכונים/.test(q);
}
