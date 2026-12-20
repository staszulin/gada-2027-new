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
  // checked with Stas on 20 Dec 2026 (Zol Stock Baqa, Abu Nar 16 and 17, stays two branches)
  { keep: 'b-366', drop: 'b-277', dropName: 'בום רמלה', dropAddress: 'משה אדרת 4, רמלה' },
  { keep: 'b-144', drop: 'b-269', dropName: 'בום באר שבע עזריאלי', dropAddress: 'יצחק בן צבי 4 / 10, באר שבע' },
  { keep: 'b-074', drop: 'b-289', dropName: 'מקס סטוק נצרת עילית', dropAddress: 'א.ת, נצרת עילית' },
  { keep: 'b-553', drop: 'b-317', dropName: 'הסטוק קרית גת', dropAddress: 'א.ת קרית גת, קרית גת' },
  { keep: 'b-533', drop: 'b-326', dropName: 'הסטוק קרית שמונה', dropAddress: 'א.ת קרית שמונה, קרית שמונה' },
  { keep: 'b-517', drop: 'b-251', dropName: 'זול סטוק אור עקיבא', dropAddress: 'ההדס 22, אור עקיבא' },
  { keep: 'b-334', drop: 'b-280', dropName: 'מקס סטוק אור עקיבא', dropAddress: 'ההדס 22, אור עקיבא' },
  { keep: 'b-537', drop: 'b-304', dropName: 'הסטוק בת ים', dropAddress: 'העצמאות 67, בת ים' },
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

