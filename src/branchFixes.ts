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
