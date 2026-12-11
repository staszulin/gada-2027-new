// Route optimizer: the order of the day's stops that drives the fewest kilometres (diesel),
// while keeping the rules of the line:
//   1. a stop pinned first goes first, a stop pinned last goes last
//   2. the Jerusalem stops keep their fixed order (in from the east before Route 1 opens)
//   3. stops approved for early drop-off come before all other stops
// For a normal day (up to 12 free stops) the answer is exact: every possible order is
// considered (dynamic programming over subsets, the Held-Karp method), not a rule of thumb.
// Bigger lists ("all branches of the day") use a fast heuristic with local improvements.
// When two orders are equally short (for example the same loop driven the other way round),
// the one with less waiting and fewer arrivals before a store opens wins.

export type Leg = { km: number; min: number };
export type LegFn = (fromCity: string, toCity: string) => Leg;

export type OptStop = {
  id: string;
  city: string;
  opening: string; // HH:MM
  arriveFrom?: string; // HH:MM, do not arrive before
  earlyDropoff: boolean; // may unload before opening, without a signature
  stopMinutes?: number;
};

export type OptInput<T extends OptStop> = {
  home: string;
  departMins: number;
  first?: T; // pinned first stop
  fixed: T[]; // fixed-order block right after the first stop (Jerusalem run)
  early: T[]; // order is optimized, but they all come before `free`
  free: T[]; // order is optimized
  last?: T; // pinned last stop before driving home
  leg: LegFn;
};

export type OptResult<T> = {
  ordered: T[];
  km: number;
  exact: boolean;
  beforeOpenMins: number; // minutes arriving before opening at stops that need a signature
  waitMins: number; // minutes waiting for a stop's "arrive from" time
};

const EXACT_LIMIT = 12;
const KM_TIE = 0.5; // routes within half a kilometre count as equally short

function toMins(hhmm: string | undefined, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

type Clock = { t: number; before: number; wait: number };

function visit(c: Clock, s: OptStop, driveMin: number): Clock {
  let t = c.t + driveMin;
  let wait = c.wait;
  let before = c.before;
  const from = s.arriveFrom ? toMins(s.arriveFrom, 0) : 0;
  if (from > t) {
    wait += from - t;
    t = from;
  }
  if (!s.earlyDropoff) before += Math.max(0, toMins(s.opening, 480) - t);
  return { t: t + (s.stopMinutes || 15), before, wait };
}

// lower is better: kilometres first, then time lost at stores
function better(aKm: number, aPen: number, bKm: number, bPen: number): boolean {
  if (aKm < bKm - KM_TIE) return true;
  if (aKm > bKm + KM_TIE) return false;
  return aPen < bPen;
}

/** Full evaluation of a finished order (kilometres including the drive home, and timing). */
export function evaluate<T extends OptStop>(order: T[], home: string, departMins: number, leg: LegFn) {
  let km = 0;
  let clock: Clock = { t: departMins, before: 0, wait: 0 };
  let at = home;
  for (const s of order) {
    const l = leg(at, s.city);
    km += l.km;
    clock = visit(clock, s, l.min);
    at = s.city;
  }
  km += leg(at, home).km;
  return { km, beforeOpenMins: clock.before, waitMins: clock.wait };
}

export function optimizeRoute<T extends OptStop>(input: OptInput<T>): OptResult<T> {
  const { home, departMins, first, fixed, early, free, last, leg } = input;
  const head: T[] = [...(first ? [first] : []), ...fixed];

  // walk the fixed head to know where (and when) the free part starts
  let at = home;
  let clock0: Clock = { t: departMins, before: 0, wait: 0 };
  for (const s of head) {
    const l = leg(at, s.city);
    clock0 = visit(clock0, s, l.min);
    at = s.city;
  }
  const endCity = last ? last.city : home;
  const nodes: T[] = [...early, ...free];
  const n = nodes.length;

  let middle: T[];
  let exact = true;
  if (n === 0) middle = [];
  else if (n <= EXACT_LIMIT) middle = solveExact(nodes, early.length, at, endCity, clock0, leg);
  else {
    exact = false;
    middle = solveHeuristic(nodes, early.length, at, endCity, leg);
  }

  const ordered = [...head, ...middle, ...(last ? [last] : [])];
  const ev = evaluate(ordered, home, departMins, leg);
  return { ordered, km: ev.km, exact, beforeOpenMins: ev.beforeOpenMins, waitMins: ev.waitMins };
}

// Held-Karp over subsets. Nodes [0, nEarly) are early stops and must all be visited before
// any of the others. State: (set visited, last node) -> shortest km, with timing as tie-break.
function solveExact<T extends OptStop>(nodes: T[], nEarly: number, start: string, endCity: string, clock0: Clock, leg: LegFn): T[] {
  const n = nodes.length;
  const full = (1 << n) - 1;
  const earlyMask = (1 << nEarly) - 1;
  const fromStart = nodes.map((s) => leg(start, s.city));
  const toEnd = nodes.map((s) => leg(s.city, endCity).km);
  const between: Leg[][] = nodes.map((a) => nodes.map((b) => leg(a.city, b.city)));

  const size = (1 << n) * n;
  const km = new Float64Array(size).fill(Infinity);
  const t = new Float64Array(size);
  const before = new Float64Array(size);
  const wait = new Float64Array(size);
  const prev = new Int32Array(size).fill(-1);

  const allowed = (mask: number, j: number) => j < nEarly || (mask & earlyMask) === earlyMask;

  for (let j = 0; j < n; j++) {
    if (!allowed(0, j)) continue;
    const idx = (1 << j) * n + j;
    const c = visit(clock0, nodes[j], fromStart[j].min);
    km[idx] = fromStart[j].km;
    t[idx] = c.t;
    before[idx] = c.before;
    wait[idx] = c.wait;
  }

  for (let mask = 1; mask <= full; mask++) {
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const idx = mask * n + i;
      const base = km[idx];
      if (base === Infinity) continue;
      const clock: Clock = { t: t[idx], before: before[idx], wait: wait[idx] };
      for (let j = 0; j < n; j++) {
        if (mask & (1 << j) || !allowed(mask, j)) continue;
        const nm = mask | (1 << j);
        const nidx = nm * n + j;
        const l = between[i][j];
        const nkm = base + l.km;
        const c = visit(clock, nodes[j], l.min);
        if (km[nidx] === Infinity || better(nkm, c.before + c.wait, km[nidx], before[nidx] + wait[nidx])) {
          km[nidx] = nkm;
          t[nidx] = c.t;
          before[nidx] = c.before;
          wait[nidx] = c.wait;
          prev[nidx] = i;
        }
      }
    }
  }

  let bestI = -1;
  let bestKm = Infinity;
  let bestPen = Infinity;
  for (let i = 0; i < n; i++) {
    const idx = full * n + i;
    if (km[idx] === Infinity) continue;
    const total = km[idx] + toEnd[i];
    const pen = before[idx] + wait[idx];
    if (bestI < 0 || better(total, pen, bestKm, bestPen)) {
      bestI = i;
      bestKm = total;
      bestPen = pen;
    }
  }
  const order: T[] = [];
  let mask = full;
  let i = bestI;
  while (i >= 0) {
    order.push(nodes[i]);
    const p = prev[mask * n + i];
    mask &= ~(1 << i);
    i = p;
  }
  return order.reverse();
}