// City-level records left from the old day table ("<chain> <city>", no address), checked on 13 Dec 2026:
// none of them is a store on the chain's own branch list. Stas agreed to drop them, except a branch that
// still has an open order. Each one goes only while it still holds its original name and an empty address.
export const EMPTY_PLACEHOLDERS: [id: string, name: string][] = [
  ['b-004', "ביג סטוק צפת"],
  ['b-005', "הסטוק צפת"],
  ['b-008', "ביג סטוק מעלות"],
  ['b-009', "זול סטוק ראש פינה"],
  ['b-010', "מקס סטוק ראש פינה"],
  ['b-016', "ביג סטוק חדרה"],
  ['b-017', "זול סטוק פרדס חנה"],
  ['b-018', "מקס סטוק פרדס חנה"],
  ['b-019', "ביג סטוק פרדס חנה"],
  ['b-020', "זול סטוק זכרון יעקב"],
  ['b-021', "מקס סטוק זכרון יעקב"],
  ['b-022', "ביג סטוק זכרון יעקב"],
  ['b-023', "זול סטוק בנימינה"],
  ['b-024', "מקס סטוק בנימינה"],
  ['b-025', "ביג סטוק בנימינה"],
  ['b-026', "זול סטוק קיסריה"],
  ['b-027', "מקס סטוק קיסריה"],
  ['b-028', "ביג סטוק קיסריה"],
  ['b-031', "ביג סטוק כרמיאל"],
  ['b-032', "בום כרמיאל"],
  ['b-033', "זול סטוק קרית שמונה"],
  ['b-037', "ביג סטוק נהריה"],
  ['b-038', "בום נהריה"],
  ['b-043', "ביג סטוק קרית ים"],
  ['b-044', "בום קרית ים"],
  ['b-046', "מקס סטוק קרית מוצקין"],
  ['b-048', "מקס סטוק קרית ביאליק"],
  ['b-053', "ביג סטוק חיפה"],
  ['b-060', "מקס סטוק יקנעם"],
  ['b-061', "זול סטוק עפולה"],
  ['b-063', "ביג סטוק עפולה"],
  ['b-066', "מקס סטוק בית שאן"],
  ['b-067', "זול סטוק טבריה"],
  ['b-069', "ביג סטוק טבריה"],
  ['b-070', "בום טבריה"],
  ['b-072', "מקס סטוק מגדל העמק"],
  ['b-073', "זול סטוק נוף הגליל"],
  ['b-075', "זול סטוק נצרת"],
  ['b-076', "מקס סטוק נצרת"],
  ['b-079', "זול סטוק טמרה"],
  ['b-080', "מקס סטוק טמרה"],
  ['b-082', "מקס סטוק שלומי"],
  ['b-084', "מקס סטוק חורפיש"],
  ['b-085', "זול סטוק פקיעין"],
  ['b-086', "מקס סטוק פקיעין"],
  ['b-087', "זול סטוק דלתון"],
  ['b-088', "מקס סטוק דלתון"],
  ['b-089', "זול סטוק מירון"],
  ['b-090', "מקס סטוק מירון"],
  ['b-091', "זול סטוק חצור הגלילית"],
  ['b-092', "מקס סטוק חצור הגלילית"],
  ['b-095', "ביג סטוק תל אביב"],
  ['b-097', "זול סטוק רמת גן"],
  ['b-099', "זול סטוק גבעתיים"],
  ['b-101', "זול סטוק בני ברק"],
  ['b-105', "ביג סטוק פתח תקווה"],
  ['b-108', "מקס סטוק ראש העין"],
  ['b-109', "זול סטוק הרצליה"],
  ['b-115', "זול סטוק הוד השרון"],
  ['b-117', "זול סטוק רמת השרון"],
  ['b-119', "זול סטוק חולון"],
  ['b-121', "ביג סטוק חולון"],
  ['b-123', "זול סטוק בת ים"],
  ['b-127', "ביג סטוק ראשון לציון"],
  ['b-131', "ביג סטוק רחובות"],
  ['b-133', "זול סטוק נס ציונה"],
  ['b-137', "זול סטוק לוד"],
  ['b-138', "מקס סטוק לוד"],
  ['b-142', "מקס סטוק אור יהודה"],
  ['b-149', "גמה דיל באר שבע"],
  ['b-157', "זול סטוק דימונה"],
  ['b-159', "ביג סטוק דימונה"],
  ['b-161', "זול סטוק ערד"],
  ['b-162', "מקס סטוק ערד"],
  ['b-165', "ביג סטוק אשדוד"],
  ['b-167', "זול סטוק אשקלון"],
  ['b-169', "ביג סטוק אשקלון"],
  ['b-178', "מקס סטוק אופקים"],
  ['b-180', "מקס סטוק רהט"],
  ['b-184', "מקס סטוק קרית מלאכי"],
  ['b-185', "זול סטוק ירוחם"],
  ['b-186', "מקס סטוק ירוחם"],
  ['b-187', "זול סטוק מצפה רמון"],
  ['b-188', "מקס סטוק מצפה רמון"],
  ['b-189', "זול סטוק להבים"],
  ['b-190', "מקס סטוק להבים"],
  ['b-191', "זול סטוק עומר"],
  ['b-192', "מקס סטוק עומר"],
  ['b-193', "זול סטוק מיתר"],
  ['b-194', "מקס סטוק מיתר"],
  ['b-195', "זול סטוק לקיה"],
  ['b-196', "מקס סטוק לקיה"],
  ['b-197', "זול סטוק חורה"],
  ['b-198', "מקס סטוק חורה"],
  ['b-199', "זול סטוק שגב שלום"],
  ['b-200', "מקס סטוק שגב שלום"],
  ['b-201', "זול סטוק ערערה"],
  ['b-202', "מקס סטוק ערערה"],
  ['b-207', "זול סטוק מודיעין"],
  ['b-209', "ביג סטוק מודיעין"],
  ['b-213', "ביג סטוק בית שמש"],
  ['b-215', "זול סטוק מעלה אדומים"],
  ['b-216', "מקס סטוק מעלה אדומים"],
  ['b-217', "זול סטוק גבעת זאב"],
  ['b-218', "מקס סטוק גבעת זאב"],
  ['b-219', "זול סטוק מבשרת ציון"],
  ['b-220', "מקס סטוק מבשרת ציון"],
  ['b-221', "זול סטוק אבו גוש"],
  ['b-222', "מקס סטוק אבו גוש"],
  ['b-223', "זול סטוק קריית יערים"],
  ['b-224', "מקס סטוק קריית יערים"],
  ['b-225', "זול סטוק הר אדר"],
  ['b-226', "מקס סטוק הר אדר"],
  ['b-227', "זול סטוק גבעון החדשה"],
  ['b-228', "מקס סטוק גבעון החדשה"],
];

type PlaceholderBranch = { id: string; name: string; address?: string };
type OpenableOrder = { branchId: string; delivered?: boolean; status?: string };

export function removeEmptyPlaceholders<T extends PlaceholderBranch>(
  list: T[],
  orders: OpenableOrder[],
  placeholders: [string, string][] = EMPTY_PLACEHOLDERS
): T[] | null {
  const names = new Map(placeholders);
  const open = new Set(orders.filter((o) => !o.delivered && !o.status).map((o) => o.branchId));
  const next = list.filter((b) => {
    const name = names.get(b.id);
    if (name === undefined || open.has(b.id)) return true;
    return !(same(b.name, name) && !(b.address || '').trim());
  });
  return next.length === list.length ? null : next;
}
