// One-time data fixes for branch records that are already saved on phones and in the cloud.
// A fix applies only while a record still holds the exact old value, so a manual edit is never overwritten.

type BranchLike = { id: string; name: string; address: string; addressSource?: string; verified: boolean };

export const HASTOK_EINAV_ID = 'b-545';
export const HASTOK_AZRIELI_ID = 'b-hastok-modiin-azrieli';
export const HASTOK_EINAV_OLD_ADDRESS = 'קניון עזריאלי מודיעין';

/**
 * HaStok Modiin: b-545 (Einav) was saved with the Azrieli mall address, so its Waze button led to Azrieli.
 * When b-545 still holds that exact old address, take the corrected address from the built-in list and add the
 * separate Azrieli branch if it is missing. Nothing else is touched (b-324 included). Returns null when there is nothing to do.
 */
export function fixHastokModiin<T extends BranchLike>(list: T[], defaults: { einav?: T; azrieli?: T }): T[] | null {
  const { einav, azrieli } = defaults;
  if (!einav || !azrieli) return null;
  const i = list.findIndex((b) => b.id === HASTOK_EINAV_ID);
  if (i < 0) return null;
  const cur = list[i];
  if ((cur.address || '').trim() !== HASTOK_EINAV_OLD_ADDRESS || !cur.name.includes('עינב')) return null;
  const next = list.slice();
  next[i] = { ...cur, address: einav.address, addressSource: einav.addressSource, verified: false };
  if (!list.some((b) => b.id === HASTOK_AZRIELI_ID)) next.push({ ...azrieli });
  return next;
}

// Duplicate branch records: the same store was saved twice, once from the old app's list and once from the
// Excel/official list (for example "דן דיל עכו" as "הרצל 20" and as "רחוב הרצל 20"). Each pair keeps one record
// and folds the other into it. A pair is merged only while the record to drop still holds its original name and
// address, so a record that was edited by hand is never removed.
export type DuplicateMerge = { keep: string; drop: string; dropName: string; dropAddress: string };

export const DUPLICATE_MERGES: DuplicateMerge[] = [
  { keep: 'b-361', drop: 'b-054', dropName: 'בום חיפה', dropAddress: 'יהודה איתין 5, חיפה' }, // יהודה איתן 5, אדמירלטי
  { keep: 'b-362', drop: 'b-064', dropName: 'בום עפולה', dropAddress: 'הכרם 1, עפולה' }, // הכורם 1, מתחם חסון
  { keep: 'b-368', drop: 'b-275', dropName: 'בום קרית גת', dropAddress: 'אסתר המלכה 7, קרית גת' },
  { keep: 'b-364', drop: 'b-276', dropName: 'בום ראשון לציון', dropAddress: 'לישנסקי 20, ראשון לציון' },
  { keep: 'b-143', drop: 'b-369', dropName: 'בום קניון הנגב', dropAddress: 'קניון הנגב, באר שבע' },
  { keep: 'b-511', drop: 'b-049', dropName: 'זול סטוק קרית אתא', dropAddress: 'העצמאות 86, קרית אתא' },
  { keep: 'b-512', drop: 'b-041', dropName: 'זול סטוק קרית ים', dropAddress: 'משה שרת 4, קרית ים' },
  { keep: 'b-513', drop: 'b-045', dropName: 'זול סטוק קרית מוצקין', dropAddress: 'שדרות ירושלים 1, קרית מוצקין' },
  { keep: 'b-493', drop: 'b-047', dropName: 'זול סטוק קרית ביאליק', dropAddress: 'שכונת אפקה, קרית ביאליק' },
  { keep: 'b-524', drop: 'b-181', dropName: 'זול סטוק קרית גת', dropAddress: 'שדרות לכיש 173, קרית גת' },
  { keep: 'b-521', drop: 'b-183', dropName: 'זול סטוק קרית מלאכי', dropAddress: 'היוצר 1, קרית מלאכי' },
  { keep: 'b-510', drop: 'b-006', dropName: 'זול סטוק מעלות', dropAddress: 'דרך האלוף עוזי נרקיס 1, מעלות-תרשיחא' },
  { keep: 'b-489', drop: 'b-256', dropName: 'זול סטוק ירושלים בית וגן', dropAddress: 'הרב עוזיאל 86, ירושלים בית וגן' },
  { keep: 'b-490', drop: 'b-257', dropName: 'זול סטוק ירושלים כנפי נשרים', dropAddress: 'כנפי נשרים 22, ירושלים כנפי נשרים' },
  { keep: 'b-491', drop: 'b-258', dropName: 'זול סטוק ירושלים דוידקה', dropAddress: 'יפו 97, ירושלים דוידקה' },
  { keep: 'b-520', drop: 'b-261', dropName: 'זול סטוק באר שבע אביה', dropAddress: 'מבצע יואב 49, באר שבע אביה' },
  { keep: 'b-503', drop: 'b-077', dropName: 'זול סטוק סכנין', dropAddress: '' },
  { keep: 'b-353', drop: 'b-229', dropName: 'דן דיל עכו', dropAddress: 'הרצל 20, עכו' },
  { keep: 'b-354', drop: 'b-230', dropName: 'דן דיל קרית חיים', dropAddress: 'איצטדיון 5, קרית חיים' },
  { keep: 'b-355', drop: 'b-232', dropName: 'דן דיל פרדס חנה', dropAddress: 'הדקלים 99, פרדס חנה' },
  { keep: 'b-356', drop: 'b-233', dropName: 'דן דיל עפולה', dropAddress: 'ארלוזורוב 29, עפולה' },
  { keep: 'b-357', drop: 'b-234', dropName: 'דן דיל רמת גן', dropAddress: 'הרואה 123, רמת גן' },
  { keep: 'b-358', drop: 'b-239', dropName: 'דן דיל יבנה', dropAddress: 'הנחשול 22, יבנה' },
  { keep: 'b-342', drop: 'b-283', dropName: 'מקס סטוק מיני מקס בני ברק', dropAddress: 'רבי עקיבא 14, מיני מקס בני ברק' },
  { keep: 'b-352', drop: 'b-291', dropName: 'ביג סטוק באר שבע קרית הממשלה', dropAddress: 'התקווה 4, באר שבע קרית הממשלה' },
];

