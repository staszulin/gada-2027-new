// A small record of every pallet photo: which branch it was taken at and when. An order is cleared
// after its week, but its photo stays in this record, so the gallery can show a branch's history
// (chain -> branch -> photos by day). Pure functions, no network.

export type PhotoEntry = {
  b: string; // branch id
  n: string; // branch name when the photo was taken
  c: string; // city
  ch: string; // chain
  at: string; // "YYYY-MM-DD HH:MM", Israel time (time may be empty for older photos)
};
export type PhotoLog = Record<string, PhotoEntry>;

// how long the gallery keeps a photo (the cloud keeps photos with no record only 30 days)
export const PHOTO_KEEP_DAYS = 90;

const KEY_RE = /^p\d{8}-[a-z0-9]+$/;

export function isPhotoKey(k: string): boolean {
  return KEY_RE.test(k);
}

/** "p20261217-abc" -> "2026-12-17" */
export function dayOfKey(k: string): string {
  return `${k.slice(1, 5)}-${k.slice(5, 7)}-${k.slice(7, 9)}`;
}

const txt = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max);

/** Only well-formed entries; anything else (a broken cloud node, an old format) is left out. */
export function cleanPhotoLog(raw: unknown): PhotoLog {
  const out: PhotoLog = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPhotoKey(k) || !v || typeof v !== 'object') continue;
    const e = v as Record<string, unknown>;
    const b = txt(e.b);
    if (!b) continue;
    const at = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(txt(e.at)) ? txt(e.at) : dayOfKey(k);
    out[k] = { b, n: txt(e.n), c: txt(e.c), ch: txt(e.ch), at };
  }
  return out;
}

/** "YYYY-MM-DD" of the first day kept, counted back from today. */
export function keepFrom(today: string, days = PHOTO_KEEP_DAYS): string {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Keys of the record that are past the keeping time. */
export function expiredKeys(log: PhotoLog, today: string, days = PHOTO_KEEP_DAYS): string[] {
  const from = keepFrom(today, days);
  return Object.keys(log).filter((k) => log[k].at.slice(0, 10) < from);
}

type BranchInfo = { id: string; name: string; city: string; chain: string };

export type GalleryBranch = { id: string; name: string; city: string; count: number; last: string };
export type GalleryChain = { chain: string; count: number; branches: GalleryBranch[] };

/** Chains -> branches that have photos, with how many and the latest day. Uses the branch's
 *  current name and chain when the branch still exists, otherwise what was saved with the photo. */
export function galleryIndex(log: PhotoLog, branches: BranchInfo[]): GalleryChain[] {
  const byId = new Map(branches.map((b) => [b.id, b]));
  const chains = new Map<string, Map<string, GalleryBranch>>();
  for (const e of Object.values(log)) {
    const b = byId.get(e.b);
    const chain = (b?.chain || e.ch || 'ללא רשת').trim();
    const list = chains.get(chain) ?? new Map<string, GalleryBranch>();
    const g = list.get(e.b) ?? { id: e.b, name: b?.name || e.n || 'סניף', city: b?.city || e.c, count: 0, last: '' };
    g.count += 1;
    if (e.at > g.last) g.last = e.at;
    list.set(e.b, g);
    chains.set(chain, list);
  }
  return [...chains.entries()]
    .map(([chain, list]) => {
      const bs = [...list.values()].sort((a, b) => a.name.localeCompare(b.name, 'he'));
      return { chain, count: bs.reduce((s, x) => s + x.count, 0), branches: bs };
    })
    .sort((a, b) => a.chain.localeCompare(b.chain, 'he'));
}

/** One branch's photos by day, newest day first and newest photo first inside a day. */
export function branchPhotos(log: PhotoLog, branchId: string): { day: string; photos: { key: string; time: string }[] }[] {
  const days = new Map<string, { key: string; time: string; at: string }[]>();
  for (const [key, e] of Object.entries(log)) {
    if (e.b !== branchId) continue;
    const day = e.at.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), { key, time: e.at.slice(11, 16), at: e.at }]);
  }
  return [...days.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, ps]) => ({
      day,
      photos: ps.sort((a, b) => (a.at === b.at ? (a.key < b.key ? 1 : -1) : a.at < b.at ? 1 : -1)).map(({ key, time }) => ({ key, time })),
    }));
}
