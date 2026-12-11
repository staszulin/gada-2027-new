import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import branchesData from './branches.json';
import './index.css';

export type DayCode = 'א' | 'ב' | 'ג' | 'ד' | 'ה';

export type Branch = {
  id: string;
  chain: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  region: string;
  day: DayCode;
  dayLabel: string;
  priority: number;
  opening: string;
  pallets: number;
  verified: boolean;
  note: string;
  earlyDropoff: boolean;
  requiresEuroPallet: boolean;
  needsMerchandiser: boolean;
  hasReturns: boolean;
  returnsNote: string;
  activeToday: boolean;
  delivered: boolean;
  addressSource?: string;
  zone?: ZoneId;
  stopType?: 'delivery' | 'pickup';
  stopPosition?: 'first' | 'auto' | 'last';
  stopMinutes?: number;
  arriveFrom?: string;
};

export type ZoneId = 'north' | 'sharon' | 'center' | 'jer' | 'south' | 'far';

export type WeeklyOrder = {
  id: string;
  branchId: string;
  branchName: string;
  city: string;
  day: DayCode;
  pallets: number;
  hasReturns: boolean;
  returnsNote: string;
  orderNote: string;
  delivered: boolean;
  dueDate?: string;
};

type ParsedWaLine = {
  rawLine: string;
  matchedBranch: Branch | null;
  branchName: string;
  city: string;
  day: DayCode;
  pallets: number;
  hasReturns: boolean;
  returnsNote: string;
  isNewBranch: boolean;
};

const BRANCHES_STORAGE_KEY = 'gada_branches_live_v5';
const ORDERS_STORAGE_KEY = 'gada_weekly_orders_v5';

const DAYS_LIST: DayCode[] = ['א', 'ב', 'ג', 'ד', 'ה'];
const DAY_ORDER: Record<DayCode, number> = { 'א': 0, 'ב': 1, 'ג': 2, 'ד': 3, 'ה': 4 };
const DAY_SHORT_LABELS: Record<DayCode, string> = {
  'א': 'ראשון',
  'ב': 'שני',
  'ג': 'שלישי',
  'ד': 'רביעי',
  'ה': 'חמישי',
};
const DAY_NAMES: Record<DayCode, string> = {
  'א': 'ראשון - צפון (חיפה, קריות, עכו, נהריה, כרמיאל)',
  'ב': 'שני - גוש דן + שרון',
  'ג': 'שלישי - דרום רחוק (באר שבע עד ערד)',
  'ד': 'רביעי - דרום קרוב + ירושלים (אשדוד, אשקלון, קרית גת, שדרות)',
  'ה': 'חמישי - שפלה (בלי דרום וירושלים)',
};

const CITY_COORDS: Record<string, [number, number]> = {
  'קצרין': [32.992, 35.691],
  'בית שאן': [32.497, 35.497],
  'דלתון': [33.018, 35.487],
  'חורפיש': [33.016, 35.349],
  'חיפה': [32.794, 34.989],
  'חצור הגלילית': [32.981, 35.542],
  'טבריה': [32.792, 35.531],
  'טירת כרמל': [32.761, 34.972],
  'טמרה': [32.853, 35.198],
  'יקנעם': [32.659, 35.110],
  'כרמיאל': [32.919, 35.305],
  'מגדל העמק': [32.671, 35.241],
  'מירון': [32.982, 35.443],
  'נהריה': [33.008, 35.098],
  'נוף הגליל': [32.708, 35.324],
  'נצרת': [32.702, 35.298],
  'נשר': [32.771, 35.039],
  'סכנין': [32.861, 35.297],
  'עכו': [32.927, 35.082],
  'עפולה': [32.607, 35.289],
  'פקיעין': [32.977, 35.334],
  'קרית אתא': [32.806, 35.106],
  'קרית ביאליק': [32.833, 35.086],
  'קרית ים': [32.849, 35.069],
  'קרית מוצקין': [32.838, 35.077],
  'קרית שמונה': [33.207, 35.570],
  'שלומי': [33.073, 35.144],
  'אור יהודה': [32.029, 34.857],
  'בני ברק': [32.084, 34.835],
  'בת ים': [32.017, 34.750],
  'גבעתיים': [32.072, 34.812],
  'הוד השרון': [32.150, 34.893],
  'הרצליה': [32.166, 34.843],
  'חולון': [32.011, 34.779],
  'יבנה': [31.878, 34.739],
  'כפר סבא': [32.175, 34.907],
  'לוד': [31.951, 34.895],
  'נס ציונה': [31.929, 34.799],
  'פתח תקווה': [32.084, 34.888],
  'ראש העין': [32.095, 34.956],
  'ראשון לציון': [31.973, 34.792],
  'רחובות': [31.892, 34.811],
  'רמלה': [31.929, 34.865],
  'רמת גן': [32.068, 34.824],
  'רמת השרון': [32.146, 34.839],
  'רעננה': [32.184, 34.871],
  'תל אביב': [32.085, 34.782],
  'אופקים': [31.314, 34.620],
  'אשדוד': [31.804, 34.655],
  'אשקלון': [31.669, 34.574],
  'באר שבע': [31.253, 34.791],
  'דימונה': [31.069, 35.033],
  'חורה': [31.298, 34.936],
  'ירוחם': [30.988, 34.931],
  'להבים': [31.372, 34.816],
  'לקיה': [31.325, 34.861],
  'מיתר': [31.326, 34.939],
  'מצפה רמון': [30.610, 34.801],
  'נתיבות': [31.423, 34.589],
  'עומר': [31.267, 34.849],
  'ערד': [31.261, 35.215],
  'ערערה': [31.161, 35.023],
  'קרית גת': [31.610, 34.764],
  'קרית מלאכי': [31.730, 34.746],
  'רהט': [31.392, 34.754],
  'שגב שלום': [31.200, 34.836],
  'שדרות': [31.525, 34.596],
  'אבו גוש': [31.806, 35.109],
  'בית שמש': [31.747, 34.988],
  'גבעון החדשה': [31.849, 35.164],
  'גבעת זאב': [31.861, 35.170],
  'הר אדר': [31.827, 35.131],
  'ירושלים': [31.768, 35.214],
  'מבשרת ציון': [31.802, 35.151],
  'מודיעין': [31.898, 35.010],
  'מעלה אדומים': [31.777, 35.298],
  'קריית יערים': [31.802, 35.098],
  'צפת': [32.965, 35.496],
  'מעלות': [33.016, 35.271],
  'בנימינה': [32.521, 34.946],
  'זכרון יעקב': [32.571, 34.952],
  'חדרה': [32.434, 34.919],
  'נתניה': [32.321, 34.853],
  'פרדס חנה': [32.471, 34.968],
  'קיסריה': [32.519, 34.904],
  'ראש פינה': [32.969, 35.542],
};

function toValidDay(val: unknown): DayCode {
  const s = String(val || '').trim();
  if (s === 'א' || s === 'ב' || s === 'ג' || s === 'ד' || s === 'ה') return s;
  return 'א';
}

function normalizeBranch(raw: Record<string, unknown>, idx: number): Branch {
  const day = toValidDay(raw.day);
  return {
    id: String(raw.id || `b-init-${idx}`),
    chain: String(raw.chain || 'כללי'),
    name: String(raw.name || `סניף ${idx + 1}`),
    city: String(raw.city || ''),
    address: String(raw.address || ''),
    phone: String(raw.phone || ''),
    region: String(raw.region || ''),
    day,
    dayLabel: String(raw.dayLabel || DAY_SHORT_LABELS[day]),
    priority: Number(raw.priority) || 0,
    opening: String(raw.opening || '08:00'),
    pallets: Number(raw.pallets) || 0,
    verified: Boolean(raw.verified),
    note: String(raw.note || ''),
    earlyDropoff: Boolean(raw.earlyDropoff),
    requiresEuroPallet: Boolean(raw.requiresEuroPallet),
    needsMerchandiser: Boolean(raw.needsMerchandiser),
    hasReturns: Boolean(raw.hasReturns),
    returnsNote: String(raw.returnsNote || ''),
    activeToday: Boolean(raw.activeToday),
    delivered: Boolean(raw.delivered),
    addressSource: String(raw.addressSource || ''),
    zone: ['north', 'sharon', 'center', 'jer', 'south', 'far'].includes(String(raw.zone)) ? (raw.zone as ZoneId) : undefined,
    stopType: raw.stopType === 'pickup' ? 'pickup' : 'delivery',
    stopPosition: raw.stopPosition === 'first' || raw.stopPosition === 'last' ? raw.stopPosition : 'auto',
    stopMinutes: Number(raw.stopMinutes) > 0 ? Number(raw.stopMinutes) : 15,
    arriveFrom: /^\d{1,2}:\d{2}$/.test(String(raw.arriveFrom || '')) ? String(raw.arriveFrom) : '',
  };
}

function loadInitialBranches(): Branch[] {
  try {
    const saved = localStorage.getItem(BRANCHES_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item, i) => normalizeBranch(item as Record<string, unknown>, i));
      }
    }
  } catch {
    // ignore storage errors
  }
  const rawSource = Array.isArray(branchesData) ? branchesData : [];
  return rawSource.map((item, i) => normalizeBranch(item as Record<string, unknown>, i));
}

const EXTRA_CITY_COORDS: Record<string, [number, number]> = {
  'אום אל פחם': [32.517, 35.153], 'אור עקיבא': [32.507, 34.92], 'אורנית': [32.125, 34.994],
  'אילת': [29.557, 34.952], 'אלבטוף': [32.86, 35.31], 'אלעד': [32.052, 34.951],
  'אלקנה': [32.111, 35.034], 'אריאל': [32.106, 35.17], 'באקה אל גרביה': [32.417, 35.04],
  'באר טוביה': [31.73, 34.72], 'באר יעקב': [31.943, 34.836], 'בארות יצחק': [32.0, 34.89],
  'בוקעתא': [33.2, 35.77], 'בית אל': [31.94, 35.22], 'בסמת טבעון': [32.74, 35.17],
  'גדרה': [31.81, 34.78], 'גני תקווה': [32.06, 34.87], 'דאלית אל כרמל': [32.69, 35.05],
  'דבוריה': [32.69, 35.37], 'דייר חנא': [32.86, 35.37], 'זרזיר': [32.704, 35.205],
  'חריש': [32.46, 35.04], 'טייבה': [32.267, 34.997], 'טירה': [32.234, 34.95],
  'יהוד': [32.03, 34.89], 'יפיע': [32.69, 35.28], 'ירכא': [32.96, 35.21],
  'כיסרא סמיע': [32.99, 35.4], 'כפר ברא': [32.19, 34.98], 'כפר יונה': [32.316, 34.934],
  'כפר כנא': [32.746, 35.34], 'כפר קאסם': [32.114, 34.976], 'כפר קרע': [32.5, 35.06],
  'כפר תבור': [32.69, 35.42], 'מבקיעים': [31.82, 34.67], "מג'דל שמס": [33.27, 35.77],
  'מגאר': [32.89, 35.4], 'נחלת יצחק': [32.07, 34.8], 'מישור אדומים': [31.79, 35.33],
  'מעיליא': [33.02, 35.26], "סח'נין": [32.865, 35.3], 'עד הלום': [31.77, 34.66],
  'עמק הירדן': [32.7, 35.57], 'עמק חפר': [32.35, 34.95], 'פוריידיס': [32.6, 34.93],
  'צור יצחק': [32.22, 34.99], 'קלנסווה': [32.285, 34.985], 'קרית אונו': [32.06, 34.86],
  'קרית אתא': [32.81, 35.11], 'קרית ביאליק': [32.84, 35.09], 'קרית גת': [31.61, 34.76],
  'קרית טבעון': [32.72, 35.13], 'קרית ים': [32.85, 35.07], 'קרית מוצקין': [32.84, 35.08],
  'קרית מלאכי': [31.73, 34.74], 'קרית שמונה': [33.21, 35.57], 'קרית חיים': [32.83, 35.07],
  'קרני שומרון': [32.17, 35.1], 'רומת אל הייב': [32.86, 35.31], 'רמת ישי': [32.7, 35.17],
  'שוהם': [31.998, 34.95], 'שער בנימין': [31.88, 35.25], 'שפיים': [32.22, 34.84],
  'שפרעם': [32.806, 35.17], 'תל מונד': [32.255, 34.92],
};

