// Route optimizer: the order of the day's stops that drives the fewest kilometres (diesel),
// while keeping the rules of the line:
//   1. a stop pinned first goes first, a stop pinned last goes last
//   2. the Jerusalem stops keep their fixed order (in from the east before Route 1 opens)
//   3. stops approved for early drop-off come before all other stops
// For up to eight movable stops, enumerate all permitted orders including waiting at the pinned last stop.
// For nine to twelve, use subset dynamic programming as an approximation.
// Bigger lists ("all branches of the day") use a fast heuristic with local improvements.
// A store that is not approved for early drop-off is unloaded only once it opens, so the truck
// waits there. The cost of an order is the kilometres plus the minutes the truck stands waiting
// (1 minute counts like 1 km). At the first stop only the waiting past the earliest opening of
// the day's stops counts: the driver can leave later to arrive at that opening, but a route that
// starts at a store opening an hour after the others still pays for that hour.

export type Leg = { km: number; min: number };
export type LegFn = (fromCity: string, toCity: string) => Leg;

export type OptStop = {
  id: string;
  city: string;
  place?: string; // neighbourhood inside the city, when known: used for distances instead of the city
  opening: string; // HH:MM
  arriveFrom?: string; // HH:MM, supplier receiving starts (replaces the store opening)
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
  waitMins: number; // minutes the truck stands waiting after the first stop
};

const EXACT_LIMIT = 12;
const ENUMERATION_LIMIT = 8;
const WAIT_KM_PER_MIN = 1; // a minute standing still costs like a kilometre driven