// For long lists: nearest neighbour, then 2-opt and "move one stop" improvements,
// keeping early stops ahead of the rest.
function solveHeuristic<T extends OptStop>(nodes: T[], nEarly: number, start: string, endCity: string, leg: LegFn): T[] {
  const earlyIds = new Set(nodes.slice(0, nEarly).map((s) => s.id));
  const isEarly = (s: T) => earlyIds.has(s.id);
  const pathKm = (arr: T[]) => {
    let k = 0;
    let at = start;
    for (const s of arr) {
      k += leg(at, s.city).km;
      at = s.city;
    }
    return k + leg(at, endCity).km;
  };
  const valid = (arr: T[]) => {
    let seenFree = false;
    for (const s of arr) {
      if (!isEarly(s)) seenFree = true;
      else if (seenFree) return false;
    }
    return true;
  };

  const order: T[] = [];
  const left = [...nodes];
  let at = start;
  while (left.length) {
    const pool = left.some(isEarly) ? left.filter(isEarly) : left;
    let best = pool[0];
    for (const s of pool) if (leg(at, s.city).km < leg(at, best.city).km) best = s;
    order.push(best);
    left.splice(left.indexOf(best), 1);
    at = best.city;
  }

  let cur = pathKm(order);
  for (let round = 0; round < 50; round++) {
    let improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (!valid(cand)) continue;
        const k = pathKm(cand);
        if (k < cur - 0.01) {
          order.splice(0, order.length, ...cand);
          cur = k;
          improved = true;
        }
      }
    }
    for (let i = 0; i < order.length; i++) {
      for (let j = 0; j < order.length; j++) {
        if (i === j) continue;
        const cand = [...order];
        const [s] = cand.splice(i, 1);
        cand.splice(j, 0, s);
        if (!valid(cand)) continue;
        const k = pathKm(cand);
        if (k < cur - 0.01) {
          order.splice(0, order.length, ...cand);
          cur = k;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return order;
}