type MergeBranch = {
  id: string;
  name: string;
  address: string;
  phone?: string;
  note?: string;
  priority?: number;
  earlyDropoff?: boolean;
  requiresEuroPallet?: boolean;
  needsMerchandiser?: boolean;
  hasReturns?: boolean;
  returnsNote?: string;
  arriveFrom?: string;
  supplierGps?: string;
};

const same = (a: string | undefined, b: string) => (a || '').trim() === b.trim();
const DEFAULT_PRIORITIES = [0, 50];

/**
 * Folds each duplicate into the record that is kept: the duplicate's phone, special handling (early drop, euro
 * pallet, merchandiser, returns), arrival time and GPS point are carried over where the kept record has none.
 * Returns the new list and a map from each removed id to the kept id, or null when there is nothing to do.
 */
export function mergeDuplicateBranches<T extends MergeBranch>(
  list: T[],
  merges: DuplicateMerge[] = DUPLICATE_MERGES
): { list: T[]; moved: Map<string, string> } | null {
  const index = new Map(list.map((b, i) => [b.id, i]));
  const next = list.slice();
  const drop = new Set<string>();
  const moved = new Map<string, string>();
  for (const m of merges) {
    const di = index.get(m.drop);
    const ki = index.get(m.keep);
    if (di === undefined || ki === undefined) continue;
    const d = list[di];
    if (!same(d.name, m.dropName) || !same(d.address, m.dropAddress)) continue; // edited by hand: leave both
    const k = { ...next[ki] };
    if (!(k.phone || '').trim() && (d.phone || '').trim()) k.phone = d.phone;
    if (!(k.returnsNote || '').trim() && (d.returnsNote || '').trim()) k.returnsNote = d.returnsNote;
    if (!(k.arriveFrom || '').trim() && (d.arriveFrom || '').trim()) k.arriveFrom = d.arriveFrom;
    if (!(k.supplierGps || '').trim() && (d.supplierGps || '').trim()) k.supplierGps = d.supplierGps;
    for (const f of ['earlyDropoff', 'requiresEuroPallet', 'needsMerchandiser', 'hasReturns'] as const) {
      if (d[f] && !k[f]) (k as MergeBranch)[f] = true;
    }
    if (DEFAULT_PRIORITIES.includes(Number(k.priority ?? 0)) && !DEFAULT_PRIORITIES.includes(Number(d.priority ?? 0))) {
      k.priority = d.priority;
    }
    next[ki] = k;
    drop.add(m.drop);
    moved.set(m.drop, m.keep);
  }
  if (!drop.size) return null;
  return { list: next.filter((b) => !drop.has(b.id)), moved };
}

type MovableOrder = { branchId: string; branchName: string; city: string };

/**
 * Points orders of a merged-away record at the kept record. Uses the fixed pair list, so an order that arrives
 * later from another phone is moved too. Returns null when no order needs moving or the kept record is missing.
 */
export function moveOrdersOfMergedBranches<O extends MovableOrder>(
  orders: O[],
  branchById: Map<string, { id: string; name: string; city: string }>,
  merges: DuplicateMerge[] = DUPLICATE_MERGES
): O[] | null {
  const to = new Map(merges.map((m) => [m.drop, m.keep]));
  let changed = false;
  const next = orders.map((o) => {
    const keepId = to.get(o.branchId);
    if (!keepId || branchById.has(o.branchId)) return o; // the duplicate still exists (edited by hand): leave it
    const k = branchById.get(keepId);
    if (!k) return o;
    changed = true;
    return { ...o, branchId: k.id, branchName: k.name, city: k.city };
  });
  return changed ? next : null;
}
