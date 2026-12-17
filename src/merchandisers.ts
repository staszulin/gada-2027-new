// The two merchandisers (Stas, Dec 17): אליה works the north and backs up the center,
// נתי works the center and the south. Not every branch gets one, and a branch that does
// doesn't always, so the "סדרן" mark stays per order. The name defaults by the branch's
// zone and can be changed on the order. Pure functions, no network.

export const MERCHANDISERS = ['אליה', 'נתי'] as const;
export type MerchName = (typeof MERCHANDISERS)[number];

/** Who goes by default to a branch in this zone. */
export function defaultMerchFor(zone: string): MerchName {
  return zone === 'north' ? 'אליה' : 'נתי';
}

export function cleanMerchName(v: unknown): MerchName | undefined {
  const s = String(v ?? '').trim();
  return (MERCHANDISERS as readonly string[]).includes(s) ? (s as MerchName) : undefined;
}

/** The merchandiser of an order that needs one: the name picked on the order, else the zone's default. */
export function merchOfOrder(o: { merchBy?: string }, zone: string): MerchName {
  return cleanMerchName(o.merchBy) || defaultMerchFor(zone);
}

export type MerchStop = {
  id: string;
  day: string;
  branchName: string;
  city: string;
  pallets: number;
  done: boolean;
  contractor: boolean;
};

/** For each merchandiser, the days (in the order given) with the branches he goes to. Days with nothing are left out. */
export function merchBoard(
  stops: (MerchStop & { merch: MerchName })[],
  days: readonly string[]
): { name: MerchName; days: { day: string; stops: MerchStop[] }[]; count: number }[] {
  return MERCHANDISERS.map((name) => {
    const mine = stops.filter((s) => s.merch === name);
    const byDay = days
      .map((day) => ({
        day,
        stops: mine
          .filter((s) => s.day === day)
          .map(({ merch: _m, ...s }) => s)
          .sort((a, b) => a.city.localeCompare(b.city, 'he') || a.branchName.localeCompare(b.branchName, 'he')),
      }))
      .filter((d) => d.stops.length > 0);
    return { name, days: byDay, count: mine.length };
  });
}