function toMins(hhmm: string | undefined, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

// t: when the truck leaves the stop; started: a stop was already served (waiting counts from then on)
// freeUntil: before the first stop, waiting up to this time costs nothing (leave later instead)
type Clock = { t: number; wait: number; started: boolean; freeUntil: number };

/**
 * When unloading can start at this stop. A saved supplier receiving time ("arrive from") is the
 * warehouse's own hour and wins over the store's opening, earlier or later. Without one: the opening,
 * or any time when early drop-off without a signature is approved.
 */
export function readyAt(s: OptStop): number {
  if (s.arriveFrom && /^\d{1,2}:\d{2}$/.test(s.arriveFrom)) return toMins(s.arriveFrom, 0);
  return s.earlyDropoff ? 0 : toMins(s.opening, 480);
}

function earliestReady(stops: OptStop[]): number {
  return stops.length ? Math.min(...stops.map(readyAt)) : 0;
}

function visit(c: Clock, s: OptStop, driveMin: number): Clock {
  let t = c.t + driveMin;
  let wait = c.wait;
  const ready = readyAt(s);
  if (ready > t) {
    wait += c.started ? ready - t : Math.max(0, ready - Math.max(t, c.freeUntil));
    t = ready;
  }
  return { t: t + (s.stopMinutes || 15), wait, started: true, freeUntil: c.freeUntil };
}

const cost = (km: number, wait: number) => km + wait * WAIT_KM_PER_MIN;

// lower is better: kilometres plus minutes standing, then the earlier finish
function better(aKm: number, aWait: number, aT: number, bKm: number, bWait: number, bT: number): boolean {
  const a = cost(aKm, aWait);
  const b = cost(bKm, bWait);
  if (a < b - 0.5) return true;
  if (a > b + 0.5) return false;
  return aT < bT;
}

/** Full evaluation of a finished order (kilometres including the drive home, and timing). */
export function evaluate<T extends OptStop>(order: T[], home: string, departMins: number, leg: LegFn) {
  let km = 0;
  let clock: Clock = { t: departMins, wait: 0, started: false, freeUntil: earliestReady(order) };
  let at = home;
  for (const s of order) {
    const l = leg(at, (s.place || s.city));
    km += l.km;
    clock = visit(clock, s, l.min);
    at = (s.place || s.city);
  }
  km += leg(at, home).km;
  return { km, waitMins: clock.wait };
}

export function optimizeRoute<T extends OptStop>(input: OptInput<T>): OptResult<T> {
  const { home, departMins, first, fixed, early, free, last, leg } = input;
  const head: T[] = [...(first ? [first] : []), ...fixed];

  // walk the fixed head to know where (and when) the free part starts
  let at = home;
  let clock0: Clock = {
    t: departMins,
    wait: 0,
    started: false,
    freeUntil: earliestReady([...head, ...early, ...free, ...(last ? [last] : [])]),
  };
  for (const s of head) {
    const l = leg(at, (s.place || s.city));
    clock0 = visit(clock0, s, l.min);
    at = (s.place || s.city);
  }
  const endCity = last ? (last.place || last.city) : home;
  const nodes: T[] = [...early, ...free];
  const n = nodes.length;

  let middle: T[];
  let exact = true;
  if (n === 0) middle = [];
  else if (n <= ENUMERATION_LIMIT) {
    // Exhaustive search preserves timing alternatives that subset DP would discard.
    let best: T[] = []; let bestCost = Infinity;
    const search = (path: T[], remaining: T[], city: string, clock: Clock, km: number) => {
      if (!remaining.length) {
        const l = leg(city, endCity);
        const finish = last ? visit(clock, last, l.min) : clock;
        const score = cost(km + l.km + (last ? leg(last.city, home).km : 0), finish.wait);
        if (score < bestCost) { bestCost = score; best = [...path]; }
        return;
      }
      const pool = remaining.some(x => early.includes(x)) ? remaining.filter(x => early.includes(x)) : remaining;
      for (const x of pool) { const l = leg(city,x.city); search([...path,x],remaining.filter(y=>y!==x),x.city,visit(clock,x,l.min),km+l.km); }
    };
    search([],nodes,at,clock0,0); middle = best;
  } else if (n <= EXACT_LIMIT) { exact = false; middle = solveExact(nodes, early.length, at, endCity, clock0, leg); }
  else {
    exact = false;
    middle = solveHeuristic(nodes, early.length, at, endCity, clock0, leg);
  }

  const ordered = [...head, ...middle, ...(last ? [last] : [])];
  const ev = evaluate(ordered, home, departMins, leg);
  return { ordered, km: ev.km, exact, waitMins: ev.waitMins };
}

// Held-Karp over subsets. Nodes [0, nEarly) are early stops and must all be visited before
// any of the others. State: (set visited, last node) -> shortest km, with timing as tie-break.
function solveExact<T extends OptStop>(nodes: T[], nEarly: number, start: string, endCity: string, clock0: Clock, leg: LegFn): T[] {
  const n = nodes.length;
  const full = (1 << n) - 1;
  const earlyMask = (1 << nEarly) - 1;
  const fromStart = nodes.map((s) => leg(start, (s.place || s.city)));
  const toEnd = nodes.map((s) => leg((s.place || s.city), endCity).km);
  const between: Leg[][] = nodes.map((a) => nodes.map((b) => leg((a.place || a.city), (b.place || b.city))));

  const size = (1 << n) * n;
  const km = new Float64Array(size).fill(Infinity);
  const t = new Float64Array(size);
  const wait = new Float64Array(size);
  const prev = new Int32Array(size).fill(-1);

  const allowed = (mask: number, j: number) => j < nEarly || (mask & earlyMask) === earlyMask;

  for (let j = 0; j < n; j++) {
    if (!allowed(0, j)) continue;
    const idx = (1 << j) * n + j;
    const c = visit(clock0, nodes[j], fromStart[j].min);
    km[idx] = fromStart[j].km;
    t[idx] = c.t;
    wait[idx] = c.wait;
  }

  for (let mask = 1; mask <= full; mask++) {
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const idx = mask * n + i;
      const base = km[idx];
      if (base === Infinity) continue;
      const clock: Clock = { t: t[idx], wait: wait[idx], started: true, freeUntil: clock0.freeUntil };
      for (let j = 0; j < n; j++) {
        if (mask & (1 << j) || !allowed(mask, j)) continue;
        const nm = mask | (1 << j);
        const nidx = nm * n + j;
        const l = between[i][j];
        const nkm = base + l.km;
        const c = visit(clock, nodes[j], l.min);
        if (km[nidx] === Infinity || better(nkm, c.wait, c.t, km[nidx], wait[nidx], t[nidx])) {
          km[nidx] = nkm;
          t[nidx] = c.t;
          wait[nidx] = c.wait;
          prev[nidx] = i;
        }
      }
    }
  }

  let bestI = -1;
  let bestKm = Infinity;
  let bestWait = Infinity;
  let bestT = Infinity;
  for (let i = 0; i < n; i++) {
    const idx = full * n + i;
    if (km[idx] === Infinity) continue;
    const total = km[idx] + toEnd[i];
    if (bestI < 0 || better(total, wait[idx], t[idx], bestKm, bestWait, bestT)) {
      bestI = i;
      bestKm = total;
      bestWait = wait[idx];
      bestT = t[idx];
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
function solveHeuristic<T extends OptStop>(nodes: T[], nEarly: number, start: string, endCity: string, clock0: Clock, leg: LegFn): T[] {
  const earlyIds = new Set(nodes.slice(0, nEarly).map((s) => s.id));
  const isEarly = (s: T) => earlyIds.has(s.id);
  const pathKm = (arr: T[]) => {
    let k = 0;
    let at = start;
    let c = clock0;
    for (const s of arr) {
      const l = leg(at, (s.place || s.city));
      k += l.km;
      c = visit(c, s, l.min);
      at = (s.place || s.city);
    }
    return cost(k + leg(at, endCity).km, c.wait);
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
    for (const s of pool) if (leg(at, (s.place || s.city)).km < leg(at, (best.place || best.city)).km) best = s;
    order.push(best);
    left.splice(left.indexOf(best), 1);
    at = (best.place || best.city);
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
