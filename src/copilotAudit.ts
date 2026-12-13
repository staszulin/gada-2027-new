// Pure helpers for the GADA Copilot pre-departure readiness check. No data is changed here.
export type AuditStop = {name: string; city: string; address: string; gps?: string};

// Same rule as supplierCoordinates in App.tsx: "lat, lon" inside Israel, otherwise ignored.
export function gpsKey(value?: string): string {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value || '');
  if (!m) return '';
  const lat = Number(m[1]), lon = Number(m[2]);
  return lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36 ? `gps|${lat.toFixed(4)},${lon.toFixed(4)}` : '';
}

// The navigation target is the supplier GPS point when one is saved, otherwise the address in its city
// (see getBranchQuery / buildWazeLinkForBranch in App.tsx). GPS points within about 10 m count as the same place.
// Street prefixes (רחוב, רח׳, שדרות, שד׳), punctuation and spacing are ignored. An empty address has no key: it is reported as missing elsewhere.
export function destinationKey(s: AuditStop): string {
  const gps = gpsKey(s.gps);
  if (gps) return gps;
  const address = (s.address || '').trim();
  if (!address) return '';
  const norm = (t: string) => t
    .replace(/[֑-ׇ]/g, '')
    .replace(/(^|[\s,])(רחוב|רח['׳.]?|שדרות|שד['׳.])(?=\s)/g, '$1')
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
