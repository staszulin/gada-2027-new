// Merchandisers' week (Stas, Dec 19): only the yes/no "סדרן" mark, no names.
// The board lists, per delivery day, the branches whose order is marked סדרן.
// Pure functions, no network.

export type MerchStop = {
  id: string;
  day: string;
  branchName: string;
  city: string;
  pallets: number;
  done: boolean;
  contractor: boolean;
};

/** The days (in the order given) with the branches that need a merchandiser. Days with nothing are left out. */
export function merchDays(stops: MerchStop[], days: readonly string[]): { day: string; stops: MerchStop[] }[] {
  return days
    .map((day) => ({
      day,
      stops: stops
        .filter((s) => s.day === day)
        .sort((a, b) => a.city.localeCompare(b.city, 'he') || a.branchName.localeCompare(b.branchName, 'he')),
    }))
    .filter((d) => d.stops.length > 0);
}
