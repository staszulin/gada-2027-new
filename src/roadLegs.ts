// Real road distances and driving times between the cities of the day's route, from the
// public OSRM road router (OpenStreetMap). Only city coordinates are sent: no branch names,
// no customers. Answers are kept on the phone, so each pair of cities is asked once.
// With no signal, or if the router does not answer, the app uses its own estimate
// (straight line x 1.22 at 68 km/h), exactly as before.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Leg, LegFn } from './routeOptimizer';

const STORE_KEY = 'gada_road_legs_v1';
const OSRM = 'https://router.project-osrm.org/table/v1/driving/';
// the router times a car; a loaded truck is slower
const TRUCK_TIME_FACTOR = 1.15;
const MAX_CITIES = 24;
const RETRY_MS = 60_000;

type Store = Record<string, [number, number]>; // "from|to" -> [km, minutes]

function loadStore(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return raw && typeof raw === 'object' ? (raw as Store) : {};
  } catch {
    return {};
  }
}

export type RoadSource = 'road' | 'partial' | 'estimate';

export function useRoadLegs(
  cities: string[],
  coordsOf: (city: string) => [number, number],
  estimate: (a: string, b: string) => Leg
): { leg: LegFn; source: RoadSource } {
  const storeRef = useRef<Store>(loadStore());
  const [version, setVersion] = useState(0);
  const lastTry = useRef<Record<string, number>>({});
  const key = useMemo(() => Array.from(new Set(cities)).sort().join(';'), [cities]);

  const list = useMemo(() => (key ? key.split(';') : []), [key]);
  const missing = useMemo(() => {
    const st = storeRef.current;
    return list.some((a) => list.some((b) => a !== b && !st[`${a}|${b}`]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, version]);

  // the router did not answer (no signal, busy): ask again every minute while distances are missing
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    if (!missing) return;
    const t = window.setInterval(() => setRetryTick((n) => n + 1), RETRY_MS + 1000);
    return () => window.clearInterval(t);
  }, [missing]);

  useEffect(() => {
    if (!missing || list.length < 2 || list.length > MAX_CITIES) return;
    if (Date.now() - (lastTry.current[key] || 0) < RETRY_MS) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      lastTry.current[key] = Date.now();
      try {
        const pts = list.map((c) => {
          const [lat, lon] = coordsOf(c);
          return `${lon.toFixed(5)},${lat.toFixed(5)}`;
        });
        const res = await fetch(`${OSRM}${pts.join(';')}?annotations=distance,duration`, { signal: ctrl.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.code !== 'Ok' || !Array.isArray(data.distances) || !Array.isArray(data.durations)) return;
        const st = { ...storeRef.current };
        list.forEach((a, i) =>
          list.forEach((b, j) => {
            const m = data.distances[i]?.[j];
            const s = data.durations[i]?.[j];
            if (a !== b && typeof m === 'number' && typeof s === 'number' && m > 0) {
              st[`${a}|${b}`] = [Math.round(m / 100) / 10, Math.round((s / 60) * TRUCK_TIME_FACTOR)];
            }
          })
        );
        storeRef.current = st;
        try {
          localStorage.setItem(STORE_KEY, JSON.stringify(st));
        } catch {
          // storage full: keep the answers for this session only
        }
        setVersion((v) => v + 1);
      } catch {
        // no signal or router down: the estimate stays in use
      }
    }, 700);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, list, missing, coordsOf, retryTick]);

  return useMemo(() => {
    const st = storeRef.current;
    let have = 0;
    let need = 0;
    list.forEach((a) =>
      list.forEach((b) => {
        if (a === b) return;
        need++;
        if (st[`${a}|${b}`]) have++;
      })
    );
    const leg: LegFn = (a, b) => {
      const hit = a !== b ? st[`${a}|${b}`] : undefined;
      return hit ? { km: hit[0], min: hit[1] } : estimate(a, b);
    };
    const source: RoadSource = need > 0 && have === need ? 'road' : have > 0 ? 'partial' : 'estimate';
    return { leg, source };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, version, estimate]);
}
