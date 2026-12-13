// Address check for the whole branch list: likely duplicate records and navigation targets that are
// missing or too vague. Read-only: it only reports, nothing is changed.
import { destinationKey } from './copilotAudit.ts';

export type AuditBranch = { id: string; chain: string; name: string; city: string; address: string; supplierGps?: string };

const compact = (t: string) => (t || '').replace(/[֑-ׇ]/g, '').replace(/[\s,.'"״׳\-–()]+/g, '');

export function auditAddresses<T extends AuditBranch>(list: T[]): Map<string, string[]> {
  const issues = new Map<string, string[]>();
  const add = (id: string, text: string) => issues.set(id, [...(issues.get(id) || []), text]);

  // same chain, same navigation target: two records of one store
  const byTarget = new Map<string, T[]>();
  // same name in the same city with different targets: the driver cannot tell which one is meant
  const byName = new Map<string, T[]>();
  for (const b of list) {
    const target = destinationKey({ name: b.name, city: b.city, address: b.address, gps: b.supplierGps });
    if (target) {
      const k = compact(b.chain) + '#' + target;
      byTarget.set(k, [...(byTarget.get(k) || []), b]);
    }
    const n = compact(b.city) + '#' + compact(b.name);
    if (compact(b.name)) byName.set(n, [...(byName.get(n) || []), b]);
  }
  for (const group of byTarget.values()) {
    if (group.length < 2) continue;
    for (const b of group) add(b.id, 'כפילות אפשרית: אותה רשת ואותו יעד כמו ' + group.filter((x) => x !== b).map((x) => x.name + ' (' + x.id + ')').join(', '));
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const targets = new Set(group.map((b) => destinationKey({ name: b.name, city: b.city, address: b.address, gps: b.supplierGps })));
    if (targets.size < 2) continue;
    for (const b of group) add(b.id, 'שם זהה לסניף אחר באותה עיר עם כתובת אחרת: ' + group.filter((x) => x !== b).map((x) => (x.address || 'ללא כתובת') + ' (' + x.id + ')').join(', '));
  }
  for (const b of list) {
    if (destinationKey({ name: b.name, city: b.city, address: '', gps: b.supplierGps })) continue; // a GPS point is a precise target
    const address = (b.address || '').trim();
    if (!address) add(b.id, 'חסרה כתובת: הניווט מחפש לפי שם הסניף בלבד');
    else if (!/\d/.test(address)) add(b.id, 'כתובת בלי מספר בית: הניווט עלול להגיע לנקודה לא מדויקת');
  }
  return issues;
}