function normCity(c: string): string {
  return (c || '')
    .replace(/קריית/g, 'קרית')
    .replace(/[-־'"׳״`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let NORM_COORDS: Record<string, [number, number]> | null = null;
const COORDS_CACHE: Record<string, [number, number]> = {};

function getCoords(city: string): [number, number] {
  const hit = COORDS_CACHE[city];
  if (hit) return hit;
  if (!NORM_COORDS) {
    NORM_COORDS = {};
    Object.entries({ ...CITY_COORDS, ...EXTRA_CITY_COORDS }).forEach(([k, v]) => {
      NORM_COORDS![normCity(k)] = v;
    });
  }
  const n = normCity(city);
  let found: [number, number] | undefined = NORM_COORDS[n];
  if (!found) {
    const keys = Object.keys(NORM_COORDS).sort((a, b) => b.length - a.length);
    const k = keys.find((key) => key.length >= 3 && n.includes(key));
    if (k) found = NORM_COORDS[k];
  }
  const res = found || [32.085, 34.782];
  COORDS_CACHE[city] = res;
  return res;
}

const ZONES: { id: ZoneId; label: string }[] = [
  { id: 'north', label: 'צפון' },
  { id: 'sharon', label: 'שרון' },
  { id: 'center', label: 'מרכז' },
  { id: 'jer', label: 'ירושלים והסביבה' },
  { id: 'south', label: 'דרום' },
  { id: 'far', label: 'דרום רחוק (עד ערד)' },
];

const JER_WORDS = ['ירושלים', 'מעלה אדומים', 'מישור אדומים', 'מבשרת', 'גבעת זאב', 'אבו גוש', 'הר אדר', 'בית שמש', 'קריית יערים', 'קרית יערים', 'גבעון', 'שער בנימין', 'בית אל'];
const SHARON_WORDS = ['אריאל', 'אלקנה', 'קרני שומרון', 'אורנית'];
const SOUTH_WORDS = ['רחובות', 'יבנה', 'גן יבנה'];
const FAR_WORDS = ['באר שבע', 'דימונה', 'ערד', 'ירוחם', 'להבים', 'מיתר', 'עומר', 'רהט', 'לקיה', 'חורה', 'שגב שלום', 'ערערה', 'מצפה רמון', 'אילת'];

function zoneOfCity(city: string): ZoneId {
  const c = (city || '').trim();
  if (JER_WORDS.some((w) => c.includes(w))) return 'jer';
  if (SHARON_WORDS.some((w) => c.includes(w))) return 'sharon';
  if (FAR_WORDS.some((w) => c.includes(w))) return 'far';
  if (SOUTH_WORDS.some((w) => c.includes(w))) return 'south';
  const [lat, lon] = getCoords(c);
  if (lat >= 32.62) return 'north';
  if (lat >= 32.45 && lon >= 35.12) return 'north';
  if (lat >= 32.12 && lat < 32.62 && lon < 35.2) return 'sharon';
  if (lat >= 31.86) return 'center';
  if (lat < 31.4) return 'far';
  return 'south';
}

function zoneOfBranch(b: Pick<Branch, 'city' | 'zone'> | undefined | null): ZoneId {
  if (!b) return 'center';
  return b.zone || zoneOfCity(b.city);
}

function planDayOfCity(city: string, zone?: ZoneId): DayCode {
  const z = zone || zoneOfCity(city);
  if (z === 'north') return 'א';
  if (z === 'sharon') return 'ב';
  if (z === 'far') return 'ג';
  if (z === 'south') return 'ד';
  if (z === 'jer') return 'ד'; // Jerusalem is never sent on Thursday
  // center: Gush Dan on Monday, Shfela (Rishon, Ramla, Lod, Modiin) on Thursday - Rehovot/Yavne count as south
  return getCoords(city)[0] >= 32.0 ? 'ב' : 'ה';
}

const stopsText = (n: number) => (n === 1 ? 'עצירה אחת' : `${n} עצירות`);
const palletsText = (n: number) => (n === 1 ? 'משטח אחד' : `${n} משטחים`);

const PLAN_FLAG_KEY = 'gada_data_v3_applied';
const REMOVED_DUP_IDS = new Set(['b-568', 'b-353', 'b-355', 'b-356', 'b-357', 'b-358']);

function isWeakAddress(a: string) {
  const t = (a || '').trim();
  return !t || !/\d/.test(t) || t.includes('מוקד');
}

// brings saved/cloud data up to date with the shipped branch list and the current weekly plan
function upgradeData(bs: Branch[], os: WeeklyOrder[]): { branches: Branch[]; orders: WeeklyOrder[] } {
  const seed = (Array.isArray(branchesData) ? branchesData : []).map((x, i) =>
    normalizeBranch(x as Record<string, unknown>, i)
  );
  const seedById = new Map(seed.map((x) => [x.id, x]));
  const usedIds = new Set(os.map((o) => o.branchId));
  let out = bs.filter((b) => !(REMOVED_DUP_IDS.has(b.id) && !usedIds.has(b.id)));
  out = out.map((b) => {
    const sd = seedById.get(b.id);
    if (!sd) return b;
    const next = { ...b };
    if (isWeakAddress(b.address) && !isWeakAddress(sd.address)) {
      next.address = sd.address;
      next.addressSource = sd.addressSource;
    }
    if (sd.earlyDropoff && !b.earlyDropoff) next.earlyDropoff = true;
    if (b.name === 'בום רמלה' && sd.name !== b.name) next.name = sd.name;
    return next;
  });
  const haveIds = new Set(out.map((b) => b.id));
  const haveNames = new Set(out.map((b) => `${b.name}|${b.city}`));
  seed.forEach((sd) => {
    if (!haveIds.has(sd.id) && !haveNames.has(`${sd.name}|${sd.city}`)) out.push(sd);
  });
  const dayById: Record<string, DayCode> = {};
  out = out.map((b) => {
    const d = planDayOfCity(b.city, b.zone);
    dayById[b.id] = d;
    return { ...b, day: d, dayLabel: DAY_SHORT_LABELS[d] };
  });
  const orders = os.map((o) => (!o.dueDate && dayById[o.branchId] ? { ...o, day: dayById[o.branchId] } : o));
  return { branches: out, orders };
}

function needsUpgrade() {
  try {
    return !localStorage.getItem(PLAN_FLAG_KEY);
  } catch {
    return false;
  }
}
function markUpgraded() {
  try {
    localStorage.setItem(PLAN_FLAG_KEY, '1');
  } catch {
    // ignore
  }
}

function airKm(cityA: string, cityB: string): number {
  const [lat1, lon1] = getCoords(cityA);
  const [lat2, lon2] = getCoords(cityB);
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// real road distances/times (OSRM), cached per city pair; falls back to an estimate
const ROAD_CACHE_KEY = 'gada_road_cache_v1';
const TRUCK_FACTOR = 1.18; // a loaded truck is slower than the car times OSRM returns
const ROAD: Record<string, { km: number; min: number }> = (() => {
  try {
    return JSON.parse(localStorage.getItem(ROAD_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
})();
const roadKey = (a: string, b: string) => `${normCity(a)}|${normCity(b)}`;

function hasRoad(a: string, b: string) {
  return a === b || Boolean(ROAD[roadKey(a, b)]);
}

async function fetchRoadMatrix(cities: string[]): Promise<boolean> {
  const uniq = Array.from(new Set(cities.filter(Boolean)));
  const missing = uniq.some((x) => uniq.some((y) => x !== y && !hasRoad(x, y)));
  if (!missing || uniq.length < 2 || uniq.length > 60) return false;
  const coords = uniq.map((c) => {
    const [lat, lon] = getCoords(c);
    return `${lon},${lat}`;
  });
  const res = await fetch(
    `https://router.project-osrm.org/table/v1/driving/${coords.join(';')}?annotations=duration,distance`
  );
  if (!res.ok) throw new Error('osrm ' + res.status);
  const data = await res.json();
  if (data.code !== 'Ok') throw new Error('osrm ' + data.code);
  uniq.forEach((x, i) =>
    uniq.forEach((y, j) => {
      if (i === j) return;
      const d = data.distances?.[i]?.[j];
      const t = data.durations?.[i]?.[j];
      if (typeof d === 'number' && typeof t === 'number' && d > 0) {
        ROAD[roadKey(x, y)] = { km: Math.round(d / 100) / 10, min: Math.round((t / 60) * TRUCK_FACTOR) };
      }
    })
  );
  try {
    localStorage.setItem(ROAD_CACHE_KEY, JSON.stringify(ROAD));
  } catch {
    // ignore
  }
  return true;
}

function calcRoadKm(cityA: string, cityB: string): number {
  if (cityA === cityB) return 3;
  const r = ROAD[roadKey(cityA, cityB)];
  if (r) return Math.max(1, Math.round(r.km));
  return Math.round(airKm(cityA, cityB) * 1.25);
}

function calcDriveMins(cityA: string, cityB: string): number {
  if (cityA === cityB) return 8;
  const r = ROAD[roadKey(cityA, cityB)];
  if (r) return Math.max(5, r.min);
  // estimate: mountain/rural roads near the Golan are slower than the coastal highways
  const km = airKm(cityA, cityB) * 1.25;
  const speed = km < 25 ? 45 : km < 80 ? 60 : 70;
  return Math.max(8, Math.round((km / speed) * 60) + 5);
}

function inferFixedDayByCity(city: string, allBranches: Branch[]): DayCode {
  const clean = (city || '').trim();
  const existingInCity = allBranches.find((b) => (b.city || '').trim() === clean);
  if (existingInCity) return existingInCity.day;

  if (['צפת', 'מעלות', 'נתניה', 'חדרה', 'בנימינה', 'זכרון יעקב', 'פרדס חנה', 'קיסריה', 'ראש פינה', 'קצרין'].includes(clean)) {
    return 'ה';
  }
  if (['ירושלים', 'מעלה אדומים', 'בית שמש', 'מודיעין', 'מבשרת ציון', 'גבעת זאב', 'אבו גוש', 'הר אדר'].includes(clean)) {
    return 'ד';
  }
  if (['באר שבע', 'דימונה', 'ערד', 'אשדוד', 'אשקלון', 'נתיבות', 'אופקים', 'שדרות', 'קרית גת', 'קרית מלאכי', 'ירוחם', 'רהט', 'להבים', 'מיתר', 'עומר'].includes(clean)) {
    return 'ג';
  }
  if (['תל אביב', 'רמת גן', 'גבעתיים', 'בני ברק', 'חולון', 'בת ים', 'ראשון לציון', 'רחובות', 'נס ציונה', 'פתח תקווה', 'ראש העין', 'כפר סבא', 'רעננה', 'הוד השרון', 'הרצליה', 'רמת השרון', 'לוד', 'רמלה', 'יבנה', 'אור יהודה'].includes(clean)) {
    return 'ב';
  }
  return 'א';
}

function parseWhatsAppText(rawText: string, allBranches: Branch[], fallbackDay: DayCode): ParsedWaLine[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const branchesByLength = [...allBranches].sort((a, b) => b.name.length - a.name.length);
  const knownCities = Object.keys(CITY_COORDS).sort((a, b) => b.length - a.length);

  const chainAliases: { keyword: string; chainMatch: string }[] = [
    { keyword: 'רמי לוי', chainMatch: 'רמי לוי' },
    { keyword: 'זול סטוק', chainMatch: 'זול סטוק' },
    { keyword: 'מקס סטוק', chainMatch: 'מקס סטוק' },
    { keyword: 'מקס', chainMatch: 'מקס סטוק' },
    { keyword: 'הסטוק', chainMatch: 'הסטוק' },
    { keyword: 'גוד פארם', chainMatch: 'גוד פארם' },
    { keyword: 'מיקס סטור', chainMatch: 'מיקס סטור' },
    { keyword: 'בום', chainMatch: 'בום' },
  ];

  const results: ParsedWaLine[] = [];

  for (const rawLine of lines) {
    let text = rawLine
      .replace(/^[\d]+[.)\-:]\s*/, '')
      .replace(/^[•\-*+✅📦🚛🔹🔸▪️▫️]+\s*/, '')
      .trim();

    if (text.length < 3) continue;
    if (/^(בוקר טוב|צהריים טובים|הזמנות|קו חלוקה|רשימה|תודה|להלן)/.test(text)) continue;

    let hasReturns = false;
    let returnsNote = '';
    const returnsRegex = /[(+\-\s]*(?:יש\s+)?(?:החזרות|החזרה|לאסוף)(?:[\s:-]*(.+?))?[)]*$/;
    const retMatch = text.match(returnsRegex);
    if (retMatch) {
      hasReturns = true;
      returnsNote = (retMatch[1] || '').replace(/[()]/g, '').trim();
      text = text.slice(0, retMatch.index).trim();
    } else if (/החזרות|החזרה/.test(text)) {
      hasReturns = true;
      text = text.replace(/החזרות|החזרה/g, '').trim();
    }

    let pallets = 1;
    const explicitPalletMatch = text.match(/(\d{1,2})\s*(?:משטחים|משטח|מש['״׳]?)(?=\s|$|\)|-|\+)/);
    if (explicitPalletMatch) {
      pallets = Math.max(1, Number(explicitPalletMatch[1]));
      text = text.replace(explicitPalletMatch[0], ' ').trim();
    } else {
      const trailingNumMatch = text.match(/(?:^|\s|-)(\d{1,2})$/);
      if (trailingNumMatch) {
        const num = Number(trailingNumMatch[1]);
        if (num >= 1 && num <= 20) {
          pallets = num;
          text = text.slice(0, trailingNumMatch.index).trim();
        }
      }
    }

    const cleanQuery = text
      .replace(/[-–—,:]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanQuery) continue;

    let matched: Branch | null =
      branchesByLength.find(
        (b) =>
          b.name === cleanQuery ||
          cleanQuery.includes(b.name) ||
          (cleanQuery.length >= 5 && b.name.includes(cleanQuery))
      ) || null;

    if (!matched) {
      const foundCity = knownCities.find((c) => cleanQuery.includes(c));
      const foundChain = chainAliases.find((al) => cleanQuery.includes(al.keyword));
      if (foundCity && foundChain) {
        matched =
          branchesByLength.find(
            (b) => b.city === foundCity && b.chain.includes(foundChain.chainMatch)
          ) || null;
      }
    }

    const detectedCity = matched?.city || knownCities.find((c) => cleanQuery.includes(c)) || '';

    if (!matched && detectedCity) {
      const cityBranches = branchesByLength.filter((b) => b.city === detectedCity);
      if (cityBranches.length === 1) {
        matched = cityBranches[0];
      }
    }

    if (matched) {
      results.push({
        rawLine,
        matchedBranch: matched,
        branchName: matched.name,
        city: matched.city,
        day: matched.day,
        pallets,
        hasReturns: hasReturns || matched.hasReturns,
        returnsNote: returnsNote || matched.returnsNote || '',
        isNewBranch: false,
      });
    } else {
      const finalCity = detectedCity || 'ללא עיר';
      const inferredDay = detectedCity ? inferFixedDayByCity(detectedCity, allBranches) : fallbackDay;
      results.push({
        rawLine,
        matchedBranch: null,
        branchName: cleanQuery,
        city: finalCity,
        day: inferredDay,
        pallets,
        hasReturns,
        returnsNote,
        isNewBranch: true,
      });
    }
  }

  return results;
}

function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '08:00').split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return 480;
  return h * 60 + m;
}

function formatMinutes(totalMins: number): string {
  const wrapped = ((totalMins % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getBranchQuery(b: Branch): string {
  return b.address && b.address.trim() ? `${b.address}, ${b.city}` : `${b.name} ${b.city}`;
}

function buildWazeLinkForBranch(b: Branch): string {
  return `https://waze.com/ul?q=${encodeURIComponent(getBranchQuery(b))}&navigate=yes`;
}

function buildGoogleMapsLinkForBranch(b: Branch): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(getBranchQuery(b))}&travelmode=driving`;
}

function buildFullGoogleMapsRoute(stops: Branch[]): string {
  if (stops.length === 0) return 'https://www.google.com/maps';
  const origin = encodeURIComponent('קצרין');
  const destination = encodeURIComponent('קצרין');
  const waypoints = stops
    .slice(0, 9)
    .map((b) => encodeURIComponent(getBranchQuery(b)))
    .join('%7C');
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&waypoints=${waypoints}&travelmode=driving`;
}

type SmartRouteResult = {
  ordered: Branch[];
  startReason: string;
  endReason: string;
  totalKm: number;
};

const HOME = 'קצרין';

// when service can start at a stop (non-early stops wait for opening / the requested hour)
function readyMins(b: Branch): number {
  let t = 0;
  if (!b.earlyDropoff) t = parseTimeToMinutes(b.opening || '08:00');
  if (b.arriveFrom) t = Math.max(t, parseTimeToMinutes(b.arriveFrom));
  return t;
}

function simulateRoute(seq: Branch[], depart: number) {
  let t = depart;
  let km = 0;
  let wait = 0;
  let prev = HOME;
  for (const b of seq) {
    t += calcDriveMins(prev, b.city);
    km += calcRoadKm(prev, b.city);
    const r = readyMins(b);
    if (r > t) {
      wait += r - t;
      t = r;
    }
    t += b.stopMinutes || 15;
    prev = b.city;
  }
  t += calcDriveMins(prev, HOME);
  km += calcRoadKm(prev, HOME);
  return { end: t, km, wait };
}

// cost = return time home, then km as a tie-breaker
const routeCost = (r: { end: number; km: number }) => r.end * 1000 + r.km;

function optimizeMiddle(head: Branch[], middle: Branch[], tail: Branch[], depart: number): { seq: Branch[]; checked: number } {
  if (middle.length <= 1) return { seq: [...head, ...middle, ...tail], checked: 1 };
  // state after the fixed head
  let t0 = depart;
  let prev0 = HOME;
  for (const b of head) {
    t0 += calcDriveMins(prev0, b.city);
    t0 = Math.max(t0, readyMins(b)) + (b.stopMinutes || 15);
    prev0 = b.city;
  }
  const n = middle.length;
  if (n <= 14) {
    // exact: Held-Karp dynamic programming over every possible order (times are FIFO, so this is optimal)
    const FULL = 1 << n;
    const T = new Float64Array(FULL * n).fill(Infinity);
    const K = new Float64Array(FULL * n).fill(Infinity);
    const P = new Int8Array(FULL * n).fill(-1);
    const RD = middle.map((b) => readyMins(b));
    const SV = middle.map((b) => b.stopMinutes || 15);
    const DM = middle.map((x) => middle.map((y) => calcDriveMins(x.city, y.city)));
    const KM = middle.map((x) => middle.map((y) => calcRoadKm(x.city, y.city)));
    const serve = (t: number, j: number) => Math.max(t, RD[j]) + SV[j];
    for (let j = 0; j < n; j++) {
      const idx = (1 << j) * n + j;
      T[idx] = serve(t0 + calcDriveMins(prev0, middle[j].city), j);
      K[idx] = calcRoadKm(prev0, middle[j].city);
    }
    for (let mask = 1; mask < FULL; mask++) {
      for (let j = 0; j < n; j++) {
        const cur = mask * n + j;
        if (!(mask & (1 << j)) || T[cur] === Infinity) continue;
        for (let k = 0; k < n; k++) {
          if (mask & (1 << k)) continue;
          const nm = mask | (1 << k);
          const nt = serve(T[cur] + DM[j][k], k);
          const nk = K[cur] + KM[j][k];
          const nx = nm * n + k;
          if (nt * 1000 + nk < T[nx] * 1000 + K[nx]) {
            T[nx] = nt;
            K[nx] = nk;
            P[nx] = j;
          }
        }
      }
    }
    let best = Infinity;
    let bestJ = 0;
    const last = FULL - 1;
    for (let j = 0; j < n; j++) {
      let t = T[last * n + j];
      let k = K[last * n + j];
      let p = middle[j].city;
      for (const b of tail) {
        t = Math.max(t + calcDriveMins(p, b.city), readyMins(b)) + (b.stopMinutes || 15);
        k += calcRoadKm(p, b.city);
        p = b.city;
      }
      t += calcDriveMins(p, HOME);
      k += calcRoadKm(p, HOME);
      if (t * 1000 + k < best) {
        best = t * 1000 + k;
        bestJ = j;
      }
    }
    const order: Branch[] = [];
    let mask = last;
    let j = bestJ;
    while (j >= 0) {
      order.unshift(middle[j]);
      const pj = P[mask * n + j];
      mask &= ~(1 << j);
      j = pj;
    }
    let checked = 1;
    for (let i = 2; i <= n; i++) checked *= i;
    return { seq: [...head, ...order, ...tail], checked };
  }
  // large days: nearest neighbour + 2-opt + or-opt on the real cost, several starts
  const evalSeq = (mid: Branch[]) => routeCost(simulateRoute([...head, ...mid, ...tail], depart));
  let bestMid: Branch[] = [];
  let bestCost = Infinity;
  for (let s = 0; s < n; s++) {
    const rest = middle.filter((_, i) => i !== s);
    const mid = [middle[s]];
    while (rest.length) {
      const c = mid[mid.length - 1].city;
      rest.sort((x, y) => calcDriveMins(c, x.city) - calcDriveMins(c, y.city));
      mid.push(rest.shift()!);
    }
    let cost = evalSeq(mid);
    let improved = true;
    let guard = 0;
    while (improved && guard++ < 40) {
      improved = false;
      for (let i = 0; i < n - 1; i++)
        for (let j = i + 1; j < n; j++) {
          const cand = [...mid.slice(0, i), ...mid.slice(i, j + 1).reverse(), ...mid.slice(j + 1)];
          const c = evalSeq(cand);
          if (c < cost) {
            mid.splice(0, n, ...cand);
            cost = c;
            improved = true;
          }
        }
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const cand = [...mid];
          const [x] = cand.splice(i, 1);
          cand.splice(j, 0, x);
          const c = evalSeq(cand);
          if (c < cost) {
            mid.splice(0, n, ...cand);
            cost = c;
            improved = true;
          }
        }
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestMid = [...mid];
    }
  }
  return { seq: [...head, ...bestMid, ...tail], checked: n * n * 40 };
}

function buildSmartRoute(
  dayBranches: Branch[],
  _day: DayCode,
  customStartId: string,
  customEndId: string,
  departure = '04:30'
): SmartRouteResult {
  const candidates = dayBranches;
  if (candidates.length === 0) {
    return { ordered: [], startReason: 'אין תחנות פעילות ליום זה', endReason: '', totalKm: 0 };
  }
  const depart = parseTimeToMinutes(departure);

  // fixed head: your manual first stop, then standing early-unload branches, nearest to Katzrin first
  const manualFirst = candidates.find((b) => b.id === customStartId) || candidates.find((b) => b.stopPosition === 'first');
  const tailStop =
    candidates.find((b) => b.id === customEndId && b.id !== manualFirst?.id) ||
    candidates.find((b) => b.stopPosition === 'last' && b.id !== manualFirst?.id);
  const early = candidates
    .filter((b) => b.earlyDropoff && b.id !== manualFirst?.id && b.id !== tailStop?.id)
    .sort((x, y) => calcDriveMins(HOME, x.city) - calcDriveMins(HOME, y.city));
  const otherFirsts = candidates.filter(
    (b) => b.stopPosition === 'first' && b.id !== manualFirst?.id && b.id !== tailStop?.id && !b.earlyDropoff
  );
  const head = [...(manualFirst ? [manualFirst] : []), ...early, ...otherFirsts];
  const tail = tailStop ? [tailStop] : [];
  const fixed = new Set([...head, ...tail].map((b) => b.id));
  const middle = candidates.filter((b) => !fixed.has(b.id));

  const { seq, checked } = optimizeMiddle(head, middle, tail, depart);

  // compare with the old simple rule (farthest first, then nearest neighbour) to show the gain
  const naive = (() => {
    const pool = [...middle].sort((a, b) => calcDriveMins(HOME, b.city) - calcDriveMins(HOME, a.city));
    const out: Branch[] = [];
    if (pool.length) out.push(pool.shift()!);
    while (pool.length) {
      const c = out[out.length - 1].city;
      pool.sort((x, y) => calcDriveMins(c, x.city) - calcDriveMins(c, y.city));
      out.push(pool.shift()!);
    }
    return simulateRoute([...head, ...out, ...tail], depart);
  })();
  const best = simulateRoute(seq, depart);
  const savedMin = Math.max(0, Math.round(naive.end - best.end));
  const savedKm = Math.max(0, Math.round(naive.km - best.km));

  const first = seq[0];
  const startReason = manualFirst
    ? `בחירה ידנית שלך: ${manualFirst.name}`
    : early.length
    ? `${early.map((b) => b.name).join(' ואז ')} — אישור פריקה מוקדמת, פותחים את הקו`
    : `${first.name} — נבחר כי זה הסדר שמחזיר אותך הכי מוקדם לקצרין`;
  const parts = [
    tailStop ? `תחנה אחרונה לבחירתך: ${tailStop.name}` : `${seq[seq.length - 1].name} — אחרונה לפני החזרה`,
    middle.length > 1
      ? middle.length <= 14
        ? `נבדקו כל ${checked.toLocaleString('he-IL')} הסדרים האפשריים ונבחר המהיר ביותר`
        : 'נבדקו אלפי סדרים ונבחר המהיר ביותר'
      : '',
    savedMin > 0 || savedKm > 0 ? `חוסך ~${savedMin} דק׳ ו־${savedKm} ק״מ לעומת סידור פשוט` : '',
  ].filter(Boolean);
  return { ordered: seq, startReason, endReason: parts.join(' • '), totalKm: Math.round(best.km) };
}


const ISRAEL_OUTLINE: [number, number][] = [
  [35.10, 33.09], [35.40, 33.08], [35.57, 33.27], [35.82, 33.28], [35.85, 32.99], [35.75, 32.75],
  [35.57, 32.70], [35.55, 32.40], [35.50, 31.80], [35.47, 31.50], [35.40, 31.00], [35.25, 30.30],
  [35.05, 29.80], [34.95, 29.55], [34.89, 29.49], [34.70, 30.00], [34.62, 30.40], [34.50, 30.95],
  [34.27, 31.22], [34.45, 31.45], [34.57, 31.60], [34.65, 31.80], [34.75, 32.05], [34.85, 32.45],
  [34.95, 32.82], [35.02, 32.85], [35.07, 32.95],
];

type MapPoint = { id: string; label: string; city: string; color: string; num?: number };

function SchematicMap({ points, showLine }: { points: MapPoint[]; showLine: boolean }) {
  const [active, setActive] = useState<string>('');
  const lat0 = 31.5;
  const k = 100;
  const proj = (lat: number, lon: number): [number, number] => [
    lon * Math.cos((lat0 * Math.PI) / 180) * k,
    -lat * k,
  ];

  const placed = points.map((pt, idx) => {
    const [lat, lon] = getCoords(pt.city);
    const dup = points.slice(0, idx).filter((o) => o.city === pt.city).length;
    const angle = dup * 2.4;
    const off = dup === 0 ? 0 : 0.012 + dup * 0.004;
    const [x, y] = proj(lat + Math.sin(angle) * off, lon + Math.cos(angle) * off);
    return { ...pt, x, y };
  });
  const home = proj(32.992, 35.691);
  const all = [...placed.map((p) => [p.x, p.y]), home];
  const xs = all.map((a) => a[0]);
  const ys = all.map((a) => a[1]);
  const pad = 25;
  let minX = Math.min(...xs) - pad;
  let maxX = Math.max(...xs) + pad;
  let minY = Math.min(...ys) - pad;
  let maxY = Math.max(...ys) + pad;
  const minSpan = 120;
  if (maxX - minX < minSpan) {
    const c = (maxX + minX) / 2;
    minX = c - minSpan / 2;
    maxX = c + minSpan / 2;
  }
  if (maxY - minY < minSpan) {
    const c = (maxY + minY) / 2;
    minY = c - minSpan / 2;
    maxY = c + minSpan / 2;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const r = Math.max(w, h) / 70;
  const outline = ISRAEL_OUTLINE.map(([lon, lat]) => proj(lat, lon).join(',')).join(' ');
  const linePts = showLine
    ? [home, ...placed.map((p) => [p.x, p.y] as [number, number]), home].map((a) => a.join(',')).join(' ')
    : '';
  const activePoint = placed.find((p) => p.id === active);

  return (
    <div className="route-map">
      <svg
        viewBox={`${minX} ${minY} ${w} ${h}`}
        role="img"
        aria-label="מפת תחנות"
        preserveAspectRatio="xMidYMid meet"
      >
        <polygon points={outline} className="map-land" />
        {showLine && <polyline points={linePts} className="map-line" style={{ strokeWidth: r * 0.35 }} />}
        <g>
          <circle cx={home[0]} cy={home[1]} r={r * 1.5} className="map-home" />
          <text x={home[0]} y={home[1] - r * 2} className="map-text" style={{ fontSize: r * 1.7 }} textAnchor="middle">
            קצרין
          </text>
        </g>
        {placed.map((p) => (
          <g key={p.id} onClick={() => setActive(p.id === active ? '' : p.id)} style={{ cursor: 'pointer' }}>
            <circle cx={p.x} cy={p.y} r={r * (p.num ? 1.5 : 0.9)} fill={p.color} className="map-dot" />
            {p.num ? (
              <text x={p.x} y={p.y + r * 0.55} className="map-num" style={{ fontSize: r * 1.5 }} textAnchor="middle">
                {p.num}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      <div className="map-caption">
        {activePoint ? (
          <b>
            {activePoint.num ? `${activePoint.num}. ` : ''}
            {activePoint.label} ({activePoint.city})
          </b>
        ) : (
          <span>לחץ על נקודה כדי לראות את שם הסניף. תרשים סכמטי, לא מפה מדויקת.</span>
        )}
      </div>
    </div>
  );
}


function LeafletMap({
  points,
  showLine,
  onFail,
}: {
  points: MapPoint[];
  showLine: boolean;
  onFail: () => void;
}) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const layerRef = React.useRef<L.LayerGroup | null>(null);
  const loadedRef = React.useRef<boolean>(false);
  const errorsRef = React.useRef<number>(0);

  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const map = L.map(hostRef.current, { zoomControl: true, attributionControl: true }).setView([32.5, 35.2], 8);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    });
    tiles.on('tileload', () => {
      loadedRef.current = true;
    });
    tiles.on('tileerror', () => {
      errorsRef.current += 1;
      if (!loadedRef.current && errorsRef.current >= 3) onFail();
    });
    tiles.addTo(map);
    const sat = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, attribution: 'Imagery © Esri' }
    );
    L.control.layers({ 'מפה': tiles, 'לוויין': sat }, undefined, { position: 'topleft' }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const home: [number, number] = [32.992, 35.691];
    const latlngs: [number, number][] = [home];
    L.marker(home, {
      icon: L.divIcon({ className: 'lf-pin-wrap', html: '<div class="lf-pin lf-home">🏠</div>', iconSize: [34, 34] }),
    })
      .bindTooltip('קצרין (בסיס)')
      .addTo(layer);
    points.forEach((pt, idx) => {
      const [lat, lon] = getCoords(pt.city);
      const dup = points.slice(0, idx).filter((o) => o.city === pt.city).length;
      const angle = dup * 2.4;
      const off = dup === 0 ? 0 : 0.006 + dup * 0.002;
      const ll: [number, number] = [lat + Math.sin(angle) * off, lon + Math.cos(angle) * off];
      latlngs.push(ll);
      const label = pt.num ? String(pt.num) : '';
      const cls = pt.num ? 'lf-pin' : 'lf-pin lf-small';
      const size = pt.num ? 30 : 14;
      L.marker(ll, {
        icon: L.divIcon({
          className: 'lf-pin-wrap',
          html: `<div class="${cls}" style="background:${pt.color}">${label}</div>`,
          iconSize: [size, size],
        }),
      })
        .bindTooltip(`${pt.num ? pt.num + '. ' : ''}${pt.label} (${pt.city})`)
        .addTo(layer);
    });
    if (showLine && latlngs.length > 1) {
      L.polyline([...latlngs, home], { color: '#d4af37', weight: 4, opacity: 0.9 }).addTo(layer);
    }
    map.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30], maxZoom: 12 });
  }, [points, showLine]);

  return <div ref={hostRef} className="leaflet-host" />;
}

function RouteMap({ points, showLine }: { points: MapPoint[]; showLine: boolean }) {
  const [failed, setFailed] = useState<boolean>(false);
  if (failed) return <SchematicMap points={points} showLine={showLine} />;
  return (
    <div className="route-map">
      <LeafletMap points={points} showLine={showLine} onFail={() => setFailed(true)} />
      <div className="map-caption">לחץ על נקודה כדי לראות את שם הסניף. אפשר להגדיל ולהזיז את המפה.</div>
    </div>
  );
}

type ErrorBoundaryProps = { children: React.ReactNode };
type ErrorBoundaryState = { hasError: boolean; errorMsg: string };

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMsg: error?.message || 'שגיאה לא ידועה' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 20, background: '#fff', margin: 16, borderRadius: 12, direction: 'rtl' }}>
          <h2 style={{ color: '#dc2626' }}>אופס, קרתה שגיאה בטעינה</h2>
          <p>{this.state.errorMsg}</p>
          <button
            onClick={() => {
              localStorage.removeItem(BRANCHES_STORAGE_KEY);
              localStorage.removeItem(ORDERS_STORAGE_KEY);
              window.location.reload();
            }}
            style={{ background: '#d4af37', padding: '10px 16px', border: 'none', borderRadius: 8, fontWeight: 800 }}
          >
            אפס זיכרון וטען מחדש
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}


// ===== Cloud sync (Firebase Realtime Database, REST) =====
const FB_URL = 'https://gada-2027-default-rtdb.europe-west1.firebasedatabase.app/gadaRoute';
const SYNC_CODE_KEY = 'gada_sync_code_v1';
type SyncStatus = 'off' | 'connecting' | 'ok' | 'error';

function fbKey(id: string): string {
  return String(id).replace(/[.#$\[\]/]/g, '_');
}

function normalizeOrderRemote(r: Record<string, unknown>, i: number): WeeklyOrder {
  return {
    id: String(r.id || `ord-sync-${i}`),
    branchId: String(r.branchId || ''),
    branchName: String(r.branchName || ''),
    city: String(r.city || ''),
    day: toValidDay(r.day),
    pallets: Number(r.pallets) || 0,
    hasReturns: Boolean(r.hasReturns),
    returnsNote: String(r.returnsNote || ''),
    orderNote: String(r.orderNote || ''),
    delivered: Boolean(r.delivered),
    dueDate: r.dueDate ? String(r.dueDate) : undefined,
  } as WeeklyOrder;
}

function makeSyncCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = 'gada-';
  const arr = new Uint32Array(10);
  crypto.getRandomValues(arr);
  arr.forEach((n) => {
    out += chars[n % chars.length];
  });
  return out;
}


function MainApp() {
  const [branches, setBranches] = useState<Branch[]>(() => loadInitialBranches());

  const [weeklyOrders, setWeeklyOrders] = useState<WeeklyOrder[]>(() => {
    try {
      const saved = localStorage.getItem(ORDERS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((o) => o && typeof o === 'object')
            .map((o, i) => {
              const r = o as Record<string, unknown>;
              return {
                id: String(r.id || `ord-saved-${i}`),
                branchId: String(r.branchId || ''),
                branchName: String(r.branchName || ''),
                city: String(r.city || ''),
                day: toValidDay(r.day),
                pallets: Number(r.pallets) || 0,
                hasReturns: Boolean(r.hasReturns),
                returnsNote: String(r.returnsNote || ''),
                orderNote: String(r.orderNote || ''),
                delivered: Boolean(r.delivered),
                dueDate: r.dueDate ? String(r.dueDate) : undefined,
              } as WeeklyOrder;
            });
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [tab, setTab] = useState<'weekly' | 'route' | 'branches' | 'backup'>('weekly');
  const [selectedDay, setSelectedDay] = useState<DayCode>(() => {
    const today = new Date().getDay();
    const map: Record<number, DayCode> = { 0: 'א', 1: 'ב', 2: 'ג', 3: 'ד', 4: 'ה' };
    return map[today] || 'ה';
  });

  const [waRawText, setWaRawText] = useState('');
  const [orderBranchInput, setOrderBranchInput] = useState('');
  const [pickedBranchId, setPickedBranchId] = useState<string | null>(null);
  const [orderChain, setOrderChain] = useState('');
  const [orderCityInput, setOrderCityInput] = useState('');
  const [orderPalletsInput, setOrderPalletsInput] = useState<number>(1);
  const [orderHasReturns, setOrderHasReturns] = useState<boolean>(false);
  const [orderReturnsNote, setOrderReturnsNote] = useState('');
  const [orderNoteInput, setOrderNoteInput] = useState('');
  const [lastAssignedMsg, setLastAssignedMsg] = useState('');

  const [departureTime, setDepartureTime] = useState<string>('04:30');
  const [onlyActiveToday, setOnlyActiveToday] = useState<boolean>(true);
  const [customStartId, setCustomStartId] = useState<string>('');
  const [customEndId, setCustomEndId] = useState<string>('');
  const [copiedRouteToast, setCopiedRouteToast] = useState<string>('');
  const [nowClock, setNowClock] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  const [search, setSearch] = useState('');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [chainFilter, setChainFilter] = useState<string>('all');
  const [specialFilter, setSpecialFilter] = useState<'all' | 'early' | 'euro' | 'merchandiser' | 'returns' | 'noaddr'>('all');
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [isAddingNew, setIsAddingNew] = useState<boolean>(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ branches: Branch[]; orders: WeeklyOrder[] } | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [postponingId, setPostponingId] = useState<string>('');
  const [postponeDate, setPostponeDate] = useState<string>('');
  const [postponeErr, setPostponeErr] = useState<string>('');
  const [showBranchMap, setShowBranchMap] = useState<boolean>(false);
  const [openStopId, setOpenStopId] = useState<string | null>(null);
  const [waSheet, setWaSheet] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(BRANCHES_STORAGE_KEY, JSON.stringify(branches));
    } catch {
      // ignore
    }
  }, [branches]);

  useEffect(() => {
    try {
      localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(weeklyOrders));
    } catch {
      // ignore
    }
  }, [weeklyOrders]);

  // ---- cloud sync ----
  const [syncCode, setSyncCode] = useState<string>(() => {
    try {
      return localStorage.getItem(SYNC_CODE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [syncInput, setSyncInput] = useState<string>('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('off');
  const [syncMsg, setSyncMsg] = useState<string>('');
  const remoteB = useRef<Record<string, string>>({});
  const remoteO = useRef<Record<string, string>>({});
  const syncReady = useRef<boolean>(false);
  const stateRef = useRef({ branches, weeklyOrders });
  stateRef.current = { branches, weeklyOrders };
  const busy = useRef<boolean>(false);

  function snapshotMaps(bs: Branch[], os: WeeklyOrder[]) {
    const b: Record<string, string> = {};
    const o: Record<string, string> = {};
    bs.forEach((x) => (b[fbKey(x.id)] = JSON.stringify(x)));
    os.forEach((x) => (o[fbKey(x.id)] = JSON.stringify(x)));
    return { b, o };
  }

  function adoptRemote(data: { b?: Record<string, unknown>; o?: Record<string, unknown> }, upgrade = false) {
    const bs = Object.values(data.b || {})
      .filter((x) => x && typeof x === 'object')
      .map((x, i) => normalizeBranch(x as Record<string, unknown>, i));
    const os = Object.values(data.o || {})
      .filter((x) => x && typeof x === 'object')
      .map((x, i) => normalizeOrderRemote(x as Record<string, unknown>, i));
    const snap = snapshotMaps(bs, os);
    remoteB.current = snap.b;
    remoteO.current = snap.o;
    if (upgrade && bs.length > 0) {
      const up = upgradeData(bs, os);
      setBranches(up.branches);
      setWeeklyOrders(up.orders);
      markUpgraded();
      return;
    }
    if (bs.length > 0) setBranches(bs);
    setWeeklyOrders(os);
  }

  function localDiff() {
    const { b, o } = snapshotMaps(stateRef.current.branches, stateRef.current.weeklyOrders);
    const patch: Record<string, unknown> = {};
    const bUp: Record<string, string> = {};
    const oUp: Record<string, string> = {};
    Object.keys(b).forEach((k) => {
      if (remoteB.current[k] !== b[k]) {
        patch[`b/${k}`] = JSON.parse(b[k]);
        bUp[k] = b[k];
      }
    });
    Object.keys(remoteB.current).forEach((k) => {
      if (!(k in b)) patch[`b/${k}`] = null;
    });
    Object.keys(o).forEach((k) => {
      if (remoteO.current[k] !== o[k]) {
        patch[`o/${k}`] = JSON.parse(o[k]);
        oUp[k] = o[k];
      }
    });
    Object.keys(remoteO.current).forEach((k) => {
      if (!(k in o)) patch[`o/${k}`] = null;
    });
    return { patch, b, o };
  }

  async function pushIfNeeded(code: string) {
    const { patch, b, o } = localDiff();
    if (Object.keys(patch).length === 0) return;
    const res = await fetch(`${FB_URL}/${code}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error('write ' + res.status);
    remoteB.current = b;
    remoteO.current = o;
  }

  async function pullAndMerge(code: string) {
    const res = await fetch(`${FB_URL}/${code}.json`);
    if (!res.ok) throw new Error('read ' + res.status);
    const data = await res.json();
    if (!data) return false;
    // do not overwrite local edits that are still waiting to be pushed
    if (Object.keys(localDiff().patch).length > 0) return true;
    const rb = Object.fromEntries(Object.entries(data.b || {}).map(([k, v]) => [k, JSON.stringify(v)]));
    const ro = Object.fromEntries(Object.entries(data.o || {}).map(([k, v]) => [k, JSON.stringify(v)]));
    const same =
      Object.keys(rb).length === Object.keys(remoteB.current).length &&
      Object.keys(ro).length === Object.keys(remoteO.current).length &&
      Object.keys(rb).every((k) => remoteRawEq(remoteB.current[k], rb[k])) &&
      Object.keys(ro).every((k) => remoteRawEq(remoteO.current[k], ro[k]));
    if (!same) adoptRemote(data);
    return true;
  }

  function remoteRawEq(a: string | undefined, b: string) {
    if (a === undefined) return false;
    try {
      const x = JSON.parse(a);
      const y = JSON.parse(b);
      return Object.keys(y).every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
    } catch {
      return false;
    }
  }

  useEffect(() => {
    syncReady.current = false;
    if (!syncCode) {
      setSyncStatus('off');
      return;
    }
    let cancelled = false;
    setSyncStatus('connecting');
    (async () => {
      try {
        const res = await fetch(`${FB_URL}/${syncCode}.json`);
        if (!res.ok) throw new Error('read ' + res.status);
        const data = await res.json();
        if (cancelled) return;
        if (!data) {
          const snap = snapshotMaps(stateRef.current.branches, stateRef.current.weeklyOrders);
          const put = await fetch(`${FB_URL}/${syncCode}.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              b: Object.fromEntries(Object.entries(snap.b).map(([k, v]) => [k, JSON.parse(v)])),
              o: Object.fromEntries(Object.entries(snap.o).map(([k, v]) => [k, JSON.parse(v)])),
            }),
          });
          if (!put.ok) throw new Error('write ' + put.status);
          remoteB.current = snap.b;
          remoteO.current = snap.o;
          markUpgraded();
          setSyncMsg('הקוד חדש: העליתי את הנתונים מהמכשיר הזה לענן.');
        } else {
          adoptRemote(data, needsUpgrade());
          setSyncMsg('התחברתי: הנתונים מהענן נטענו למכשיר הזה.');
        }
        syncReady.current = true;
        setSyncStatus('ok');
      } catch (e) {
        if (!cancelled) {
          setSyncStatus('error');
          setSyncMsg('אין חיבור לענן. בדוק ש-Rules ב-Firebase הוגדרו (ראה הוראות), ושיש אינטרנט.');
        }
      }
    })();
    const timer = window.setInterval(async () => {
      if (!syncReady.current || busy.current) return;
      busy.current = true;
      try {
        await pushIfNeeded(syncCode);
        await pullAndMerge(syncCode);
        setSyncStatus('ok');
      } catch {
        setSyncStatus('error');
      } finally {
        busy.current = false;
      }
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncCode]);

  // push soon after a local change
  useEffect(() => {
    if (!syncCode || !syncReady.current) return;
    const t = window.setTimeout(async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        await pushIfNeeded(syncCode);
        setSyncStatus('ok');
      } catch {
        setSyncStatus('error');
      } finally {
        busy.current = false;
      }
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches, weeklyOrders, syncCode]);

  function connectSync(code: string) {
    const c = code.trim().toLowerCase().replace(/[^a-z0-9\-]/g, '');
    if (c.length < 8) {
      setSyncMsg('הקוד קצר מדי. לפחות 8 תווים באנגלית או מספרים, או לחץ "צור קוד חדש".');
      return;
    }
    try {
      localStorage.setItem(SYNC_CODE_KEY, c);
    } catch {
      // ignore
    }
    setSyncMsg('');
    setSyncCode(c);
  }

  function disconnectSync() {
    try {
      localStorage.removeItem(SYNC_CODE_KEY);
    } catch {
      // ignore
    }
    remoteB.current = {};
    remoteO.current = {};
    setSyncCode('');
    setSyncMsg('נותק. הנתונים נשארים במכשיר הזה בלבד.');
  }

  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      setNowClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const waParsedPreview = useMemo(() => {
    if (!waRawText.trim()) return [];
    return parseWhatsAppText(waRawText, branches, selectedDay);
  }, [waRawText, branches, selectedDay]);

  const waValidLines = waParsedPreview.filter((it) => it.matchedBranch || it.city !== 'ללא עיר');
  const waIgnoredCount = waParsedPreview.length - waValidLines.length;

  function commitWhatsAppOrders() {
    if (waValidLines.length === 0) return;

    const updatedBranches = [...branches];
    const newOrdersToAdd: WeeklyOrder[] = [];

    waValidLines.forEach((item, index) => {
      let targetBranch = item.matchedBranch;

      if (targetBranch) {
        const idx = updatedBranches.findIndex((b) => b.id === targetBranch!.id);
        if (idx >= 0) {
          updatedBranches[idx] = {
            ...updatedBranches[idx],
            activeToday: true,
            pallets: item.pallets,
            hasReturns: item.hasReturns ? true : updatedBranches[idx].hasReturns,
            returnsNote: item.returnsNote || updatedBranches[idx].returnsNote,
          };
          targetBranch = updatedBranches[idx];
        }
      } else {
        const created: Branch = {
          id: `b-wa-${Date.now()}-${index}`,
          chain: item.branchName.split(' ')[0] || 'כללי',
          name: item.branchName,
          city: item.city,
          address: '',
          phone: '',
          region:
            item.day === 'ג'
              ? 'דרום'
              : item.day === 'ד'
              ? 'מרכז עמוק'
              : item.day === 'ב'
              ? 'מרכז'
              : 'צפון',
          day: item.day,
          dayLabel: DAY_SHORT_LABELS[item.day],
          priority: 0,
          opening: '08:00',
          pallets: item.pallets,
          verified: true,
          note: '',
          earlyDropoff: false,
          requiresEuroPallet: false,
          needsMerchandiser: false,
          hasReturns: item.hasReturns,
          returnsNote: item.returnsNote,
          activeToday: true,
          delivered: false,
        };
        updatedBranches.unshift(created);
        targetBranch = created;
      }

      newOrdersToAdd.push({
        id: `ord-wa-${Date.now()}-${index}`,
        branchId: targetBranch.id,
        branchName: targetBranch.name,
        city: targetBranch.city,
        day: item.day,
        pallets: item.pallets,
        hasReturns: item.hasReturns,
        returnsNote: item.returnsNote,
        orderNote: '',
        delivered: false,
      });
    });

    setBranches(updatedBranches);
    setWeeklyOrders((prev) => [...newOrdersToAdd, ...prev]);
    setLastAssignedMsg(
      `✅ נקלטו ושובצו ${newOrdersToAdd.length} הזמנות מהוואטסאפ אוטומטית לטבלת ראשון–חמישי!`
    );
    setWaRawText('');
  }

  const matchedOrderBranch = useMemo(() => {
    if (pickedBranchId) return branches.find((b) => b.id === pickedBranchId) || null;
    const bName = orderBranchInput.trim();
    const bCity = orderCityInput.trim();
    if (!bName) return null;
    return (
      branches.find((b) => b.name.trim() === bName && (!bCity || b.city.trim() === bCity)) || null
    );
  }, [pickedBranchId, orderBranchInput, orderCityInput, branches]);

  const orderChains = useMemo(() => {
    const c: Record<string, number> = {};
    branches.forEach((b) => {
      c[b.chain] = (c[b.chain] || 0) + 1;
    });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [branches]);

  const orderResults = useMemo(() => {
    const q = orderBranchInput.trim();
    if (pickedBranchId || (!q && !orderChain)) return [];
    const toks = q.split(/\s+/).filter(Boolean);
    return branches
      .filter((b) => {
        if (orderChain && b.chain !== orderChain) return false;
        const hay = `${b.name} ${b.chain} ${b.city} ${b.address || ''}`;
        return toks.every((t) => hay.includes(t));
      })
      .sort((a, b) => a.city.localeCompare(b.city, 'he') || a.name.localeCompare(b.name, 'he'));
  }, [orderBranchInput, orderChain, pickedBranchId, branches]);

  function pickOrderBranch(b: Branch) {
    setPickedBranchId(b.id);
    setOrderBranchInput(b.name);
    setOrderCityInput(b.city);
    if (b.hasReturns) {
      setOrderHasReturns(true);
      setOrderReturnsNote(b.returnsNote || '');
    }
  }

  function handleOrderBranchChange(val: string) {
    setOrderBranchInput(val);
    const exact = branches.find((b) => b.name === val.trim());
    if (exact) {
      setOrderCityInput(exact.city);
      if (exact.hasReturns) {
        setOrderHasReturns(true);
        setOrderReturnsNote(exact.returnsNote || '');
      }
    }
  }

  function handleAddIncomingOrder(e: React.FormEvent) {
    e.preventDefault();
    const rawBranch = orderBranchInput.trim();
    const rawCity = (orderCityInput.trim() || matchedOrderBranch?.city || '').trim();
    if (!rawBranch || !rawCity) return;

    let targetBranch = matchedOrderBranch;
    let assignedDay: DayCode;

    if (targetBranch) {
      assignedDay = targetBranch.day;
      setBranches((prev) =>
        prev.map((b) =>
          b.id === targetBranch!.id
            ? {
                ...b,
                activeToday: true,
                pallets: orderPalletsInput,
                hasReturns: orderHasReturns ? true : b.hasReturns,
                returnsNote: orderReturnsNote.trim() || b.returnsNote,
              }
            : b
        )
      );
    } else {
      assignedDay = inferFixedDayByCity(rawCity, branches);
      const newBranch: Branch = {
        id: `b-auto-${Date.now()}`,
        chain: rawBranch.split(' ')[0] || 'כללי',
        name: rawBranch,
        city: rawCity,
        address: '',
        phone: '',
        region:
          assignedDay === 'ג'
            ? 'דרום'
            : assignedDay === 'ד'
            ? 'מרכז עמוק'
            : assignedDay === 'ב'
            ? 'מרכז'
            : 'צפון',
        day: assignedDay,
        dayLabel: DAY_SHORT_LABELS[assignedDay],
        priority: 0,
        opening: '08:00',
        pallets: orderPalletsInput,
        verified: true,
        note: orderNoteInput.trim(),
        earlyDropoff: false,
        requiresEuroPallet: false,
        needsMerchandiser: false,
        hasReturns: orderHasReturns,
        returnsNote: orderReturnsNote.trim(),
        activeToday: true,
        delivered: false,
      };
      setBranches((prev) => [newBranch, ...prev]);
      targetBranch = newBranch;
    }

    const newOrder: WeeklyOrder = {
      id: `ord-${Date.now()}`,
      branchId: targetBranch.id,
      branchName: targetBranch.name,
      city: targetBranch.city,
      day: assignedDay,
      pallets: orderPalletsInput,
      hasReturns: orderHasReturns,
      returnsNote: orderReturnsNote.trim() || targetBranch.returnsNote || '',
      orderNote: orderNoteInput.trim(),
      delivered: false,
    };

    setWeeklyOrders((prev) => [newOrder, ...prev]);
    setLastAssignedMsg(
      `✅ שובץ אוטומטית ליום ${DAY_SHORT_LABELS[assignedDay]} (${assignedDay}׳): ${targetBranch.name} • ${palletsText(orderPalletsInput)}`
    );

    setOrderBranchInput('');
    setPickedBranchId(null);
    setOrderChain('');
    setOrderCityInput('');
    setOrderPalletsInput(1);
    setOrderHasReturns(false);
    setOrderReturnsNote('');
    setOrderNoteInput('');
  }

  function applyZonePlan() {
    const dayById: Record<string, DayCode> = {};
    const nextBranches = branches.map((b) => {
      const d = planDayOfCity(b.city, b.zone);
      dayById[b.id] = d;
      return { ...b, day: d, dayLabel: DAY_SHORT_LABELS[d] };
    });
    setBranches(nextBranches);
    setWeeklyOrders((prev) =>
      prev.map((o) => (!o.dueDate && dayById[o.branchId] ? { ...o, day: dayById[o.branchId] } : o))
    );
    setLastAssignedMsg('✅ כל הסניפים שובצו לימים לפי תוכנית האזורים.');
  }

  // one-time upgrade of data saved on this device (new branches, addresses, weekly plan)
  useEffect(() => {
    if (!needsUpgrade()) return;
    const up = upgradeData(branches, weeklyOrders);
    setBranches(up.branches);
    setWeeklyOrders(up.orders);
    if (!syncCode) markUpgraded();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function removeWeeklyOrder(orderId: string, branchId: string) {
    const otherOrders = weeklyOrders.filter((o) => o.id !== orderId && o.branchId === branchId);
    setWeeklyOrders((prev) => prev.filter((o) => o.id !== orderId));
    if (otherOrders.length === 0) {
      setBranches((prev) =>
        prev.map((b) => (b.id === branchId ? { ...b, activeToday: false, pallets: 0 } : b))
      );
    } else {
      const total = otherOrders.reduce((sum, o) => sum + o.pallets, 0);
      setBranches((prev) => prev.map((b) => (b.id === branchId ? { ...b, pallets: total } : b)));
    }
  }

  function changeOrderDay(orderId: string, day: DayCode) {
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, day, dueDate: undefined } : o))
    );
  }

  function resetOrderDay(orderId: string, branchDay: DayCode) {
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, day: branchDay, dueDate: undefined } : o))
    );
  }

  function applyPostpone(orderId: string) {
    if (!postponeDate) {
      setPostponeErr('בחר תאריך');
      return;
    }
    const d = new Date(`${postponeDate}T12:00:00`);
    const dow = d.getDay();
    if (dow === 5 || dow === 6) {
      setPostponeErr('שישי ושבת אינם ימי חלוקה, בחר תאריך מיום ראשון עד חמישי');
      return;
    }
    const map: Record<number, DayCode> = { 0: 'א', 1: 'ב', 2: 'ג', 3: 'ד', 4: 'ה' };
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, day: map[dow], dueDate: postponeDate } : o))
    );
    setPostponingId('');
    setPostponeDate('');
    setPostponeErr('');
  }

  function formatDueDate(iso: string): string {
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}/${m}` : iso;
  }

  function toggleOrderDelivered(orderId: string, branchId: string) {
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, delivered: !o.delivered } : o))
    );
    setBranches((prev) =>
      prev.map((b) => (b.id === branchId ? { ...b, delivered: !b.delivered } : b))
    );
  }

  function handleDayChange(newDay: DayCode) {
    setSelectedDay(newDay);
    setCustomStartId('');
    setCustomEndId('');
    setCopiedRouteToast('');
  }

  function updateBranch(updated: Branch) {
    setBranches((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  }

  function toggleActiveToday(id: string) {
    setBranches((prev) =>
      prev.map((b) => (b.id === id ? { ...b, activeToday: !b.activeToday } : b))
    );
  }

  function toggleBranchFlag(
    id: string,
    field: 'earlyDropoff' | 'requiresEuroPallet' | 'needsMerchandiser' | 'hasReturns' | 'delivered'
  ) {
    setBranches((prev) =>
      prev.map((b) => (b.id === id ? { ...b, [field]: !b[field] } : b))
    );
  }

  function patchBranch(id: string, patch: Partial<Branch>) {
    setBranches((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }

  function setBranchPallets(id: string, pallets: number) {
    setBranches((prev) =>
      prev.map((b) =>
        b.id === id
          ? { ...b, pallets: Math.max(0, pallets), activeToday: pallets > 0 ? true : b.activeToday }
          : b
      )
    );
  }

  function saveEditedBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBranch) return;
    const normalized: Branch = {
      ...editingBranch,
      dayLabel: DAY_SHORT_LABELS[editingBranch.day] || editingBranch.dayLabel,
      verified: true,
    };

    if (isAddingNew) {
      setBranches((prev) => [normalized, ...prev]);
    } else {
      updateBranch(normalized);
      setWeeklyOrders((prev) =>
        prev.map((o) =>
          o.branchId === normalized.id
            ? { ...o, branchName: normalized.name, city: normalized.city, day: normalized.day }
            : o
        )
      );
    }
    setEditingBranch(null);
    setIsAddingNew(false);
    setConfirmDelete(false);
  }

  function deleteBranchById(id: string) {
    setBranches((prev) => prev.filter((b) => b.id !== id));
    setWeeklyOrders((prev) => prev.filter((o) => o.branchId !== id));
    setEditingBranch(null);
    setIsAddingNew(false);
    setConfirmDelete(false);
  }

  function addressSearchLink(b: { name: string; city: string }): string {
    return `https://www.google.com/search?q=${encodeURIComponent(`${b.name} ${b.city} כתובת`)}`;
  }

  function openNewBranchForm() {
    setIsAddingNew(true);
    setEditingBranch({
      id: `b-custom-${Date.now()}`,
      chain: 'זול סטוק',
      name: '',
      city: '',
      address: '',
      phone: '',
      region: 'צפון',
      day: selectedDay,
      dayLabel: DAY_SHORT_LABELS[selectedDay],
      priority: 0,
      opening: '08:00',
      pallets: 1,
      verified: true,
      note: '',
      earlyDropoff: false,
      requiresEuroPallet: false,
      needsMerchandiser: false,
      hasReturns: false,
      returnsNote: '',
      activeToday: true,
      delivered: false,
    });
  }

  function exportJsonBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      branches,
      weeklyOrders,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gada_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function parseBackupText(text: string) {
    try {
      const data = JSON.parse(text);
      let rawBranches: unknown;
      let rawOrders: unknown = [];
      if (Array.isArray(data)) {
        rawBranches = data;
      } else if (data && typeof data === 'object') {
        rawBranches = (data as Record<string, unknown>).branches;
        rawOrders = (data as Record<string, unknown>).weeklyOrders ?? [];
      }
      if (!Array.isArray(rawBranches) || rawBranches.length === 0) {
        throw new Error('הקובץ לא מכיל רשימת סניפים תקינה');
      }
      const importedBranches = rawBranches.map((item, i) =>
        normalizeBranch((item || {}) as Record<string, unknown>, i)
      );
      const importedOrders: WeeklyOrder[] = (Array.isArray(rawOrders) ? rawOrders : []).map((o, i) => {
        const r = (o || {}) as Record<string, unknown>;
        return {
          id: String(r.id || `ord-imp-${Date.now()}-${i}`),
          branchId: String(r.branchId || ''),
          branchName: String(r.branchName || ''),
          city: String(r.city || ''),
          day: toValidDay(r.day),
          pallets: Number(r.pallets) || 0,
          hasReturns: Boolean(r.hasReturns),
          returnsNote: String(r.returnsNote || ''),
          orderNote: String(r.orderNote || ''),
          delivered: Boolean(r.delivered),
        };
      });
      setPendingImport({ branches: importedBranches, orders: importedOrders });
      setImportMsg(null);
    } catch (err) {
      setPendingImport(null);
      setImportMsg({
        ok: false,
        text: `❌ הגיבוי לא תקין: ${err instanceof Error ? err.message : 'שגיאה'}`,
      });
    }
  }

  function importJsonBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => parseBackupText(String(reader.result || ''));
    reader.onerror = () => setImportMsg({ ok: false, text: '❌ שגיאה בקריאת הקובץ' });
    reader.readAsText(file);
    input.value = '';
  }

  function confirmImport() {
    if (!pendingImport) return;
    setBranches(pendingImport.branches);
    setWeeklyOrders(pendingImport.orders);
    setImportMsg({
      ok: true,
      text: `✅ שוחזרו ${pendingImport.branches.length} סניפים ו-${pendingImport.orders.length} הזמנות`,
    });
    setPendingImport(null);
    setPasteText('');
  }

  async function copyBackupToClipboard() {
    const text = JSON.stringify({ exportedAt: new Date().toISOString(), branches, weeklyOrders }, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setImportMsg({ ok: true, text: '✅ הגיבוי הועתק — הדבק אותו בהודעה לעצמך או בקובץ טקסט' });
    } catch {
      setPasteText(text);
      setImportMsg({ ok: true, text: 'ההעתקה נחסמה — הגיבוי מופיע בתיבה למטה, סמן והעתק ידנית' });
    }
  }

  function clearWeeklyOrders() {
    setWeeklyOrders([]);
    setBranches((prev) =>
      prev.map((b) => ({ ...b, activeToday: false, delivered: false, pallets: 0 }))
    );
  }

  const dayBranchesAll = useMemo(
    () => branches.filter((b) => b.day === selectedDay),
    [branches, selectedDay]
  );

  const orderBranchIdsForDay = useMemo(
    () => new Set(weeklyOrders.filter((o) => o.day === selectedDay).map((o) => o.branchId)),
    [weeklyOrders, selectedDay]
  );

  const activeDayCount = orderBranchIdsForDay.size;

  const branchesForRouting = useMemo(() => {
    if (onlyActiveToday) {
      return branches.filter((b) => orderBranchIdsForDay.has(b.id));
    }
    return dayBranchesAll;
  }, [branches, dayBranchesAll, onlyActiveToday, orderBranchIdsForDay]);

  const [roadVersion, setRoadVersion] = useState(0);
  const [roadMode, setRoadMode] = useState<'est' | 'real'>('est');
  const smartRoute = useMemo(
    () => buildSmartRoute(branchesForRouting, selectedDay, customStartId, customEndId, departureTime),
    [branchesForRouting, selectedDay, customStartId, customEndId, departureTime, roadVersion]
  );

  // real road times for the cities of the selected day (cached; estimate if offline)
  useEffect(() => {
    const cities = [HOME, ...branchesForRouting.map((b) => b.city)];
    const uniq = Array.from(new Set(cities));
    const allKnown = uniq.every((x) => uniq.every((y) => hasRoad(x, y)));
    if (allKnown) {
      setRoadMode('real');
      return;
    }
    setRoadMode('est');
    let cancelled = false;
    fetchRoadMatrix(uniq)
      .then((ok) => {
        if (cancelled) return;
        if (ok) {
          setRoadMode('real');
          setRoadVersion((v) => v + 1);
        }
      })
      .catch(() => {
        // offline or blocked: keep the estimate
      });
    return () => {
      cancelled = true;
    };
  }, [branchesForRouting]);

  const stopsWithEta = useMemo(() => {
    let currentMins = parseTimeToMinutes(departureTime);
    let prevCity = HOME;
    return smartRoute.ordered.map((b) => {
      const distKm = calcRoadKm(prevCity, b.city);
      currentMins += calcDriveMins(prevCity, b.city);
      const arrive = currentMins;
      const ready = readyMins(b);
      const waitMins = ready > arrive ? ready - arrive : 0;
      currentMins = Math.max(arrive, ready);
      const arrivesBeforeOpen = waitMins > 0;
      const etaShown = formatMinutes(currentMins);
      currentMins += b.stopMinutes || 15;
      prevCity = b.city;
      const dayOffset = Math.floor(currentMins / 1440);
      return { branch: b, distFromPrevKm: distKm, eta: etaShown, arriveAt: formatMinutes(arrive), waitMins, arrivesBeforeOpen, dayOffset, leaveMins: currentMins };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartRoute.ordered, departureTime, roadVersion]);

  const routeTotals = useMemo(() => {
    const startMins = parseTimeToMinutes(departureTime);
    let km = 0;
    let end = startMins;
    stopsWithEta.forEach((st) => {
      km += st.distFromPrevKm;
    });
    if (stopsWithEta.length > 0) {
      const lastCity = stopsWithEta[stopsWithEta.length - 1].branch.city;
      km += calcRoadKm(lastCity, HOME);
      end = stopsWithEta[stopsWithEta.length - 1].leaveMins + calcDriveMins(lastCity, HOME);
    }
    const mins = end - startMins;
    return {
      km: Math.round(km),
      endTime: formatMinutes(end),
      durationText: `${Math.floor(mins / 60)} שע׳ ${mins % 60} דק׳`,
      waitTotal: stopsWithEta.reduce((s2, x) => s2 + x.waitMins, 0),
    };
  }, [stopsWithEta, departureTime]);

  // leaving later by the wait at the first stop gives the same day with no idle time
  const suggestedDeparture = useMemo(() => {
    if (!stopsWithEta.length) return '';
    const w = stopsWithEta[0].waitMins;
    if (w < 20) return '';
    return formatMinutes(parseTimeToMinutes(departureTime) + Math.floor(w / 5) * 5);
  }, [stopsWithEta, departureTime]);

  const routeWarnings = useMemo(() => {
    const w: string[] = [];
    const n = stopsWithEta.length;
    if (n > 11) w.push(`⚠ ${n} עצירות — יותר מ־10. כדאי להעביר חלק ליום אחר או להוסיף משאית קבלן.`);
    else if (n === 11) w.push('⚠ 11 עצירות — רק בלחץ. המקסימום הרגיל הוא 10.');
    if (selectedDay === 'ה') {
      const bad = stopsWithEta.filter(({ branch }) => ['south', 'far', 'jer'].includes(zoneOfBranch(branch)));
      if (bad.length) w.push(`⚠ חמישי: לא שולחים דרום וירושלים — ${bad.map((x) => x.branch.name).join(', ')}`);
    }
    return w;
  }, [stopsWithEta, selectedDay]);
  const mapsRouteLink = buildFullGoogleMapsRoute(smartRoute.ordered);

  const totalPalletsInRoute = smartRoute.ordered.reduce((sum, b) => sum + (b.pallets || 0), 0);
  const euroStopsInRoute = smartRoute.ordered.filter((b) => b.requiresEuroPallet).length;
  const returnStopsInRoute = smartRoute.ordered.filter((b) => b.hasReturns).length;

  const whatsAppRouteText = useMemo(() => {
    if (stopsWithEta.length === 0) return '';
    const lines: string[] = [
      `🚛 *קו חלוקה גדא י.קרן בע״מ — ${DAY_NAMES[selectedDay]}*`,
      `🕒 יציאה מקצרין: *${departureTime}* | 📏 ~${smartRoute.totalKm} ק״מ | 📦 סה״כ: *${palletsText(totalPalletsInRoute)}* | 🏁 חזרה ~${routeTotals.endTime}`,
    ];

    if (euroStopsInRoute > 0) {
      lines.push(`🚨 *שים לב: ${euroStopsInRoute} תחנות חובת משטח יורו בלבד (80×120)!*`);
    }
    if (returnStopsInRoute > 0) {
      lines.push(`🔄 *איסוף החזרות ב-${returnStopsInRoute} תחנות*`);
    }

    lines.push('');

    stopsWithEta.forEach(({ branch: b, eta: etaBase, dayOffset }, idx) => {
      const eta = dayOffset > 0 ? `${etaBase} (למחרת)` : etaBase;
      const palletsLabel = b.pallets > 0 ? ` | *${b.pallets} מש׳*` : '';
      lines.push(`*${idx + 1}. ${b.name}* (${b.city}) — הגעה ~${eta}${palletsLabel}`);

      const badges: string[] = [];
      if (b.requiresEuroPallet) badges.push('🚨 *חובה משטח יורו!*');
      if (b.earlyDropoff) badges.push('🟢 השארה בלי חתימה');
      if (b.needsMerchandiser) badges.push('👷 צריך סדרן');
      if (b.hasReturns) {
        badges.push(`🔄 החזרות לקחת${b.returnsNote ? `: ${b.returnsNote}` : ''}`);
      }
      if (badges.length > 0) {
        lines.push(`   ${badges.join(' • ')}`);
      }
      if (b.address) {
        lines.push(`   📍 ${b.address}`);
      }
      if (b.note) {
        lines.push(`   📝 ${b.note}`);
      }
    });

    lines.push('');
    lines.push('🏁 חזרה לקצרין');
    return lines.join('\n');
  }, [
    stopsWithEta,
    selectedDay,
    departureTime,
    smartRoute.totalKm,
    totalPalletsInRoute,
    routeTotals.endTime,
    euroStopsInRoute,
    returnStopsInRoute,
  ]);

  const merchText = useMemo(() => {
    if (stopsWithEta.length === 0) return '';
    const flagged = stopsWithEta.filter((x) => x.branch.needsMerchandiser);
    const list = flagged.length ? flagged : stopsWithEta;
    const first = list[0];
    const lines = [
      `👷 *סדרנים — ${DAY_NAMES[selectedDay]}*`,
      `ראשון לקבל סחורה: *${first.branch.name}* (${first.branch.city}) בסביבות *${first.eta}*`,
      '',
      ...list.map((x, i) => `${i + 1}. ${x.branch.name} (${x.branch.city}) — פריקה ~${x.eta}${x.branch.pallets ? ` • ${palletsText(x.branch.pallets)}` : ''}${x.branch.address ? `\n   📍 ${x.branch.address}` : ''}`),
      '',
      'השעות משוערות, הנהג יעדכן אם יש עיכוב.',
    ];
    return lines.join('\n');
  }, [stopsWithEta, selectedDay]);

  async function copyText(t: string) {
    try {
      await navigator.clipboard.writeText(t);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = t;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      document.body.removeChild(ta);
    }
  }

  async function copyRouteToWhatsApp() {
    if (!whatsAppRouteText) return;
    try {
      await navigator.clipboard.writeText(whatsAppRouteText);
      setCopiedRouteToast('✅ הקו הועתק! מוכן להדבקה בוואטסאפ לבר או למחסן');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = whatsAppRouteText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedRouteToast('✅ הקו הועתק! מוכן להדבקה בוואטסאפ לבר או למחסן');
    }
    setTimeout(() => setCopiedRouteToast(''), 4000);
  }

  const filteredBranches = useMemo(() => {
    return branches
      .filter((b) => {
        if (dayFilter !== 'all' && b.day !== dayFilter) return false;
        if (chainFilter !== 'all' && b.chain !== chainFilter) return false;
        if (specialFilter === 'early' && !b.earlyDropoff) return false;
        if (specialFilter === 'euro' && !b.requiresEuroPallet) return false;
        if (specialFilter === 'merchandiser' && !b.needsMerchandiser) return false;
        if (specialFilter === 'returns' && !b.hasReturns) return false;
        if (specialFilter === 'noaddr' && b.address.trim()) return false;
        const q = search.trim();
        if (
          q &&
          !(
            b.name +
            ' ' +
            b.city +
            ' ' +
            b.chain +
            ' ' +
            b.address +
            ' ' +
            b.note +
            ' ' +
            b.returnsNote
          ).includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (b.activeToday ? 1 : 0) - (a.activeToday ? 1 : 0) ||
          (DAY_ORDER[a.day] ?? 9) - (DAY_ORDER[b.day] ?? 9) ||
          a.priority - b.priority ||
          (a.city || '').localeCompare(b.city || '', 'he')
      );
  }, [branches, search, dayFilter, chainFilter, specialFilter]);

  const chains = useMemo(
    () =>
      Array.from(new Set(branches.map((b) => b.chain).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'he')
      ),
    [branches]
  );

  const euroCount = branches.filter((b) => b.requiresEuroPallet).length;
  const earlyCount = branches.filter((b) => b.earlyDropoff).length;
  const merchandiserCount = branches.filter((b) => b.needsMerchandiser).length;
  const returnsCount = branches.filter((b) => b.hasReturns).length;
  const noAddrCount = branches.filter((b) => !b.address.trim()).length;

  return (
    <div dir="rtl">
      <header>
        <img src="/logo.webp" alt="Gada" onError={(e) => (e.currentTarget.style.display = 'none')} />
        <div style={{ flex: 1 }}>
          <h1>גדא י.קרן בע״מ</h1>
          <p>סוכן חכם לקווי חלוקה • {nowClock}</p>
        </div>
        <button type="button" className={`sync-pill sync-${syncStatus}`} onClick={() => setTab('backup')}>
          {syncStatus === 'ok' ? '☁ מסונכרן' : syncStatus === 'connecting' ? '☁ מתחבר…' : syncStatus === 'error' ? '☁ שגיאה' : '☁ מקומי'}
        </button>
        {euroCount > 0 && <span className="badge badge-danger">🚨 {euroCount} יורו</span>}
      </header>

      <nav>
        <button className={tab === 'weekly' ? 'active' : ''} onClick={() => setTab('weekly')}>
          לוח שבועי
        </button>
        <button className={tab === 'route' ? 'active' : ''} onClick={() => setTab('route')}>
          מסלול
        </button>
        <button className={tab === 'branches' ? 'active' : ''} onClick={() => setTab('branches')}>
          סניפים
        </button>
        <button className={tab === 'backup' ? 'active' : ''} onClick={() => setTab('backup')}>
          גיבוי
        </button>
      </nav>

      <main>
        {editingBranch && (
          <div className="card modal-card">
            <h2>{isAddingNew ? 'הוספת סניף חדש' : `עריכת סניף: ${editingBranch.name}`}</h2>
            <form onSubmit={saveEditedBranch}>
              <label>
                שם הסניף
                <input
                  required
                  value={editingBranch.name}
                  onChange={(e) => setEditingBranch({ ...editingBranch, name: e.target.value })}
                  placeholder="לדוגמה: זול סטוק צפת"
                />
              </label>
              <div className="grid-2">
                <label>
                  רשת
                  <input
                    required
                    value={editingBranch.chain}
                    onChange={(e) => setEditingBranch({ ...editingBranch, chain: e.target.value })}
                  />
                </label>
                <label>
                  עיר
                  <input
                    required
                    value={editingBranch.city}
                    onChange={(e) => setEditingBranch({ ...editingBranch, city: e.target.value })}
                  />
                </label>
              </div>
              <label>
                כתובת מדויקת לפריקה
                <input
                  value={editingBranch.address}
                  onChange={(e) => setEditingBranch({ ...editingBranch, address: e.target.value })}
                  placeholder="רחוב, מספר, רמפה / שער פריקה"
                />
              </label>
              <div style={{ margin: '-4px 0 8px' }}>
                <a
                  className="btn btn-xs"
                  href={addressSearchLink(editingBranch)}
                  target="_blank"
                  rel="noreferrer"
                >
                  🔍 חפש כתובת בגוגל
                </a>
                {editingBranch.addressSource && (
                  <small style={{ marginInlineStart: 8, color: '#64748b' }}>מקור: {editingBranch.addressSource}</small>
                )}
              </div>
              <div className="grid-2">
                <label>
                  טלפון מחסן / סניף
                  <input
                    value={editingBranch.phone}
                    onChange={(e) => setEditingBranch({ ...editingBranch, phone: e.target.value })}
                    placeholder="050-0000000"
                  />
                </label>
                <label>
                  שעת פתיחה
                  <input
                    type="time"
                    value={editingBranch.opening || '08:00'}
                    onChange={(e) => setEditingBranch({ ...editingBranch, opening: e.target.value })}
                  />
                </label>
              </div>
              <div className="grid-2">
                <label>
                  יום חלוקה קבוע
                  <select
                    value={editingBranch.day}
                    onChange={(e) =>
                      setEditingBranch({ ...editingBranch, day: e.target.value as DayCode })
                    }
                  >
                    <option value="א">ראשון (א׳)</option>
                    <option value="ב">שני (ב׳)</option>
                    <option value="ג">שלישי (ג׳)</option>
                    <option value="ד">רביעי (ד׳)</option>
                    <option value="ה">חמישי (ה׳)</option>
                  </select>
                </label>
                <label>
                  האם הסניף צריך סדרן?
                  <select
                    value={editingBranch.needsMerchandiser ? 'yes' : 'no'}
                    onChange={(e) =>
                      setEditingBranch({
                        ...editingBranch,
                        needsMerchandiser: e.target.value === 'yes',
                      })
                    }
                  >
                    <option value="no">לא — ללא סדרן</option>
                    <option value="yes">כן — צריך סדרן בסניף</option>
                  </select>
                </label>
              </div>

              <label className="checkbox-row euro-highlight">
                <input
                  type="checkbox"
                  checked={editingBranch.requiresEuroPallet}
                  onChange={(e) =>
                    setEditingBranch({ ...editingBranch, requiresEuroPallet: e.target.checked })
                  }
                />
                <span>
                  <b>🚨 קריטי: חייב משטח יורו בלבד (80×120)</b>
                  <br />
                  <small>משטח רגיל לא נכנס במעלית או בדלת! יציג אזהרה אדומה בולטת בהזמנות ובקו</small>
                </span>
              </label>

              <label className="checkbox-row early-highlight">
                <input
                  type="checkbox"
                  checked={editingBranch.earlyDropoff}
                  onChange={(e) =>
                    setEditingBranch({ ...editingBranch, earlyDropoff: e.target.checked })
                  }
                />
                <span>
                  <b>🟢 השארה מוקדמת בלי חתימה על תעודת משלוח</b>
                  <br />
                  <small>הסוכן ישבץ סניף זה בתחילת הבוקר לפני הפתיחה</small>
                </span>
              </label>

              <label className="checkbox-row returns-highlight">
                <input
                  type="checkbox"
                  checked={editingBranch.hasReturns}
                  onChange={(e) =>
                    setEditingBranch({ ...editingBranch, hasReturns: e.target.checked })
                  }
                />
                <span>
                  <b>🔄 יש החזרות לקחת מהסניף</b>
                  <br />
                  <small>תזכורת בולטת להעמיס החזרות חזרה למשאית</small>
                </span>
              </label>

              {editingBranch.hasReturns && (
                <label>
                  פירוט החזרות לקחת
                  <input
                    value={editingBranch.returnsNote}
                    onChange={(e) =>
                      setEditingBranch({ ...editingBranch, returnsNote: e.target.value })
                    }
                    placeholder="לדוגמה: 3 קרטונים פגומים + משטח ריק"
                  />
                </label>
              )}

              <div className="grid-2">
                <label>
                  אזור חלוקה
                  <select
                    value={editingBranch.zone || ''}
                    onChange={(e) =>
                      setEditingBranch({ ...editingBranch, zone: (e.target.value || undefined) as ZoneId | undefined })
                    }
                  >
                    <option value="">אוטומטי ({ZONES.find((z) => z.id === zoneOfCity(editingBranch.city))?.label})</option>
                    {ZONES.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  סדר עדיפות בקו (0 = רגיל)
                  <input
                    type="number"
                    min={0}
                    value={editingBranch.priority}
                    onChange={(e) => setEditingBranch({ ...editingBranch, priority: Number(e.target.value) || 0 })}
                  />
                </label>
              </div>

              <label>
                הערות פריקה / שער / איש קשר
                <input
                  value={editingBranch.note}
                  onChange={(e) => setEditingBranch({ ...editingBranch, note: e.target.value })}
                  placeholder="לדוגמה: לפרוק ברמפה אחורית"
                />
              </label>

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button type="submit" className="btn btn-gold" style={{ flex: 1 }}>
                  שמור בזיכרון ✔
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEditingBranch(null);
                    setIsAddingNew(false);
                    setConfirmDelete(false);
                  }}
                >
                  ביטול
                </button>
              </div>
              {!isAddingNew && (
                <div style={{ marginTop: 12 }}>
                  {!confirmDelete ? (
                    <button type="button" className="btn btn-del btn-sm" onClick={() => setConfirmDelete(true)}>
                      🗑️ מחק סניף
                    </button>
                  ) : (
                    <div className="live-match-box">
                      <div>למחוק את <b>{editingBranch.name}</b> וגם את ההזמנות שלו? אי אפשר לבטל.</div>
                      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => deleteBranchById(editingBranch.id)}>
                          כן, מחק
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(false)}>
                          לא
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </form>
          </div>
        )}

        {tab === 'weekly' && (
          <div>
            <form className="card quick-add" onSubmit={handleAddIncomingOrder}>
              <div className="qa-row">
                <input
                  value={orderBranchInput}
                  onChange={(e) => {
                    setOrderBranchInput(e.target.value);
                    setPickedBranchId(null);
                    setOrderCityInput('');
                  }}
                  placeholder="חפש: רשת, עיר או כתובת…"
                  autoComplete="off"
                />
                <div className="stepper">
                  <button type="button" onClick={() => setOrderPalletsInput(Math.max(1, orderPalletsInput - 1))}>−</button>
                  <b>{orderPalletsInput}</b>
                  <button type="button" onClick={() => setOrderPalletsInput(orderPalletsInput + 1)}>+</button>
                </div>
                <button type="submit" className="btn btn-gold">הוסף</button>
              </div>
              <div className="qa-chains">
                {orderChains.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip ${orderChain === c ? 'on' : ''}`}
                    onClick={() => {
                      setOrderChain(orderChain === c ? '' : c);
                      setPickedBranchId(null);
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {orderResults.length > 0 && (
                <div className="qa-results">
                  <div className="qa-count">{orderResults.length} סניפים — בחר אחד</div>
                  {orderResults.slice(0, 60).map((b) => (
                    <button key={b.id} type="button" className="qa-item" onClick={() => pickOrderBranch(b)}>
                      <b>{b.name}</b>
                      <span>{b.city}{b.address ? ` • ${b.address}` : ''}</span>
                      <em>{DAY_SHORT_LABELS[b.day]}</em>
                    </button>
                  ))}
                  {orderResults.length > 60 && <div className="qa-count">מוצגים 60 — הקלד עיר לצמצום</div>}
                </div>
              )}
              {matchedOrderBranch ? (
                <div className="qa-hint">
                  ישובץ ליום <b>{DAY_SHORT_LABELS[matchedOrderBranch.day]}</b> • {ZONES.find((z) => z.id === zoneOfBranch(matchedOrderBranch))?.label}
                </div>
              ) : (
                orderBranchInput.trim().length > 1 && (
                  <div className="qa-hint">
                    סניף חדש: כתוב גם עיר ואשבץ ליום לפי האזור
                    <input
                      value={orderCityInput}
                      onChange={(e) => setOrderCityInput(e.target.value)}
                      placeholder="עיר"
                    />
                  </div>
                )
              )}
              {lastAssignedMsg && <div className="assigned-toast">{lastAssignedMsg}</div>}
            </form>

            <div className="card zone-matrix">
              <div className="zm-row zm-head">
                <span className="zm-zone">אזור</span>
                {DAYS_LIST.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`zm-day ${selectedDay === d ? 'on' : ''}`}
                    onClick={() => handleDayChange(d)}
                  >
                    {DAY_SHORT_LABELS[d]}
                  </button>
                ))}
              </div>
              {ZONES.map((z) => (
                <div key={z.id} className="zm-row">
                  <span className="zm-zone">{z.label}</span>
                  {DAYS_LIST.map((d) => {
                    const os = weeklyOrders.filter(
                      (o) => o.day === d && zoneOfBranch(branches.find((b) => b.id === o.branchId) || { city: o.city, zone: undefined }) === z.id
                    );
                    const pl = os.reduce((sum, o) => sum + o.pallets, 0);
                    return os.length > 0 ? (
                      <button
                        key={d}
                        type="button"
                        className={`zm-cell has ${selectedDay === d ? 'on' : ''}`}
                        onClick={() => handleDayChange(d)}
                      >
                        <b>{os.length}</b>
                        <small>{pl} מש׳</small>
                      </button>
                    ) : (
                      <span key={d} className="zm-cell" />
                    );
                  })}
                </div>
              ))}
              <div className="zm-row zm-total">
                <span className="zm-zone">סה״כ משטחים</span>
                {DAYS_LIST.map((d) => {
                  const pl = weeklyOrders.filter((o) => o.day === d).reduce((sum, o) => sum + o.pallets, 0);
                  return (
                    <span key={d} className={`zm-cell ${pl > 10 ? 'over' : ''}`}>
                      <b>{pl || ''}</b>
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="plan-note">
              <span>א צפון • ב גוש דן + שרון • ג דרום רחוק • ד דרום קרוב + ירושלים • ה שפלה (חמישי בלי דרום וירושלים)</span>
              <button type="button" className="btn btn-xs" onClick={applyZonePlan}>שבץ מחדש לפי התוכנית</button>
            </div>

            <div className="day-detail">
              {(() => {
                const dayOs = weeklyOrders.filter((o) => o.day === selectedDay);
                const ws: string[] = [];
                if (dayOs.length > 10) ws.push(`⚠ ${dayOs.length} הזמנות ביום — יותר מ־10 עצירות. העבר חלק ליום אחר או הוסף משאית קבלן.`);
                if (selectedDay === 'ה') {
                  const bad = dayOs.filter((o) => ['south', 'far', 'jer'].includes(zoneOfBranch(branches.find((b) => b.id === o.branchId) || { city: o.city, zone: undefined })));
                  if (bad.length) ws.push(`⚠ חמישי: לא שולחים דרום וירושלים — ${bad.map((o) => o.branchName).join(', ')}`);
                }
                return ws.map((w) => <div key={w} className="rh-warn">{w}</div>);
              })()}
              <div className="dd-head">
                <h2>
                  יום {DAY_SHORT_LABELS[selectedDay]} • {weeklyOrders.filter((o) => o.day === selectedDay).length} הזמנות •{' '}
                  {weeklyOrders.filter((o) => o.day === selectedDay).reduce((sum, o) => sum + o.pallets, 0)} משטחים
                </h2>
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  onClick={() => {
                    setOnlyActiveToday(true);
                    setTab('route');
                  }}
                >
                  סדר מסלול ➔
                </button>
              </div>
              {weeklyOrders.filter((o) => o.day === selectedDay).length === 0 && (
                <div className="live-match-box">אין הזמנות ליום הזה. הוסף הזמנה למעלה, והיא תשובץ ליום הקבוע של הסניף.</div>
              )}
              {ZONES.map((z) => {
                const zoneOrders = weeklyOrders.filter(
                  (o) =>
                    o.day === selectedDay &&
                    zoneOfBranch(branches.find((b) => b.id === o.branchId) || { city: o.city, zone: undefined }) === z.id
                );
                if (zoneOrders.length === 0) return null;
                const zp = zoneOrders.reduce((sum, o) => sum + o.pallets, 0);
                return (
                  <section key={z.id} className="zone-block">
                    <div className="zone-head">
                      <b>{z.label}</b>
                      <small>
                        {zoneOrders.length} הזמנות • {palletsText(zp)}
                      </small>
                    </div>
                    <div className="day-body">
                      {zoneOrders.map((ord) => {
                                const branchInfo = branches.find((b) => b.id === ord.branchId);
                                const isEuro = Boolean(branchInfo?.requiresEuroPallet);
                                const isMerch = Boolean(branchInfo?.needsMerchandiser);
                                const isEarly = Boolean(branchInfo?.earlyDropoff);
                                const hasRet = ord.hasReturns || Boolean(branchInfo?.hasReturns);

                                return (
                                  <div
                                    key={ord.id}
                                    className={`week-order-card ${isEuro ? 'card-euro-border' : ''} ${
                                      ord.delivered ? 'stop-done' : ''
                                    }`}
                                  >
                                    <div className="week-order-title">
                                      <b>{ord.branchName}</b>
                                      <span className="pallet-pill">{ord.pallets} מש׳</span>
                                    </div>
                                    <div className="week-order-city">{ord.city}</div>

                                    {isEuro && (
                                      <div className="euro-critical-mini">
                                        🚨 חובה משטח יורו! (מעלית/דלת)
                                      </div>
                                    )}

                                    <div className="tag-row">
                                      <span className={`tag ${isMerch ? 'tag-merch' : 'tag-neutral'}`}>
                                        {isMerch ? '👷 סדרן: כן' : 'סדרן: לא'}
                                      </span>
                                      {hasRet && (
                                        <span className="tag tag-returns">🔄 יש החזרות</span>
                                      )}
                                      {isEarly && (
                                        <span className="tag tag-early">🟢 בלי חתימה</span>
                                      )}
                                    </div>

                                    {ord.dueDate && (
                                      <div className="tag tag-end" style={{ marginTop: 4 }}>
                                        📅 נדחה לתאריך {formatDueDate(ord.dueDate)}
                                      </div>
                                    )}
                                    {branchInfo && branchInfo.day !== ord.day && !ord.dueDate && (
                                      <div className="tag tag-start" style={{ marginTop: 4 }}>
                                        הועבר (יום קבוע: {DAY_SHORT_LABELS[branchInfo.day]})
                                      </div>
                                    )}
                                    {ord.returnsNote && (
                                      <div className="mini-note">🔄 {ord.returnsNote}</div>
                                    )}
                                    {ord.orderNote && (
                                      <div className="mini-note">📝 {ord.orderNote}</div>
                                    )}

                                    <div className="order-move-row">
                                      <select
                                        className="order-day-select"
                                        aria-label="שנה יום הזמנה"
                                        value={ord.day}
                                        onChange={(e) => changeOrderDay(ord.id, e.target.value as DayCode)}
                                      >
                                        {DAYS_LIST.map((dd) => (
                                          <option key={dd} value={dd}>
                                            יום {DAY_SHORT_LABELS[dd]}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        className="btn btn-xs"
                                        onClick={() => {
                                          setPostponingId(postponingId === ord.id ? '' : ord.id);
                                          setPostponeDate(ord.dueDate || '');
                                          setPostponeErr('');
                                        }}
                                      >
                                        📅 דחה לתאריך
                                      </button>
                                      {branchInfo && (branchInfo.day !== ord.day || ord.dueDate) && (
                                        <button
                                          type="button"
                                          className="btn btn-xs"
                                          onClick={() => resetOrderDay(ord.id, branchInfo.day)}
                                        >
                                          ↩ ליום הקבוע
                                        </button>
                                      )}
                                    </div>
                                    {postponingId === ord.id && (
                                      <div className="postpone-box">
                                        <label>
                                          הסניף רוצה לקבל בתאריך:
                                          <input
                                            type="date"
                                            value={postponeDate}
                                            onChange={(e) => setPostponeDate(e.target.value)}
                                          />
                                        </label>
                                        {postponeErr && <div className="postpone-err">{postponeErr}</div>}
                                        <button type="button" className="btn btn-gold btn-xs" onClick={() => applyPostpone(ord.id)}>
                                          שמור ושבץ ליום המתאים
                                        </button>
                                      </div>
                                    )}

                                    <div className="week-order-actions">
                                      <button
                                        type="button"
                                        className={`btn btn-xs ${ord.delivered ? 'btn-done' : ''}`}
                                        onClick={() => toggleOrderDelivered(ord.id, ord.branchId)}
                                      >
                                        {ord.delivered ? '✔ נפרק' : 'סמן נפרק'}
                                      </button>
                                      {branchInfo && (
                                        <button
                                          type="button"
                                          className="btn btn-xs"
                                          onClick={() => {
                                            setIsAddingNew(false);
                                            setEditingBranch(branchInfo);
                                          }}
                                        >
                                          ✏️
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="btn btn-xs btn-del"
                                        onClick={() => removeWeeklyOrder(ord.id, ord.branchId)}
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                    </div>
                  </section>
                );
              })}
            </div>

            <details className="add-orders" open={weeklyOrders.length === 0}>
              <summary>📲 הדבקה מוואטסאפ (כמה הזמנות ביחד)</summary>
              <div className="card wa-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2>📲 הדבקה מהירה מהוואטסאפ</h2>
                {waRawText && (
                  <button type="button" className="btn btn-xs" onClick={() => setWaRawText('')}>
                    נקה תיבה
                  </button>
                )}
              </div>
              <p style={{ fontSize: 13, color: '#334155', margin: '0 0 8px' }}>
                העתק הודעה שלמה מהוואטסאפ והדבק כאן — המערכת תזהה לבד כל סניף, עיר, משטחים והחזרות
                ותשבץ לטבלה:
              </p>
              <textarea
                className="wa-textarea"
                rows={4}
                value={waRawText}
                onChange={(e) => setWaRawText(e.target.value)}
                placeholder={`לדוגמה (הדבק כאן):\nזול סטוק צפת 2 משטחים\nמקס סטוק עפולה - 3 מש׳ + החזרות\nבום באר שבע קניון הנגב 4\nזול סטוק מעלות (החזרות: 2 קרטונים)`}
              />

              {waIgnoredCount > 0 && (
                <div className="live-match-box">
                  ⚠️ {waIgnoredCount} שורות בלי עיר או סניף מוכר לא ישובצו. כדי לשבץ אותן, הוסף את שם העיר בשורה.
                </div>
              )}
              {waValidLines.length > 0 && (
                <div className="wa-preview-list">
                  <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6, color: '#0a1a3a' }}>
                    זוהו {waValidLines.length} הזמנות מוכנות לשיבוץ:
                  </div>
                  {waValidLines.map((item, i) => (
                    <div
                      key={i}
                      className={`wa-preview-row ${
                        item.matchedBranch?.requiresEuroPallet ? 'card-euro-border' : ''
                      }`}
                    >
                      <div style={{ flex: 1 }}>
                        <b>{item.branchName}</b> ({item.city}) •{' '}
                        <span className="badge">יום {DAY_SHORT_LABELS[item.day]}</span> •{' '}
                        <b>{item.pallets} מש׳</b>
                        {item.isNewBranch && (
                          <span className="tag tag-start" style={{ marginRight: 6 }}>
                            סניף חדש
                          </span>
                        )}
                        {item.matchedBranch?.requiresEuroPallet && (
                          <div className="euro-critical-mini" style={{ marginTop: 4 }}>
                            🚨 חובה משטח יורו בלבד! (80×120)
                          </div>
                        )}
                        {item.hasReturns && (
                          <span className="tag tag-returns" style={{ marginRight: 6 }}>
                            🔄 החזרות {item.returnsNote ? `(${item.returnsNote})` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn btn-done"
                    style={{ width: '100%', marginTop: 8, fontSize: 14 }}
                    onClick={commitWhatsAppOrders}
                  >
                    ✔ שבץ את כל {waValidLines.length} ההזמנות לטבלה
                  </button>
                </div>
              )}

              {lastAssignedMsg && <div className="assigned-toast">{lastAssignedMsg}</div>}
            </div>
            </details>

            {weeklyOrders.length > 0 && (
              <button type="button" className="btn btn-sm btn-del" style={{ marginTop: 12 }} onClick={clearWeeklyOrders}>
                נקה את כל הזמנות השבוע
              </button>
            )}
          </div>
        )}

        {tab === 'route' && (
          <div>
            <div className="day-chips">
              {DAYS_LIST.map((d) => (
                <button key={d} type="button" className={`day-chip ${selectedDay === d ? 'on' : ''}`} onClick={() => handleDayChange(d)}>
                  {DAY_SHORT_LABELS[d]}
                  <small>{weeklyOrders.filter((o) => o.day === d).length}</small>
                </button>
              ))}
            </div>
            <div className="route-hero">
              <div className="rh-summary">
                {stopsWithEta.length > 0
                  ? `סיום בשעה ${routeTotals.endTime} • ${stopsText(stopsWithEta.length)} • ${routeTotals.km} ק״מ`
                  : 'אין עצירות'}
              </div>
              <div className="rh-title">יום {DAY_SHORT_LABELS[selectedDay]}</div>
              {routeWarnings.map((w) => (
                <div key={w} className="rh-warn">{w}</div>
              ))}
              {suggestedDeparture && (
                <div className="rh-warn rh-tip">
                  ⏰ {stopsWithEta[0].branch.name} פותח ב־{stopsWithEta[0].branch.opening || '08:00'} — ביציאה ב־{departureTime} תחכה שם {stopsWithEta[0].waitMins} דק׳.
                  <button type="button" className="btn btn-xs" onClick={() => setDepartureTime(suggestedDeparture)}>
                    צא ב־{suggestedDeparture} (אותה שעת סיום)
                  </button>
                </div>
              )}
              {stopsWithEta.length > 1 && (
                <div className="rh-mode">{roadMode === 'real' ? '🛣️ זמני נסיעה לפי כבישים אמיתיים' : '📐 זמני נסיעה משוערים (אין חיבור למפת כבישים)'}</div>
              )}
              <RouteMap
                showLine
                points={stopsWithEta.map(({ branch: b }, idx) => ({
                  id: b.id,
                  label: b.name,
                  city: b.city,
                  num: idx + 1,
                  color: b.requiresEuroPallet ? '#dc2626' : b.earlyDropoff ? '#16a34a' : '#0a1a3a',
                }))}
              />
              {stopsWithEta.length === 0 && (
                <div className="rh-empty">
                  אין תחנות בקו הזה. {onlyActiveToday ? 'לא שובצו הזמנות ליום הזה, אפשר לעבור ל"כל סניפי היום".' : 'אין סניפים ליום הזה.'}
                </div>
              )}
              {stopsWithEta.length > 0 && (
                <div className="tl">
                  <div className="tl-row tl-start">
                    <div className="tl-badge tl-home">🏠</div>
                    <div className="tl-body"><b>קצרין</b><small>נקודת יציאה</small></div>
                    <div className="tl-time">{departureTime}</div>
                  </div>
                  {stopsWithEta.map(({ branch: b, distFromPrevKm, eta, arriveAt, waitMins, arrivesBeforeOpen, dayOffset }, idx) => {
                    const open = openStopId === b.id;
                    return (
                      <div key={b.id} className={`tl-item ${b.delivered ? 'tl-done' : ''} ${open ? 'tl-open' : ''}`}>
                        <div className="tl-row" onClick={() => setOpenStopId(open ? null : b.id)}>
                          <div className={`tl-badge ${b.requiresEuroPallet ? 'tl-euro' : b.earlyDropoff ? 'tl-early' : ''}`}>
                            {b.delivered ? '✔' : `A${idx + 1}`}
                          </div>
                          <div className="tl-body">
                            <b>{b.name}</b>
                            <small>{b.address ? b.address : 'חסרה כתובת'} • {b.city}</small>
                            <div className="tl-tags">
                              {b.stopType === 'pickup' && <span>⬆ איסוף</span>}
                              {b.stopPosition === 'first' && <span>📌 ראשונה</span>}
                              {b.stopPosition === 'last' && <span>📌 אחרונה</span>}
                              {b.arriveFrom && <span>🕐 מ-{b.arriveFrom}</span>}
                              {b.requiresEuroPallet && <span>🚨 יורו</span>}
                              {b.earlyDropoff && <span>🟢 השארה</span>}
                              {b.needsMerchandiser && <span>👷 סדרן</span>}
                              {b.hasReturns && <span>🔄 החזרות</span>}
                              {b.pallets > 0 && <span>📦 {b.pallets}</span>}
                              {arrivesBeforeOpen && <span className="tl-warn">⏳ המתנה {waitMins} דק׳</span>}
                            </div>
                          </div>
                          <div className="tl-time">
                            {eta}
                            <small>{dayOffset > 0 ? 'למחרת' : `+${distFromPrevKm} ק״מ`}</small>
                          </div>
                        </div>
                        {open && (
                          <div className="tl-detail">
                            {b.requiresEuroPallet && (
                              <div className="euro-critical-banner">
                                🚨 חובה משטח יורו בלבד (80×120) — משטח רגיל לא נכנס!
                              </div>
                            )}
                            <div className="stop-meta">
                              {b.phone ? <>טל׳ <bdi dir="ltr">{b.phone}</bdi> • </> : null}
                              {b.earlyDropoff
                                ? 'השארה מוקדמת בלי חתימה'
                                : arrivesBeforeOpen
                                ? `מגיע ${arriveAt}, ממתין לפתיחה/חתימה עד ${eta}`
                                : `פתוח בהגעה (נפתח ב-${b.opening})`}
                            </div>
                            <div className="stop-edit">
                              <div className="se-row"><span>סוג</span>
                                <div className="seg">
                                  <button type="button" className={b.stopType !== 'pickup' ? 'on' : ''} onClick={() => patchBranch(b.id, { stopType: 'delivery' })}>מסירה</button>
                                  <button type="button" className={b.stopType === 'pickup' ? 'on' : ''} onClick={() => patchBranch(b.id, { stopType: 'pickup' })}>איסוף</button>
                                </div>
                              </div>
                              <div className="se-row"><span>משטחים</span>
                                <div className="stepper">
                                  <button type="button" onClick={() => setBranchPallets(b.id, Math.max(0, (b.pallets || 0) - 1))}>−</button>
                                  <b>{b.pallets || 0}</b>
                                  <button type="button" onClick={() => setBranchPallets(b.id, (b.pallets || 0) + 1)}>+</button>
                                </div>
                              </div>
                              <div className="se-row"><span>סידור</span>
                                <div className="seg">
                                  {([['first', 'ראשונה'], ['auto', 'אוטומטי'], ['last', 'אחרונה']] as const).map(([v, t]) => (
                                    <button key={v} type="button" className={(b.stopPosition || 'auto') === v ? 'on' : ''} onClick={() => patchBranch(b.id, { stopPosition: v })}>{t}</button>
                                  ))}
                                </div>
                              </div>
                              <div className="se-row"><span>שעת הגעה</span>
                                <div className="se-inline">
                                  <input type="time" value={b.arriveFrom || ''} onChange={(e) => patchBranch(b.id, { arriveFrom: e.target.value })} />
                                  {b.arriveFrom ? <button type="button" onClick={() => patchBranch(b.id, { arriveFrom: '' })}>בכל עת</button> : <em>בכל עת</em>}
                                </div>
                              </div>
                              <div className="se-row"><span>משך עצירה</span>
                                <select value={b.stopMinutes || 15} onChange={(e) => patchBranch(b.id, { stopMinutes: Number(e.target.value) })}>
                                  {[5, 10, 15, 20, 25, 30, 45, 60, 90].map((m) => (<option key={m} value={m}>{m} דק׳</option>))}
                                </select>
                              </div>
                              <textarea className="se-note" placeholder="הוספת הערות" value={b.note} onChange={(e) => patchBranch(b.id, { note: e.target.value })} />
                            </div>
                            {b.hasReturns && b.returnsNote && (
                              <div className="returns-box">🔄 <b>החזרות:</b> {b.returnsNote}</div>
                            )}
                            <div className="stop-actions">
                              <a className="btn btn-gold btn-sm" href={buildWazeLinkForBranch(b)} target="_blank" rel="noreferrer">Waze</a>
                              <a className="btn btn-sm" href={buildGoogleMapsLinkForBranch(b)} target="_blank" rel="noreferrer">Maps</a>
                              <button type="button" className={`btn btn-sm ${b.hasReturns ? 'btn-returns' : ''}`} onClick={() => toggleBranchFlag(b.id, 'hasReturns')}>
                                {b.hasReturns ? '🔄 החזרות: כן' : '+ החזרות'}
                              </button>
                              <button type="button" className="btn btn-sm" onClick={() => { setIsAddingNew(false); setEditingBranch(b); }}>
                                ✏️ ערוך
                              </button>
                              <button type="button" className={`btn btn-sm ${b.delivered ? 'btn-done' : ''}`} onClick={() => toggleBranchFlag(b.id, 'delivered')}>
                                {b.delivered ? '✔ נפרק' : 'נפרק'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div className="tl-row tl-start">
                    <div className="tl-badge tl-home">🏠</div>
                    <div className="tl-body"><b>חזרה לקצרין</b><small>{routeTotals.km} ק״מ בסך הכל</small></div>
                    <div className="tl-time">{routeTotals.endTime}</div>
                  </div>
                </div>
              )}
            </div>
            {stopsWithEta.length > 0 && (
              <div className="route-bar">
                <div className="rb-time">
                  <b>{routeTotals.durationText}</b>
                  <small>📦 {palletsText(totalPalletsInRoute)}</small>
                </div>
                <a className="btn btn-gold" href={mapsRouteLink} target="_blank" rel="noreferrer">🗺️ נווט</a>
                <button type="button" className="btn btn-done" onClick={() => setWaSheet(true)}>💬 וואטסאפ</button>
              </div>
            )}
            {waSheet && stopsWithEta.length > 0 && (
              <div className="wa-sheet-bg" onClick={() => setWaSheet(false)}>
                <div className="wa-sheet" onClick={(e) => e.stopPropagation()}>
                  <h3>שליחה בוואטסאפ — יום {DAY_SHORT_LABELS[selectedDay]}</h3>
                  <a
                    className="btn btn-done"
                    href={`https://wa.me/?text=${encodeURIComponent(whatsAppRouteText)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => {
                      copyText(whatsAppRouteText);
                      setWaSheet(false);
                    }}
                  >
                    🚛 שלח קו לנהג
                  </a>
                  <a
                    className="btn"
                    href={`https://wa.me/?text=${encodeURIComponent(merchText)}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => {
                      copyText(merchText);
                      setWaSheet(false);
                    }}
                  >
                    👷 שלח לקבוצת הסדרנים
                  </a>
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      await copyText(whatsAppRouteText);
                      setWaSheet(false);
                      setCopiedRouteToast('✅ הקו הועתק — אפשר להדביק בכל קבוצה');
                      setTimeout(() => setCopiedRouteToast(''), 4000);
                    }}
                  >
                    📋 רק להעתיק את הקו
                  </button>
                  <pre className="wa-preview">{whatsAppRouteText}</pre>
                  <button type="button" className="btn btn-sm" onClick={() => setWaSheet(false)}>סגור</button>
                </div>
              </div>
            )}
            {copiedRouteToast && <div className="assigned-toast route-toast">{copiedRouteToast}</div>}
            <details className="route-settings">
              <summary>⚙ הגדרות קו: יום, שעת יציאה, התחלה וסיום</summary>
            <div className="card">
              <h2>סוכן חכם - תכנון קו מקצרין</h2>
              <div className="grid-2">
                <label>
                  יום חלוקה
                  <select
                    value={selectedDay}
                    onChange={(e) => handleDayChange(e.target.value as DayCode)}
                  >
                    <option value="א">ראשון - צפון</option>
                    <option value="ב">שני - גוש דן + שרון</option>
                    <option value="ג">שלישי - דרום רחוק</option>
                    <option value="ד">רביעי - דרום קרוב + ירושלים</option>
                    <option value="ה">חמישי - שפלה (בלי דרום וירושלים)</option>
                  </select>
                </label>
                <label>
                  שעת יציאה מקצרין
                  <input
                    type="time"
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value)}
                  />
                </label>
              </div>

              <div className="filter-pills">
                <button
                  type="button"
                  className={!onlyActiveToday ? 'pill active' : 'pill'}
                  onClick={() => setOnlyActiveToday(false)}
                >
                  כל סניפי היום ({dayBranchesAll.length})
                </button>
                <button
                  type="button"
                  className={onlyActiveToday ? 'pill active' : 'pill'}
                  onClick={() => setOnlyActiveToday(true)}
                >
                  רק הזמנות משובצות ({activeDayCount})
                </button>
              </div>

              <div className="grid-2" style={{ marginTop: 8 }}>
                <label>
                  נקודת התחלה
                  <select value={customStartId} onChange={(e) => setCustomStartId(e.target.value)}>
                    <option value="">🤖 בחירה חכמה אוטומטית</option>
                    {branchesForRouting.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.earlyDropoff ? '(השארה בלי חתימה)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  נקודת סיום לפני חזרה לקצרין
                  <select value={customEndId} onChange={(e) => setCustomEndId(e.target.value)}>
                    <option value="">🤖 בחירה חכמה אוטומטית</option>
                    {branchesForRouting.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="agent-box">
                <div className="agent-title">🧠 המלצת הסוכן החכם לקו זה:</div>
                <div>
                  <b>התחלה:</b> {smartRoute.startReason}
                </div>
                <div>
                  <b>סיום:</b> {smartRoute.endReason}
                </div>
                <div className="agent-stats">
                  <span>📏 ~{smartRoute.totalKm} ק״מ</span>
                  <span>📦 {palletsText(totalPalletsInRoute)}</span>
                  {euroStopsInRoute > 0 && (
                    <span style={{ color: '#b91c1c' }}>🚨 {euroStopsInRoute} חובת יורו</span>
                  )}
                  {returnStopsInRoute > 0 && (
                    <span style={{ color: '#6d28d9' }}>🔄 {returnStopsInRoute} החזרות</span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                <a
                  className="btn btn-gold"
                  href={buildFullGoogleMapsRoute(smartRoute.ordered)}
                  target="_blank"
                  rel="noreferrer"
                >
                  🗺️ מסלול מלא ב-Maps
                </a>
                {smartRoute.ordered.length > 9 && (
                  <small style={{ flexBasis: '100%', color: '#64748b' }}>
                    Google Maps מקבל עד 9 תחנות: בקישור יופיעו 9 התחנות הראשונות מתוך {smartRoute.ordered.length}.
                  </small>
                )}
                {stopsWithEta.length > 0 && (
                  <>
                    <button type="button" className="btn btn-done" onClick={copyRouteToWhatsApp}>
                      📋 העתק קו לוואטסאפ
                    </button>
                    <a
                      className="btn"
                      href={`https://wa.me/?text=${encodeURIComponent(whatsAppRouteText)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      📲 שלח ישירות לוואטסאפ
                    </a>
                  </>
                )}
              </div>

            </div>

            </details>
          </div>
        )}

        {tab === 'branches' && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2>מאגר סניפים ({branches.length})</h2>
              <button type="button" className="btn btn-gold btn-sm" onClick={openNewBranchForm}>
                + סניף חדש
              </button>
            </div>

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="חפש סניף, עיר, רשת, כתובת או הערה..."
            />

            <div className="grid-2">
              <select value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}>
                <option value="all">כל הימים</option>
                <option value="א">ראשון - צפון</option>
                <option value="ב">שני - גוש דן + שרון</option>
                <option value="ג">שלישי - דרום רחוק</option>
                <option value="ד">רביעי - דרום קרוב + ירושלים</option>
                <option value="ה">חמישי - שפלה (בלי דרום וירושלים)</option>
              </select>
              <select value={chainFilter} onChange={(e) => setChainFilter(e.target.value)}>
                <option value="all">כל הרשתות</option>
                {chains.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="filter-pills" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={specialFilter === 'all' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('all')}
              >
                הכל ({branches.length})
              </button>
              <button
                type="button"
                className={specialFilter === 'euro' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('euro')}
              >
                🚨 חובה יורו ({euroCount})
              </button>
              <button
                type="button"
                className={specialFilter === 'early' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('early')}
              >
                🟢 בלי חתימה ({earlyCount})
              </button>
              <button
                type="button"
                className={specialFilter === 'merchandiser' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('merchandiser')}
              >
                👷 צריך סדרן ({merchandiserCount})
              </button>
              <button
                type="button"
                className={specialFilter === 'returns' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('returns')}
              >
                🔄 החזרות ({returnsCount})
              </button>
              <button
                type="button"
                className={specialFilter === 'noaddr' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('noaddr')}
              >
                📍 חסרה כתובת ({noAddrCount})
              </button>
            </div>

            <button type="button" className="btn btn-sm" style={{ marginBottom: 8 }} onClick={() => setShowBranchMap((v) => !v)}>
              {showBranchMap ? 'הסתר מפה' : '🗺️ הצג את הסניפים על המפה'}
            </button>
            {showBranchMap && (
              <RouteMap
                showLine={false}
                points={filteredBranches.map((b) => ({
                  id: b.id,
                  label: b.name,
                  city: b.city,
                  color:
                    { 'א': '#2563eb', 'ב': '#16a34a', 'ג': '#d97706', 'ד': '#7c3aed', 'ה': '#dc2626' }[b.day] || '#0a1a3a',
                }))}
              />
            )}
            {showBranchMap && (
              <div className="map-legend">
                <span style={{ color: '#2563eb' }}>● ראשון</span> <span style={{ color: '#16a34a' }}>● שני</span>{' '}
                <span style={{ color: '#d97706' }}>● שלישי</span> <span style={{ color: '#7c3aed' }}>● רביעי</span>{' '}
                <span style={{ color: '#dc2626' }}>● חמישי</span>
              </div>
            )}
            <p style={{ fontSize: 13, color: '#475569' }}>
              מציג {filteredBranches.length} סניפים • כל לחיצה נשמרת אוטומטית בזיכרון
            </p>

            {filteredBranches.map((b) => (
              <div
                key={b.id}
                className={`branch-item ${b.requiresEuroPallet ? 'branch-euro-item' : ''} ${
                  b.activeToday ? 'branch-active' : ''
                }`}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <b>{b.name}</b>
                    <span className="badge">יום {b.dayLabel}</span>
                  </div>

                  {b.requiresEuroPallet && (
                    <div className="euro-critical-banner">
                      🚨 קריטי: חייב משטח יורו בלבד (80×120) — מעלית / דלת צרה!
                    </div>
                  )}

                  <small>
                    פתיחה {b.opening}
                    {b.address ? ` • ${b.address}` : ' • חסרה כתובת'}
                    {b.phone ? <> • <bdi dir="ltr">{b.phone}</bdi></> : null}
                  </small>

                  <div className="tag-row" style={{ marginTop: 4 }}>
                    <span className={`tag ${b.needsMerchandiser ? 'tag-merch' : 'tag-neutral'}`}>
                      {b.needsMerchandiser ? '👷 סדרן: כן' : 'סדרן: לא'}
                    </span>
                    {b.earlyDropoff && <span className="tag tag-early">🟢 בלי חתימה</span>}
                    {b.hasReturns && <span className="tag tag-returns">🔄 יש החזרות</span>}
                    {!b.address.trim() && (
                      <a className="tag tag-end" href={addressSearchLink(b)} target="_blank" rel="noreferrer">
                        📍 חסרה כתובת — חפש
                      </a>
                    )}
                  </div>

                  {b.note && (
                    <div>
                      <small style={{ color: '#0f172a' }}>📝 {b.note}</small>
                    </div>
                  )}

                  <div className="branch-controls">
                    <button
                      type="button"
                      className={`btn btn-sm ${b.requiresEuroPallet ? 'btn-danger' : ''}`}
                      onClick={() => toggleBranchFlag(b.id, 'requiresEuroPallet')}
                    >
                      {b.requiresEuroPallet ? '🚨 חובה יורו!' : 'משטח רגיל'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${b.needsMerchandiser ? 'btn-merch' : ''}`}
                      onClick={() => toggleBranchFlag(b.id, 'needsMerchandiser')}
                    >
                      {b.needsMerchandiser ? '👷 סדרן: כן' : 'סדרן: לא'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${b.hasReturns ? 'btn-returns' : ''}`}
                      onClick={() => toggleBranchFlag(b.id, 'hasReturns')}
                    >
                      {b.hasReturns ? '🔄 החזרות: כן' : 'החזרות: לא'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${b.earlyDropoff ? 'btn-done' : ''}`}
                      onClick={() => toggleBranchFlag(b.id, 'earlyDropoff')}
                    >
                      {b.earlyDropoff ? '🟢 בלי חתימה' : 'חתימה רגילה'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${b.activeToday ? 'btn-gold' : ''}`}
                      onClick={() => toggleActiveToday(b.id)}
                    >
                      {b.activeToday ? '✔ בקו' : '+ לקו'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setIsAddingNew(false);
                        setEditingBranch(b);
                      }}
                    >
                      ✏️ ערוך
                    </button>
                    <span className="pallet-control">
                      משטחים:
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={b.pallets}
                        onChange={(e) => setBranchPallets(b.id, Number(e.target.value))}
                      />
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'backup' && (
          <div className="card sync-card">
            <h2>☁ סנכרון בין מכשירים</h2>
            <p>
              כך כל הסוכנים והנהגים רואים אותן הזמנות וסניפים. פותחים את האפליקציה בכל מכשיר ומקלידים
              את אותו קוד.
            </p>
            {syncCode ? (
              <>
                <div className="sync-code">
                  קוד סנכרון: <b dir="ltr">{syncCode}</b>
                </div>
                <div className="sync-state">
                  מצב: {syncStatus === 'ok' ? '🟢 מסונכרן' : syncStatus === 'connecting' ? '🟡 מתחבר' : '🔴 שגיאה'}
                </div>
                <button type="button" className="btn btn-sm" onClick={disconnectSync}>נתק מהענן</button>
              </>
            ) : (
              <>
                <input
                  dir="ltr"
                  value={syncInput}
                  onChange={(e) => setSyncInput(e.target.value)}
                  placeholder="הקלד קוד קיים, או צור חדש"
                />
                <div className="stop-actions">
                  <button type="button" className="btn btn-gold" onClick={() => connectSync(syncInput)}>התחבר</button>
                  <button type="button" className="btn" onClick={() => setSyncInput(makeSyncCode())}>צור קוד חדש</button>
                </div>
                <small>
                  שים לב: בהתחברות לקוד שכבר קיים, הנתונים מהענן יחליפו את הנתונים שבמכשיר הזה. את הקוד
                  אל תשתף עם מי שלא אמור לראות את ההזמנות.
                </small>
              </>
            )}
            {syncMsg && <div className="assigned-toast">{syncMsg}</div>}
          </div>
        )}

        {tab === 'backup' && (
          <div className="card">
            <h2>זיכרון חי וגיבוי נתונים</h2>
            <p>
              כל ההגדרות שאתה מעדכן בסניפים (חובת משטח יורו, סדרן כן/לא, החזרות, השארה מוקדמת בלי
              חתימה, כתובות וטלפונים) וכל ההזמנות בטבלת ראשון–חמישי נשמרים אוטומטית בזיכרון המכשיר.
            </p>
            <ul>
              <li>
                סניפים במאגר: <b>{branches.length}</b>
              </li>
              <li>
                סניפים שחייבים משטח יורו: <b>{euroCount}</b>
              </li>
              <li>
                סניפים שצריכים סדרן: <b>{merchandiserCount}</b>
              </li>
              <li>
                סניפים עם השארה מוקדמת בלי חתימה: <b>{earlyCount}</b>
              </li>
              <li>
                סניפים עם החזרות פעילות: <b>{returnsCount}</b>
              </li>
            </ul>
            <button type="button" className="btn btn-gold" onClick={exportJsonBackup}>
              ⬇️ הורד גיבוי JSON מלא
            </button>

            <button type="button" className="btn" style={{ marginInlineStart: 8 }} onClick={copyBackupToClipboard}>
              📋 העתק גיבוי ללוח
            </button>

            <hr style={{ margin: '16px 0', border: 0, borderTop: '1px solid #e2e8f0' }} />
            <h3 style={{ margin: '0 0 6px' }}>♻️ שחזור מגיבוי</h3>
            <p style={{ fontSize: 13, color: '#475569', margin: '0 0 8px' }}>
              בחר קובץ גיבוי, או הדבק את טקסט הגיבוי בתיבה. הסניפים וההזמנות הנוכחיים יוחלפו.
            </p>
            <label className="btn btn-done" style={{ cursor: 'pointer' }}>
              ⬆️ ייבא / שחזר גיבוי JSON
              <input type="file" accept="application/json,.json" onChange={importJsonBackup} style={{ display: 'none' }} />
            </label>
            <textarea
              id="backup-paste"
              rows={3}
              style={{ marginTop: 10 }}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="או הדבק כאן טקסט גיבוי JSON"
            />
            {pasteText.trim() && !pendingImport && (
              <button type="button" className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => parseBackupText(pasteText)}>
                בדוק את הגיבוי
              </button>
            )}
            {pendingImport && (
              <div className="live-match-box">
                <div>
                  לשחזר <b>{pendingImport.branches.length}</b> סניפים ו-<b>{pendingImport.orders.length}</b> הזמנות? הנתונים הנוכחיים יוחלפו.
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button type="button" className="btn btn-done btn-sm" onClick={confirmImport}>כן, שחזר</button>
                  <button type="button" className="btn btn-sm" onClick={() => setPendingImport(null)}>ביטול</button>
                </div>
              </div>
            )}
            {importMsg && (
              <div className="assigned-toast" style={importMsg.ok ? undefined : { background: '#fee2e2', color: '#991b1b', borderColor: '#fca5a5' }}>
                {importMsg.text}
              </div>
            )}
          </div>
        )}

        <footer>כל הזכויות שמורות לסטס זולין</footer>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
