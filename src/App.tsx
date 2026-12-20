import DispatchCopilot from './DispatchCopilot';
import { merchDays } from './merchandisers';
import DriverContactRow from './DriverContactRow';
import NoteScan from './NoteScan';
import { NotifyAllBar, NotifyButton, useNotifySent } from './LoadNotify';
import { belongsToDispatch, canChangeLoading } from './dispatchScope';
import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import branchesData from './branches.json';
import { evaluate, optimizeRoute, readyAt, type Leg, type LegFn } from './routeOptimizer';
import { useRoadLegs } from './roadLegs';
import { auditAddresses } from './addressAudit';
import { fixHastokModiin, HASTOK_AZRIELI_ID, HASTOK_EINAV_ID, mergeDuplicateBranches, moveOrdersOfMergedBranches, removeEmptyPlaceholders } from './branchFixes';
import { isShortMapsLink, parseGpsPoint } from './gpsInput';
import { localPhone } from './driverLinks';
import { agentForBranch, badZonePhones, cleanZoneAgents, zoneAgentsKey, zoneAgentsObject, type ZoneAgents } from './zoneAgents';
import { cleanPhotoLog, dayOfKey, expiredKeys, PHOTO_KEEP_DAYS, type PhotoEntry, type PhotoLog } from './photoLog';
import PhotoGallery from './PhotoGallery';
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
  /** whether the branch has a return note (תעודת החזרה) for the returns; absent = not said */
  returnDoc?: 'yes' | 'no';
  activeToday: boolean;
  delivered: boolean;
  addressSource?: string;
  zone?: ZoneId;
  stopType?: 'delivery' | 'pickup';
  stopPosition?: 'first' | 'auto' | 'last';
  stopMinutes?: number;
  arriveFrom?: string;
  supplierGps?: string;
  agentName?: string;
  agentPhone?: string;
  /** who gets the "delivery coordinated" WhatsApp at loading: storekeeper or branch manager */
  contactName?: string;
  contactPhone?: string;
  contactRole?: 'storekeeper' | 'manager';
  /** names this branch goes by on delivery notes, saved from a photographed note */
  aliases?: string[];
};

export type TruckId = 'main' | 'contractor' | 'van';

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
  // whether there is a return note (תעודת החזרה) for this order's returns; absent = not said
  returnDoc?: 'yes' | 'no';
  orderNote: string;
  delivered: boolean;
  dueDate?: string;
  // delivery run status (driver screen)
  status?: 'done' | 'failed';
  failReason?: string;
  statusAt?: string;
  // at a stop with returns, the driver's answer when he marked it delivered: took the returns or not
  retTaken?: 'yes' | 'no';
  loaded?: boolean;
  // which vehicle carries it: our truck, the contractor's truck or the contractor's van added for that day
  truck?: TruckId;
  // per-order overrides; absent means the branch's own setting
  merch?: boolean;
  early?: boolean;
  // Jerusalem orders wait for a special Jerusalem run until Stas picks its day
  jerHold?: boolean;
  // a south order the manager approved to go out on Thursday, as an exception
  thuOk?: boolean;
  // manual place in the route: "day:truck:position", so it only counts on the day and truck it was set for
  seq?: string;
  // sent with the Cheetah delivery company instead of a truck (usually a few cartons)
  cheetah?: boolean;
  cartons?: number;
  // key of the pallet photo taken at delivery (the picture itself lives in <code>/ph/<key>)
  photo?: string;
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

// return note (תעודת החזרה) on a returns mark: tap cycles not said -> יש -> אין -> יש
function nextReturnDoc(v?: 'yes' | 'no'): 'yes' | 'no' {
  return v === 'yes' ? 'no' : 'yes';
}
function returnDocLabel(v?: 'yes' | 'no'): string {
  return v === 'yes' ? '📄 יש תעודת החזרה' : v === 'no' ? '📄 אין תעודת החזרה' : '📄 תעודת החזרה?';
}

const BRANCHES_STORAGE_KEY = 'gada_branches_live_v5';

// The names Stas uses for some branches, so quick add finds them (by branch id)
const BRANCH_ALIASES: Record<string, string[]> = {
  'b-052': ['מקס קרית אליעזר', 'קרית אליעזר'], // מקס סטוק חיפה, רוטשילד 16
  'b-336': ['ביג מקס חיפה', 'חלוצי התעשייה'], // מקס סטוק קרית חיים, חלוצי התעשיה 71, חיפה
  'b-012': ['מקס פולג'], // מקס סטוק נתניה, בני גאון 5 (the name on its delivery notes)
  'b-338': ['מקס לב הפסגה', 'לב הפסגה', 'פסגת זאב'],
  'b-258': ['זול סטוק דווידקה', 'דווידקה'],
  'b-491': ['זול סטוק דווידקה', 'דווידקה'],
};

// Jerusalem run, in the order Stas has always driven it (Dec 11): in from the east on
// Route 90 to Mishor Adumim (early drop, and trucks over 7 tons can't climb Route 1 to
// Jerusalem 5:30-8:30), Ma'ale Adumim early, Talpiot early without a stamp, Davidka from
// about 7:30, Lev HaPisga (mall opens 7:00), then HaStock and Big Stock in Mevaseret.
// Whichever of these are on the run keep this order; other Jerusalem stops follow.
const JER_ROUTE_RANK: Record<string, number> = {
  'b-339': 1, // מקס סטוק מישור אדומים
  'b-548': 2, // הסטוק מעלה אדומים
  'b-204': 3, 'b-287': 3, // מקס סטוק תלפיות
  'b-258': 4, 'b-491': 4, // זול סטוק דוידקה
  'b-338': 5, // מקס סטוק לב הפסגה
  'b-547': 6, // הסטוק מבשרת ציון
  'b-292': 7, // ביג סטוק מבשרת ציון
};
const JER_FACTS_KEY = 'gada_jer_facts_v1';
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
  'ב': 'שני - מרכז + שרון',
  'ג': 'שלישי - דרום רחוק (באר שבע עד ערד)',
  'ד': 'רביעי - דרום קרוב (רחובות, יבנה, אשדוד, אשקלון, קרית גת, שדרות)',
  'ה': 'חמישי - מרכז (חוזרים מוקדם)',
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

// branches saved before the fix kept only the first word of the chain ("מקס" for "מקס סטוק")
function fixSavedChain(chain: string, name: string): string {
  const c = chain.trim().replace(/\s+/g, ' ');
  if (c && KNOWN_CHAINS.includes(c)) return c;
  return matchKnownChain(c) || matchKnownChain(name) || c || 'כללי';
}

function normalizeBranch(raw: Record<string, unknown>, idx: number): Branch {
  const day = toValidDay(raw.day);
  return {
    id: String(raw.id || `b-init-${idx}`),
    chain: fixSavedChain(String(raw.chain || ''), String(raw.name || '')),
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
    verified: Boolean(raw.verified) && !!String(raw.address || '').trim(),
    note: String(raw.note || ''),
    earlyDropoff: Boolean(raw.earlyDropoff),
    requiresEuroPallet: Boolean(raw.requiresEuroPallet),
    needsMerchandiser: Boolean(raw.needsMerchandiser),
    hasReturns: Boolean(raw.hasReturns),
    returnsNote: String(raw.returnsNote || ''),
    ...(raw.returnDoc === 'yes' || raw.returnDoc === 'no' ? { returnDoc: raw.returnDoc } : {}),
    activeToday: Boolean(raw.activeToday),
    delivered: Boolean(raw.delivered),
    addressSource: String(raw.addressSource || ''),
    supplierGps: String(raw.supplierGps || ''),
    agentName: String(raw.agentName || ''),
    agentPhone: String(raw.agentPhone || ''),
    contactName: String(raw.contactName || ''),
    contactPhone: String(raw.contactPhone || ''),
    contactRole: raw.contactRole === 'manager' ? 'manager' : 'storekeeper',
    zone: ['north', 'sharon', 'center', 'jer', 'south', 'far'].includes(String(raw.zone)) ? (raw.zone as ZoneId) : undefined,
    stopType: raw.stopType === 'pickup' ? 'pickup' : 'delivery',
    stopPosition: raw.stopPosition === 'first' || raw.stopPosition === 'last' ? raw.stopPosition : 'auto',
    stopMinutes: Number(raw.stopMinutes) > 0 ? Number(raw.stopMinutes) : 15,
    arriveFrom: /^\d{1,2}:\d{2}$/.test(String(raw.arriveFrom || '')) ? String(raw.arriveFrom) : '',
    ...(Array.isArray(raw.aliases) && raw.aliases.length
      ? { aliases: raw.aliases.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 10) }
      : {}),
  };
}

// The chains in the built-in list ("מקס סטוק", "רמי לוי סטוק"...). A new branch gets one of these as its
// chain when its name or the typed chain starts with it, so the chain buttons never split one chain in two
// (for example a new "מקס סטוק אשדוד" used to land under a new chain "מקס").
const KNOWN_CHAINS: string[] = Array.from(
  new Set((Array.isArray(branchesData) ? branchesData : []).map((x) => String((x as { chain?: unknown }).chain || '').trim()))
)
  .filter(Boolean)
  .sort((a, b) => b.length - a.length);

function compactHe(t: string): string {
  return (t || '').replace(/[\s\-־'"׳״`]/g, '');
}

function matchKnownChain(text: string, extra: string[] = []): string | null {
  const t = (text || '').trim().replace(/\s+/g, ' ');
  if (!t) return null;
  const all = Array.from(new Set([...KNOWN_CHAINS, ...extra.map((c) => c.trim()).filter(Boolean)])).sort(
    (a, b) => b.length - a.length
  );
  const exact = all.find((c) => t === c || t.startsWith(c + ' '));
  if (exact) return exact;
  const ct = compactHe(t);
  return all.find((c) => compactHe(c).length >= 3 && ct.startsWith(compactHe(c))) || null;
}

// chain for a branch: a known chain when the typed chain or the branch name starts with one
function resolveChain(typed: string, name: string, extra: string[] = []): string {
  return matchKnownChain(typed, extra) || matchKnownChain(name, extra) || (typed || '').trim().replace(/\s+/g, ' ') || 'כללי';
}

// built-in records that the one-time HaStok Modiin fix copies from (see branchFixes.ts)
const HASTOK_MODIIN_DEFAULTS = (() => {
  const raw = Array.isArray(branchesData) ? (branchesData as Record<string, unknown>[]) : [];
  const pick = (id: string) => {
    const i = raw.findIndex((x) => x.id === id);
    return i >= 0 ? normalizeBranch(raw[i], i) : undefined;
  };
  return { einav: pick(HASTOK_EINAV_ID), azrieli: pick(HASTOK_AZRIELI_ID) };
})();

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
  'באקה אל גרבייה': [32.417, 35.04], 'טירת הכרמל': [32.76, 34.97], 'בני עייש': [31.787, 34.758],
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

function knownCityCoords(city: string): [number, number] | null {
  if (!NORM_COORDS) getCoords('');
  const n = normCity(city);
  if (NORM_COORDS![n]) return NORM_COORDS![n];
  const k = Object.keys(NORM_COORDS!).sort((a, b) => b.length - a.length).find((key) => key.length >= 3 && n.includes(key));
  return k ? NORM_COORDS![k] : null;
}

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
  { id: 'jer', label: 'ירושלים (קו מיוחד)' },
  { id: 'south', label: 'דרום' },
  { id: 'far', label: 'דרום רחוק (עד ערד)' },
];
const ZONE_IDS: string[] = ZONES.map((z) => z.id);

const JER_WORDS = ['ירושלים', 'מעלה אדומים', 'מישור אדומים', 'מבשרת', 'גבעת זאב', 'אבו גוש', 'הר אדר', 'בית שמש', 'קריית יערים', 'קרית יערים', 'גבעון', 'שער בנימין', 'בית אל'];
const SHARON_WORDS = ['אריאל', 'אלקנה', 'קרני שומרון', 'אורנית'];
// Stas, Dec 11: Rehovot, Yavne and Gan Yavne count as south (never on Thursday).
const NEAR_SOUTH_WORDS = ['רחובות', 'יבנה'];
const FAR_WORDS = ['באר שבע', 'דימונה', 'ערד', 'ירוחם', 'להבים', 'מיתר', 'עומר', 'רהט', 'לקיה', 'חורה', 'שגב שלום', 'ערערה', 'מצפה רמון', 'אילת'];

function zoneOfCity(city: string): ZoneId {
  const c = (city || '').trim();
  if (JER_WORDS.some((w) => c.includes(w))) return 'jer';
  if (SHARON_WORDS.some((w) => c.includes(w))) return 'sharon';
  if (FAR_WORDS.some((w) => c.includes(w))) return 'far';
  if (NEAR_SOUTH_WORDS.some((w) => c.includes(w))) return 'south';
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
  if (z === 'jer') return 'ב'; // Jerusalem has no fixed day: orders wait for a special run
  // center: Gush Dan on Monday, Shfela (Rishon, Ramla, Lod, Modiin) on Thursday
  return getCoords(city)[0] >= 32.0 ? 'ב' : 'ה';
}

const PLAN_FLAG_KEY = 'gada_plan_v1_applied';

// Center gets a truck twice a week (Monday and Thursday). A center branch keeps its
// home day, but a new order goes to the next center day so it never waits a full week.
const CENTER_DAYS: DayCode[] = ['ב', 'ה'];

function israelDayIndex(): number {
  try {
    const wd = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' }).format(new Date());
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd);
  } catch {
    return new Date().getDay();
  }
}

function orderDayFor(b: { city: string; zone?: ZoneId; day: DayCode }): DayCode {
  if (zoneOfBranch(b) !== 'center') return b.day;
  const today = israelDayIndex(); // 0 = Sunday
  const next = CENTER_DAYS.find((d) => DAY_ORDER[d] > today);
  return next || CENTER_DAYS[0];
}

// A delivery day holds 10 stops, 11 only under pressure.
const DAY_STOP_LIMIT = 10;
const DAY_STOP_MAX = 11;

const CONTRACTOR_DAYS_KEY = 'gada_contractor_days_v1';
// the contractor's van: a third vehicle with its own list, kept on this phone until it has orders
const VAN_DAYS_KEY = 'gada_van_days_v1';
const TRUCK_LABELS: Record<TruckId, string> = { main: 'משאית ראשית', contractor: 'משאית קבלן', van: 'רכב מסחרי קבלן' };
const TRUCK_SHORT: Record<TruckId, string> = { main: '🚚 ראשית', contractor: '🚛 קבלן', van: '🚐 מסחרי' };
const TRUCKS: TruckId[] = ['main', 'contractor', 'van'];
// the sales agent of each zone (name + phone); a branch with no agent on its card uses its zone's agent
const ZONE_AGENTS_KEY = 'gada_zone_agents_v1';
// record of every pallet photo (branch + time), kept after the order is cleared, for the gallery
const PHOTO_LOG_KEY = 'gada_photo_log_v1';
function truckOf(o: Pick<WeeklyOrder, 'truck'>): TruckId {
  return o.truck === 'contractor' || o.truck === 'van' ? o.truck : 'main';
}
// what an order stores: nothing for our truck, the vehicle's id otherwise
function truckField(t: TruckId): TruckId | undefined {
  return t === 'main' ? undefined : t;
}

// Thursday is center only, to get back early before the traffic: never south (near or far)
// and never Jerusalem.
function isThursdayBlockedZone(z: ZoneId): boolean {
  return z === 'south' || z === 'far' || z === 'jer';
}
function dayBlockedFor(b: Pick<Branch, 'city' | 'zone'> | undefined | null, day: DayCode): boolean {
  return day === 'ה' && !!b && isThursdayBlockedZone(zoneOfBranch(b));
}
// The only exception: a south (near or far) or Jerusalem order may go out on Thursday once the
// manager approves it. Branches keep their fixed day; only that order is marked (thuOk).
function thursdaySouthNeedsApproval(b: Pick<Branch, 'city' | 'zone'> | undefined | null, day: DayCode): boolean {
  if (day !== 'ה' || !b) return false;
  const z = zoneOfBranch(b);
  return z === 'south' || z === 'far' || z === 'jer';
}
const THURSDAY_SOUTH_CONFIRM =
  'ביום חמישי לא יוצאים לדרום ולירושלים.\n\nלאשר יציאה חריגה ביום חמישי עבור ההזמנה הזו בלבד?';
function safeDayFor(b: Pick<Branch, 'city' | 'zone'>, day: DayCode): DayCode {
  return dayBlockedFor(b, day) ? planDayOfCity(b.city, zoneOfBranch(b)) : day;
}

function calcRoadKm(cityA: string, cityB: string): number {
  if (cityA === cityB) return 3;
  const [lat1, lon1] = getCoords(cityA);
  const [lat2, lon2] = getCoords(cityB);
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 1.22);
}

function inferFixedDayByCity(city: string, allBranches: Branch[]): DayCode {
  const clean = (city || '').trim();
  const existingInCity = allBranches.find((b) => (b.city || '').trim() === clean);
  if (existingInCity) return existingInCity.day;
  return planDayOfCity(clean);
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
        day: orderDayFor(matched),
        pallets,
        hasReturns: hasReturns || matched.hasReturns,
        returnsNote: returnsNote || matched.returnsNote || '',
        isNewBranch: false,
      });
    } else {
      const finalCity = detectedCity || 'ללא עיר';
      const homeDay = detectedCity ? inferFixedDayByCity(detectedCity, allBranches) : fallbackDay;
      const inferredDay = detectedCity ? orderDayFor({ city: detectedCity, day: homeDay }) : fallbackDay;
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

function supplierCoordinates(value?: string): string | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value || '');
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36 ? `${lat},${lon}` : null;
}

function getBranchQuery(b: Branch): string {
  return supplierCoordinates(b.supplierGps) || [b.name, b.address, b.city].filter(Boolean).join(', ');
}

function buildWazeLinkForBranch(b: Branch): string {
  const gps = supplierCoordinates(b.supplierGps);
  return gps ? `https://waze.com/ul?ll=${encodeURIComponent(gps)}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(getBranchQuery(b))}&navigate=yes`;
}

// Open WhatsApp with a ready message. On a phone go straight to the WhatsApp app (a long Hebrew
// message is too long for the wa.me web page); on a computer use WhatsApp Web.
function openWhatsApp(text: string) {
  if (!text) return;
  const t = encodeURIComponent(text);
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    window.location.href = `whatsapp://send?text=${t}`;
  } else {
    window.open(`https://web.whatsapp.com/send?text=${t}`, '_blank', 'noopener');
  }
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
  manual?: boolean;
  startReason: string;
  endReason: string;
  totalKm: number;
  exact: boolean;
  savedKm: number;
};

const HOME_CITY = 'קצרין';

// the app's own estimate of a drive: straight line x 1.22, at 68 km/h (at least 8 minutes)
function estimateLeg(a: string, b: string): Leg {
  const km = calcRoadKm(a, b);
  return { km, min: Math.max(8, Math.round((km / 68) * 60)) };
}

function buildSmartRoute(
  dayBranches: Branch[],
  day: DayCode,
  customStartId: string,
  customEndId: string,
  leg: LegFn,
  departMins: number
): SmartRouteResult {
  const candidates = dayBranches.filter(
    (b) => !(b.city === HOME_CITY && (b.note || '').includes('חזרה') && dayBranches.length > 1)
  );
  if (candidates.length === 0) {
    return { ordered: [], startReason: 'אין תחנות פעילות ליום זה', endReason: '', totalKm: 0, exact: true, savedKm: 0 };
  }

  // the rules of the line: what is pinned, what keeps a fixed order, what goes first
  let first: Branch | undefined =
    candidates.find((b) => b.id === customStartId) || candidates.find((b) => b.stopPosition === 'first');
  const customFirst = first;
  let startReason = first ? `בחירה ידנית שלך: ${first.name}` : '';
  // Jerusalem run: the stops Stas listed keep his order, ahead of everything else, entering
  // from the east. When he picks the first stop himself (e.g. Modiin, then up Route 443), that
  // fixed east entry does not apply: the Jerusalem stops are ordered by the shortest way instead.
  const jerRanked = first
    ? []
    : candidates
        .filter((b) => JER_ROUTE_RANK[b.id] !== undefined)
        .sort((a, b) => JER_ROUTE_RANK[a.id] - JER_ROUTE_RANK[b.id]);
  if (!first && jerRanked.length > 0) {
    first = jerRanked.shift()!;
    startReason = `קו ירושלים לפי הסדר הקבוע: נכנסים ממזרח דרך ${first.name}, כי כביש 1 לירושלים סגור למשאית מעל 7 טון בין 5:30 ל-8:30`;
  }
  const taken = new Set([first?.id, ...jerRanked.map((b) => b.id)]);
  let last: Branch | undefined =
    candidates.find((b) => b.id === customEndId && !taken.has(b.id)) ||
    candidates.find((b) => b.stopPosition === 'last' && !taken.has(b.id));
  let endReason = last ? `בחירה ידנית שלך: ${last.name}` : '';
  const hasEarly = candidates.some((b) => b.earlyDropoff && !taken.has(b.id) && b.id !== last?.id);
  // Thursday: Safed opens the northern run on the way down, Rosh Pina closes it on the climb home
  if (!first && !hasEarly && day === 'ה' && candidates.some((b) => b.city === 'צפת' && b.id !== last?.id)) {
    first = [...candidates.filter((b) => b.city === 'צפת' && b.id !== last?.id)].sort((a, b) => a.priority - b.priority)[0];
    startReason = `${first.name} — פתיחת ציר צפון בבוקר לפני הירידה לשרון`;
    taken.add(first.id);
  }
  if (!last && day === 'ה' && candidates.some((b) => b.city === 'ראש פינה' && !taken.has(b.id))) {
    last = candidates.find((b) => b.city === 'ראש פינה' && !taken.has(b.id))!;
    endReason = `${last.name} — תחנה אחרונה קבועה על העלייה לגולן`;
  }
  if (first && last && first.id === last.id) last = undefined;
  const pinned = new Set([first?.id, last?.id, ...jerRanked.map((b) => b.id)]);
  const rest = candidates.filter((b) => !pinned.has(b.id));
  // early drop-off stops go first, except the Jerusalem stops when he picked the first stop
  // himself (their early approval must not rebuild the east entry he chose not to take)
  const forcedFree = (b: Branch) => Boolean(customFirst) && JER_ROUTE_RANK[b.id] !== undefined;
  const early = rest.filter((b) => b.earlyDropoff && !forcedFree(b));
  const free = rest.filter((b) => !b.earlyDropoff || forcedFree(b));

  const res = optimizeRoute({ home: HOME_CITY, departMins, first, fixed: jerRanked, early, free, last, leg });
  const ordered = res.ordered;

  // what the old way would drive: always the nearest next stop, same rules
  const nearestNext = (list: Branch[], from: string) => {
    const out: Branch[] = [];
    const left = [...list];
    let at = from;
    while (left.length) {
      left.sort((a, b) => leg(at, a.city).km - leg(at, b.city).km);
      const s = left.shift()!;
      out.push(s);
      at = s.city;
    }
    return out;
  };
  const head = [...(first ? [first] : []), ...jerRanked];
  const afterHead = head.length ? head[head.length - 1].city : HOME_CITY;
  const earlyNN = nearestNext(early, afterHead);
  const freeNN = nearestNext(free, earlyNN.length ? earlyNN[earlyNN.length - 1].city : afterHead);
  const baseKm = evaluate([...head, ...earlyNN, ...freeNN, ...(last ? [last] : [])], HOME_CITY, departMins, leg).km;
  const savedKm = Math.max(0, Math.round(baseKm - res.km));

  if (!startReason) {
    const earlyFirst = ordered.filter((b) => b.earlyDropoff && early.includes(b));
    startReason =
      earlyFirst.length > 0
        ? `אישור להוריד מוקדם: ${earlyFirst.map((b) => b.name).join(', ')} — בתחילת הקו, בסדר הקצר ביותר`
        : `${ordered[0].name} — פותח את המסלול הקצר ביותר`;
  }
  if (!endReason) {
    const tail = ordered[ordered.length - 1];
    endReason = `${tail.name} — אחרונה לפני החזרה לקצרין (${Math.round(leg(tail.city, HOME_CITY).km)} ק״מ)`;
  }
  return { ordered, startReason, endReason, totalKm: Math.round(res.km), exact: res.exact, savedKm };
}

const ISRAEL_OUTLINE: [number, number][] = [
  [35.10, 33.09], [35.40, 33.08], [35.57, 33.27], [35.82, 33.28], [35.85, 32.99], [35.75, 32.75],
  [35.57, 32.70], [35.55, 32.40], [35.50, 31.80], [35.47, 31.50], [35.40, 31.00], [35.25, 30.30],
  [35.05, 29.80], [34.95, 29.55], [34.89, 29.49], [34.70, 30.00], [34.62, 30.40], [34.50, 30.95],
  [34.27, 31.22], [34.45, 31.45], [34.57, 31.60], [34.65, 31.80], [34.75, 32.05], [34.85, 32.45],
  [34.95, 32.82], [35.02, 32.85], [35.07, 32.95],
];

type MapPoint = { id: string; label: string; city: string; color: string; num?: number; gps?: string };

// where a stop is drawn: the GPS point saved on the branch, else the centre of its city
function pointCoords(pt: Pick<MapPoint, 'city' | 'gps'>): [number, number] {
  const g = supplierCoordinates(pt.gps);
  if (g) {
    const [lat, lon] = g.split(',').map(Number);
    return [lat, lon];
  }
  return getCoords(pt.city);
}

function SchematicMap({ points, showLine }: { points: MapPoint[]; showLine: boolean }) {
  const [active, setActive] = useState<string>('');
  const lat0 = 31.5;
  const k = 100;
  const proj = (lat: number, lon: number): [number, number] => [
    lon * Math.cos((lat0 * Math.PI) / 180) * k,
    -lat * k,
  ];

  const placed = points.map((pt, idx) => {
    const [lat, lon] = pointCoords(pt);
    const key = `${lat},${lon}`;
    const dup = points.slice(0, idx).filter((o) => pointCoords(o).join(',') === key).length;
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


const LeafletMap = lazy(() => import('./LeafletMap'));

function RouteMap({ points, showLine }: { points: MapPoint[]; showLine: boolean }) {
  const [failed, setFailed] = useState<boolean>(false);
  const placed = useMemo(() => {
    const seen: Record<string, number> = {};
    return points.map((pt) => {
      const [lat, lon] = pointCoords(pt);
      const key = `${lat},${lon}`;
      const dup = seen[key] || 0;
      seen[key] = dup + 1;
      const angle = dup * 2.4;
      const off = dup === 0 ? 0 : 0.006 + dup * 0.002;
      return { ...pt, ll: [lat + Math.sin(angle) * off, lon + Math.cos(angle) * off] as [number, number] };
    });
  }, [points]);
  if (failed) return <SchematicMap points={points} showLine={showLine} />;
  return (
    <div className="route-map">
      <Suspense fallback={<div className="leaflet-host map-loading">טוען מפה…</div>}>
        <LeafletMap points={placed} showLine={showLine} onFail={() => setFailed(true)} />
      </Suspense>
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
              const synced = Boolean(localStorage.getItem(SYNC_CODE_KEY));
              const ok = window.confirm(
                synced
                  ? 'לאפס את הזיכרון בטלפון הזה? הנתונים שמורים בענן ויחזרו אחרי הטעינה. גיבוי יורד קודם לטלפון.'
                  : 'לאפס את הזיכרון? כל הנתונים בטלפון הזה יימחקו. גיבוי יורד קודם לטלפון.'
              );
              if (!ok) return;
              try {
                const payload = {
                  exportedAt: new Date().toISOString(),
                  branches: JSON.parse(localStorage.getItem(BRANCHES_STORAGE_KEY) || '[]'),
                  weeklyOrders: JSON.parse(localStorage.getItem(ORDERS_STORAGE_KEY) || '[]'),
                };
                const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `gada_backup_before_reset_${Date.now()}.json`;
                a.click();
              } catch {
                // stored data unreadable: nothing to save
              }
              window.setTimeout(() => {
                localStorage.removeItem(BRANCHES_STORAGE_KEY);
                localStorage.removeItem(ORDERS_STORAGE_KEY);
                window.location.reload();
              }, 800);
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
const SYNC_BASE_KEY = 'gada_sync_base_v1';
const BACKUP_KEEP = 14;
const FULL_ORDERS_EVERY_MS = 60_000;
const FULL_BRANCHES_EVERY_MS = 10 * 60_000;

// date in Israel (YYYY-MM-DD), not the phone's or UTC date
// "HH:MM" in Israel time
function israelTime(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

function israelDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function clockOf(ts: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ts));
}

function newStamp(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// branches added on a phone (not from the built-in list)
function isUserBranchId(id: string): boolean {
  return /^b-(wa|auto|custom)-/.test(id);
}

function backupLabel(key: string): string {
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})(-before-restore-(\d{2})(\d{2}))?/);
  if (!m) return key;
  return m[4] ? `${m[3]}/${m[2]} ${m[5]}:${m[6]} (לפני שחזור)` : `${m[3]}/${m[2]}`;
}
type SyncStatus = 'off' | 'connecting' | 'ok' | 'error';

// Branches and orders are never changed in place (every edit makes a new object), so the text of
// an object can be kept. Sync compares everything every few seconds; this keeps that cheap.
const JSON_CACHE = new WeakMap<object, string>();
function jsonOf(x: object): string {
  let t = JSON_CACHE.get(x);
  if (t === undefined) {
    t = JSON.stringify(x);
    JSON_CACHE.set(x, t);
  }
  return t;
}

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
    status: r.status === 'done' || r.status === 'failed' ? r.status : undefined,
    failReason: r.failReason ? String(r.failReason) : undefined,
    statusAt: r.statusAt ? String(r.statusAt) : undefined,
    retTaken: r.retTaken === 'yes' || r.retTaken === 'no' ? r.retTaken : undefined,
    returnDoc: r.returnDoc === 'yes' || r.returnDoc === 'no' ? r.returnDoc : undefined,
    loaded: r.loaded ? true : undefined,
    truck: r.truck === 'contractor' || r.truck === 'van' ? r.truck : undefined,
    merch: typeof r.merch === 'boolean' ? r.merch : undefined,
    early: typeof r.early === 'boolean' ? r.early : undefined,
    jerHold: r.jerHold ? true : undefined,
    thuOk: r.thuOk ? true : undefined,
    seq: typeof r.seq === 'string' && /^.+:(main|contractor|van):\d+$/.test(r.seq) ? r.seq : undefined,
    cheetah: r.cheetah ? true : undefined,
    cartons: Number(r.cartons) > 0 ? Number(r.cartons) : undefined,
    photo: /^p\d{8}-[a-z0-9]+$/.test(String(r.photo || '')) ? String(r.photo) : undefined,
  } as WeeklyOrder;
}

function makeSyncCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = 'gada-';
  const arr = new Uint32Array(26);
  crypto.getRandomValues(arr);
  arr.forEach((n) => {
    out += chars[n % chars.length];
  });
  return out;
}


// ===== pallet photos =====
// A photo is a small JPEG (data URL). It is kept on the phone (IndexedDB) and, with a sync code,
// in the cloud under <code>/ph/<key>; the order only stores the key, so the regular sync stays light.
const PHOTO_PENDING_KEY = 'gada_photo_pending_v1';

function photoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('gada-photos', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('ph');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function photoLocalGet(key: string): Promise<string | null> {
  try {
    const db = await photoDb();
    return await new Promise((resolve) => {
      const r = db.transaction('ph').objectStore('ph').get(key);
      r.onsuccess = () => resolve(typeof r.result === 'string' ? r.result : null);
      r.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function photoLocalPut(key: string, data: string | null): Promise<void> {
  try {
    const db = await photoDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('ph', 'readwrite');
      if (data) tx.objectStore('ph').put(data, key);
      else tx.objectStore('ph').delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // no storage: the cloud copy is still there
  }
}

function photoPendingList(): string[] {
  try {
    const x = JSON.parse(localStorage.getItem(PHOTO_PENDING_KEY) || '[]');
    return Array.isArray(x) ? x.map(String) : [];
  } catch {
    return [];
  }
}

function photoPendingSet(list: string[]) {
  try {
    localStorage.setItem(PHOTO_PENDING_KEY, JSON.stringify([...new Set(list)]));
  } catch {
    // ignore
  }
}

function newPhotoKey(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `p${ymd}-${Math.random().toString(36).slice(2, 8)}`;
}

// shrink the camera picture: long side 1280px, JPEG, so it uploads fast even with weak signal
async function compressPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image'));
      el.src = url;
    });
    const max = 1280;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0, w, h);
    // date and time stamped on the picture
    const stamp = new Date().toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const fs = Math.max(16, Math.round(w / 32));
    ctx.font = `bold ${fs}px sans-serif`;
    const tw = ctx.measureText(stamp).width;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(w - tw - fs * 1.2, h - fs * 1.9, tw + fs * 0.9, fs * 1.5);
    ctx.fillStyle = '#f5d77a';
    ctx.textBaseline = 'middle';
    ctx.fillText(stamp, w - tw - fs * 0.75, h - fs * 1.15);
    return canvas.toDataURL('image/jpeg', 0.62);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function photoCloudPut(code: string, key: string, data: string | null): Promise<boolean> {
  try {
    const res = await fetch(`${FB_URL}/${code}/ph/${key}.json`, {
      method: data ? 'PUT' : 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function photoLoad(code: string, key: string): Promise<string | null> {
  const local = await photoLocalGet(key);
  if (local) return local;
  if (!code) return null;
  try {
    const res = await fetch(`${FB_URL}/${code}/ph/${key}.json`);
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data !== 'string' || !data.startsWith('data:image/')) return null;
    await photoLocalPut(key, data);
    return data;
  } catch {
    return null;
  }
}

// photos taken with no signal go up once the phone is back online
async function photoFlushPending(code: string) {
  const list = photoPendingList();
  if (!code || list.length === 0) return;
  const left: string[] = [];
  for (const key of list) {
    const data = await photoLocalGet(key);
    if (!data) continue;
    if (!(await photoCloudPut(code, key, data))) left.push(key);
  }
  photoPendingSet([...left, ...photoPendingList().filter((k) => !list.includes(k))]);
}

// add or remove entries of the photo record in the cloud (null removes one)
async function photoLogCloudPatch(code: string, patch: Record<string, PhotoEntry | null>): Promise<boolean> {
  if (!code || Object.keys(patch).length === 0) return true;
  try {
    const res = await fetch(`${FB_URL}/${code}/pl.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function photoLogCloudGet(code: string): Promise<PhotoLog | null> {
  if (!code) return null;
  try {
    const res = await fetch(`${FB_URL}/${code}/pl.json`);
    if (!res.ok) return null;
    return cleanPhotoLog(await res.json());
  } catch {
    return null;
  }
}

// once a day: remove cloud photos older than two months that no order on the board points to
async function photoPrune(code: string, inUse: Set<string>) {
  const today = new Date().toISOString().slice(0, 10);
  const mark = `gada_photo_prune_${code}`;
  if (localStorage.getItem(mark) === today) return;
  const res = await fetch(`${FB_URL}/${code}/ph.json?shallow=true`);
  if (!res.ok) return;
  const keys = Object.keys((await res.json()) || {});
  const limit = new Date(Date.now() - PHOTO_KEEP_DAYS * 86400000);
  const lim = `p${limit.getFullYear()}${String(limit.getMonth() + 1).padStart(2, '0')}${String(limit.getDate()).padStart(2, '0')}`;
  const old = keys.filter((k) => !inUse.has(k) && k.slice(0, 9) < lim);
  if (old.length) {
    await fetch(`${FB_URL}/${code}/ph.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(old.map((k) => [k, null]))),
    });
  }
  localStorage.setItem(mark, today);
}

function dataUrlToFile(data: string, name: string): File {
  const [head, b64] = data.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], name, { type: mime });
}

// full-screen view of one photo, with share (WhatsApp etc.), retake and delete
function PhotoViewer(props: {
  code: string;
  photoKey: string;
  title: string;
  onClose: () => void;
  onRetake?: () => void;
  onDelete?: () => void;
}) {
  const [data, setData] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let alive = true;
    setState('loading');
    photoLoad(props.code, props.photoKey).then((d) => {
      if (!alive) return;
      setData(d);
      setState(d ? 'ok' : 'missing');
    });
    return () => {
      alive = false;
    };
  }, [props.code, props.photoKey]);

  const share = async () => {
    if (!data) return;
    const file = dataUrlToFile(data, `${props.title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'משטח'}.jpg`);
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], text: `📸 משטח • ${props.title}` });
      } catch {
        // closed the share window
      }
      return;
    }
    const a = document.createElement('a');
    a.href = data;
    a.download = file.name;
    a.click();
    setMsg('התמונה ירדה למכשיר');
  };

  return (
    <div className="ph-view" role="dialog" aria-modal="true" onClick={props.onClose}>
      <div className="ph-box" onClick={(e) => e.stopPropagation()}>
        <div className="ph-head">
          <b>📸 {props.title}</b>
          <button type="button" className="sheet-x" aria-label="סגור" onClick={props.onClose}>✕</button>
        </div>
        <div className="ph-img">
          {state === 'loading' && <span>טוען תמונה…</span>}
          {state === 'missing' && <span>התמונה עוד לא הגיעה לטלפון הזה. נסה שוב כשיש קליטה.</span>}
          {state === 'ok' && data && <img src={data} alt={`משטח ${props.title}`} />}
        </div>
        <div className="ph-actions">
          <button type="button" className="btn btn-gold" disabled={!data} onClick={share}>📤 שתף</button>
          {props.onRetake && <button type="button" className="btn" onClick={props.onRetake}>📸 צלם מחדש</button>}
          {props.onDelete && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (window.confirm('למחוק את התמונה?')) props.onDelete?.();
              }}
            >
              🗑 מחק
            </button>
          )}
        </div>
        {msg && <div className="toast-inline">{msg}</div>}
      </div>
    </div>
  );
}

function MainApp() {
  const [branches, setBranches] = useState<Branch[]>(() => loadInitialBranches());
  // built-in nicknames plus the ones saved from photographed delivery notes
  const allAliases = useMemo(() => {
    const out: Record<string, string[]> = { ...BRANCH_ALIASES };
    branches.forEach((b) => {
      if (b.aliases?.length) out[b.id] = [...(out[b.id] || []), ...b.aliases];
    });
    return out;
  }, [branches]);
  function learnAlias(id: string, name: string) {
    setBranches((prev) =>
      prev.map((b) => (b.id === id && !(b.aliases || []).includes(name) ? { ...b, aliases: [...(b.aliases || []), name].slice(-10) } : b))
    );
  }
  // one-time fix of saved data: runs again after the cloud list loads, and does nothing once fixed or edited by hand
  useEffect(() => {
    const fixed = fixHastokModiin(branches, HASTOK_MODIIN_DEFAULTS);
    if (fixed) {
      setBranches(fixed);
      return;
    }
    // the same store saved twice: keep one record (see DUPLICATE_MERGES); orders follow below
    const merged = mergeDuplicateBranches(branches);
    if (merged) setBranches(merged.list);
  }, [branches]);

  const [weeklyOrders, setWeeklyOrders] = useState<WeeklyOrder[]>(() => {
    try {
      const saved = localStorage.getItem(ORDERS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((o) => o && typeof o === 'object')
            .map((o, i) => normalizeOrderRemote(o as Record<string, unknown>, i));
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [tab, setTab] = useState<'weekly' | 'route' | 'run' | 'branches' | 'gallery' | 'backup'>('weekly');
  const [runView, setRunView] = useState<'load' | 'driver' | 'report'>('driver');
  const [failPickId, setFailPickId] = useState<string | null>(null);
  // driver pressed סופק at a stop with returns: ask whether he took them before marking it
  const [retAskId, setRetAskId] = useState<string | null>(null);
  // clean driver screen: which stop is opened by hand (null = the next open stop) and the extra-actions row
  const [drvOpenId, setDrvOpenId] = useState<string | null>(null);
  const [drvMore, setDrvMore] = useState(false);
  const [reportToast, setReportToast] = useState('');
  const [branchLimit, setBranchLimit] = useState<number>(40);
  // today in Israel; on Friday and Saturday the next work day is Sunday
  const [selectedDay, setSelectedDay] = useState<DayCode>(() => DAYS_LIST[israelDayIndex()] || 'א');
  const notify = useNotifySent(selectedDay);

  // days that also run the contractor's truck (each truck has its own stops and its own 10-stop limit)
  const [contractorDaysSet, setContractorDaysSet] = useState<DayCode[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(CONTRACTOR_DAYS_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((d) => DAYS_LIST.includes(d)) : [];
    } catch {
      return [];
    }
  });
  const [vanDaysSet, setVanDaysSet] = useState<DayCode[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(VAN_DAYS_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((d) => DAYS_LIST.includes(d)) : [];
    } catch {
      return [];
    }
  });
  const [zoneAgents, setZoneAgents] = useState<ZoneAgents>(() => {
    try {
      return cleanZoneAgents(JSON.parse(localStorage.getItem(ZONE_AGENTS_KEY) || '{}'), ZONE_IDS);
    } catch {
      return {};
    }
  });
  const [zoneAgentsDraft, setZoneAgentsDraft] = useState<ZoneAgents | null>(null);
  const [photoLog, setPhotoLog] = useState<PhotoLog>(() => {
    try {
      return cleanPhotoLog(JSON.parse(localStorage.getItem(PHOTO_LOG_KEY) || '{}'));
    } catch {
      return {};
    }
  });
  const [selectedTruck, setSelectedTruck] = useState<TruckId>('main');
  const [quickTruck, setQuickTruck] = useState<TruckId>('main');
  const [quickMerch, setQuickMerch] = useState(false);
  const [quickEarly, setQuickEarly] = useState(false);
  // orders on the board; Jerusalem orders waiting for their special run are kept apart
  // orders that go on a truck; Jerusalem orders waiting for their run and Cheetah shipments are kept apart
  const dayOrders = useMemo(() => weeklyOrders.filter((o) => !o.jerHold && !o.cheetah), [weeklyOrders]);
  const cheetahOrders = useMemo(() => weeklyOrders.filter((o) => o.cheetah), [weeklyOrders]);
  const [weekView, setWeekView] = useState<'board' | 'table'>('table');
  const [quickCheetah, setQuickCheetah] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string>('');
  const jerHeld = useMemo(() => weeklyOrders.filter((o) => o.jerHold && !o.delivered && !o.status), [weeklyOrders]);
  const [jerRunDay, setJerRunDay] = useState<DayCode>('א');

  // one lookup instead of scanning all ~700 branches for every order on every screen update
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  // orders of a duplicate record that was merged away now point at the record that was kept
  useEffect(() => {
    const moved = moveOrdersOfMergedBranches(weeklyOrders, branchById);
    if (moved) setWeeklyOrders(moved);
  }, [weeklyOrders, branchById]);
  const zoneOfOrder = useMemo(() => {
    const cache = new Map<string, ZoneId>();
    return (o: Pick<WeeklyOrder, 'branchId' | 'city'>): ZoneId => {
      const key = `${o.branchId}|${o.city}`;
      let z = cache.get(key);
      if (!z) {
        z = zoneOfBranch(branchById.get(o.branchId) || { city: o.city, zone: undefined });
        cache.set(key, z);
      }
      return z;
    };
  }, [branchById]);
  // zones that have any order this week (empty zones stay off the board)
  const zonesInUse = useMemo(() => new Set(dayOrders.map((o) => zoneOfOrder(o))), [dayOrders, zoneOfOrder]);

  const [waRawText, setWaRawText] = useState('');
  const [quickDay, setQuickDay] = useState<DayCode | null>(null);
  const [orderBranchInput, setOrderBranchInput] = useState('');
  const [orderCityInput, setOrderCityInput] = useState('');
  const [orderPalletsInput, setOrderPalletsInput] = useState<number>(1);
  const [lastAssignedMsg, setLastAssignedMsg] = useState('');
  const [lastAdded, setLastAdded] = useState<{ orderId: string; branchId: string } | null>(null);

  const [departureByTruck, setDepartureByTruck] = useState<Record<TruckId, string>>({ main: '04:30', contractor: '04:30', van: '04:30' });
  const [onlyActiveToday, setOnlyActiveToday] = useState<boolean>(true);
  const [customStartId, setCustomStartId] = useState<string>('');
  const [customEndId, setCustomEndId] = useState<string>('');
  const [copiedRouteToast, setCopiedRouteToast] = useState<string>('');
  const [merchDraft, setMerchDraft] = useState<string | null>(null);
  const [nowClock, setNowClock] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  const [search, setSearch] = useState('');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [chainFilter, setChainFilter] = useState<string>('all');
  const [specialFilter, setSpecialFilter] = useState<'all' | 'early' | 'euro' | 'merchandiser' | 'returns' | 'noaddr' | 'check'>('all');
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [isAddingNew, setIsAddingNew] = useState<boolean>(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ branches: Branch[]; orders: WeeklyOrder[] } | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [confirmClearWeek, setConfirmClearWeek] = useState<boolean>(false);
  const [postponingId, setPostponingId] = useState<string>('');
  const [postponeDate, setPostponeDate] = useState<string>('');
  const [postponeErr, setPostponeErr] = useState<string>('');
  const [showBranchMap, setShowBranchMap] = useState<boolean>(false);
  const [openStopId, setOpenStopId] = useState<string | null>(null);

  const [storageErr, setStorageErr] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(BRANCHES_STORAGE_KEY, JSON.stringify(branches));
      setStorageErr(false);
    } catch {
      setStorageErr(true);
    }
  }, [branches]);

  useEffect(() => {
    try {
      localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(weeklyOrders));
      setStorageErr(false);
    } catch {
      setStorageErr(true);
    }
  }, [weeklyOrders]);

  // ask the browser to keep this app's data (stops iPhone/Android from clearing it on their own)
  useEffect(() => {
    try {
      navigator.storage?.persist?.().catch(() => {});
    } catch {
      // ignore
    }
  }, []);

  // ---- cloud sync ----
  // How it works:
  // - every 5 seconds the app reads only a tiny "meta" stamp; it downloads orders/branches only when
  //   another phone changed them (plus a light full refresh of orders every minute, branches every 10).
  // - changes are written field by field, so a driver marking "delivered" never wipes a pallet change
  //   the office made to the same order.
  // - the last synced copy of the orders is kept on the phone, so work done with no signal (even if the
  //   app was closed) is merged back when the connection returns instead of being lost.
  // - once a day a full copy goes to gadaRoute/<code>__backups/<date> (beside the code, so the normal
  //   sync never downloads it); the last 14 are kept.
  const [syncCode, setSyncCode] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(SYNC_CODE_KEY) || '';
      return /^[a-z0-9-]{8,128}$/.test(stored) ? stored : '';
    } catch {
      return '';
    }
  });
  const [syncInput, setSyncInput] = useState<string>('');
  const [showSyncCode, setShowSyncCode] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('off');
  const [syncMsg, setSyncMsg] = useState<string>('');
  const [lastSyncOkAt, setLastSyncOkAt] = useState<number | null>(null);
  // drop the old city-level records with no address (see EMPTY_PLACEHOLDERS); a branch with an open order stays.
  // With the cloud on, wait for the first good sync, so orders from other phones are already here.
  useEffect(() => {
    if (syncCode && lastSyncOkAt === null) return;
    const kept = removeEmptyPlaceholders(branches, weeklyOrders);
    if (kept) setBranches(kept);
  }, [branches, weeklyOrders, syncCode, lastSyncOkAt]);
  const [cloudBackups, setCloudBackups] = useState<string[] | null>(null);
  const [cloudBackupMsg, setCloudBackupMsg] = useState<string>('');
  const remoteB = useRef<Record<string, string>>({});
  const remoteO = useRef<Record<string, string>>({});
  // days that have the contractor's truck, as the cloud last had them (cd: { 'א': true, ... })
  const remoteCd = useRef<string>('');
  // zone agents as the cloud last had them (za: { north: { name, phone }, ... })
  const remoteZa = useRef<string>(zoneAgentsKey({}, ZONE_IDS));
  const syncReady = useRef<boolean>(false);
  const freshConnect = useRef<boolean>(false);
  const lastV = useRef<string | undefined>(undefined);
  const lastBv = useRef<string | undefined>(undefined);
  const lastFullO = useRef<number>(0);
  const lastFullB = useRef<number>(0);
  const backupCheckedFor = useRef<string>('');
  const stateRef = useRef({ branches, weeklyOrders, contractorDaysSet, zoneAgents, photoLog });
  stateRef.current = { branches, weeklyOrders, contractorDaysSet, zoneAgents, photoLog };
  const busy = useRef<boolean>(false);

  function snapshotMaps(bs: Branch[], os: WeeklyOrder[]) {
    const b: Record<string, string> = {};
    const o: Record<string, string> = {};
    bs.forEach((x) => (b[fbKey(x.id)] = jsonOf(x)));
    os.forEach((x) => (o[fbKey(x.id)] = jsonOf(x)));
    return { b, o };
  }

  function markSyncOk() {
    setSyncStatus('ok');
    setLastSyncOkAt(Date.now());
  }

  function saveSyncBase(code: string) {
    try {
      localStorage.setItem(SYNC_BASE_KEY, JSON.stringify({ code, o: remoteO.current }));
    } catch {
      // ignore: only affects merging work done offline
    }
  }

  function loadSyncBase(code: string): Record<string, string> | null {
    try {
      const raw = localStorage.getItem(SYNC_BASE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.code === code && parsed.o && typeof parsed.o === 'object') {
        return parsed.o as Record<string, string>;
      }
    } catch {
      // ignore
    }
    return null;
  }

  // read what the cloud holds; skip half-written leftovers (for example an order that was deleted on one
  // phone while another phone was still changing it) and return their keys so they can be cleaned up
  function cleanRemoteBranches(raw: unknown) {
    const list: Branch[] = [];
    const junk: string[] = [];
    Object.entries((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>).forEach(([k, x], i) => {
      if (x && typeof x === 'object' && (x as Record<string, unknown>).name) {
        list.push(normalizeBranch(x as Record<string, unknown>, i));
      } else {
        junk.push(k);
      }
    });
    return { list, junk };
  }

  function cleanRemoteOrders(raw: unknown) {
    const list: WeeklyOrder[] = [];
    const junk: string[] = [];
    Object.entries((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>).forEach(([k, x], i) => {
      if (x && typeof x === 'object' && (x as Record<string, unknown>).branchId) {
        list.push(normalizeOrderRemote(x as Record<string, unknown>, i));
      } else {
        junk.push(k);
      }
    });
    return { list, junk };
  }

  async function removeJunk(code: string, bJunk: string[], oJunk: string[]) {
    if (bJunk.length === 0 && oJunk.length === 0) return;
    const patch: Record<string, null> = {};
    bJunk.forEach((k) => (patch[`b/${k}`] = null));
    oJunk.forEach((k) => (patch[`o/${k}`] = null));
    try {
      await fetch(`${FB_URL}/${code}.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    } catch {
      // try again next time
    }
  }

  function fieldDiff(prevRaw: string, curRaw: string): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const prev = JSON.parse(prevRaw) as Record<string, unknown>;
    const cur = JSON.parse(curRaw) as Record<string, unknown>;
    new Set([...Object.keys(prev), ...Object.keys(cur)]).forEach((f) => {
      if (JSON.stringify(prev[f]) !== JSON.stringify(cur[f])) out[f] = cur[f] === undefined ? null : cur[f];
    });
    return out;
  }

  function buildPatch() {
    const { b, o } = snapshotMaps(stateRef.current.branches, stateRef.current.weeklyOrders);
    const patch: Record<string, unknown> = {};
    const diffInto = (prefix: 'b' | 'o', local: Record<string, string>, remote: Record<string, string>) => {
      let count = 0;
      Object.keys(local).forEach((k) => {
        const prev = remote[k];
        if (prev === local[k]) return;
        if (prev === undefined) {
          patch[`${prefix}/${k}`] = JSON.parse(local[k]);
          count++;
          return;
        }
        const d = fieldDiff(prev, local[k]);
        Object.keys(d).forEach((f) => {
          patch[`${prefix}/${k}/${fbKey(f)}`] = d[f];
          count++;
        });
      });
      Object.keys(remote).forEach((k) => {
        if (!(k in local)) {
          patch[`${prefix}/${k}`] = null;
          count++;
        }
      });
      return count > 0;
    };
    const branchesChanged = diffInto('b', b, remoteB.current);
    let ordersChanged = diffInto('o', o, remoteO.current);
    const cd = cdKey(stateRef.current.contractorDaysSet);
    if (cd !== remoteCd.current) {
      patch['cd'] = cdObject(cd);
      ordersChanged = true;
    }
    let branchesOrZaChanged = branchesChanged;
    const za = zoneAgentsKey(stateRef.current.zoneAgents, ZONE_IDS);
    if (za !== remoteZa.current) {
      patch['za'] = zoneAgentsObject(stateRef.current.zoneAgents, ZONE_IDS);
      branchesOrZaChanged = true;
    }
    return { patch, b, o, cd, za, branchesChanged: branchesOrZaChanged, ordersChanged };
  }

  async function readMeta(code: string): Promise<{ v?: string; bv?: string; lastBackup?: string }> {
    const res = await fetch(`${FB_URL}/${code}/meta.json`);
    if (!res.ok) throw new Error('read ' + res.status);
    const meta = await res.json();
    return meta && typeof meta === 'object' ? meta : {};
  }

  async function pushIfNeeded(code: string) {
    const { patch, b, o, cd, za, branchesChanged, ordersChanged } = buildPatch();
    if (!branchesChanged && !ordersChanged) return;
    // if nobody else wrote since our last read, we can skip downloading our own change back
    let before: { v?: string; bv?: string } = {};
    try {
      before = await readMeta(code);
    } catch {
      before = {};
    }
    const v = newStamp();
    patch['meta/v'] = v;
    if (branchesChanged) patch['meta/bv'] = v;
    const res = await fetch(`${FB_URL}/${code}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error('write ' + res.status);
    remoteB.current = b;
    remoteO.current = o;
    remoteCd.current = cd;
    remoteZa.current = za;
    if (before.v === lastV.current) lastV.current = v;
    if (branchesChanged && before.bv === lastBv.current) lastBv.current = v;
    saveSyncBase(code);
    markSyncOk();
  }

  async function getJson(path: string) {
    const res = await fetch(`${FB_URL}/${path}.json`);
    if (!res.ok) throw new Error('read ' + res.status);
    return res.json();
  }

  function sameAsRemote(remote: Record<string, string>, incoming: Record<string, string>) {
    return (
      Object.keys(incoming).length === Object.keys(remote).length &&
      Object.keys(incoming).every((k) => remoteRawEq(remote[k], incoming[k]))
    );
  }

  async function pullIfChanged(code: string) {
    const meta = await readMeta(code);
    const now = Date.now();
    const needO = meta.v !== lastV.current || now - lastFullO.current > FULL_ORDERS_EVERY_MS;
    const needB = meta.bv !== lastBv.current || now - lastFullB.current > FULL_BRANCHES_EVERY_MS;
    if (!needO && !needB) {
      markSyncOk();
      return;
    }
    const [rawO, rawB, rawCd, rawZa] = await Promise.all([
      needO ? getJson(`${code}/o`) : null,
      needB ? getJson(`${code}/b`) : null,
      needO ? getJson(`${code}/cd`) : null,
      needB ? getJson(`${code}/za`) : null,
    ]);
    // local edits still waiting to go up: push them first, read again next round
    const pending = buildPatch();
    if (pending.branchesChanged || pending.ordersChanged) return;
    let oJunk: string[] = [];
    let bJunk: string[] = [];
    if (needO) {
      const { list, junk } = cleanRemoteOrders(rawO);
      oJunk = junk;
      const snap = snapshotMaps([], list).o;
      if (!sameAsRemote(remoteO.current, snap)) {
        remoteO.current = snap;
        setWeeklyOrders(list);
      }
      const cloudCd = cdFromCloud(rawCd);
      if (cloudCd !== remoteCd.current) {
        remoteCd.current = cloudCd;
        setContractorDaysSet(cdList(cloudCd));
      }
      lastV.current = meta.v;
      lastFullO.current = now;
      saveSyncBase(code);
    }
    if (needB) {
      const { list, junk } = cleanRemoteBranches(rawB);
      bJunk = junk;
      if (list.length > 0) {
        const snap = snapshotMaps(list, []).b;
        if (!sameAsRemote(remoteB.current, snap)) {
          remoteB.current = snap;
          setBranches(list);
        }
      }
      const cloudZa = cleanZoneAgents(rawZa, ZONE_IDS);
      const cloudZaKey = zoneAgentsKey(cloudZa, ZONE_IDS);
      if (cloudZaKey !== remoteZa.current) {
        remoteZa.current = cloudZaKey;
        setZoneAgents(cloudZa);
      }
      lastBv.current = meta.bv;
      lastFullB.current = now;
    }
    await removeJunk(code, bJunk, oJunk);
    markSyncOk();
  }

  function remoteRawEq(a: string | undefined, b: string) {
    if (a === undefined) return false;
    try {
      const x = JSON.parse(a);
      const y = JSON.parse(b);
      const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      return [...keys].every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
    } catch {
      return false;
    }
  }

  // first connection (and again after a failed start, e.g. the app opened with no signal)
  async function startSync(code: string, isCancelled: () => boolean) {
    // read the parts one by one, never the whole node: it also holds the pallet photos
    const [mB, mO, mCd, mMeta, mZa] = await Promise.all([
      getJson(`${code}/b`),
      getJson(`${code}/o`),
      getJson(`${code}/cd`),
      getJson(`${code}/meta`),
      getJson(`${code}/za`),
    ]);
    const data = mB || mO || mCd || mMeta ? { b: mB, o: mO, cd: mCd, meta: mMeta } : null;
    if (isCancelled()) return;
    const local = stateRef.current;
    const hasCloudData = data && typeof data === 'object' && (data.b || data.o);
    if (!hasCloudData) {
      const snap = snapshotMaps(local.branches, local.weeklyOrders);
      const v = newStamp();
      // PATCH, not PUT: never replaces anything else already stored under this code (e.g. pallet photos)
      const put = await fetch(`${FB_URL}/${code}.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          b: Object.fromEntries(Object.entries(snap.b).map(([k, x]) => [k, JSON.parse(x)])),
          o: Object.fromEntries(Object.entries(snap.o).map(([k, x]) => [k, JSON.parse(x)])),
          cd: cdObject(cdKey(local.contractorDaysSet)),
          za: zoneAgentsObject(local.zoneAgents, ZONE_IDS),
          meta: { v, bv: v },
        }),
      });
      if (!put.ok) throw new Error('write ' + put.status);
      remoteB.current = snap.b;
      remoteO.current = snap.o;
      remoteCd.current = cdKey(local.contractorDaysSet);
      remoteZa.current = zoneAgentsKey(local.zoneAgents, ZONE_IDS);
      lastV.current = v;
      lastBv.current = v;
      setSyncMsg('הקוד חדש: העליתי את הנתונים מהמכשיר הזה לענן.');
    } else {
      const meta = data.meta && typeof data.meta === 'object' ? data.meta : {};
      const rb = cleanRemoteBranches(data.b);
      const ro = cleanRemoteOrders(data.o);
      const cloudB = snapshotMaps(rb.list, []).b;
      const cloudO = snapshotMaps([], ro.list).o;
      const base = loadSyncBase(code);
      const localMaps = snapshotMaps(local.branches, local.weeklyOrders);

      // what this phone did that the cloud has not seen yet
      let nextOrders = ro.list.slice();
      let addedOrders = 0;
      let keptEdits = 0;
      if (base) {
        // phone was synced before: bring back only work done while offline
        Object.entries(localMaps.o).forEach(([k, raw]) => {
          if (!(k in base)) {
            if (!(k in cloudO)) {
              nextOrders.push(JSON.parse(raw) as WeeklyOrder);
              addedOrders++;
            }
          } else if (base[k] !== raw && k in cloudO) {
            const d = fieldDiff(base[k], raw);
            if (Object.keys(d).length > 0) {
              nextOrders = nextOrders.map((o) => {
                if (fbKey(o.id) !== k) return o;
                const merged: Record<string, unknown> = { ...o };
                Object.entries(d).forEach(([f, val]) => {
                  if (val === null) delete merged[f];
                  else merged[f] = val;
                });
                return merged as WeeklyOrder;
              });
              keptEdits++;
            }
          }
        });
        // deleted on this phone while offline
        Object.keys(base).forEach((k) => {
          if (!(k in localMaps.o) && k in cloudO) {
            nextOrders = nextOrders.filter((o) => fbKey(o.id) !== k);
          }
        });
      } else if (freshConnect.current) {
        // joining a code from this phone for the first time: keep orders that exist only here
        Object.entries(localMaps.o).forEach(([k, raw]) => {
          if (!(k in cloudO)) {
            nextOrders.push(JSON.parse(raw) as WeeklyOrder);
            addedOrders++;
          }
        });
      }

      let nextBranches = rb.list.length > 0 ? rb.list.slice() : local.branches;
      let addedBranches = 0;
      if (rb.list.length > 0 && (base || freshConnect.current)) {
        local.branches.forEach((b) => {
          if (isUserBranchId(b.id) && !(fbKey(b.id) in cloudB)) {
            nextBranches.push(b);
            addedBranches++;
          }
        });
      }

      remoteB.current = rb.list.length > 0 ? cloudB : {};
      remoteO.current = cloudO;
      lastV.current = meta.v;
      lastBv.current = meta.bv;
      setBranches(nextBranches);
      setWeeklyOrders(nextOrders);
      // the cloud decides which days have the contractor's truck; a phone joining for the first time
      // keeps its own days only when the cloud has none yet
      const cloudCd = cdFromCloud(data.cd);
      if (cloudCd || !freshConnect.current) {
        remoteCd.current = cloudCd;
        setContractorDaysSet(cdList(cloudCd));
      } else {
        remoteCd.current = '';
      }
      // same for the zone agents: the cloud decides, unless a phone joining for the first time finds none there
      const cloudZa = cleanZoneAgents(mZa, ZONE_IDS);
      if (Object.keys(cloudZa).length > 0 || !freshConnect.current) {
        remoteZa.current = zoneAgentsKey(cloudZa, ZONE_IDS);
        setZoneAgents(cloudZa);
      } else {
        remoteZa.current = zoneAgentsKey({}, ZONE_IDS);
      }
      await removeJunk(code, rb.junk, ro.junk);
      const kept: string[] = [];
      if (addedOrders > 0) kept.push(`${addedOrders} הזמנות`);
      if (addedBranches > 0) kept.push(`${addedBranches} סניפים`);
      if (keptEdits > 0) kept.push(`${keptEdits} עדכונים`);
      setSyncMsg(
        kept.length > 0
          ? `התחברתי. שמרתי ${kept.join(', ')} שהיו רק בטלפון הזה, והם עולים עכשיו לענן.`
          : 'התחברתי: הנתונים מהענן נטענו למכשיר הזה.'
      );
    }
    lastFullO.current = Date.now();
    lastFullB.current = Date.now();
    freshConnect.current = false;
    saveSyncBase(code);
    syncReady.current = true;
    markSyncOk();
  }

  // once a day: a full copy in the cloud, keep the last 14
  async function dailyCloudBackup(code: string) {
    const today = israelDate();
    if (backupCheckedFor.current === today) return;
    backupCheckedFor.current = today;
    try {
      const meta = await readMeta(code);
      if (meta.lastBackup === today) return;
      await writeCloudBackup(code, today);
      const res = await fetch(`${FB_URL}/${code}/meta/lastBackup.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(today),
      });
      if (!res.ok) throw new Error('write ' + res.status);
      await pruneCloudBackups(code);
    } catch {
      backupCheckedFor.current = '';
    }
  }

  async function writeCloudBackup(code: string, key: string) {
    const { branches: bs, weeklyOrders: os } = stateRef.current;
    if (bs.length === 0) throw new Error('אין סניפים לגיבוי');
    const res = await fetch(`${FB_URL}/${code}__backups/${key}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      // ts is the server's clock: the database rules let a backup be deleted only once it is 14 days old
      body: JSON.stringify({ at: new Date().toISOString(), ts: { '.sv': 'timestamp' }, branches: bs, weeklyOrders: os }),
    });
    if (!res.ok) throw new Error('backup ' + res.status);
  }

  async function listCloudBackups(code: string): Promise<string[]> {
    const res = await fetch(`${FB_URL}/${code}__backups.json?shallow=true`);
    if (!res.ok) throw new Error('read ' + res.status);
    const data = await res.json();
    return Object.keys(data && typeof data === 'object' ? data : {}).sort();
  }

  async function pruneCloudBackups(code: string) {
    const keys = await listCloudBackups(code);
    const old = keys.slice(0, Math.max(0, keys.length - BACKUP_KEEP));
    if (old.length === 0) return;
    const patch: Record<string, null> = {};
    old.forEach((k) => (patch[k] = null));
    await fetch(`${FB_URL}/${code}__backups.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  }

  async function showCloudBackups() {
    if (!syncCode) return;
    setCloudBackupMsg('טוען…');
    try {
      const keys = await listCloudBackups(syncCode);
      setCloudBackups(keys.reverse());
      setCloudBackupMsg(keys.length === 0 ? 'עוד אין גיבויים בענן. הראשון נשמר היום באופן אוטומטי.' : '');
    } catch {
      setCloudBackupMsg('לא הצלחתי לקרוא את הגיבויים מהענן. בדוק אינטרנט ונסה שוב.');
    }
  }

  async function pickCloudBackup(key: string) {
    if (!syncCode) return;
    setCloudBackupMsg('טוען את הגיבוי…');
    try {
      const res = await fetch(`${FB_URL}/${syncCode}__backups/${key}.json`);
      if (!res.ok) throw new Error('read ' + res.status);
      const data = await res.json();
      const rawBranches = data && data.branches ? Object.values(data.branches) : [];
      const rawOrders = data && data.weeklyOrders ? Object.values(data.weeklyOrders) : [];
      if (rawBranches.length === 0) throw new Error('empty');
      setPendingImport({
        branches: rawBranches.map((x, i) => normalizeBranch((x || {}) as Record<string, unknown>, i)),
        orders: rawOrders
          .filter((x) => x && typeof x === 'object' && (x as Record<string, unknown>).branchId)
          .map((x, i) => normalizeOrderRemote(x as Record<string, unknown>, i)),
      });
      setCloudBackupMsg(`גיבוי ${backupLabel(key)} מוכן לשחזור, אשר למטה.`);
    } catch {
      setCloudBackupMsg('הגיבוי הזה לא נקרא. נסה תאריך אחר.');
    }
  }

  useEffect(() => {
    syncReady.current = false;
    if (!syncCode) {
      setSyncStatus('off');
      return;
    }
    let cancelled = false;
    const isCancelled = () => cancelled;
    setSyncStatus('connecting');

    const tick = async () => {
      if (busy.current || cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      busy.current = true;
      try {
        if (!syncReady.current) {
          await startSync(syncCode, isCancelled);
        } else {
          await pushIfNeeded(syncCode);
          await pullIfChanged(syncCode);
        }
        if (syncReady.current) {
          dailyCloudBackup(syncCode).catch(() => {});
          photoFlushPending(syncCode).catch(() => {});
          const log = stateRef.current.photoLog;
          const expired = new Set(expiredKeys(log, israelDate()));
          if (expired.size) {
            expired.forEach((k) => {
              if (!stateRef.current.weeklyOrders.some((o) => o.photo === k)) photoLocalPut(k, null);
            });
            setPhotoLog((prev) => {
              const next = { ...prev };
              expired.forEach((k) => delete next[k]);
              return next;
            });
            photoLogCloudPatch(syncCode, Object.fromEntries([...expired].map((k) => [k, null]))).catch(() => {});
          }
          photoPrune(
            syncCode,
            new Set([
              ...stateRef.current.weeklyOrders.map((o) => o.photo || '').filter(Boolean),
              ...Object.keys(log).filter((k) => !expired.has(k)),
            ])
          ).catch(() => {});
        }
      } catch {
        if (!cancelled) {
          setSyncStatus('error');
          if (!syncReady.current) {
            setSyncMsg('אין חיבור לענן כרגע. הנתונים נשמרים בטלפון, ואנסה שוב לבד כל כמה שניות.');
          }
        }
      } finally {
        busy.current = false;
      }
    };

    tick();
    const timer = window.setInterval(tick, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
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
      } catch {
        setSyncStatus('error');
      } finally {
        busy.current = false;
      }
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches, weeklyOrders, contractorDaysSet, zoneAgents, syncCode]);

  function connectSync(code: string) {
    const c = code.trim().toLowerCase();
    if (!/^[a-z0-9-]{8,128}$/.test(c)) { setSyncMsg('קוד לא תקין: 8 עד 128 תווים באנגלית, מספרים ומקפים בלבד.'); return; }
    if (c.length < 8) {
      setSyncMsg('הקוד קצר מדי. לפחות 8 תווים באנגלית או מספרים, או לחץ "צור קוד חדש".');
      return;
    }
    try {
      localStorage.setItem(SYNC_CODE_KEY, c);
    } catch {
      // ignore
    }
    freshConnect.current = true;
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
    remoteCd.current = '';
    remoteZa.current = zoneAgentsKey({}, ZONE_IDS);
    lastV.current = undefined;
    lastBv.current = undefined;
    setCloudBackups(null);
    setSyncCode('');
    setShowSyncCode(false);
    setSyncMsg('נותק. הנתונים נשארים במכשיר הזה בלבד.');
  }

  const syncWarning =
    syncCode && syncStatus === 'error' && (lastSyncOkAt === null || Date.now() - lastSyncOkAt > 2 * 60_000)
      ? lastSyncOkAt === null
        ? 'עוד לא התחברתי לענן. מה שתעשה נשמר בטלפון ויעלה כשיהיה אינטרנט.'
        : `לא מסונכרן מאז ${clockOf(lastSyncOkAt)}. מה שתעשה נשמר בטלפון ויעלה כשיהיה אינטרנט.`
      : '';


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
          chain: matchKnownChain(item.branchName) || item.branchName.split(' ')[0] || 'כללי',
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
          day: item.city === 'ללא עיר' ? item.day : inferFixedDayByCity(item.city, updatedBranches),
          dayLabel: DAY_SHORT_LABELS[item.city === 'ללא עיר' ? item.day : inferFixedDayByCity(item.city, updatedBranches)],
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
        day: safeDayFor(targetBranch, item.day),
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
    setLastAdded(null);
  }

  // Quick add: type a chain and a city, tap a branch, and the order lands on that branch's fixed day.
  const orderChains = useMemo(() => {
    const c: Record<string, number> = {};
    branches.forEach((b) => {
      c[b.chain] = (c[b.chain] || 0) + 1;
    });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [branches]);

  const orderResults = useMemo(() => {
    const chainToks = orderBranchInput.trim().split(/\s+/).filter(Boolean);
    const cityToks = orderCityInput.trim().split(/\s+/).filter(Boolean);
    if (chainToks.length === 0 && cityToks.length === 0) return [];
    return branches
      .filter((b) => {
        const aka = (allAliases[b.id] || []).join(' ');
        const chainHay = `${b.chain} ${b.name} ${aka}`;
        const cityHay = `${b.city} ${b.address || ''} ${b.name} ${aka}`;
        return chainToks.every((t) => chainHay.includes(t)) && cityToks.every((t) => cityHay.includes(t));
      })
      .sort((a, b) => a.city.localeCompare(b.city, 'he') || a.name.localeCompare(b.name, 'he'));
  }, [orderBranchInput, orderCityInput, branches, allAliases]);

  const openOrderDayByBranch = useMemo(() => {
    const m: Record<string, DayCode> = {};
    weeklyOrders.forEach((o) => {
      if (!o.delivered && !o.status) m[o.branchId] = o.day;
    });
    return m;
  }, [weeklyOrders]);

  const stopsByDayTruck = useMemo(() => {
    const m: Record<string, Set<string>> = {};
    dayOrders.forEach((o) => {
      if (o.delivered || o.status) return;
      const k = `${o.day}|${truckOf(o)}`;
      (m[k] = m[k] || new Set()).add(o.branchId);
    });
    return (d: DayCode, t: TruckId) => (m[`${d}|${t}`] ? m[`${d}|${t}`].size : 0);
  }, [dayOrders]);

  const contractorOn = useMemo(() => {
    const on = new Set<DayCode>(contractorDaysSet);
    dayOrders.forEach((o) => {
      if (truckOf(o) === 'contractor') on.add(o.day);
    });
    return (d: DayCode) => on.has(d);
  }, [contractorDaysSet, dayOrders]);

  useEffect(() => {
    try {
      localStorage.setItem(CONTRACTOR_DAYS_KEY, JSON.stringify(contractorDaysSet));
    } catch {
      /* storage full or blocked: the contractor truck still shows on days that have its orders */
    }
  }, [contractorDaysSet]);

  const vanOn = useMemo(() => {
    const on = new Set<DayCode>(vanDaysSet);
    dayOrders.forEach((o) => {
      if (truckOf(o) === 'van') on.add(o.day);
    });
    return (d: DayCode) => on.has(d);
  }, [vanDaysSet, dayOrders]);

  useEffect(() => {
    try {
      localStorage.setItem(ZONE_AGENTS_KEY, JSON.stringify(zoneAgents));
    } catch {
      /* storage full or blocked */
    }
  }, [zoneAgents]);

  useEffect(() => {
    try {
      localStorage.setItem(PHOTO_LOG_KEY, JSON.stringify(photoLog));
    } catch {
      /* storage full or blocked */
    }
  }, [photoLog]);

  // the agent the driver calls: the branch card's own agent, or else the agent of the branch's zone
  function withAgent(b: Branch): Branch {
    return { ...b, ...agentForBranch(b, zoneAgents[zoneOfBranch(b)]) };
  }

  function saveZoneAgents() {
    if (!zoneAgentsDraft) return;
    const bad = badZonePhones(zoneAgentsDraft);
    if (bad.length > 0) {
      const names = bad.map((z) => ZONES.find((x) => x.id === z)?.label || z).join(', ');
      window.alert(`הטלפון של הסוכן לא נראה כמו מספר ישראלי (${names}). אפשר לכתוב למשל 050-1234567.`);
      return;
    }
    setZoneAgents(cleanZoneAgents(zoneAgentsDraft, ZONE_IDS));
    setZoneAgentsDraft(null);
  }

  useEffect(() => {
    try {
      localStorage.setItem(VAN_DAYS_KEY, JSON.stringify(vanDaysSet));
    } catch {
      /* storage full or blocked: the van still shows on days that have its orders */
    }
  }, [vanDaysSet]);

  // the vehicles that go out on a day, each with its own list: our truck always, the others when added
  const trucksOn = useCallback(
    (d: DayCode): TruckId[] => TRUCKS.filter((t) => t === 'main' || (t === 'contractor' ? contractorOn(d) : vanOn(d))),
    [contractorOn, vanOn]
  );

  useEffect(() => {
    if (!trucksOn(selectedDay).includes(selectedTruck)) setSelectedTruck('main');
  }, [selectedDay, selectedTruck, trucksOn]);

  function addVan(d: DayCode) {
    setVanDaysSet((prev) => (prev.includes(d) ? prev : [...prev, d]));
    setSelectedTruck('van');
  }

  function removeVan(d: DayCode) {
    if (dayOrders.some((o) => o.day === d && truckOf(o) === 'van')) return;
    setVanDaysSet((prev) => prev.filter((x) => x !== d));
    setSelectedTruck('main');
  }

  function addContractorTruck(d: DayCode) {
    setContractorDaysSet((prev) => (prev.includes(d) ? prev : [...prev, d]));
    setSelectedTruck('contractor');
  }

  function removeContractorTruck(d: DayCode) {
    if (dayOrders.some((o) => o.day === d && truckOf(o) === 'contractor')) return;
    setContractorDaysSet((prev) => prev.filter((x) => x !== d));
    setSelectedTruck('main');
  }

  function setOrderTruck(orderId: string, t: TruckId) {
    const ord = weeklyOrders.find(o=>o.id===orderId);
    if (!ord || ord.loaded || ord.delivered || ord.status || ord.cheetah) return;
    if(t==='contractor' && !contractorOn(ord.day)) { setLastAssignedMsg('יש להפעיל משאית קבלן לפני שיבוץ'); return; }
    if (t === 'van') setVanDaysSet((prev) => (prev.includes(ord.day) ? prev : [...prev, ord.day]));
    setWeeklyOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, truck: truckField(t) } : o)));
  }

  // merchandiser / early-morning for this order only (the branch setting stays the default)
  // move an order to Cheetah (cartons) or back onto the truck on its day
  function setOrderCheetah(orderId: string, on: boolean) {
    setWeeklyOrders((prev) =>
      prev.map((o) =>
        o.id !== orderId || o.loaded || o.delivered || o.status
          ? o
          : on
          ? { ...o, cheetah: true, cartons: o.cartons || 1, jerHold: undefined, truck: undefined, loaded: undefined }
          : { ...o, cheetah: undefined, cartons: undefined, pallets: o.pallets || 1 }
      )
    );
  }

  function patchOrder(orderId: string, patch: Partial<WeeklyOrder>) {
    setWeeklyOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...patch } : o)));
  }

  // how the order leaves: on the main truck, the contractor's truck, or with Cheetah
  function setOrderWay(orderId: string, way: TruckId | 'cheetah') {
    const ord = weeklyOrders.find((o) => o.id === orderId);
    if (!ord || ord.loaded || ord.delivered || ord.status) return;
    if (way === 'cheetah') {
      setOrderCheetah(orderId, true);
      return;
    }
    if (way === 'contractor' && !contractorOn(ord.day)) { setLastAssignedMsg('יש להפעיל משאית קבלן לפני שיבוץ'); return; }
    if (way === 'van') setVanDaysSet((prev) => (prev.includes(ord.day) ? prev : [...prev, ord.day]));
    patchOrder(orderId, {cheetah:undefined,cartons:undefined,pallets:ord.pallets||1,truck:truckField(way)});
  }

  function setOrderCartons(orderId: string, cartons: number) {
    setWeeklyOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, cartons: Math.max(1, cartons) } : o)));
  }

  function setOrderFlag(orderId: string, field: 'merch' | 'early', value: boolean) {
    setWeeklyOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, [field]: value } : o)));
  }

  // Region day first. On that day the order goes to the vehicle Stas chose, and only to it:
  // our truck and the contractor's vehicles are kept apart, so nothing moves to the contractor
  // by itself when our truck is full. A center order moves to the other center day only when
  // the chosen vehicle has no room on the first day.
  function slotFor(b: Pick<Branch, 'id' | 'city' | 'zone' | 'day'>, want: TruckId = quickTruck): { day: DayCode; truck: TruckId } {
    const isNewStop = (d: DayCode, t: TruckId) =>
      !dayOrders.some((o) => o.day === d && truckOf(o) === t && o.branchId === b.id && !o.delivered && !o.status);
    const load = (d: DayCode, t: TruckId) => stopsByDayTruck(d, t) + (isNewStop(d, t) ? 1 : 0);
    const fits = (d: DayCode, t: TruckId) => load(d,t) <= DAY_STOP_LIMIT && dayOrders.filter(o => o.day === d && truckOf(o) === t && !o.delivered && !o.status).reduce((sum,o)=>sum+o.pallets,0) + orderPalletsInput <= 10;
    const pick = (d: DayCode): TruckId | null => {
      return fits(d, want) ? want : null;
    };
    const day = safeDayFor(b, quickDay ?? orderDayFor(b));
    const t = pick(day);
    if (t) return { day, truck: t };
    if (!quickDay && zoneOfBranch(b) === 'center') {
      const other = CENTER_DAYS.find((d) => d !== day && pick(d));
      if (other) return { day: other, truck: pick(other) as TruckId };
    }
    return { day, truck: want };
  }

  function slotDayFor(b: Pick<Branch, 'id' | 'city' | 'zone' | 'day'>): DayCode {
    return slotFor(b).day;
  }

  function addOrderFor(existing: Branch | null) {
    const rawChain = orderBranchInput.trim();
    const rawCity = (existing?.city || orderCityInput).trim();
    if (!existing && (!rawChain || !rawCity)) return;

    let targetBranch: Branch;
    let assignedDay: DayCode;
    let assignedTruck: TruckId = 'main';

    if (existing) {
      targetBranch = existing;
      const slot = slotFor(existing);
      assignedDay = slot.day;
      assignedTruck = slot.truck;
      setBranches((prev) =>
        prev.map((b) =>
          b.id === existing.id
            ? { ...b, activeToday: true, pallets: (openOrderDayByBranch[b.id] ? b.pallets || 0 : 0) + orderPalletsInput }
            : b
        )
      );
    } else {
      const homeDay = safeDayFor({ city: rawCity }, inferFixedDayByCity(rawCity, branches));
      const newId = `b-auto-${Date.now()}`;
      const slot = slotFor({ id: newId, city: rawCity, day: homeDay });
      assignedDay = slot.day;
      assignedTruck = slot.truck;
      const newBranch: Branch = {
        id: newId,
        chain: resolveChain(rawChain, rawChain, orderChains),
        name: `${rawChain} ${rawCity}`,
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
        day: homeDay,
        dayLabel: DAY_SHORT_LABELS[homeDay],
        priority: 0,
        opening: '08:00',
        pallets: orderPalletsInput,
        verified: false,
        note: '',
        earlyDropoff: false,
        requiresEuroPallet: false,
        needsMerchandiser: false,
        hasReturns: false,
        returnsNote: '',
        activeToday: true,
        delivered: false,
      };
      setBranches((prev) => [newBranch, ...prev]);
      targetBranch = newBranch;
    }

    if (quickCheetah) {
      const cOrder: WeeklyOrder = {
        id: `ord-${Date.now()}`,
        branchId: targetBranch.id,
        branchName: targetBranch.name,
        city: targetBranch.city,
        day: assignedDay,
        pallets: 0,
        hasReturns: false,
        returnsNote: '',
        orderNote: '',
        delivered: false,
        cheetah: true,
        cartons: orderPalletsInput,
      };
      setWeeklyOrders((prev) => [cOrder, ...prev]);
      setLastAdded({ orderId: cOrder.id, branchId: targetBranch.id });
      setLastAssignedMsg(`📦 ${targetBranch.name} יוצא עם צ'יטה • ${orderPalletsInput} קרטונים`);
      setOrderCityInput('');
      setOrderPalletsInput(1);
      setQuickCheetah(false);
      return;
    }

    const holdJer = zoneOfBranch(targetBranch) === 'jer';
    if (holdJer) assignedTruck = 'main';
    const newOrder: WeeklyOrder = {
      id: `ord-${Date.now()}`,
      branchId: targetBranch.id,
      branchName: targetBranch.name,
      city: targetBranch.city,
      day: assignedDay,
      pallets: orderPalletsInput,
      hasReturns: !!targetBranch.hasReturns,
      returnsNote: targetBranch.returnsNote || '',
      orderNote: '',
      delivered: false,
      truck: truckField(assignedTruck),
      merch: quickMerch || undefined,
      early: quickEarly || undefined,
      jerHold: holdJer || undefined,
    };

    setWeeklyOrders((prev) => [newOrder, ...prev]);
    if (holdJer) {
      setLastAdded({ orderId: newOrder.id, branchId: targetBranch.id });
      const waiting = jerHeld.length + 1;
      setLastAssignedMsg(
        `✅ ${targetBranch.name} נכנס לקו ירושלים • ${orderPalletsInput} משטחים. ${waiting} הזמנות מחכות לקו. כשתחליט לצאת, בחר יום בלוח`
      );
      setOrderCityInput('');
      setOrderPalletsInput(1);
      setQuickMerch(false);
      setQuickEarly(false);
      return;
    }
    if (assignedTruck === 'contractor') addContractorTruck(assignedDay);
    else if (assignedTruck === 'van') addVan(assignedDay);
    else setSelectedTruck('main');
    setLastAdded({ orderId: newOrder.id, branchId: targetBranch.id });
    const alreadyThere = weeklyOrders.some(
      (o) => o.day === assignedDay && truckOf(o) === assignedTruck && o.branchId === targetBranch.id && !o.delivered && !o.status
    );
    const stopsAfter = stopsByDayTruck(assignedDay, assignedTruck) + (alreadyThere ? 0 : 1);
    const truckNote = assignedTruck !== 'main' || trucksOn(assignedDay).length > 1 ? `, ${TRUCK_LABELS[assignedTruck]}` : '';
    const palletLoad = dayOrders.filter(o=>o.day===assignedDay && truckOf(o)===assignedTruck && !o.delivered && !o.status).reduce((sum,o)=>sum+o.pallets,0)+orderPalletsInput;
    const palletWarning = palletLoad > 10 ? ` ⚠️ ${palletLoad}/10 משטחים: נדרש שינוי שיבוץ` : '';
    const loadNote =
      stopsAfter > DAY_STOP_MAX
        ? ` ⚠️ ${stopsAfter} עצירות, יותר מ־${DAY_STOP_MAX}. אפשר להוסיף משאית קבלן או להעביר משהו ליום אחר`
        : stopsAfter > DAY_STOP_LIMIT
        ? ` ⚠️ ${stopsAfter} עצירות במשאית הזו`
        : ` (${stopsAfter} עצירות במשאית הזו)`;
    setLastAssignedMsg(
      `✅ ${targetBranch.name} נכנס ליום ${DAY_SHORT_LABELS[assignedDay]}${truckNote} • ${orderPalletsInput} משטחים${quickMerch ? ' • 👷 סדרן' : ''}${quickEarly ? ' • 🌅 מוקדם' : ''}${loadNote}${palletWarning}`
    );
    handleDayChange(assignedDay);

    // keep the chain so the next branch of the same chain is one tap away
    setOrderCityInput('');
    setOrderPalletsInput(1);
    setQuickMerch(false);
    setQuickEarly(false);
  }

  function undoLastAdded() {
    if (!lastAdded) return;
    removeWeeklyOrder(lastAdded.orderId, lastAdded.branchId);
    setLastAdded(null);
    setLastAssignedMsg('בוטל');
  }

  function handleAddIncomingOrder(e: React.FormEvent) {
    e.preventDefault();
    if (orderResults.length === 1) addOrderFor(orderResults[0]);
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
      prev.map((o) => {
        if (o.dueDate || o.jerHold || o.cheetah || o.thuOk || !dayById[o.branchId]) return o;
        const b = branches.find((x) => x.id === o.branchId);
        if (b && zoneOfBranch(b) === 'jer' && !o.delivered && !o.status) return { ...o, jerHold: true, truck: undefined };
        // center orders may sit on either center day
        if (b && zoneOfBranch(b) === 'center' && CENTER_DAYS.includes(o.day)) return o;
        return { ...o, day: dayById[o.branchId] };
      })
    );
    setLastAssignedMsg('✅ כל הסניפים שובצו לימים לפי תוכנית האזורים.');
  }

  // one-time migration: put every branch on the zone-based weekly plan
  useEffect(() => {
    try {
      if (localStorage.getItem(PLAN_FLAG_KEY)) return;
      localStorage.setItem(PLAN_FLAG_KEY, '1');
    } catch {
      return;
    }
    applyZonePlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // No south on Thursday, ever: move any south branch or open order still sitting on
  // Thursday to its zone day. Runs again after a sync brings older data.
  useEffect(() => {
    const badBranch = branches.some((b) => dayBlockedFor(b, b.day));
    const badOrder = weeklyOrders.some((o) => {
      if (o.delivered || o.status || o.jerHold || o.thuOk || o.day !== 'ה') return false;
      const b = branchById.get(o.branchId) || { city: o.city, zone: undefined };
      return dayBlockedFor(b, o.day);
    });
    if (!badBranch && !badOrder) return;
    if (badBranch) {
      setBranches((prev) =>
        prev.map((b) => {
          if (!dayBlockedFor(b, b.day)) return b;
          const d = planDayOfCity(b.city, zoneOfBranch(b));
          return { ...b, day: d, dayLabel: DAY_SHORT_LABELS[d] };
        })
      );
    }
    if (badOrder) {
      setWeeklyOrders((prev) =>
        prev.map((o) => {
          if (o.delivered || o.status || o.jerHold || o.thuOk || o.day !== 'ה') return o;
          const b = branchById.get(o.branchId) || { city: o.city, zone: undefined };
          if (!dayBlockedFor(b, o.day)) return o;
          if (zoneOfBranch(b) === 'jer') return { ...o, jerHold: true, truck: undefined, dueDate: undefined };
          return { ...o, day: planDayOfCity(b.city, zoneOfBranch(b)), dueDate: undefined };
        })
      );
    }
  }, [branches, weeklyOrders]);

  // Send the waiting Jerusalem orders (all, or one urgent order) out on a day. If the main
  // truck already has stops that day, they go on a contractor truck of their own.
  function sendJerRun(day: DayCode, onlyId?: string) {
    if (day === 'ה') return;
    const ids = new Set(jerHeld.filter((o) => !onlyId || o.id === onlyId).map((o) => o.id));
    if (ids.size === 0) return;
    const truck: TruckId = stopsByDayTruck(day, 'main') > 0 ? 'contractor' : 'main';
    setWeeklyOrders((prev) =>
      prev.map((o) =>
        ids.has(o.id) ? { ...o, day, jerHold: undefined, dueDate: undefined, truck: truck === 'contractor' ? 'contractor' : undefined } : o
      )
    );
    if (truck === 'contractor') addContractorTruck(day);
    else setSelectedTruck('main');
    setLastAssignedMsg(
      `✅ ${ids.size === 1 && onlyId ? 'ההזמנה' : `קו ירושלים (${ids.size} הזמנות)`} יוצא ביום ${DAY_SHORT_LABELS[day]}, ${TRUCK_LABELS[truck]}`
    );
    handleDayChange(day);
  }

  // Stas's facts about the Jerusalem branches (Dec 11), applied once on this device
  useEffect(() => {
    try {
      if (localStorage.getItem(JER_FACTS_KEY)) return;
      localStorage.setItem(JER_FACTS_KEY, '1');
    } catch {
      return;
    }
    const early = new Set(['b-339', 'b-548', 'b-204', 'b-287']);
    setBranches((prev) =>
      prev.map((b) => {
        if (early.has(b.id)) return { ...b, earlyDropoff: true };
        if (b.id === 'b-258' || b.id === 'b-491') return { ...b, opening: '07:30' };
        if (b.id === 'b-547') return { ...b, requiresEuroPallet: true };
        if (b.id === 'b-338') {
          const add = 'קניון לב הפסגה נפתח ב-7:00. פריקה בקומה 2 ליד בנק הפועלים';
          return { ...b, opening: '07:00', note: (b.note || '').includes('בנק הפועלים') ? b.note : [add, b.note].filter(Boolean).join(' • ') };
        }
        return b;
      })
    );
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

  function changeOrderDay(orderId: string, day: DayCode): boolean {
    const ord = weeklyOrders.find((o) => o.id === orderId);
    const b = ord ? branches.find((x) => x.id === ord.branchId) || { city: ord.city, zone: undefined } : null;
    if (!ord || ord.loaded || ord.delivered || ord.status) return false;
    let thuOk: true | undefined;
    if (dayBlockedFor(b, day)) {
      if (!thursdaySouthNeedsApproval(b, day) || !window.confirm(THURSDAY_SOUTH_CONFIRM)) {
        setLastAssignedMsg('ביום חמישי לא יוצאים לדרום ולירושלים. ההזמנה נשארה ביום שלה');
        setLastAdded(null);
        return false;
      }
      thuOk = true;
    }
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, day, thuOk, dueDate: undefined } : o))
    );
    return true;
  }

  function resetOrderDay(orderId: string, branchDay: DayCode) {
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, day: branchDay, thuOk: undefined, dueDate: undefined } : o))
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
    const pOrd = weeklyOrders.find((o) => o.id === orderId);
    const pBranch = pOrd ? branches.find((x) => x.id === pOrd.branchId) || { city: pOrd.city, zone: undefined } : null;
    let thuOk: true | undefined;
    if (dayBlockedFor(pBranch, map[dow])) {
      if (!thursdaySouthNeedsApproval(pBranch, map[dow]) || !window.confirm(THURSDAY_SOUTH_CONFIRM)) {
        setPostponeErr('ביום חמישי לא יוצאים לדרום ולירושלים, בחר יום אחר');
        return;
      }
      thuOk = true;
    }
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, day: map[dow], thuOk, dueDate: postponeDate } : o))
    );
    setPostponingId('');
    setPostponeDate('');
    setPostponeErr('');
  }

  function formatDueDate(iso: string): string {
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}/${m}` : iso;
  }

  // ===== pallet photo at delivery =====
  const photoInputRef = useRef<HTMLInputElement>(null);
  const photoTargetRef = useRef<{ orderIds: string[]; title: string } | null>(null);
  const [photoView, setPhotoView] = useState<{ key: string; orderIds: string[]; title: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoToast, setPhotoToast] = useState('');

  function takePhoto(orderIds: string[], title: string) {
    if (orderIds.length === 0) return;
    photoTargetRef.current = { orderIds, title };
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
      photoInputRef.current.click();
    }
  }

  function showPhotoToast(t: string) {
    setPhotoToast(t);
    window.setTimeout(() => setPhotoToast(''), 3000);
  }

  // what the gallery keeps about a photo: the branch of the stop and when it was taken
  function photoEntryFor(orderIds: string[], at: string): PhotoEntry | null {
    const o = weeklyOrders.find((x) => orderIds.includes(x.id));
    if (!o) return null;
    const b = branches.find((x) => x.id === o.branchId);
    return { b: o.branchId, n: b?.name || o.branchName, c: b?.city || o.city, ch: b?.chain || '', at };
  }

  function photoLogChange(add: Record<string, PhotoEntry>, remove: string[]) {
    setPhotoLog((prev) => {
      const next = { ...prev, ...add };
      remove.forEach((k) => delete next[k]);
      return next;
    });
    if (syncCode) {
      const patch: Record<string, PhotoEntry | null> = { ...add };
      remove.forEach((k) => (patch[k] = null));
      photoLogCloudPatch(syncCode, patch).catch(() => {});
    }
  }

  // gallery: bring in photos taken on other phones, and record photos of current orders taken before the record existed
  const [galleryMsg, setGalleryMsg] = useState('');
  const [galleryView, setGalleryView] = useState<{ key: string; title: string } | null>(null);
  useEffect(() => {
    if (tab !== 'gallery') return;
    let alive = true;
    (async () => {
      const local = stateRef.current.photoLog;
      const add: PhotoLog = {};
      for (const o of stateRef.current.weeklyOrders) {
        if (!o.photo || local[o.photo] || add[o.photo]) continue;
        const b = stateRef.current.branches.find((x) => x.id === o.branchId);
        add[o.photo] = { b: o.branchId, n: b?.name || o.branchName, c: b?.city || o.city, ch: b?.chain || '', at: dayOfKey(o.photo) };
      }
      let cloud: PhotoLog | null = null;
      if (syncCode) {
        setGalleryMsg('טוען תמונות מהענן…');
        cloud = await photoLogCloudGet(syncCode);
        if (!alive) return;
        setGalleryMsg(cloud ? '' : 'אין חיבור לענן כרגע, מוצגות רק התמונות שבטלפון הזה.');
      }
      const merged = { ...(cloud || {}), ...local, ...add };
      const expired = expiredKeys(merged, israelDate());
      expired.forEach((k) => delete merged[k]);
      setPhotoLog(merged);
      if (syncCode && cloud) {
        const up: Record<string, PhotoEntry | null> = {};
        for (const [k, e] of Object.entries(merged)) if (!cloud[k]) up[k] = e;
        for (const k of expired) if (cloud[k]) up[k] = null;
        photoLogCloudPatch(syncCode, up).catch(() => {});
      }
    })();
    return () => {
      alive = false;
    };
  }, [tab, syncCode]);

  async function onPhotoPicked(file: File | undefined) {
    const target = photoTargetRef.current;
    photoTargetRef.current = null;
    if (!file || !target) return;
    setPhotoBusy(true);
    try {
      const data = await compressPhoto(file);
      const key = newPhotoKey();
      await photoLocalPut(key, data);
      const oldKeys = new Set(
        weeklyOrders.filter((o) => target.orderIds.includes(o.id) && o.photo).map((o) => o.photo as string)
      );
      setWeeklyOrders((prev) => prev.map((o) => (target.orderIds.includes(o.id) ? { ...o, photo: key } : o)));
      if (photoView) setPhotoView({ ...photoView, key });
      let uploaded = false;
      if (syncCode) {
        uploaded = await photoCloudPut(syncCode, key, data);
        if (!uploaded) photoPendingSet([...photoPendingList(), key]);
      }
      oldKeys.forEach((k) => {
        photoLocalPut(k, null);
        if (syncCode) photoCloudPut(syncCode, k, null);
      });
      const entry = photoEntryFor(target.orderIds, `${israelDate()} ${israelTime()}`);
      photoLogChange(entry ? { [key]: entry } : {}, [...oldKeys]);
      showPhotoToast(
        !syncCode ? '📸 התמונה נשמרה בטלפון' : uploaded ? '📸 התמונה נשמרה ועלתה לענן' : '📸 נשמרה בטלפון, תעלה לענן כשתחזור קליטה'
      );
    } catch {
      showPhotoToast('לא הצלחתי לשמור את התמונה, נסה שוב');
    } finally {
      setPhotoBusy(false);
    }
  }

  function deletePhoto(key: string, orderIds: string[]) {
    setWeeklyOrders((prev) => prev.map((o) => (orderIds.includes(o.id) && o.photo === key ? { ...o, photo: undefined } : o)));
    photoLocalPut(key, null);
    photoPendingSet(photoPendingList().filter((k) => k !== key));
    if (syncCode) photoCloudPut(syncCode, key, null);
    photoLogChange({}, [key]);
    setPhotoView(null);
  }

  // one button for a stop: take a photo, or open the one already taken
  function photoButton(orders: WeeklyOrder[], title: string, cls = 'btn btn-sm') {
    const ids = orders.map((o) => o.id);
    const key = orders.find((o) => o.photo)?.photo;
    return key ? (
      <button type="button" className={`${cls} btn-photo has`} onClick={() => setPhotoView({ key, orderIds: ids, title })}>
        🖼 תמונת משטח
      </button>
    ) : (
      <button type="button" className={`${cls} btn-photo`} disabled={photoBusy} onClick={() => takePhoto(ids, title)}>
        {photoBusy ? 'שומר…' : '📸 צלם משטח'}
      </button>
    );
  }

  function toggleOrderDelivered(orderId: string, branchId: string) {
    const ord = weeklyOrders.find((o) => o.id === orderId);
    if (!ord) return;
    const next = !ord.delivered;
    setWeeklyOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, delivered: next, status: next ? 'done' : undefined, statusAt: next ? nowHHMM() : undefined, failReason: undefined }
          : o
      )
    );
    setBranches((prev) => prev.map((b) => (b.id === branchId ? { ...b, delivered: next } : b)));
  }

  function nowHHMM(): string {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  // driver screen: mark every order of this branch on the selected day
  // retTaken: at a stop with returns, whether the driver took them (asked when he presses סופק)
  function setStopStatus(branchId: string, status: 'done' | 'failed' | null, reason = '', retTaken?: 'yes' | 'no') {
    const at = nowHHMM();
    setWeeklyOrders((prev) =>
      prev.map((o) =>
        belongsToDispatch(o, branchId, selectedDay, selectedTruck)
          ? {
              ...o,
              status: status || undefined,
              failReason: status === 'failed' ? reason : undefined,
              statusAt: status ? at : undefined,
              retTaken: status === 'done' ? retTaken : undefined,
              delivered: status === 'done',
            }
          : o
      )
    );
    // once every stop of this run is marked, the returns the driver took are back at the warehouse:
    // clear the returns mark of those branches (a "לא לקחתי" or a failed stop keeps it, so he is asked next time)
    const routeDone = !!status && runStops.length > 0 && runStops.every((s) => s.branch.id === branchId || s.status !== 'open');
    const clearRet = new Set(
      routeDone
        ? runStops
            .filter((s) => (s.branch.id === branchId ? status === 'done' && retTaken === 'yes' : s.status === 'done' && s.retTaken === 'yes'))
            .map((s) => s.branch.id)
        : []
    );
    setBranches((prev) =>
      prev.map((b) => {
        let nb = b.id === branchId ? { ...b, delivered: status === 'done' } : b;
        if (clearRet.has(b.id) && (nb.hasReturns || nb.returnsNote || nb.returnDoc)) {
          nb = { ...nb, hasReturns: false, returnsNote: '' };
          delete nb.returnDoc;
        }
        return nb;
      })
    );
    setFailPickId(null);
    setRetAskId(null);
  }

  function toggleLoaded(branchId: string, value: boolean) {
    setWeeklyOrders((prev) =>
      prev.map((o) => (canChangeLoading(o, branchId, selectedDay, selectedTruck) ? { ...o, loaded: value || undefined } : o))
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
      name: editingBranch.name.trim(),
      city: editingBranch.city.trim(),
      chain: resolveChain(editingBranch.chain, editingBranch.name, orderChains),
      dayLabel: DAY_SHORT_LABELS[editingBranch.day] || editingBranch.dayLabel,
      verified: !!editingBranch.address.trim() && editingBranch.verified,
    };
    if (normalized.supplierGps && normalized.supplierGps.trim()) {
      const point = parseGpsPoint(normalized.supplierGps);
      if (!point) {
        window.alert(isShortMapsLink(normalized.supplierGps)
          ? 'קישור מקוצר של גוגל מפות לא מכיל את הנקודה. פתח אותו, לחץ לחיצה ארוכה על מקום הפריקה והעתק את המספרים שמופיעים למעלה, או לחץ "המיקום שלי" כשאתה עומד בפריקה.'
          : 'נקודת פריקה לא תקינה. אפשר להדביק מספרים מגוגל מפות (למשל 32.06969, 34.86561 או 32°04\'10.9"N 34°51\'56.2"E), קישור מלא של גוגל מפות, או ללחוץ "המיקום שלי".');
        return;
      }
      normalized.supplierGps = point;
    } else {
      normalized.supplierGps = '';
    }
    normalized.agentName = (normalized.agentName || '').trim();
    normalized.agentPhone = (normalized.agentPhone || '').trim();
    if (normalized.agentPhone && !localPhone(normalized.agentPhone)) {
      window.alert('הטלפון של הסוכן לא נראה כמו מספר ישראלי. אפשר לכתוב למשל 050-1234567.');
      return;
    }
    normalized.contactName = (normalized.contactName || '').trim();
    normalized.contactPhone = (normalized.contactPhone || '').trim();
    if (normalized.contactPhone && !localPhone(normalized.contactPhone)) {
      window.alert('הטלפון של איש הקשר לא נראה כמו מספר ישראלי. אפשר לכתוב למשל 050-1234567.');
      return;
    }

    if (isAddingNew) {
      setBranches((prev) => [normalized, ...prev]);
    } else {
      const before = branches.find((b) => b.id === normalized.id);
      const dayChanged = !!before && before.day !== normalized.day;
      updateBranch(normalized);
      setWeeklyOrders((prev) =>
        prev.map((o) =>
          o.branchId === normalized.id
            ? { ...o, branchName: normalized.name, city: normalized.city, day: dayChanged && !o.loaded && !o.delivered && !o.status && !o.cheetah ? normalized.day : o.day }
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

  function closeEditor() {
    setEditingBranch(null);
    setIsAddingNew(false);
    setConfirmDelete(false);
  }

  // the edit sheet sits over the screen; stop the page behind it from scrolling
  useEffect(() => {
    if (!editingBranch) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [editingBranch]);

  function openNewBranchForm() {
    setIsAddingNew(true);
    setEditingBranch({
      id: `b-custom-${Date.now()}`,
      chain: '',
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
        if (weeklyOrders.length > 0) throw new Error('גיבוי סניפים בלבד אינו מתאים לשחזור כשיש הזמנות קיימות');
        rawBranches = data;
      } else if (data && typeof data === 'object') {
        rawBranches = (data as Record<string, unknown>).branches;
        rawOrders = (data as Record<string, unknown>).weeklyOrders;
      }
      if (!Array.isArray(rawBranches) || rawBranches.length === 0) {
        throw new Error('הקובץ לא מכיל רשימת סניפים תקינה');
      }
      if (!Array.isArray(rawOrders)) throw new Error('רשימת ההזמנות אינה תקינה');
      if ([...rawBranches, ...rawOrders].some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error('הגיבוי מכיל רשומות פגומות');
      const importedBranches = rawBranches.map((item, i) =>
        normalizeBranch((item || {}) as Record<string, unknown>, i)
      );
      const importedOrders: WeeklyOrder[] = (Array.isArray(rawOrders) ? rawOrders : []).map((o, i) =>
        normalizeOrderRemote((o || {}) as Record<string, unknown>, i)
      );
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

  async function confirmImport() {
    if (!pendingImport) return;
    try {
      exportJsonBackup();
    } catch {
      setImportMsg({ ok: false, text: 'לא ניתן ליצור גיבוי מקומי לפני שחזור. השחזור נעצר.' });
      return;
    }
    if (syncCode) {
      // safety copy of what is there now, so the restore itself can be undone
      const now = new Date();
      const hm = clockOf(now.getTime()).replace(':', '');
      try {
        await writeCloudBackup(syncCode, `${israelDate(now)}-before-restore-${hm}`);
      } catch {
        setImportMsg({ ok: false, text: 'גיבוי הבטיחות בענן נכשל. השחזור נעצר כדי להגן על הנתונים. נסה שוב לאחר חיבור תקין.' });
        return;
      }
    }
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

  function isClosingDayOrder(order: WeeklyOrder, day: DayCode, today: string) {
    return order.day === day && !order.jerHold && !order.cheetah && (!order.dueDate || order.dueDate <= today);
  }

  function isClosedOrder(order: WeeklyOrder) {
    return order.delivered || order.status === 'done' || order.status === 'failed';
  }

  const closingDayOrders = dayOrders.filter((o) => isClosingDayOrder(o, selectedDay, israelDate()));
  const closingDayOpenCount = closingDayOrders.filter((o) => !isClosedOrder(o)).length;

  function markClosingDayDelivered() {
    const day = selectedDay;
    const today = israelDate();
    const ids = new Set(closingDayOrders.filter((o) => !isClosedOrder(o)).map((o) => o.id));
    if (!ids.size || !window.confirm(`לסמן ${ids.size} הזמנות פתוחות ביום ${DAY_SHORT_LABELS[day]} כסופקו? הזמנות שסומנו לא סופק לא ישתנו.`)) return;
    const at = nowHHMM();
    setWeeklyOrders((prev) =>
      prev.map((o) =>
        ids.has(o.id) && isClosingDayOrder(o, day, today) && !isClosedOrder(o)
          ? { ...o, delivered: true, status: 'done', statusAt: at, failReason: undefined }
          : o
      )
    );
  }

  function clearClosingDay() {
    const day = selectedDay;
    const today = israelDate();
    if (!closingDayOrders.length || closingDayOpenCount) return;
    const ids = new Set(closingDayOrders.map((o) => o.id));
    const failedCount = closingDayOrders.filter((o) => o.status === 'failed').length;
    const failureText = failedCount ? ` כולל ${failedCount} שסומנו לא סופק.` : '';
    if (!window.confirm(`למחוק רק את ${ids.size} ההזמנות הסגורות ביום ${DAY_SHORT_LABELS[day]}?${failureText} שאר הימים לא ישתנו. המחיקה לא ניתנת לביטול.`)) return;
    const canRemove = (o: WeeklyOrder) => ids.has(o.id) && isClosingDayOrder(o, day, today) && isClosedOrder(o);
    const remainingOrders = weeklyOrders.filter((o) => !canRemove(o));
    const affectedBranches = new Set(closingDayOrders.map((o) => o.branchId));
    setWeeklyOrders((prev) => prev.filter((o) => !canRemove(o)));
    setBranches((prev) =>
      prev.map((b) => {
        if (!affectedBranches.has(b.id)) return b;
        const remaining = remainingOrders.filter((o) => o.branchId === b.id);
        if (!remaining.length) return { ...b, activeToday: false, delivered: false, pallets: 0 };
        return { ...b, pallets: remaining.reduce((sum, o) => sum + o.pallets, 0) };
      })
    );
  }

  const dayBranchesAll = useMemo(
    () => branches.filter((b) => b.day === selectedDay),
    [branches, selectedDay]
  );

  const departureTime = departureByTruck[selectedTruck];
  const setDepartureTime = (v: string) => setDepartureByTruck((p) => ({ ...p, [selectedTruck]: v }));

  const orderBranchIdsForDay = useMemo(
    () =>
      new Set(
        dayOrders.filter((o) => o.day === selectedDay && truckOf(o) === selectedTruck).map((o) => o.branchId)
      ),
    [dayOrders, selectedDay, selectedTruck]
  );

  const activeDayCount = orderBranchIdsForDay.size;

  // order marks for the selected day and truck, by branch (any order of the branch counts)
  const orderMarksByBranch = useMemo(() => {
    const m = new Map<string, { merch?: boolean; early?: boolean }>();
    dayOrders
      .filter((o) => o.day === selectedDay && truckOf(o) === selectedTruck)
      .forEach((o) => {
        const cur = m.get(o.branchId) || {};
        if (o.merch !== undefined) cur.merch = (cur.merch ?? false) || o.merch;
        if (o.early !== undefined) cur.early = (cur.early ?? false) || o.early;
        m.set(o.branchId, cur);
      });
    return m;
  }, [dayOrders, selectedDay, selectedTruck]);

  // what this day's orders say for each stop: the pallets of the orders (not a number left on the
  // branch from another week or another day) and whether the stop was unloaded this run
  const dayStopOrders = useMemo(() => {
    const m = new Map<string, { pallets: number; done: boolean; returns: boolean }>();
    dayOrders
      .filter((o) => o.day === selectedDay && truckOf(o) === selectedTruck)
      .forEach((o) => {
        const cur = m.get(o.branchId) || { pallets: 0, done: true, returns: false };
        cur.pallets += o.pallets || 0;
        cur.done = cur.done && (o.status === 'done' || o.delivered);
        cur.returns = cur.returns || o.hasReturns;
        m.set(o.branchId, cur);
      });
    return m;
  }, [dayOrders, selectedDay, selectedTruck]);

  const branchesForRouting = useMemo(() => {
    const base = onlyActiveToday ? branches.filter((b) => orderBranchIdsForDay.has(b.id)) : dayBranchesAll;
    return base.map((b) => {
      const mk = orderMarksByBranch.get(b.id);
      const st = dayStopOrders.get(b.id);
      const out = { ...b, delivered: st ? st.done : false };
      if (st) {
        out.pallets = st.pallets;
        if (st.returns) out.hasReturns = true;
      }
      if (mk?.merch !== undefined) out.needsMerchandiser = mk.merch;
      if (mk?.early !== undefined) out.earlyDropoff = mk.early;
      return out;
    });
  }, [branches, dayBranchesAll, onlyActiveToday, orderBranchIdsForDay, orderMarksByBranch, dayStopOrders]);

  // route screen pallet stepper: change the order of that stop (the branch number only when there is no order)
  function adjustStopPallets(branchId: string, delta: number) {
    const target = dayOrders.find(
      (o) => o.branchId === branchId && o.day === selectedDay && truckOf(o) === selectedTruck
    );
    if (!target) {
      const b = branches.find((x) => x.id === branchId);
      setBranchPallets(branchId, Math.max(0, (b?.pallets || 0) + delta));
      return;
    }
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.id === target.id ? { ...o, pallets: Math.max(1, (o.pallets || 0) + delta) } : o))
    );
  }

  // real road distances for the cities on this route (the estimate until they arrive)
  const routeCities = useMemo(
    () => (branchesForRouting.length > 0 ? [HOME_CITY, ...branchesForRouting.map((b) => b.city)] : []),
    [branchesForRouting]
  );
  const { leg, source: roadSource } = useRoadLegs(routeCities, getCoords, estimateLeg);

  const autoRoute = useMemo(
    () => buildSmartRoute(branchesForRouting, selectedDay, customStartId, customEndId, leg, parseTimeToMinutes(departureTime)),
    [branchesForRouting, selectedDay, customStartId, customEndId, leg, departureTime]
  );

  // the order Stas set by hand for this day and truck (stops he did not place follow in the agent's order)
  const manualSeq = useMemo(() => {
    const m = new Map<string, number>();
    const prefix = `${selectedDay}:${selectedTruck}:`;
    dayOrders.forEach((o) => {
      if (o.day !== selectedDay || truckOf(o) !== selectedTruck || !o.seq?.startsWith(prefix)) return;
      const n = Number(o.seq.slice(prefix.length));
      const cur = m.get(o.branchId);
      if (cur === undefined || n < cur) m.set(o.branchId, n);
    });
    return m;
  }, [dayOrders, selectedDay, selectedTruck]);

  const smartRoute: SmartRouteResult = useMemo(() => {
    if (manualSeq.size === 0) return autoRoute;
    const agentIdx = new Map(autoRoute.ordered.map((b, i) => [b.id, i]));
    const ordered = [...autoRoute.ordered].sort((a, b) => {
      const sa = manualSeq.get(a.id);
      const sb = manualSeq.get(b.id);
      if (sa !== undefined && sb !== undefined) return sa - sb;
      if (sa !== undefined) return -1;
      if (sb !== undefined) return 1;
      return (agentIdx.get(a.id) || 0) - (agentIdx.get(b.id) || 0);
    });
    const km = Math.round(evaluate(ordered, HOME_CITY, parseTimeToMinutes(departureTime), leg).km);
    return {
      ...autoRoute,
      ordered,
      manual: true,
      totalKm: km,
      savedKm: 0,
      startReason: ordered.length ? `סידור ידני שלך: ${ordered[0].name}` : autoRoute.startReason,
      endReason: ordered.length ? `סידור ידני שלך: ${ordered[ordered.length - 1].name}` : autoRoute.endReason,
    };
  }, [autoRoute, manualSeq, departureTime, leg]);

  function moveRouteStop(branchId: string, dir: -1 | 1) {
    const ids = smartRoute.ordered.map((b) => b.id);
    const i = ids.indexOf(branchId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const pos = new Map(ids.map((id, k) => [id, k + 1]));
    setWeeklyOrders((prev) =>
      prev.map((o) =>
        o.day === selectedDay && truckOf(o) === selectedTruck && !o.jerHold && !o.cheetah && pos.has(o.branchId)
          ? { ...o, seq: `${selectedDay}:${selectedTruck}:${pos.get(o.branchId)}` }
          : o
      )
    );
  }

  function resetManualRoute() {
    setWeeklyOrders((prev) =>
      prev.map((o) => (o.day === selectedDay && truckOf(o) === selectedTruck && o.seq ? { ...o, seq: undefined } : o))
    );
  }

  const stopsWithEta = useMemo(() => {
    let currentMins = parseTimeToMinutes(departureTime);
    let prevCity = 'קצרין';
    return smartRoute.ordered.map((b) => {
      const l = leg(prevCity, b.city);
      const distKm = Math.round(l.km);
      const driveMins = Math.max(8, l.min);
      currentMins += driveMins;
      // the truck arrives, and unloads once the store can take it (opening / "arrive from")
      const arriveMins = currentMins;
      const ready = readyAt(b);
      if (ready > currentMins) currentMins = ready;
      const waitMins = currentMins - arriveMins;
      const eta = formatMinutes(currentMins);
      const arrivesBeforeOpen = waitMins > 0;
      const dayOffset = Math.floor(currentMins / 1440);
      currentMins += b.stopMinutes || 15;
      prevCity = b.city;
      return {
        branch: b,
        distFromPrevKm: distKm,
        eta,
        arrive: formatMinutes(arriveMins),
        waitMins,
        arrivesBeforeOpen,
        dayOffset,
        leaveMins: currentMins,
      };
    });
  }, [smartRoute.ordered, departureTime, leg]);

  const routeTotals = useMemo(() => {
    const startMins = parseTimeToMinutes(departureTime);
    let km = 0;
    let mins = 0;
    stopsWithEta.forEach((st) => {
      km += st.distFromPrevKm;
    });
    if (stopsWithEta.length > 0) mins = stopsWithEta[stopsWithEta.length - 1].leaveMins - startMins;
    if (stopsWithEta.length > 0) {
      const back = leg(stopsWithEta[stopsWithEta.length - 1].branch.city, HOME_CITY);
      km += back.km;
      mins += back.min;
    }
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return {
      km: smartRoute.totalKm || Math.round(km),
      endTime: formatMinutes(startMins + mins),
      durationText: `${h} שע׳ ${m} דק׳`,
    };
  }, [stopsWithEta, departureTime, leg, smartRoute.totalKm]);
  const roadNote =
    roadSource === 'road' ? 'מרחקי כביש אמיתיים' : roadSource === 'partial' ? 'מרחקי כביש בטעינה' : 'מרחקים משוערים';
  const optNote = smartRoute.ordered.length > 1
    ? `${smartRoute.exact ? '🧠 מסלול מיטבי לפי מרחק והמתנה משוערים' : '🧠 סידור מהיר לרשימה ארוכה'}${
        smartRoute.savedKm > 0 ? ` • חוסך ~${smartRoute.savedKm} ק״מ` : ''
      } • ${roadNote}`
    : '';
  // Waze takes one destination: the first stop of the route not yet delivered
  const nextNavStop = smartRoute.ordered.find((b) => !b.delivered) || null;

  // ---- delivery run: warehouse load order, driver marks, report ----
  const runStops = useMemo(() => {
    const byBranch = new Map<string, WeeklyOrder[]>();
    dayOrders
      .filter((o) => o.day === selectedDay && truckOf(o) === selectedTruck)
      .forEach((o) => byBranch.set(o.branchId, [...(byBranch.get(o.branchId) || []), o]));
    return stopsWithEta
      .map((st, idx) => ({ ...st, num: idx + 1, orders: byBranch.get(st.branch.id) || [] }))
      .filter((st) => st.orders.length > 0)
      .map((st) => {
        const failed = st.orders.find((o) => o.status === 'failed');
        const status: 'done' | 'failed' | 'open' = failed
          ? 'failed'
          : st.orders.every((o) => o.status === 'done')
          ? 'done'
          : 'open';
        return {
          ...st,
          status,
          failReason: failed?.failReason || '',
          statusAt: (failed || st.orders.find((o) => o.statusAt))?.statusAt || '',
          pallets: st.orders.reduce((sum, o) => sum + (o.pallets || 0), 0),
          loaded: st.orders.every((o) => o.loaded),
          hasReturns: st.orders.some((o) => o.hasReturns) || st.branch.hasReturns,
          returnsNote: st.orders.find((o) => o.hasReturns && o.returnsNote)?.returnsNote || (st.branch.hasReturns ? st.branch.returnsNote : '') || '',
          retTaken: st.orders.find((o) => o.retTaken)?.retTaken,
          returnDoc: st.orders.find((o) => o.hasReturns && o.returnDoc)?.returnDoc || (st.branch.hasReturns ? st.branch.returnDoc : undefined),
        };
      });
  }, [stopsWithEta, dayOrders, selectedDay, selectedTruck]);

  const runCounts = useMemo(() => {
    const done = runStops.filter((s) => s.status === 'done');
    const failed = runStops.filter((s) => s.status === 'failed');
    return {
      total: runStops.length,
      done: done.length,
      failed: failed.length,
      open: runStops.length - done.length - failed.length,
      palletsTotal: runStops.reduce((sum, s) => sum + s.pallets, 0),
      palletsDone: done.reduce((sum, s) => sum + s.pallets, 0),
      loaded: runStops.filter((s) => s.loaded).length,
    };
  }, [runStops]);

  const reportText = useMemo(() => {
    const lines = [
      `📋 דוח חלוקה • יום ${DAY_SHORT_LABELS[selectedDay]}${trucksOn(selectedDay).length > 1 ? ` • ${TRUCK_LABELS[selectedTruck]}` : ''}`,
      `✅ סופק: ${runCounts.done} מתוך ${runCounts.total} • ${runCounts.palletsDone} משטחים`,
    ];
    if (runCounts.failed > 0) {
      lines.push(`❌ לא סופק: ${runCounts.failed}`);
      runStops
        .filter((s) => s.status === 'failed')
        .forEach((s) => lines.push(`• ${s.branch.name}, ${s.branch.city}${s.failReason ? ` (${s.failReason})` : ''}`));
    }
    const retNo = runStops.filter((s) => s.status === 'done' && s.retTaken === 'no');
    const retYes = runStops.filter((s) => s.status === 'done' && s.retTaken === 'yes');
    if (retYes.length > 0) lines.push(`🔄 החזרות נלקחו: ${retYes.map((s) => s.branch.name).join(', ')}`);
    if (retNo.length > 0) {
      lines.push(`⚠️ החזרות לא נלקחו: ${retNo.length}`);
      retNo.forEach((s) => lines.push(`• ${s.branch.name}, ${s.branch.city}`));
    }
    if (runCounts.open > 0) {
      lines.push(`⏳ עוד לא סומן: ${runCounts.open}`);
      runStops.filter((s) => s.status === 'open').forEach((s) => lines.push(`• ${s.branch.name}, ${s.branch.city}`));
    }
    return lines.join('\n');
  }, [runStops, runCounts, selectedDay, selectedTruck, trucksOn]);

  async function copyReport() {
    try {
      if (navigator.share) {
        await navigator.share({ text: reportText });
        return;
      }
      await navigator.clipboard.writeText(reportText);
      setReportToast('✅ הדוח הועתק, אפשר להדביק בוואטסאפ');
    } catch {
      setReportToast('');
    }
    setTimeout(() => setReportToast(''), 4000);
  }

  const totalPalletsInRoute = smartRoute.ordered.reduce((sum, b) => sum + (b.pallets || 0), 0);
  const euroStopsInRoute = smartRoute.ordered.filter((b) => b.requiresEuroPallet).length;
  const returnStopsInRoute = smartRoute.ordered.filter((b) => b.hasReturns).length;

  // WhatsApp message for the merchandisers: only stops marked סדרן, in route order, with a time window
  const merchStops = useMemo(
    () => stopsWithEta.map((st, idx) => ({ ...st, idx })).filter((st) => st.branch.needsMerchandiser),
    [stopsWithEta]
  );
  const merchMessage = useMemo(() => {
    if (merchStops.length === 0) return '';
    const truckNote = trucksOn(selectedDay).length > 1 ? ` • ${TRUCK_LABELS[selectedTruck]}` : '';
    const lines: string[] = [
      `👷 *סידור הגעת המשאית לסדרנים • יום ${DAY_SHORT_LABELS[selectedDay]}${truckNote}*`,
      '',
    ];
    merchStops.forEach((st, i) => {
      const nextDay = st.dayOffset > 0 ? ' (למחרת)' : '';
      lines.push(`${i + 1}. *${st.branch.name}* – הגעה משוערת ${st.eta}${nextDay}`);
      const a = st.branch.address?.trim() || '';
      const where = !a ? st.branch.city : a.includes(st.branch.city) ? a : `${a}, ${st.branch.city}`;
      lines.push(`   📍 ${where} • ${st.branch.pallets || 0} משטחים`);
    });
    lines.splice(1, 0, `הגעה משוערת לסניף הראשון שדורש סדרן: ${merchStops[0].eta}${merchStops[0].dayOffset > 0 ? ' (למחרת)' : ''}`);
    lines.push('', 'השעות משוערות, אעדכן אם יש שינוי.');
    return lines.join('\n');
  }, [merchStops, selectedDay, selectedTruck, trucksOn]);

  // a new day, truck or departure time starts a fresh draft
  useEffect(() => {
    setMerchDraft((d) => (d === null ? null : merchMessage));
  }, [merchMessage]);

  const whatsAppRouteText = useMemo(() => {
    if (stopsWithEta.length === 0) return '';
    const lines: string[] = [
      `🚛 *קו חלוקה גדא י.קרן בע״מ — ${DAY_NAMES[selectedDay]}*`,
      `🕒 יציאה מקצרין: *${departureTime}* | 📏 ~${smartRoute.totalKm} ק״מ | 📦 סה״כ: *${totalPalletsInRoute} משטחים*`,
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
    euroStopsInRoute,
    returnStopsInRoute,
  ]);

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

  // address check of the whole list (read-only): open orders first, then likely duplicates
  const isDuplicateIssue = (list?: string[]) => !!list && list.some((t) => t.startsWith('כפילות') || t.startsWith('שם זהה'));
  const addressIssues = useMemo(() => auditAddresses(branches), [branches]);
  const openOrderBranchIds = useMemo(
    () => new Set(weeklyOrders.filter((o) => !o.delivered && !o.status).map((o) => o.branchId)),
    [weeklyOrders]
  );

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
        if (specialFilter === 'check' && !addressIssues.has(b.id)) return false;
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
          (specialFilter === 'check'
            ? (openOrderBranchIds.has(b.id) ? 1 : 0) - (openOrderBranchIds.has(a.id) ? 1 : 0) ||
              (isDuplicateIssue(addressIssues.get(b.id)) ? 1 : 0) - (isDuplicateIssue(addressIssues.get(a.id)) ? 1 : 0)
            : 0) ||
          (b.activeToday ? 1 : 0) - (a.activeToday ? 1 : 0) ||
          (DAY_ORDER[a.day] ?? 9) - (DAY_ORDER[b.day] ?? 9) ||
          a.priority - b.priority ||
          (a.city || '').localeCompare(b.city || '', 'he')
      );
  }, [branches, search, dayFilter, chainFilter, specialFilter, addressIssues, openOrderBranchIds]);

  useEffect(() => {
    setBranchLimit(40);
  }, [search, dayFilter, chainFilter, specialFilter]);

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
        <img src="/icons/gl-icon-192.png" alt="גדא לוגיסטיקה" onError={(e) => (e.currentTarget.style.display = 'none')} />
        <div style={{ flex: 1 }}>
          <h1>גדא לוגיסטיקה</h1>
          <p>גדא י.קרן בע״מ • {nowClock}</p>
        </div>
        <button type="button" className={`sync-pill sync-${syncStatus}`} onClick={() => setTab('backup')}>
          {syncStatus === 'ok' ? '☁ מסונכרן' : syncStatus === 'connecting' ? '☁ מתחבר…' : syncStatus === 'error' ? '☁ שגיאה' : '☁ מקומי'}
        </button>
        {euroCount > 0 && <span className="badge badge-danger">🚨 {euroCount} יורו</span>}
      </header>

      {(syncWarning || storageErr) && (
        <div className="sync-warning" role="alert" onClick={() => setTab('backup')}>
          {storageErr
            ? '⚠ הטלפון לא הצליח לשמור את הנתונים. פתח את "גיבוי" והורד גיבוי עכשיו.'
            : `⚠ ${syncWarning}`}
        </div>
      )}

      <nav>
        <button type="button" className={tab === 'weekly' ? 'active' : ''} aria-current={tab === 'weekly' ? 'page' : undefined} onClick={() => setTab('weekly')}>
          לוח שבועי
        </button>
        <button type="button" className={tab === 'route' ? 'active' : ''} aria-current={tab === 'route' ? 'page' : undefined} onClick={() => setTab('route')}>
          מסלול
        </button>
        <button type="button" className={tab === 'run' ? 'active' : ''} aria-current={tab === 'run' ? 'page' : undefined} onClick={() => setTab('run')}>
          ביצוע
        </button>
        <button type="button" className={tab === 'branches' ? 'active' : ''} aria-current={tab === 'branches' ? 'page' : undefined} onClick={() => setTab('branches')}>
          סניפים
        </button>
        <button type="button" className={tab === 'gallery' ? 'active' : ''} aria-current={tab === 'gallery' ? 'page' : undefined} onClick={() => setTab('gallery')}>
          🖼 גלריה
        </button>
        <button type="button" className={tab === 'backup' ? 'active' : ''} aria-current={tab === 'backup' ? 'page' : undefined} onClick={() => setTab('backup')}>
          גיבוי
        </button>
      </nav>

      <main>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => onPhotoPicked(e.target.files?.[0])}
        />
        {photoView && (
          <PhotoViewer
            code={syncCode}
            photoKey={photoView.key}
            title={photoView.title}
            onClose={() => setPhotoView(null)}
            onRetake={() => takePhoto(photoView.orderIds, photoView.title)}
            onDelete={() => deletePhoto(photoView.key, photoView.orderIds)}
          />
        )}
        {photoToast && <div className="ph-toast">{photoToast}</div>}
        {editingOrderId && !editingBranch && (() => {
          const o = weeklyOrders.find((x) => x.id === editingOrderId);
          if (!o) return null;
          const b = branchById.get(o.branchId);
          const way: TruckId | 'cheetah' = o.cheetah ? 'cheetah' : truckOf(o);
          const isMerch = o.merch ?? Boolean(b?.needsMerchandiser);
          const isEarly = o.early ?? Boolean(b?.earlyDropoff);
          const qty = o.cheetah ? o.cartons || 1 : o.pallets;
          const setQty = (n: number) =>
            o.cheetah ? setOrderCartons(o.id, n) : patchOrder(o.id, { pallets: Math.max(1, n) });
          const close = () => setEditingOrderId('');
          return (
            <div className="sheet-backdrop" onClick={close}>
              <div className="card modal-card sheet order-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                <div className="sheet-head">
                  <div>
                    <h2>{o.branchName}</h2>
                    <small>{b?.address?.trim() ? b.address : o.city}</small>
                  </div>
                  <button type="button" className="sheet-x" aria-label="סגור" onClick={close}>✕</button>
                </div>

                <div className="os-label">איך יוצא</div>
                <div className="os-chips">
                  {(['main', 'contractor', 'van', 'cheetah'] as const).map((w) => (
                    <button key={w} type="button" className={`chip ${way === w ? 'on' : ''}`} onClick={() => setOrderWay(o.id, w)}>
                      {w === 'cheetah' ? "📦 צ'יטה" : w === 'van' ? '🚐 רכב מסחרי קבלן' : w === 'main' ? '🚚 משאית ראשית' : '🚛 משאית קבלן'}
                    </button>
                  ))}
                </div>

                {!o.cheetah && (
                  <>
                    <div className="os-label">יום</div>
                    <div className="os-chips">
                      {DAYS_LIST.map((d) => {
                        const bb = b || { city: o.city, zone: undefined };
                        const blocked = dayBlockedFor(bb, d) && !thursdaySouthNeedsApproval(bb, d);
                        return (
                          <button
                            key={d}
                            type="button"
                            disabled={blocked}
                            title={blocked ? 'ביום חמישי לא יוצאים לדרום ולירושלים' : thursdaySouthNeedsApproval(bb, d) ? 'דרום וירושלים ביום חמישי: רק באישור' : undefined}
                            className={`chip ${o.day === d && !o.jerHold ? 'on' : ''}`}
                            onClick={() => {
                              if (changeOrderDay(o.id, d) && o.jerHold) patchOrder(o.id, { jerHold: undefined, day: d, dueDate: undefined });
                            }}
                          >
                            {DAY_SHORT_LABELS[d]}
                          </button>
                        );
                      })}
                    </div>
                    {b && b.day !== o.day && <small className="os-hint">היום הקבוע של הסניף: {DAY_SHORT_LABELS[b.day]}</small>}
                  </>
                )}

                <div className="os-label">{o.cheetah ? 'קרטונים' : 'משטחים'}</div>
                <div className="stepper os-stepper">
                  <button type="button" onClick={() => setQty(qty - 1)}>−</button>
                  <b>{qty}</b>
                  <button type="button" onClick={() => setQty(qty + 1)}>+</button>
                </div>

                {!o.cheetah && (
                  <div className="os-chips os-gap">
                    <button type="button" className={`chip ${isMerch ? 'on' : ''}`} aria-pressed={isMerch} onClick={() => setOrderFlag(o.id, 'merch', !isMerch)}>
                      👷 סדרן
                    </button>
                    <button type="button" className={`chip ${isEarly ? 'on' : ''}`} aria-pressed={isEarly} onClick={() => setOrderFlag(o.id, 'early', !isEarly)}>
                      🌅 מוקדם
                    </button>
                    <button type="button" className={`chip ${o.hasReturns ? 'on' : ''}`} aria-pressed={o.hasReturns} onClick={() => patchOrder(o.id, { hasReturns: !o.hasReturns })}>
                      🔄 החזרות
                    </button>
                    {o.hasReturns && (
                      <button
                        type="button"
                        className={`chip ${o.returnDoc ? 'on' : ''}`}
                        onClick={() => patchOrder(o.id, { returnDoc: nextReturnDoc(o.returnDoc) })}
                      >
                        {returnDocLabel(o.returnDoc)}
                      </button>
                    )}
                  </div>
                )}

                <label className="os-note">
                  הערה
                  <input value={o.orderNote} placeholder="לדוגמה: להתקשר לפני הגעה" onChange={(e) => patchOrder(o.id, { orderNote: e.target.value })} />
                </label>

                <div className="os-photo">{photoButton([o], o.branchName, 'btn')}</div>

                <div className="os-actions">
                  <button type="button" className={`btn ${o.delivered ? 'btn-done' : ''}`} onClick={() => toggleOrderDelivered(o.id, o.branchId)}>
                    {o.delivered ? (o.cheetah ? '✔ נשלח' : '✔ סופק') : o.cheetah ? 'סמן נשלח' : 'סמן סופק'}
                  </button>
                  {b && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setIsAddingNew(false);
                        setEditingBranch(b);
                      }}
                    >
                      ✏️ פרטי הסניף (כתובת, רשת…)
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      if (!window.confirm(`למחוק את ההזמנה של ${o.branchName}?`)) return;
                      removeWeeklyOrder(o.id, o.branchId);
                      close();
                    }}
                  >
                    🗑 מחק הזמנה
                  </button>
                  <button type="button" className="btn btn-gold" onClick={close}>
                    סיום
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
        {editingBranch && (
          <div className="sheet-backdrop" onClick={closeEditor}>
          <div className="card modal-card sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2>{isAddingNew ? 'הוספת סניף חדש' : `עריכת סניף: ${editingBranch.name}`}</h2>
              <button type="button" className="sheet-x" aria-label="סגור" onClick={closeEditor}>✕</button>
            </div>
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
                    list="chain-options"
                    value={editingBranch.chain}
                    placeholder="בחר רשת קיימת"
                    onChange={(e) => setEditingBranch({ ...editingBranch, chain: e.target.value })}
                  />
                  <datalist id="chain-options">
                    {orderChains.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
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
              <label>
                📍 נקודת פריקה (GPS) – הניווט של הנהג מוביל לכאן (אופציונלי)
                <input dir="ltr" value={editingBranch.supplierGps || ''} onChange={(e) => setEditingBranch({ ...editingBranch, supplierGps: e.target.value })} placeholder="32.12345, 35.12345" />
              </label>
              <div style={{ margin: '-4px 0 8px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    if (!navigator.geolocation) { window.alert('המכשיר לא נותן מיקום.'); return; }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        const point = parseGpsPoint(`${pos.coords.latitude}, ${pos.coords.longitude}`);
                        if (!point) { window.alert('המיקום שהתקבל לא נראה בישראל.'); return; }
                        setEditingBranch((prev) => (prev ? { ...prev, supplierGps: point } : prev));
                      },
                      () => window.alert('לא הצלחתי לקבל מיקום. צריך לאשר גישה למיקום בטלפון.'),
                      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
                    );
                  }}
                >
                  📍 המיקום שלי (לעמוד בפריקה)
                </button>
                <span style={{ fontSize: 12, opacity: 0.75 }}>או להדביק נקודה / קישור מגוגל מפות</span>
              </div>
              <label>
                קבלת ספקים החל משעה (אם ידועה)
                <input type="time" value={editingBranch.arriveFrom || ''} onChange={(e) => setEditingBranch({ ...editingBranch, arriveFrom: e.target.value })} />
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
                  <small style={{ marginInlineStart: 8, color: 'var(--muted)' }}>מקור: {editingBranch.addressSource}</small>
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
                  שם הסוכן (אופציונלי)
                  <input
                    value={editingBranch.agentName || ''}
                    onChange={(e) => setEditingBranch({ ...editingBranch, agentName: e.target.value })}
                    placeholder={zoneAgents[zoneOfBranch(editingBranch)]?.name ? `סוכן האזור: ${zoneAgents[zoneOfBranch(editingBranch)]?.name}` : 'שם הסוכן'}
                  />
                </label>
                <label>
                  טלפון הסוכן – רק אם שונה מסוכן האזור
                  <input
                    dir="ltr"
                    type="tel"
                    value={editingBranch.agentPhone || ''}
                    onChange={(e) => setEditingBranch({ ...editingBranch, agentPhone: e.target.value })}
                    placeholder="050-0000000"
                  />
                </label>
              </div>
              <div className="grid-2">
                <label>
                  איש קשר לתיאום אספקה
                  <select
                    value={editingBranch.contactRole || 'storekeeper'}
                    onChange={(e) => setEditingBranch({ ...editingBranch, contactRole: e.target.value === 'manager' ? 'manager' : 'storekeeper' })}
                  >
                    <option value="storekeeper">מחסנאי</option>
                    <option value="manager">מנהל סניף</option>
                  </select>
                </label>
                <label>
                  שם איש הקשר
                  <input
                    value={editingBranch.contactName || ''}
                    onChange={(e) => setEditingBranch({ ...editingBranch, contactName: e.target.value })}
                    placeholder="שם"
                  />
                </label>
              </div>
              <div className="grid-2">
                <label>
                  נייד של איש הקשר (לוואטסאפ בזמן העמסה)
                  <input
                    dir="ltr"
                    type="tel"
                    value={editingBranch.contactPhone || ''}
                    onChange={(e) => setEditingBranch({ ...editingBranch, contactPhone: e.target.value })}
                    placeholder="050-0000000"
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
                  <b>🌅 אישור קבוע להוריד מוקדם</b>
                  <br />
                  <small>בלי חתימה, לפני הפתיחה. הסוכן ישבץ את הסניף בתחילת הקו, וכמה סניפים כאלה לפי הסדר מקצרין</small>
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

              {editingBranch.hasReturns && (
                <div className="ret-doc-row">
                  <span>📄 תעודת החזרה</span>
                  {(['yes', 'no'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`pill ${editingBranch.returnDoc === v ? 'on' : ''}`}
                      aria-pressed={editingBranch.returnDoc === v}
                      onClick={() => {
                        const next = { ...editingBranch };
                        if (next.returnDoc === v) delete next.returnDoc;
                        else next.returnDoc = v;
                        setEditingBranch(next);
                      }}
                    >
                      {v === 'yes' ? 'יש' : 'אין'}
                    </button>
                  ))}
                </div>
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
                <button type="button" className="btn" onClick={closeEditor}>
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
          </div>
        )}

        {tab === 'weekly' && (
          <div>
            <form id="weekly-quick-add" className="card quick-add" onSubmit={handleAddIncomingOrder}>
              <label>יום חלוקה <select value={quickDay ?? ""} onChange={e=>setQuickDay(e.target.value ? e.target.value as DayCode : null)}><option value="">אוטומטי לפי סניף</option>{DAYS_LIST.map(d=><option key={d} value={d}>{DAY_SHORT_LABELS[d]}</option>)}</select></label>
              <div className="qa-row qa-two">
                <input
                  value={orderBranchInput}
                  onChange={(e) => setOrderBranchInput(e.target.value)}
                  placeholder="רשת או סניף"
                  autoComplete="off"
                  enterKeyHint="next"
                />
                <input
                  value={orderCityInput}
                  onChange={(e) => setOrderCityInput(e.target.value)}
                  placeholder="עיר"
                  autoComplete="off"
                  enterKeyHint="search"
                />
                <div className="stepper" aria-label={quickCheetah ? 'קרטונים' : 'משטחים'}>
                  <button type="button" onClick={() => setOrderPalletsInput(Math.max(1, orderPalletsInput - 1))}>−</button>
                  <b>{orderPalletsInput}</b>
                  <button type="button" onClick={() => setOrderPalletsInput(orderPalletsInput + 1)}>+</button>
                </div>
              </div>
              <NoteScan
                mode="order"
                branches={branches}
                aliases={allAliases}
                onPick={(b) => addOrderFor(b)}
                onLearn={(b, name) => learnAlias(b.id, name)}
                hint={(b) => (openOrderDayByBranch[b.id] ? `כבר בלוח ביום ${DAY_SHORT_LABELS[openOrderDayByBranch[b.id]]}` : DAY_SHORT_LABELS[slotDayFor(b)])}
              />
              <div className="qa-truck">
                <span>משאית:</span>
                <button type="button" className={`chip ${quickTruck === 'main' ? 'on' : ''}`} onClick={() => setQuickTruck('main')}>
                  🚚 ראשית
                </button>
                <button type="button" className={`chip ${quickTruck === 'contractor' ? 'on' : ''}`} onClick={() => setQuickTruck('contractor')}>
                  🚛 קבלן
                </button>
                <button type="button" className={`chip ${quickTruck === 'van' ? 'on' : ''}`} onClick={() => setQuickTruck('van')}>
                  🚐 מסחרי
                </button>
                <button type="button" className={`chip ${quickMerch ? 'on' : ''}`} aria-pressed={quickMerch} onClick={() => setQuickMerch(!quickMerch)}>
                  👷 סדרן
                </button>
                <button type="button" className={`chip ${quickEarly ? 'on' : ''}`} aria-pressed={quickEarly} onClick={() => setQuickEarly(!quickEarly)}>
                  🌅 מוקדם
                </button>
                <button type="button" className={`chip ${quickCheetah ? 'on' : ''}`} aria-pressed={quickCheetah} onClick={() => setQuickCheetah(!quickCheetah)}>
                  📦 צ'יטה{quickCheetah ? ` (${orderPalletsInput} קרטונים)` : ''}
                </button>
              </div>
              <div className="qa-chains">
                {orderChains.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip ${orderBranchInput.trim() === c ? 'on' : ''}`}
                    onClick={() => setOrderBranchInput(orderBranchInput.trim() === c ? '' : c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {orderResults.length > 0 && (
                <div className="qa-results">
                  <div className="qa-count">{orderResults.length} סניפים. לחיצה על סניף מכניסה אותו ללוח עם {orderPalletsInput} משטחים</div>
                  {orderResults.slice(0, 60).map((b) => (
                    <button key={b.id} type="button" className="qa-item" onClick={() => addOrderFor(b)}>
                      <b>{b.name}</b>
                      <span>
                        {allAliases[b.id] ? `"${allAliases[b.id][0]}" • ` : ''}
                        {b.city}
                        {b.address ? ` • ${b.address}` : ''}
                        {openOrderDayByBranch[b.id] ? ` • כבר בלוח ביום ${DAY_SHORT_LABELS[openOrderDayByBranch[b.id]]}` : ''}
                      </span>
                      <em>{DAY_SHORT_LABELS[slotDayFor(b)]}</em>
                    </button>
                  ))}
                  {orderResults.length > 60 && <div className="qa-count">מוצגים 60. כתוב עיר כדי לצמצם</div>}
                </div>
              )}
              {orderResults.length === 0 && orderBranchInput.trim() && orderCityInput.trim() && (
                <div className="qa-hint">
                  לא מצאתי סניף כזה.{' '}
                  <button type="button" className="btn btn-xs" onClick={() => addOrderFor(null)}>
                    הוסף סניף חדש: {orderBranchInput.trim()} {orderCityInput.trim()}
                  </button>
                </div>
              )}
              {lastAssignedMsg && (
                <div className="assigned-toast">
                  {lastAssignedMsg}
                  {lastAdded && (
                    <button type="button" className="btn btn-xs qa-undo" onClick={undoLastAdded}>
                      בטל
                    </button>
                  )}
                </div>
              )}
            </form>

            {dayOrders.length > 0 && (
              <details className="live-match-box">
                <summary>סגירת יום חלוקה</summary>
                <label>
                  בחר יום{' '}
                  <select value={selectedDay} onChange={(e) => handleDayChange(e.target.value as DayCode)}>
                    {DAYS_LIST.map((day) => <option key={day} value={day}>{DAY_SHORT_LABELS[day]}</option>)}
                  </select>
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                  <button type="button" className="btn btn-sm btn-done" disabled={!closingDayOpenCount} onClick={markClosingDayDelivered}>
                    סמן את כל הפתוחות כסופקו
                  </button>
                  <button type="button" className="btn btn-sm btn-del" disabled={!closingDayOrders.length || closingDayOpenCount > 0} onClick={clearClosingDay}>
                    נקה רק את יום {DAY_SHORT_LABELS[selectedDay]}
                  </button>
                </div>
                {!closingDayOrders.length ? <small>אין הזמנות לסגירה ביום הזה.</small> : closingDayOpenCount > 0 && (
                  <small>אפשר לנקות את היום אחרי שכל ההזמנות בו סומנו סופק או לא סופק.</small>
                )}
              </details>
            )}

            <div className="week-switch" role="tablist">
              <button type="button" role="tab" aria-selected={weekView === 'board'} className={weekView === 'board' ? 'on' : ''} onClick={() => setWeekView('board')}>
                🗂 לוח
              </button>
              <button type="button" role="tab" aria-selected={weekView === 'table'} className={weekView === 'table' ? 'on' : ''} onClick={() => setWeekView('table')}>
                📋 טבלת השבוע
              </button>
            </div>

            {weekView === 'table' && (
              <WeekTable
                dayOrders={dayOrders}
                cheetahOrders={cheetahOrders}
                branchById={branchById}
                zoneOf={zoneOfOrder}
                onOpen={setEditingOrderId}
                onAdd={(day) => { setQuickDay(day); setQuickCheetah(day === null); setQuickTruck('main'); document.getElementById('weekly-quick-add')?.scrollIntoView({block:'center',behavior:'smooth'}); document.querySelector<HTMLInputElement>('#weekly-quick-add input')?.focus({preventScroll:true}); }}
                onMove={(id, day) => {
                  const o = weeklyOrders.find(x => x.id === id);
                  if (!o || o.delivered || o.status || o.loaded) return;
                  if (!day) { setEditingOrderId(id); return; }
                  if (o.cheetah) { setEditingOrderId(id); return; }
                  const b = branchById.get(o.branchId) || {city:o.city,zone:undefined};
                  let thuOk: true | undefined;
                  if (dayBlockedFor(b, day)) {
                    if (!thursdaySouthNeedsApproval(b, day) || !window.confirm(THURSDAY_SOUTH_CONFIRM)) { setLastAssignedMsg('יום החלוקה אינו זמין לסניף זה'); return; }
                    thuOk = true;
                  }
                  patchOrder(id, {day, thuOk, dueDate:undefined});
                }}
                contractorOn={contractorOn}
                trucksOn={trucksOn}
                onAddContractor={(d) => setContractorDaysSet((prev) => (prev.includes(d) ? prev : [...prev, d]))}
                onRemoveContractor={(d) => {
                  if (dayOrders.some((o) => o.day === d && truckOf(o) === 'contractor')) return;
                  setContractorDaysSet((prev) => prev.filter((x) => x !== d));
                  if (selectedDay === d) setSelectedTruck('main');
                }}
                onRoute={(d) => {
                  handleDayChange(d);
                  setSelectedTruck('main');
                  setOnlyActiveToday(true);
                  setTab('route');
                }}
              />
            )}

            {weekView === 'board' && (
            <>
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
              {zonesInUse.size === 0 && (
                <div className="zm-empty">אין עדיין הזמנות השבוע. הוסף הזמנה למעלה או הדבק הודעה מוואטסאפ.</div>
              )}
              {ZONES.filter((z) => zonesInUse.has(z.id)).map((z) => (
                <div key={z.id} className="zm-row">
                  <span className="zm-zone">{z.label}</span>
                  {DAYS_LIST.map((d) => {
                    const os = dayOrders.filter(
                      (o) => o.day === d && zoneOfOrder(o) === z.id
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
                <span className="zm-zone">עצירות</span>
                {DAYS_LIST.map((d) => {
                  const on = trucksOn(d);
                  const st = Math.max(...on.map((t) => stopsByDayTruck(d, t)));
                  const hasC = on.length > 1;
                  const pl = dayOrders.filter((o) => o.day === d).reduce((sum, o) => sum + o.pallets, 0);
                  return (
                    <span
                      key={d}
                      className={`zm-cell ${st > DAY_STOP_MAX ? 'over' : st > DAY_STOP_LIMIT ? 'warn' : ''}`}
                    >
                      <b>
                        {hasC
                          ? on.map((t) => stopsByDayTruck(d, t)).join('+')
                          : st
                          ? `${st}/${DAY_STOP_LIMIT}`
                          : ''}
                      </b>
                      {hasC && <small>{on.slice(1).map((t) => TRUCK_SHORT[t].split(' ')[0]).join(' ')} קבלן</small>}
                      {pl > 0 && <small>{pl} מש׳</small>}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="plan-note">
              <span>א צפון • ב מרכז + שרון • ג דרום רחוק • ד דרום קרוב • ה מרכז בלבד, חוזרים מוקדם. ירושלים יוצאת בקו מיוחד. מרכז מקבל משאית פעמיים בשבוע</span>
              <button type="button" className="btn btn-xs" onClick={applyZonePlan}>שבץ מחדש לפי התוכנית</button>
            </div>

            {jerHeld.length > 0 && (
              <div className="jer-run">
                <div className="jer-head">
                  <b>
                    📍 קו ירושלים מחכה: {jerHeld.length} הזמנות • {jerHeld.reduce((sum, o) => sum + o.pallets, 0)} משטחים
                  </b>
                  <small>ירושלים יוצאת בקו מיוחד, בערך פעם בשבועיים. אפשר לשלוח הזמנה דחופה לבד.</small>
                </div>
                <ul>
                  {jerHeld.map((o) => (
                    <li key={o.id}>
                      <span>
                        {o.branchName} • {o.pallets} מש׳
                      </span>
                      <select
                        aria-label="שלח דחוף ליום"
                        value=""
                        onChange={(e) => e.target.value && sendJerRun(e.target.value as DayCode, o.id)}
                      >
                        <option value="">שלח דחוף ליום…</option>
                        {DAYS_LIST.filter((d) => d !== 'ה').map((d) => (
                          <option key={d} value={d}>
                            יום {DAY_SHORT_LABELS[d]}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="btn btn-xs" onClick={() => removeWeeklyOrder(o.id, o.branchId)}>
                        מחק
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="jer-actions">
                  <select aria-label="יום לקו ירושלים" value={jerRunDay} onChange={(e) => setJerRunDay(e.target.value as DayCode)}>
                    {DAYS_LIST.filter((d) => d !== 'ה').map((d) => {
                      const st = stopsByDayTruck(d, 'main');
                      return (
                        <option key={d} value={d}>
                          יום {DAY_SHORT_LABELS[d]} ({st ? `${st} עצירות במשאית הראשית` : 'ריק'})
                        </option>
                      );
                    })}
                  </select>
                  <button type="button" className="btn btn-gold btn-sm" onClick={() => sendJerRun(jerRunDay)}>
                    צא לקו ירושלים ביום {DAY_SHORT_LABELS[jerRunDay]}
                  </button>
                </div>
              </div>
            )}

            <div className="day-detail">
              <div className="dd-head">
                <h2>
                  יום {DAY_SHORT_LABELS[selectedDay]} • {dayOrders.filter((o) => o.day === selectedDay).length} הזמנות •{' '}
                  {dayOrders.filter((o) => o.day === selectedDay).reduce((sum, o) => sum + o.pallets, 0)} משטחים
                  <small className="dd-trucks">
                    🚚 ראשית {stopsByDayTruck(selectedDay, 'main')}/{DAY_STOP_LIMIT}
                    {contractorOn(selectedDay) && <> • 🚛 קבלן {stopsByDayTruck(selectedDay, 'contractor')}/{DAY_STOP_LIMIT}</>}
                    {vanOn(selectedDay) && <> • 🚐 מסחרי {stopsByDayTruck(selectedDay, 'van')}/{DAY_STOP_LIMIT}</>}
                  </small>
                </h2>
                {contractorOn(selectedDay) ? (
                  !dayOrders.some((o) => o.day === selectedDay && truckOf(o) === 'contractor') && (
                    <button type="button" className="btn btn-xs" onClick={() => removeContractorTruck(selectedDay)}>
                      הסר משאית קבלן
                    </button>
                  )
                ) : (
                  <button type="button" className="btn btn-xs" onClick={() => addContractorTruck(selectedDay)}>
                    + משאית קבלן
                  </button>
                )}
                {vanOn(selectedDay) ? (
                  !dayOrders.some((o) => o.day === selectedDay && truckOf(o) === 'van') && (
                    <button type="button" className="btn btn-xs" onClick={() => removeVan(selectedDay)}>
                      הסר רכב מסחרי
                    </button>
                  )
                ) : (
                  <button type="button" className="btn btn-xs" onClick={() => addVan(selectedDay)}>
                    + רכב מסחרי קבלן
                  </button>
                )}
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
              {dayOrders.filter((o) => o.day === selectedDay).length === 0 && (
                <div className="live-match-box">אין הזמנות ליום הזה. הוסף הזמנה למעלה, והיא תשובץ ליום הקבוע של הסניף.</div>
              )}
              {trucksOn(selectedDay).map((tk, _ti, ddTrucks) => (
                <React.Fragment key={tk}>
              {ddTrucks.length > 1 && (
                <div className={`truck-group-head ${tk}`}>
                  <b>{TRUCK_SHORT[tk].split(' ')[0]} {TRUCK_LABELS[tk]}</b>
                  <small>
                    {stopsByDayTruck(selectedDay, tk)}/{DAY_STOP_LIMIT} עצירות •{' '}
                    {dayOrders.filter((o) => o.day === selectedDay && truckOf(o) === tk).reduce((sum, o) => sum + o.pallets, 0)} משטחים
                  </small>
                </div>
              )}
              {ZONES.map((z) => {
                const zoneOrders = dayOrders.filter(
                  (o) =>
                    o.day === selectedDay &&
                    truckOf(o) === tk &&
                    zoneOfOrder(o) === z.id
                );
                if (zoneOrders.length === 0) return null;
                const zp = zoneOrders.reduce((sum, o) => sum + o.pallets, 0);
                return (
                  <section key={z.id} className="zone-block">
                    <div className="zone-head">
                      <b>{z.label}</b>
                      <small>
                        {zoneOrders.length} הזמנות • {zp} משטחים
                      </small>
                    </div>
                    <div className="day-body">
                      {zoneOrders.map((ord) => {
                                const branchInfo = branchById.get(ord.branchId);
                                const isEuro = Boolean(branchInfo?.requiresEuroPallet);
                                const isMerch = ord.merch ?? Boolean(branchInfo?.needsMerchandiser);
                                const branchEarly = Boolean(branchInfo?.earlyDropoff);
                                const isEarlyMorning = ord.early ?? branchEarly;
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
                                      <button
                                        type="button"
                                        className={`tag tag-btn ${isMerch ? 'tag-merch' : 'tag-neutral'}`}
                                        aria-pressed={isMerch}
                                        onClick={() => setOrderFlag(ord.id, 'merch', !isMerch)}
                                      >
                                        {isMerch ? '👷 סדרן: כן' : 'סדרן: לא'}
                                      </button>
                                      <button
                                        type="button"
                                        className={`tag tag-btn ${isEarlyMorning ? 'tag-early' : 'tag-neutral'}`}
                                        aria-pressed={isEarlyMorning}
                                        onClick={() => setOrderFlag(ord.id, 'early', !isEarlyMorning)}
                                      >
                                        {isEarlyMorning ? (branchEarly ? '🌅 מוקדם: קבוע' : '🌅 מוקדם: חריג') : 'מוקדם: לא'}
                                      </button>
                                      {hasRet && (
                                        <span className="tag tag-returns">🔄 יש החזרות</span>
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
                                      {trucksOn(ord.day).length > 1 && (() => {
                                        const on = trucksOn(ord.day);
                                        const cur = truckOf(ord);
                                        const next = on[(on.indexOf(cur) + 1) % on.length];
                                        return (
                                          <button
                                            type="button"
                                            className={`btn btn-xs truck-tag ${cur === 'main' ? '' : cur}`}
                                            onClick={() => setOrderTruck(ord.id, next)}
                                            aria-label="העבר לרכב אחר"
                                          >
                                            {TRUCK_SHORT[cur]} ⇄
                                          </button>
                                        );
                                      })()}
                                      <select
                                        className="order-day-select"
                                        aria-label="שנה יום הזמנה"
                                        value={ord.day}
                                        onChange={(e) => changeOrderDay(ord.id, e.target.value as DayCode)}
                                      >
                                        {DAYS_LIST.map((dd) => (
                                          <option
                                            key={dd}
                                            value={dd}
                                            disabled={dayBlockedFor(branchInfo || { city: ord.city, zone: undefined }, dd) && !thursdaySouthNeedsApproval(branchInfo || { city: ord.city, zone: undefined }, dd)}
                                          >
                                            יום {DAY_SHORT_LABELS[dd]}
                                            {dayBlockedFor(branchInfo || { city: ord.city, zone: undefined }, dd)
                                              ? thursdaySouthNeedsApproval(branchInfo || { city: ord.city, zone: undefined }, dd)
                                                ? ' (באישור בלבד)'
                                                : ' (חסום)'
                                              : ''}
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
                                        {ord.delivered ? '✔ סופק' : 'סמן סופק'}
                                      </button>
                                      <button type="button" className="btn btn-xs" onClick={() => setOrderCheetah(ord.id, true)}>
                                        📦 לצ'יטה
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
                </React.Fragment>
              ))}
            </div>

            {cheetahOrders.length > 0 && (
              <div className="cheetah-run">
                <div className="jer-head">
                  <b>
                    📦 יוצא עם צ'יטה: {cheetahOrders.length} סניפים • {cheetahOrders.reduce((sum, o) => sum + (o.cartons || 1), 0)} קרטונים
                  </b>
                  <small>לא עולה על המשאית. נשלח עם צ'יטה משלוחים.</small>
                </div>
                <ul>
                  {cheetahOrders.map((o) => (
                    <li key={o.id} className={o.delivered ? 'stop-done' : ''}>
                      <span>
                        {o.branchName} • {o.city}
                      </span>
                      <span className="stepper stepper-sm" aria-label="קרטונים">
                        <button type="button" onClick={() => setOrderCartons(o.id, (o.cartons || 1) - 1)}>−</button>
                        <b>{o.cartons || 1} קר׳</b>
                        <button type="button" onClick={() => setOrderCartons(o.id, (o.cartons || 1) + 1)}>+</button>
                      </span>
                      <button type="button" className={`btn btn-xs ${o.delivered ? 'btn-done' : ''}`} onClick={() => toggleOrderDelivered(o.id, o.branchId)}>
                        {o.delivered ? '✔ נשלח' : 'סמן נשלח'}
                      </button>
                      <button type="button" className="btn btn-xs" onClick={() => setOrderCheetah(o.id, false)}>
                        🚚 למשאית
                      </button>
                      <button type="button" className="btn btn-xs btn-del" onClick={() => removeWeeklyOrder(o.id, o.branchId)}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            </>
            )}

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
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 8px' }}>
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
                  <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6, color: 'var(--text)' }}>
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

            {weeklyOrders.length > 0 &&
              (!confirmClearWeek ? (
                <button type="button" className="btn btn-sm btn-del" style={{ marginTop: 12 }} onClick={() => setConfirmClearWeek(true)}>
                  נקה את כל הזמנות השבוע
                </button>
              ) : (
                <div className="live-match-box" style={{ marginTop: 12 }}>
                  <div>
                    למחוק את כל <b>{weeklyOrders.length}</b> ההזמנות של השבוע?
                    {syncCode ? ' הן יימחקו גם בכל הטלפונים המחוברים.' : ''} אפשר לשחזר רק מגיבוי.
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        clearWeeklyOrders();
                        setConfirmClearWeek(false);
                      }}
                    >
                      כן, מחק הכל
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setConfirmClearWeek(false)}>
                      לא
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {tab === 'route' && (
          <div>
            <div className="day-chips">
              {DAYS_LIST.map((d) => (
                <button key={d} type="button" className={`day-chip ${selectedDay === d ? 'on' : ''}`} onClick={() => handleDayChange(d)}>
                  {DAY_SHORT_LABELS[d]}
                  <small>{dayOrders.filter((o) => o.day === d).length}</small>
                </button>
              ))}
            </div>
            <div className="truck-switch">
              <button type="button" className={selectedTruck === 'main' ? 'on' : ''} onClick={() => setSelectedTruck('main')}>
                🚚 ראשית <small>{stopsByDayTruck(selectedDay, 'main')}/{DAY_STOP_LIMIT}</small>
              </button>
              {contractorOn(selectedDay) ? (
                <button type="button" className={selectedTruck === 'contractor' ? 'on' : ''} onClick={() => setSelectedTruck('contractor')}>
                  🚛 קבלן <small>{stopsByDayTruck(selectedDay, 'contractor')}/{DAY_STOP_LIMIT}</small>
                </button>
              ) : (
                <button type="button" className="add" onClick={() => addContractorTruck(selectedDay)}>
                  + משאית קבלן
                </button>
              )}
              {vanOn(selectedDay) ? (
                <button type="button" className={selectedTruck === 'van' ? 'on' : ''} onClick={() => setSelectedTruck('van')}>
                  🚐 מסחרי <small>{stopsByDayTruck(selectedDay, 'van')}/{DAY_STOP_LIMIT}</small>
                </button>
              ) : (
                <button type="button" className="add" onClick={() => addVan(selectedDay)}>
                  + מסחרי
                </button>
              )}
            </div>
            {smartRoute.ordered.some((b) => zoneOfBranch(b) === 'jer') && (
              <div className="jer-note">
                🚫 כביש 1 לירושלים סגור למשאית מעל 7 טון בין 5:30 ל-8:30. הקו נכנס ממזרח דרך כביש 90 ומישור אדומים.
              </div>
            )}
            {merchStops.length > 0 && (
              <div className="merch-msg">
                {merchDraft === null ? (
                  <button type="button" className="btn btn-merch" onClick={() => setMerchDraft(merchMessage)}>
                    👷 הודעה לסדרנים ({merchStops.length})
                  </button>
                ) : (
                  <div className="merch-panel">
                    <label>
                      שעת יציאה מקצרין
                      <input type="time" value={departureTime} onChange={(e) => setDepartureTime(e.target.value)} />
                    </label>
                    <textarea
                      aria-label="הודעה לסדרנים"
                      value={merchDraft}
                      rows={Math.min(14, merchDraft.split('\n').length + 1)}
                      onChange={(e) => setMerchDraft(e.target.value)}
                    />
                    <div className="merch-actions">
                      <button type="button" className="btn btn-done" onClick={() => openWhatsApp(merchDraft)}>
                        📲 שלח בוואטסאפ
                      </button>
                      <button type="button" className="btn" onClick={() => setMerchDraft(merchMessage)}>
                        ↺ נוסח מקורי
                      </button>
                      <button type="button" className="btn" onClick={() => setMerchDraft(null)}>
                        סגור
                      </button>
                    </div>
                    <small>בוואטסאפ תבחר את הקבוצה ותלחץ שלח. האפליקציה לא שולחת לבד.</small>
                  </div>
                )}
              </div>
            )}
            <div className="route-hero">
              <div className="rh-summary">
                {stopsWithEta.length > 0
                  ? `סיום בשעה ${routeTotals.endTime} • ${stopsWithEta.length} עצירות • ${routeTotals.km} ק״מ`
                  : 'אין עצירות'}
              </div>
              <div className="rh-title">יום {DAY_SHORT_LABELS[selectedDay]}</div>
              {optNote && <div className="rh-opt">{optNote}</div>}
              {stopsWithEta.length > 0 && stopsWithEta[0].waitMins >= 10 && (
                <div className="rh-depart">
                  ⏳ ביציאה ב-{departureTime} המשאית מחכה {stopsWithEta[0].waitMins} דק׳ לפתיחה של {stopsWithEta[0].branch.name}.
                  <button
                    type="button"
                    className="btn btn-xs btn-gold"
                    onClick={() => setDepartureTime(formatMinutes(parseTimeToMinutes(departureTime) + stopsWithEta[0].waitMins))}
                  >
                    לצאת ב-{formatMinutes(parseTimeToMinutes(departureTime) + stopsWithEta[0].waitMins)}
                  </button>
                </div>
              )}
              <RouteMap
                showLine
                points={stopsWithEta.map(({ branch: b }, idx) => ({
                  id: b.id,
                  label: b.name,
                  city: b.city,
                  gps: b.supplierGps,
                  num: idx + 1,
                  color: b.requiresEuroPallet ? '#dc2626' : b.earlyDropoff ? '#16a34a' : '#4a86ff',
                }))}
              />
              {(() => {
                const lost = stopsWithEta.filter(({ branch: b }) => !supplierCoordinates(b.supplierGps) && !knownCityCoords(b.city));
                return lost.length > 0 ? (
                  <div className="address-check-note" role="alert">
                    ⚠️ לא ידוע איפה {lost.map(({ branch: b }) => `${b.name} (${b.city || 'ללא עיר'})`).join(', ')} — המיקום במפה והמרחקים לא מדויקים. יש לשמור נקודת GPS בכרטיס הסניף.
                  </div>
                ) : null;
              })()}
              {stopsWithEta.length === 0 && (
                <div className="rh-empty">
                  {onlyActiveToday ? 'לא שובצו הזמנות ליום הזה.' : 'אין סניפים ליום הזה.'}
                  {onlyActiveToday && (
                    <div className="rh-empty-actions">
                      <button type="button" className="btn btn-sm btn-gold" onClick={() => setTab('weekly')}>
                        + הוסף הזמנה
                      </button>
                      {dayBranchesAll.length > 0 && (
                        <button type="button" className="btn btn-sm" onClick={() => setOnlyActiveToday(false)}>
                          הצג את כל סניפי היום ({dayBranchesAll.length})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {!onlyActiveToday && stopsWithEta.length > 0 && (
                <div className="rh-warn">
                  מוצגים כל {dayBranchesAll.length} סניפי היום, לא רק הזמנות.
                  {stopsWithEta.length > 30 ? ' זה יותר ממה שמשאית אחת עושה ביום.' : ''}
                  <button type="button" className="btn btn-xs" onClick={() => setOnlyActiveToday(true)}>
                    חזור להזמנות בלבד ({activeDayCount})
                  </button>
                </div>
              )}
              {stopsWithEta.length > 0 && (
                <>
                {stopsWithEta.length > 1 && (
                  <div className="manual-route-bar">
                    {smartRoute.manual ? (
                      <>
                        <span>✋ סידור ידני שלך (המרחק: ~{smartRoute.totalKm} ק״מ, לעומת ~{autoRoute.totalKm} ק״מ בסידור האוטומטי)</span>
                        <button type="button" className="btn" onClick={resetManualRoute}>
                          🔄 חזרה לסידור אוטומטי
                        </button>
                      </>
                    ) : (
                      <span>לשינוי הסדר: החצים ▲▼ ליד כל תחנה</span>
                    )}
                  </div>
                )}
                <div className="tl">
                  <div className="tl-row tl-start">
                    <div className="tl-badge tl-home">🏠</div>
                    <div className="tl-body"><b>קצרין</b><small>נקודת יציאה</small></div>
                    <div className="tl-time">{departureTime}</div>
                  </div>
                  {stopsWithEta.map(({ branch: b, distFromPrevKm, eta, arrive, waitMins, arrivesBeforeOpen, dayOffset }, idx) => {
                    const open = openStopId === b.id;
                    return (
                      <div key={b.id} className={`tl-item ${b.delivered ? 'tl-done' : ''} ${open ? 'tl-open' : ''}`}>
                        <div className="tl-line">
                        <div
                          className="tl-row"
                          role="button"
                          tabIndex={0}
                          aria-expanded={open}
                          onClick={() => setOpenStopId(open ? null : b.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setOpenStopId(open ? null : b.id);
                            }
                          }}
                        >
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
                              {arrivesBeforeOpen && <span className="tl-warn">⏳ מגיע {arrive}, ממתין {waitMins} דק׳</span>}
                            </div>
                          </div>
                          <div className="tl-time">
                            {eta}
                            <small>{dayOffset > 0 ? 'למחרת' : `+${distFromPrevKm} ק״מ`}</small>
                          </div>
                        </div>
                          {dayStopOrders.has(b.id) && (
                            <div className="tl-move">
                              <button type="button" aria-label={`הקדם את ${b.name}`} disabled={idx === 0} onClick={() => moveRouteStop(b.id, -1)}>
                                ▲
                              </button>
                              <button
                                type="button"
                                aria-label={`דחה את ${b.name}`}
                                disabled={idx === stopsWithEta.length - 1}
                                onClick={() => moveRouteStop(b.id, 1)}
                              >
                                ▼
                              </button>
                            </div>
                          )}
                        </div>
                        {open && (
                          <div className="tl-detail">
                            {b.requiresEuroPallet && (
                              <div className="euro-critical-banner">
                                🚨 חובה משטח יורו בלבד (80×120) — משטח רגיל לא נכנס!
                              </div>
                            )}
                            <div className="stop-meta">
                              {b.phone ? `טל׳ ${b.phone} • ` : ''}
                              {b.earlyDropoff
                                ? 'השארה מוקדמת בלי חתימה'
                                : b.arriveFrom
                                ? arrivesBeforeOpen
                                  ? `מגיע ${arrive}, קבלת ספקים מ-${b.arriveFrom}: פורקים ב-${eta}`
                                  : `קבלת ספקים מ-${b.arriveFrom} (החנות נפתחת ב-${b.opening})`
                                : arrivesBeforeOpen
                                ? `מגיע ${arrive}, הסניף נפתח ב-${b.opening}: פורקים ב-${eta}`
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
                                  <button type="button" aria-label="פחות משטחים" onClick={() => adjustStopPallets(b.id, -1)}>−</button>
                                  <b>{b.pallets || 0}</b>
                                  <button type="button" aria-label="עוד משטחים" onClick={() => adjustStopPallets(b.id, 1)}>+</button>
                                </div>
                              </div>
                              <div className="se-row"><span>סידור</span>
                                <div className="seg">
                                  {([['first', 'ראשונה'], ['auto', 'אוטומטי'], ['last', 'אחרונה']] as const).map(([v, t]) => (
                                    <button key={v} type="button" className={(b.stopPosition || 'auto') === v ? 'on' : ''} onClick={() => patchBranch(b.id, { stopPosition: v })}>{t}</button>
                                  ))}
                                </div>
                              </div>
                              <div className="se-row"><span>קבלת ספקים מ־</span>
                                <div className="se-inline">
                                  <input type="time" value={b.arriveFrom || ''} onChange={(e) => patchBranch(b.id, { arriveFrom: e.target.value })} />
                                  {b.arriveFrom ? <button type="button" onClick={() => patchBranch(b.id, { arriveFrom: '' })}>לפי פתיחה</button> : <em>לפי שעת הפתיחה</em>}
                                </div>
                              </div>
                              <div className="se-row"><span>משך עצירה</span>
                                <select value={b.stopMinutes || 15} onChange={(e) => patchBranch(b.id, { stopMinutes: Number(e.target.value) })}>
                                  {[5, 10, 15, 20, 25, 30, 45, 60, 90].map((m) => (<option key={m} value={m}>{m} דק׳</option>))}
                                </select>
                              </div>
                              <textarea className="se-note" placeholder="הוספת הערות" value={b.note} onChange={(e) => patchBranch(b.id, { note: e.target.value })} />
                            </div>
                            {b.hasReturns && (b.returnsNote || b.returnDoc) && (
                              <div className="returns-box">
                                🔄 <b>החזרות:</b> {[b.returnsNote, b.returnDoc ? returnDocLabel(b.returnDoc) : ''].filter(Boolean).join(' • ')}
                              </div>
                            )}
                            <div className="stop-actions">
                              <a className="btn btn-gold btn-sm" href={buildWazeLinkForBranch(b)} target="_blank" rel="noreferrer">Waze</a>
                              <a className="btn btn-sm" href={buildGoogleMapsLinkForBranch(b)} target="_blank" rel="noreferrer">Maps</a>
                              <button type="button" className={`btn btn-sm ${b.hasReturns ? 'btn-returns' : ''}`} onClick={() => toggleBranchFlag(b.id, 'hasReturns')}>
                                {b.hasReturns ? '🔄 החזרות: כן' : '+ החזרות'}
                              </button>
                              {b.hasReturns && (
                                <button type="button" className={`btn btn-sm ${b.returnDoc ? 'btn-returns' : ''}`} onClick={() => patchBranch(b.id, { returnDoc: nextReturnDoc(b.returnDoc) })}>
                                  {returnDocLabel(b.returnDoc)}
                                </button>
                              )}
                              <button type="button" className="btn btn-sm" onClick={() => { setIsAddingNew(false); setEditingBranch(b); }}>
                                ✏️ ערוך
                              </button>
                              <button type="button" className={`btn btn-sm ${b.delivered ? 'btn-done' : ''}`} onClick={() => setStopStatus(b.id, b.delivered ? null : 'done')}>
                                {b.delivered ? '✔ סופק' : 'סופק'}
                              </button>
                              {(() => {
                                const os = dayOrders.filter((o) => o.day === selectedDay && truckOf(o) === selectedTruck && o.branchId === b.id);
                                return os.length > 0 ? photoButton(os, b.name) : null;
                              })()}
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
                </>
              )}
            </div>
            {stopsWithEta.length > 0 && (
              <div className="route-bar">
                <div className="rb-time">
                  <b>{routeTotals.durationText}</b>
                  <small>📦 {totalPalletsInRoute} משטחים</small>
                </div>
                {nextNavStop && (
                  <a className="btn btn-gold" href={buildWazeLinkForBranch(nextNavStop)} target="_blank" rel="noreferrer">
                    🧭 Waze
                  </a>
                )}
                <button type="button" className="btn btn-done" onClick={() => openWhatsApp(whatsAppRouteText)}>📲 וואטסאפ</button>
              </div>
            )}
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
                    <option value="ב">שני - מרכז + שרון</option>
                    <option value="ג">שלישי - דרום רחוק</option>
                    <option value="ד">רביעי - דרום קרוב</option>
                    <option value="ה">חמישי - מרכז</option>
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

              <DispatchCopilot day={selectedDay} truck={TRUCK_LABELS[selectedTruck]} pallets={totalPalletsInRoute} km={smartRoute.totalKm} returns={returnStopsInRoute} nextDay={stopsWithEta.some(st=>st.dayOffset>0)} stops={stopsWithEta.map(st=>({name:st.branch.name,city:st.branch.city || '',gps:st.branch.supplierGps || '',address:st.branch.address || '',eta:st.eta,wait:st.waitMins,euro:!!st.branch.requiresEuroPallet,merch:!!st.branch.needsMerchandiser}))} />
              <div className="agent-box">
                <div className="agent-title">🧠 המלצת הסוכן החכם לקו זה:</div>
                <div>
                  <b>התחלה:</b> {smartRoute.startReason}
                </div>
                <div>
                  <b>סיום:</b> {smartRoute.endReason}
                </div>
                {smartRoute.ordered.length > 1 && (
                  <div>
                    <b>סדר:</b>{' '}
                    {smartRoute.exact
                      ? 'המסלול חושב לפי מרחק והמתנה לפתיחה, תוך שמירה על תחנות קבועות והורדה מוקדמת. התוצאה היא המלצה ולא הבטחה למסלול הקצר ביותר.'
                      : 'רשימה ארוכה: סידור מהיר עם שיפורים חוזרים.'}
                    {smartRoute.savedKm > 0 && ` חוסך ~${smartRoute.savedKm} ק״מ לעומת נסיעה ל"קרוב הבא".`}
                    {' '}
                    {roadSource === 'road'
                      ? 'המרחקים לפי רשת הכבישים; הזמנים משוערים ואינם כוללים עומסי תנועה בזמן אמת או אימות מגבלות משאית.'
                      : 'כשיש אינטרנט נטענים מרחקי כביש אמיתיים; עד אז המרחקים משוערים.'}
                  </div>
                )}
                {totalPalletsInRoute > 10 && <div role="alert" className="tt-board-alerts">חריגה מקיבולת המשאית: {totalPalletsInRoute}/10 משטחים. יש לשנות שיבוץ לפני העמסה.</div>}
                <section className="tt-board-alerts" aria-label="המלצות תפעוליות">
                  <strong>משימות לפני יציאה</strong>
                  {smartRoute.ordered.some(b=>!b.address?.trim()) && <div>יש להשלים כתובות חסרות לפני ניווט.</div>}
                  {merchStops.length>0 && <div>תאם סדרנים ב-{merchStops.length} סניפים. תחילת פריקה משוערת: {merchStops[0].eta}.</div>}
                  {euroStopsInRoute>0 && <div>ודא משטחי יורו עבור {euroStopsInRoute} תחנות.</div>}
                  {returnStopsInRoute>0 && <div>השאר מקום להחזרות מ-{returnStopsInRoute} תחנות.</div>}
                  {stopsWithEta.filter(st=>st.waitMins>0).map(st=><div key={st.branch.id}>{st.branch.name}: המתנה משוערת {st.waitMins} דקות לפתיחה.</div>)}
                  {stopsWithEta.some(st=>st.dayOffset>0) && <div>המסלול חורג ליום הבא. בדוק שעת יציאה ושיבוץ.</div>}
                  <div>בדוק עומסי תנועה ומגבלות משאית לפני היציאה.</div>
                  <small>המלצות לפי כללי תפעול ונתוני המסלול; ללא שינוי אוטומטי בהזמנות.</small>
                </section>
                <div className="agent-stats">
                  <span>📏 ~{smartRoute.totalKm} ק״מ</span>
                  <span>📦 {totalPalletsInRoute} משטחים</span>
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
                  <small style={{ flexBasis: '100%', color: 'var(--muted)' }}>
                    Google Maps מקבל עד 9 תחנות: בקישור יופיעו 9 התחנות הראשונות מתוך {smartRoute.ordered.length}.
                  </small>
                )}
                {stopsWithEta.length > 0 && (
                  <>
                    <button type="button" className="btn btn-done" onClick={copyRouteToWhatsApp}>
                      📋 העתק קו לוואטסאפ
                    </button>
                    <button type="button" className="btn" onClick={() => openWhatsApp(whatsAppRouteText)}>
                      📲 שלח ישירות לוואטסאפ
                    </button>
                  </>
                )}
              </div>

              {copiedRouteToast && <div className="assigned-toast">{copiedRouteToast}</div>}
            </div>

            </details>
          </div>
        )}

        {tab === 'run' && (
          <div>
            <div className="day-chips">
              {DAYS_LIST.map((d) => (
                <button key={d} type="button" className={`day-chip ${selectedDay === d ? 'on' : ''}`} onClick={() => handleDayChange(d)}>
                  {DAY_SHORT_LABELS[d]}
                  <small>{dayOrders.filter((o) => o.day === d).length}</small>
                </button>
              ))}
            </div>
            <div className="truck-switch">
              <button type="button" className={selectedTruck === 'main' ? 'on' : ''} onClick={() => setSelectedTruck('main')}>
                🚚 משאית חברה <small>{stopsByDayTruck(selectedDay, 'main')}/{DAY_STOP_LIMIT}</small>
              </button>
              {contractorOn(selectedDay) ? (
                <button type="button" className={selectedTruck === 'contractor' ? 'on' : ''} onClick={() => setSelectedTruck('contractor')}>
                  🚛 קבלן <small>{stopsByDayTruck(selectedDay, 'contractor')}/{DAY_STOP_LIMIT}</small>
                </button>
              ) : (
                <button type="button" className="add" onClick={() => addContractorTruck(selectedDay)}>
                  + משאית קבלן
                </button>
              )}
              {vanOn(selectedDay) ? (
                <button type="button" className={selectedTruck === 'van' ? 'on' : ''} onClick={() => setSelectedTruck('van')}>
                  🚐 מסחרי <small>{stopsByDayTruck(selectedDay, 'van')}/{DAY_STOP_LIMIT}</small>
                </button>
              ) : (
                <button type="button" className="add" onClick={() => addVan(selectedDay)}>
                  + מסחרי
                </button>
              )}
            </div>

            <div className="run-tabs">
              <button type="button" className={runView === 'load' ? 'on' : ''} onClick={() => setRunView('load')}>
                📦 העמסה
              </button>
              <button type="button" className={runView === 'driver' ? 'on' : ''} onClick={() => setRunView('driver')}>
                🚛 נהג
              </button>
              <button type="button" className={runView === 'report' ? 'on' : ''} onClick={() => setRunView('report')}>
                📋 דוח
              </button>
            </div>

            {runStops.length === 0 ? (
              <div className="card run-empty">
                אין הזמנות ליום {DAY_SHORT_LABELS[selectedDay]}. ההזמנות שנכנסות בלוח השבועי מופיעות כאן לפי סדר הקו.
                <div style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-sm btn-gold" onClick={() => setTab('weekly')}>
                    + הוסף הזמנה
                  </button>
                </div>
              </div>
            ) : (
              <>
                {runView === 'load' && (
                  <div className="card">
                    <h2>סדר העמסה • יום {DAY_SHORT_LABELS[selectedDay]}</h2>
                    <p className="run-hint">
                      מעמיסים מהסוף להתחלה: מה שמסופק אחרון נכנס ראשון למשאית. {runCounts.palletsTotal} משטחים, הועמסו{' '}
                      {runCounts.loaded} מתוך {runCounts.total}.
                    </p>
                    <div className="run-progress">
                      <span style={{ width: `${(runCounts.loaded / runCounts.total) * 100}%` }} />
                    </div>
                    <NoteScan
                      mode="load"
                      branches={branches}
                      aliases={allAliases}
                      onLearn={(b, name) => learnAlias(b.id, name)}
                      lineIds={new Set(runStops.map((st) => st.branch.id))}
                      onPick={(b) => toggleLoaded(b.id, true)}
                      onUndo={(b) => toggleLoaded(b.id, false)}
                    />
                    <NotifyAllBar
                      branches={[...runStops].reverse().map((st) => st.branch)}
                      deliveryDay={DAYS_LIST.indexOf(selectedDay)}
                      today={israelDayIndex()}
                      isSent={notify.isSent}
                      onSent={notify.markSent}
                    />
                    {[...runStops].reverse().map((st, i) => (
                      <div key={st.branch.id} className="load-item">
                      <label className={`load-row ${st.loaded ? 'is-loaded' : ''}`}>
                        <input type="checkbox" checked={st.loaded} onChange={(e) => toggleLoaded(st.branch.id, e.target.checked)} />
                        <span className="load-num">{i + 1}</span>
                        <span className="load-body">
                          <b>{st.branch.name}</b>
                          <small>
                            {st.branch.city} • מסופק בעצירה A{st.num}
                            {st.branch.requiresEuroPallet ? ' • 🚨 יורו בלבד' : ''}
                            {st.hasReturns ? ` • 🔄 החזרות${st.returnDoc ? ` (${returnDocLabel(st.returnDoc)})` : ''}` : ''}
                          </small>
                        </span>
                        <span className="load-pl">{st.pallets}<small>משטחים</small></span>
                      </label>
                      <div className="load-notify">
                        <NotifyButton
                          branch={st.branch}
                          deliveryDay={DAYS_LIST.indexOf(selectedDay)}
                          today={israelDayIndex()}
                          sent={notify.isSent(st.branch.id)}
                          onSent={() => notify.markSent(st.branch.id)}
                        />
                      </div>
                      </div>
                    ))}
                  </div>
                )}

                {runView === 'driver' && (() => {
                  const current = runStops.find((st) => st.status === 'open');
                  const openId = drvOpenId && runStops.some((st) => st.branch.id === drvOpenId) ? drvOpenId : current?.branch.id;
                  const where = (b: Branch) =>
                    b.address ? (b.address.includes(b.city) ? b.address : `${b.address}, ${b.city}`) : b.city;
                  return (
                    <div className="card drv-clean">
                      <div className="drv-head">
                        <b>
                          {runCounts.done} מתוך {runCounts.total} סופקו
                        </b>
                        <small>
                          {runCounts.failed > 0 ? `${runCounts.failed} לא סופקו • ` : ''}
                          {runCounts.open} נשארו • {DAY_SHORT_LABELS[selectedDay]}
                        </small>
                      </div>
                      <div className="run-progress">
                        <span style={{ width: `${((runCounts.done + runCounts.failed) / runCounts.total) * 100}%` }} />
                      </div>
                      {!current && <div className="drv-alldone">🎉 כל העצירות סומנו. הדוח מחכה בלשונית דוח.</div>}
                      <div className="drv-list">
                        {runStops.map((st) => {
                          const isOpen = st.branch.id === openId;
                          const isCurrent = st.branch.id === current?.branch.id;
                          if (!isOpen) {
                            return (
                              <button
                                key={st.branch.id}
                                type="button"
                                className={`drv-slim drv-${st.status}`}
                                onClick={() => {
                                  setDrvOpenId(st.branch.id);
                                  setDrvMore(false);
                                  setFailPickId(null);
                                  setRetAskId(null);
                                }}
                              >
                                <span className="drv-dot">{st.status === 'done' ? '✓' : st.status === 'failed' ? '✕' : st.num}</span>
                                <span className="drv-slim-body">
                                  <b>{st.branch.name}</b>
                                  <small>
                                    {st.status === 'open'
                                      ? `${st.branch.city} • ${st.pallets} משטחים`
                                      : st.status === 'done'
                                      ? `סופק${st.statusAt ? ` ${st.statusAt}` : ''}${st.retTaken === 'yes' ? ' • 🔄 החזרות נלקחו' : st.retTaken === 'no' ? ' • ⚠️ החזרות לא נלקחו' : ''}`
                                      : `לא סופק${st.failReason ? `: ${st.failReason}` : ''}`}
                                  </small>
                                </span>
                                <span className="drv-slim-time">{st.status === 'open' ? st.eta : ''}</span>
                              </button>
                            );
                          }
                          return (
                            <div key={st.branch.id} className={`drv-cur drv-${st.status}`}>
                              <div className="drv-cur-top">
                                <span className="drv-dot">{st.status === 'done' ? '✓' : st.status === 'failed' ? '✕' : st.num}</span>
                                <span className="drv-body">
                                  <small className="drv-tag">{isCurrent ? 'העצירה הבאה' : `עצירה ${st.num}`} • {st.eta}</small>
                                  <b>{st.branch.name}</b>
                                  <small>{where(st.branch)}</small>
                                </span>
                                {drvOpenId && !isCurrent && (
                                  <button type="button" className="drv-close" aria-label="סגור" onClick={() => setDrvOpenId(null)}>
                                    ✕
                                  </button>
                                )}
                              </div>
                              <div className="drv-chips">
                                <span>{st.pallets} משטחים</span>
                                {st.branch.requiresEuroPallet && <span className="warn">🚨 יורו בלבד</span>}
                                {st.hasReturns && <span>🔄 החזרות{st.returnDoc ? ` • ${returnDocLabel(st.returnDoc)}` : ''}</span>}
                              </div>
                              {st.status === 'open' && (
                                <a className="btn drv-nav" href={buildWazeLinkForBranch(st.branch)} target="_blank" rel="noreferrer">
                                  🧭 ניווט
                                </a>
                              )}
                              {st.status === 'open' && failPickId !== st.branch.id && retAskId !== st.branch.id && (
                                <div className="drv-actions">
                                  <button
                                    type="button"
                                    className="btn drv-ok"
                                    onClick={() => {
                                      if (st.hasReturns) {
                                        setRetAskId(st.branch.id);
                                        return;
                                      }
                                      setStopStatus(st.branch.id, 'done');
                                      setDrvOpenId(null);
                                      setDrvMore(false);
                                    }}
                                  >
                                    ✓ סופק
                                  </button>
                                  <button type="button" className="btn drv-no" onClick={() => { setFailPickId(st.branch.id); setRetAskId(null); }}>
                                    ✕ לא סופק
                                  </button>
                                </div>
                              )}
                              {st.status === 'open' && retAskId === st.branch.id && (
                                <div className="drv-ret-ask">
                                  <b>🔄 בסניף הזה יש החזרות. לקחת אותן?</b>
                                  {st.returnsNote && <small>{st.returnsNote}</small>}
                                  {st.returnDoc && <small className="ret-doc">{returnDocLabel(st.returnDoc)}</small>}
                                  <div className="drv-actions">
                                    <button type="button" className="btn drv-ok" onClick={() => { setStopStatus(st.branch.id, 'done', '', 'yes'); setDrvOpenId(null); setDrvMore(false); }}>
                                      ✓ כן, לקחתי
                                    </button>
                                    <button type="button" className="btn drv-no" onClick={() => { setStopStatus(st.branch.id, 'done', '', 'no'); setDrvOpenId(null); setDrvMore(false); }}>
                                      ✕ לא לקחתי
                                    </button>
                                  </div>
                                  <button type="button" className="pill" onClick={() => setRetAskId(null)}>
                                    ביטול
                                  </button>
                                </div>
                              )}
                              {st.status === 'open' && failPickId === st.branch.id && (
                                <div className="drv-reasons">
                                  <small>למה לא סופק?</small>
                                  <div>
                                    {['סגור', 'סירבו לקבל', 'אין מקום', 'לא הספקתי', 'אחר'].map((r) => (
                                      <button key={r} type="button" className="pill" onClick={() => { setStopStatus(st.branch.id, 'failed', r); setFailPickId(null); setDrvOpenId(null); setDrvMore(false); }}>
                                        {r}
                                      </button>
                                    ))}
                                    <button type="button" className="pill" onClick={() => setFailPickId(null)}>
                                      ביטול
                                    </button>
                                  </div>
                                </div>
                              )}
                              {st.status !== 'open' && (
                                <div className="drv-mark">
                                  <span>
                                    {st.status === 'done' ? '✓ סופק' : `✕ לא סופק${st.failReason ? `: ${st.failReason}` : ''}`}
                                    {st.statusAt ? ` • ${st.statusAt}` : ''}
                                    {st.status === 'done' && st.retTaken === 'yes' ? ' • 🔄 החזרות נלקחו' : ''}
                                    {st.status === 'done' && st.retTaken === 'no' ? ' • ⚠️ החזרות לא נלקחו' : ''}
                                  </span>
                                  <button type="button" className="btn btn-xs" onClick={() => setStopStatus(st.branch.id, null)}>
                                    בטל סימון
                                  </button>
                                </div>
                              )}
                              <div className="drv-tools">
                                {photoButton(st.orders, st.branch.name, 'btn btn-xs')}
                                {st.status === 'open' && (
                                  <button type="button" className={`btn btn-xs drv-more ${drvMore ? 'on' : ''}`} onClick={() => setDrvMore(!drvMore)}>
                                    {drvMore ? 'סגור ▲' : '📞 טלפונים, סוכן, מתעכב ▼'}
                                  </button>
                                )}
                              </div>
                              {st.status === 'open' && drvMore && <DriverContactRow branch={withAgent(st.branch)} />}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {runView === 'report' && (
                  <div className="card">
                    <h2>דוח חלוקה • יום {DAY_SHORT_LABELS[selectedDay]}</h2>
                    <div className="rep-stats">
                      <div className="rep-ok"><b>{runCounts.done}</b><small>סופק</small></div>
                      <div className="rep-no"><b>{runCounts.failed}</b><small>לא סופק</small></div>
                      <div><b>{runCounts.open}</b><small>לא סומן</small></div>
                      <div><b>{runCounts.palletsDone}/{runCounts.palletsTotal}</b><small>משטחים</small></div>
                    </div>
                    <p className="rep-photos">
                      📸 צולמו {runStops.filter((st) => st.orders.some((o) => o.photo)).length} מתוך {runStops.length} עצירות
                      {runStops.some((st) => st.status === 'done' && !st.orders.some((o) => o.photo)) && (
                        <> • חסר צילום: {runStops.filter((st) => st.status === 'done' && !st.orders.some((o) => o.photo)).map((st) => st.branch.name).join(', ')}</>
                      )}
                    </p>
                    {runStops.filter((st) => st.status !== 'done').length > 0 && (
                      <div className="rep-list">
                        {runStops
                          .filter((st) => st.status !== 'done')
                          .map((st) => (
                            <div key={st.branch.id} className={`rep-line rep-${st.status}`}>
                              <span><b>{st.branch.name}</b>, {st.branch.city}</span>
                              <small>
                                {st.status === 'failed' ? `לא סופק${st.failReason ? `: ${st.failReason}` : ''}` : 'עוד לא סומן'}
                              </small>
                            </div>
                          ))}
                      </div>
                    )}
                    <pre className="rep-text">{reportText}</pre>
                    <button type="button" className="btn btn-done" style={{ width: '100%' }} onClick={copyReport}>
                      📤 שלח / העתק דוח
                    </button>
                    {reportToast && <div className="toast-inline">{reportToast}</div>}
                  </div>
                )}
              </>
            )}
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

            <details className="zone-agents" onToggle={(e) => { if (!(e.currentTarget as HTMLDetailsElement).open) setZoneAgentsDraft(null); }}>
              <summary>👤 סוכן לכל אזור ({Object.values(zoneAgents).filter((a) => a.phone).length}/{ZONES.length})</summary>
              <small style={{ display: 'block', margin: '4px 0 8px', color: 'var(--muted)' }}>
                לנהג יופיע "חייג לסוכן" של האזור בכל סניף שאין לו סוכן משלו בכרטיס. סוכן שמולא בכרטיס הסניף גובר.
              </small>
              {ZONES.map((z) => {
                const cur = (zoneAgentsDraft || zoneAgents)[z.id] || { name: '', phone: '' };
                const setField = (f: 'name' | 'phone', val: string) =>
                  setZoneAgentsDraft((prev) => {
                    const base = prev || zoneAgents;
                    return { ...base, [z.id]: { ...(base[z.id] || { name: '', phone: '' }), [f]: val } };
                  });
                return (
                  <div key={z.id} className="grid-2" style={{ alignItems: 'end' }}>
                    <label>
                      {z.label}
                      <input value={cur.name} onChange={(e) => setField('name', e.target.value)} placeholder="שם הסוכן" />
                    </label>
                    <label>
                      טלפון
                      <input dir="ltr" type="tel" value={cur.phone} onChange={(e) => setField('phone', e.target.value)} placeholder="050-0000000" />
                    </label>
                  </div>
                );
              })}
              {zoneAgentsDraft && (
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <button type="button" className="btn btn-gold btn-sm" onClick={saveZoneAgents}>
                    שמור סוכנים
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setZoneAgentsDraft(null)}>
                    ביטול
                  </button>
                </div>
              )}
            </details>

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="חפש סניף, עיר, רשת, כתובת או הערה..."
            />

            <div className="grid-2">
              <select value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}>
                <option value="all">כל הימים</option>
                <option value="א">ראשון - צפון</option>
                <option value="ב">שני - מרכז + שרון</option>
                <option value="ג">שלישי - דרום רחוק</option>
                <option value="ד">רביעי - דרום קרוב</option>
                <option value="ה">חמישי - מרכז</option>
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
              <button
                type="button"
                className={specialFilter === 'check' ? 'pill active' : 'pill'}
                onClick={() => setSpecialFilter('check')}
              >
                🔎 בדיקת כתובות ({addressIssues.size})
              </button>
            </div>
            {specialFilter === 'check' && (
              <small className="address-check-note">
                סניפים עם כפילות אפשרית או יעד ניווט לא מדויק. סניפים עם הזמנה פתוחה מופיעים ראשונים
                ({filteredBranches.filter((b) => openOrderBranchIds.has(b.id)).length}). הבדיקה רק מציגה, ולא משנה נתונים.
              </small>
            )}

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
                  gps: b.supplierGps,
                  color:
                    { 'א': '#2563eb', 'ב': '#16a34a', 'ג': '#d97706', 'ד': '#7c3aed', 'ה': '#dc2626' }[b.day] || '#4a86ff',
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
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>
              {filteredBranches.length > branchLimit
                ? `מציג ${branchLimit} מתוך ${filteredBranches.length} סניפים. חיפוש מוצא בכולם.`
                : `מציג ${filteredBranches.length} סניפים`}
            </p>

            {filteredBranches.slice(0, branchLimit).map((b) => (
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
                    {b.phone ? ` • ${b.phone}` : ''}
                  </small>

                  {specialFilter === 'check' && (
                    <div className="address-issues" role="note">
                      {openOrderBranchIds.has(b.id) && <b>📦 יש הזמנה פתוחה</b>}
                      {(addressIssues.get(b.id) || []).map((t) => (
                        <div key={t}>⚠ {t}</div>
                      ))}
                    </div>
                  )}

                  <div className="tag-row" style={{ marginTop: 4 }}>
                    <span className={`tag ${b.needsMerchandiser ? 'tag-merch' : 'tag-neutral'}`}>
                      {b.needsMerchandiser ? '👷 סדרן: כן' : 'סדרן: לא'}
                    </span>
                    {b.earlyDropoff && <span className="tag tag-early">🟢 בלי חתימה</span>}
                    {b.hasReturns && <span className="tag tag-returns">🔄 יש החזרות{b.returnDoc ? ` • ${returnDocLabel(b.returnDoc)}` : ''}</span>}
                    {!b.address.trim() && (
                      <a className="tag tag-end" href={addressSearchLink(b)} target="_blank" rel="noreferrer">
                        📍 חסרה כתובת — חפש
                      </a>
                    )}
                  </div>

                  {b.note && (
                    <div>
                      <small className="branch-note">📝 {b.note}</small>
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
                    {b.hasReturns && (
                      <button
                        type="button"
                        className={`btn btn-sm ${b.returnDoc ? 'btn-returns' : ''}`}
                        onClick={() => patchBranch(b.id, { returnDoc: nextReturnDoc(b.returnDoc) })}
                      >
                        {returnDocLabel(b.returnDoc)}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${b.earlyDropoff ? 'btn-done' : ''}`}
                      onClick={() => toggleBranchFlag(b.id, 'earlyDropoff')}
                    >
                      {b.earlyDropoff ? '🌅 מוקדם: קבוע' : 'מוקדם: לא'}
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
            {filteredBranches.length > branchLimit && (
              <button type="button" className="btn show-more" onClick={() => setBranchLimit((n) => n + 60)}>
                הצג עוד ({filteredBranches.length - branchLimit} נשארו)
              </button>
            )}
          </div>
        )}

        {tab === 'gallery' && (
          <PhotoGallery
            log={photoLog}
            branches={branches}
            note={galleryMsg || (!syncCode ? 'בלי קוד סנכרון מוצגות רק התמונות שצולמו בטלפון הזה.' : '')}
            load={(key) => photoLoad(syncCode, key)}
            onOpen={(key, title) => setGalleryView({ key, title })}
          />
        )}
        {galleryView && (
          <PhotoViewer
            code={syncCode}
            photoKey={galleryView.key}
            title={galleryView.title}
            onClose={() => setGalleryView(null)}
            onDelete={() => {
              deletePhoto(galleryView.key, weeklyOrders.filter((o) => o.photo === galleryView.key).map((o) => o.id));
              setGalleryView(null);
            }}
          />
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
                  קוד סנכרון: <b dir="ltr">{showSyncCode ? syncCode : `••••${syncCode.slice(-4)}`}</b>
                  <button type="button" className="btn btn-sm" aria-pressed={showSyncCode} onClick={()=>setShowSyncCode(v=>!v)}>{showSyncCode ? "הסתר" : "הצג"}</button>
                  <button type="button" className="btn btn-sm" onClick={async()=>{try{await navigator.clipboard.writeText(syncCode);setSyncMsg("הקוד הועתק. שתף רק עם עובד מורשה.");}catch{setSyncMsg("לא ניתן להעתיק. אפשר להציג ולהעתיק ידנית.");}}}>העתק קוד</button>
                </div>
                <div className="sync-state">
                  מצב: {syncStatus === 'ok' ? '🟢 מסונכרן' : syncStatus === 'connecting' ? '🟡 מתחבר' : '🔴 שגיאה'}
                </div>
                <div className="cloud-backups">
                  <b>☁ גיבוי יומי בענן</b>
                  <small>כל יום נשמר עותק מלא אוטומטית, 14 הימים האחרונים.</small>
                  <button type="button" className="btn btn-sm" onClick={showCloudBackups}>הצג גיבויים</button>
                  {cloudBackups && cloudBackups.length > 0 && (
                    <div className="cloud-backup-list">
                      {cloudBackups.map((k) => (
                        <button key={k} type="button" className="btn btn-sm" onClick={() => pickCloudBackup(k)}>
                          שחזר {backupLabel(k)}
                        </button>
                      ))}
                    </div>
                  )}
                  {cloudBackupMsg && <small>{cloudBackupMsg}</small>}
                </div>
                <button type="button" className="btn btn-sm" onClick={disconnectSync}>נתק מהענן</button>
              </>
            ) : (
              <>
                <input
                  dir="ltr"
                  type={showSyncCode ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={syncInput}
                  onChange={(e) => setSyncInput(e.target.value)}
                  placeholder="הקלד קוד קיים, או צור חדש"
                />
                <div className="stop-actions">
                  <button type="button" className="btn btn-gold" onClick={() => connectSync(syncInput)}>התחבר</button>
                  <button type="button" className="btn" onClick={() => {setSyncInput(makeSyncCode());setShowSyncCode(true);}}>צור קוד חדש</button>
                </div>
                <small>
                  בהתחברות לקוד שכבר קיים, הנתונים מהענן נטענים למכשיר הזה, והזמנות שהיו רק במכשיר הזה
                  נשמרות ועולות לענן. את הקוד אל תשתף עם מי שלא אמור לראות את ההזמנות.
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

            <hr style={{ margin: '16px 0', border: 0, borderTop: '1px solid var(--line2)' }} />
            <h3 style={{ margin: '0 0 6px' }}>♻️ שחזור מגיבוי</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 8px' }}>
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
                  לשחזר <b>{pendingImport.branches.length}</b> סניפים ו-<b>{pendingImport.orders.length}</b> הזמנות?{' '}
                  {syncCode
                    ? 'הנתונים יוחלפו בכל הטלפונים המחוברים. עותק של המצב הנוכחי נשמר קודם בענן.'
                    : 'הנתונים הנוכחיים יוחלפו.'}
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

// contractor days in a fixed order, as text, so two phones compare them simply
function cdKey(days: DayCode[]): string {
  return DAYS_LIST.filter((d) => days.includes(d)).join(',');
}
function cdList(key: string): DayCode[] {
  return key ? (key.split(',') as DayCode[]) : [];
}
function cdObject(key: string): Record<string, true> | null {
  const list = cdList(key);
  return list.length ? Object.fromEntries(list.map((d) => [d, true as const])) : null;
}
function cdFromCloud(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const r = raw as Record<string, unknown>;
  return cdKey(DAYS_LIST.filter((d) => r[d]));
}

// Short names for the phone timetable: "מקס סטוק צפת" -> "מקס צפת", "דן דיל פתח תקווה" -> "דן דיל פ״ת".
// The word סטוק adds nothing (most chains have it); long city names get the short form people use.
const CITY_SHORT: Record<string, string> = {
  'פתח תקווה': 'פ״ת', 'ראשון לציון': 'ראשל״צ', 'תל אביב': 'ת״א', 'תל אביב-יפו': 'ת״א', 'באר שבע': 'ב״ש',
  'קרית שמונה': 'ק״ש', 'קריית שמונה': 'ק״ש', 'קרית גת': 'ק״ג', 'קריית גת': 'ק״ג',
  'מודיעין-מכבים-רעות': 'מודיעין', 'נוף הגליל (נצרת עילית)': 'נוף הגליל', 'פרדס חנה-כרכור': 'פרדס חנה',
  'יהוד-מונוסון': 'יהוד', 'מעלות-תרשיחא': 'מעלות',
};

function shortChain(chain: string): string {
  const c = chain.trim();
  if (c === 'הסטוק') return c;
  return c.replace(/\s*סטוק$/, '').trim() || c;
}

function shortStopName(name: string, chain: string | undefined, city: string, withPlace: boolean): string {
  const c = (chain || '').trim();
  if (!c) return name;
  const town = (city || '').trim();
  let label = `${shortChain(c)} ${CITY_SHORT[town] || town}`.trim();
  if (withPlace) {
    // two branches of the chain in one city: add the first word that tells them apart
    const rest = name
      .replace(c, '')
      .replace(town, '')
      .replace(/[-–,()]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && w !== 'סניף' && w !== 'קניון' && !town.includes(w))[0];
    if (rest) label += ` ${rest}`;
  }
  return label;
}

// The whole week at a glance, like a school timetable: a column per day plus one for Cheetah,
// every column on one screen. A stop shows its name and pallets (on a wide screen also city and
// address); tapping it opens the order editor.
function WeekTable(props: {
  dayOrders: WeeklyOrder[];
  cheetahOrders: WeeklyOrder[];
  branchById: Map<string, Branch>;
  zoneOf: (o: WeeklyOrder) => ZoneId;
  onOpen: (id: string) => void;
  onMove: (id: string, day: DayCode | null) => void;
  onAdd: (day: DayCode | null) => void;
  contractorOn: (d: DayCode) => boolean;
  trucksOn: (d: DayCode) => TruckId[];
  onAddContractor: (d: DayCode) => void;
  onRemoveContractor: (d: DayCode) => void;
  onRoute: (d: DayCode) => void;
}) {
  const { dayOrders, cheetahOrders, branchById, zoneOf } = props;
  const [mobileDay, setMobileDay] = useState<DayCode | 'cheetah' | 'all' | 'merch'>('all');
  const [dragId, setDragId] = useState<string | null>(null);
  const drop = (e: React.DragEvent, day: DayCode | null) => { e.preventDefault(); if (dragId) props.onMove(dragId,day); setDragId(null); };
  const zoneRank = (o: WeeklyOrder) => ZONES.findIndex((z) => z.id === zoneOf(o));
  const sortStops = (os: WeeklyOrder[]) =>
    os
      .slice()
      .sort(
        (a, b) =>
          TRUCKS.indexOf(truckOf(a)) - TRUCKS.indexOf(truckOf(b)) ||
          zoneRank(a) - zoneRank(b) ||
          a.city.localeCompare(b.city, 'he') ||
          a.branchName.localeCompare(b.branchName, 'he')
      );
  const stopsOf = (os: WeeklyOrder[]) => new Set(os.filter((o) => !o.delivered && !o.status).map((o) => o.branchId)).size;
  const palletsOf = (os: WeeklyOrder[]) => os.reduce((s, o) => s + o.pallets, 0);

  // a day with more than one vehicle shows each vehicle's stops under its own heading, never mixed
  type Item = WeeklyOrder | { sep: TruckId };
  const itemsOf = (d: DayCode | null, orders: WeeklyOrder[]): Item[] => {
    const on = d ? props.trucksOn(d) : [];
    if (on.length < 2) return orders;
    return on.flatMap((t): Item[] => [{ sep: t }, ...orders.filter((o) => truckOf(o) === t)]);
  };
  const cols = [
    ...DAYS_LIST.map((d) => {
      const orders = sortStops(dayOrders.filter((o) => o.day === d));
      return { key: d as string, day: d as DayCode | null, orders, items: itemsOf(d, orders) };
    }),
    { key: 'cheetah', day: null as DayCode | null, orders: sortStops(cheetahOrders), items: sortStops(cheetahOrders) as Item[] },
  ];
  const visibleCols = mobileDay === "all" || mobileDay === "merch" ? cols : cols.filter(c=>c.key===mobileDay);
  // the merchandisers' week: per day, the branches whose order is marked סדרן (no names, his choice)
  const merchWeek = merchDays(
    dayOrders
      .filter((o) => o.merch ?? Boolean(branchById.get(o.branchId)?.needsMerchandiser))
      .map((o) => ({
        id: o.id,
        day: o.day,
        branchName: o.branchName,
        city: o.city,
        pallets: o.pallets,
        done: o.delivered || o.status === 'done',
        contractor: truckOf(o) !== 'main',
      })),
    DAYS_LIST
  );
  const rows = Math.max(1, ...visibleCols.map((c) => c.items.length));
  const alerts = cols.flatMap(c => { if (!c.day) return []; const pending = c.orders.filter(o=>!o.delivered&&!o.status); const main = palletsOf(pending.filter(o=>truckOf(o)==='main')); const contractor = palletsOf(pending.filter(o=>truckOf(o)==='contractor')); const van = palletsOf(pending.filter(o=>truckOf(o)==='van')); const messages:string[]=[]; if(van>10) messages.push(`${DAY_SHORT_LABELS[c.day]}: מסחרי ${van}/10 משטחים — נדרש שינוי שיבוץ`); if(main>10) messages.push(`${DAY_SHORT_LABELS[c.day]}: ראשית ${main}/10 משטחים — ${props.contractorOn(c.day) ? 'בדוק העברה לקבלן או ליום אחר' : 'שקול להזמין קבלן או לשנות יום'}`); if(contractor>10) messages.push(`${DAY_SHORT_LABELS[c.day]}: קבלן ${contractor}/10 משטחים — נדרש שינוי שיבוץ`); if(contractor>0&&!props.contractorOn(c.day)) messages.push(`${DAY_SHORT_LABELS[c.day]}: קיימות הזמנות לקבלן ללא משאית פעילה`); return messages; });
  const missingAddress = [...dayOrders,...cheetahOrders].filter(o=>!o.delivered&&!o.status&&!branchById.get(o.branchId)?.address?.trim()).length;
  const cell = (it: Item | undefined, cheetah: boolean, k: string) => {
    if (!it) return <td key={k} className="tt-empty" />;
    if ('sep' in it) {
      return (
        <td key={k} className={`tt-sep tt-sep-${it.sep}`}>
          {TRUCK_SHORT[it.sep].split(' ')[0]} {TRUCK_LABELS[it.sep]}
        </td>
      );
    }
    const o = it;
    const b = branchById.get(o.branchId);
    const contractor = !cheetah && truckOf(o) !== 'main';
    const van = !cheetah && truckOf(o) === 'van';
    const isMerch = o.merch ?? Boolean(b?.needsMerchandiser);
    const isEarly = o.early ?? Boolean(b?.earlyDropoff);
    return (
      <td key={o.id} className={`${contractor ? 'tt-c' : ''} ${cheetah ? 'tt-ch' : ''} ${o.delivered || o.status === 'done' ? 'tt-done' : ''}`}>
        <button type="button" className="tt-stop" draggable={!o.delivered && !o.status && !o.loaded} onDragStart={e => { setDragId(o.id); e.dataTransfer.setData("text/plain", o.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragId(null)} onClick={() => props.onOpen(o.id)} aria-label={`ערוך ${o.branchName}`}>
          <span className="tt-board-name">{o.branchName}</span>
          <span className="tt-board-address">{[o.city, b?.address?.trim()].filter(Boolean).join(" · ")}</span>
          <span className="tt-meta">
            <b className="tt-board-qty" aria-label={cheetah ? `${o.cartons || 1} קרטונים` : `${o.pallets} משטחים`}><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect x="4" y="2" width="24" height="23" rx="3" fill="#e4c398" stroke="#946b40"/>{!cheetah && <path d="M2 26H30V29H2ZM4 29V32M16 29V32M28 29V32" stroke="#946b40" strokeWidth="2"/>}<text x="16" y="19" textAnchor="middle" fontSize="14" fontWeight="bold" fill="#38230f">{cheetah ? o.cartons || 1 : o.pallets}</text></svg></b>
            {contractor && (van ? <i title="רכב מסחרי קבלן">🚐</i> : <i title="משאית קבלן">🚛</i>)}
            {b?.requiresEuroPallet && <i title="משטח יורו">🚨</i>}
            {isMerch && <i title="סדרן">👷</i>}
            {isEarly && <i title="מוקדם">🌅</i>}
            {o.hasReturns && <i title="החזרות">🔄</i>}
            {o.photo && <i title="יש תמונת משטח">📸</i>}
          </span>
          <span className="tt-board-notes">{[b?.note, o.orderNote, b?.requiresEuroPallet && !cheetah ? "יורו בלבד" : "", isMerch && !cheetah ? "נדרש סדרן" : "", o.returnsNote].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(" · ")}</span>
        </button>
      </td>
    );
  };

  return (
    <div className="card tt-card">
      {(alerts.length > 0 || missingAddress > 0) && <aside className="tt-board-alerts" role="status"><strong>בדיקות לפני יציאה</strong>{alerts.map(msg=><div key={msg}>{msg}</div>)}{missingAddress>0 && <div>{missingAddress} הזמנות ללא כתובת מלאה — יש להשלים לפני תכנון המסלול</div>}</aside>}
      <div className="tt-day-picker" aria-label="בחירת יום לתצוגה">{[{key:"all",label:"כל השבוע"},...DAYS_LIST.map(d=>({key:d,label:DAY_SHORT_LABELS[d]})),{key:"cheetah",label:"צ׳יטה"},{key:"merch",label:"👷 סדרנים"}].map(d=><button key={d.key} type="button" aria-pressed={mobileDay===d.key} onClick={()=>setMobileDay(d.key as DayCode | "cheetah" | "all" | "merch")}>{d.label}</button>)}</div>
      {mobileDay === "merch" && (
        <div className="mb-board">
          {merchWeek.length === 0 && <p className="mb-hint">אין השבוע הזמנות שמסומן בהן 👷 סדרן.</p>}
          {merchWeek.map((d) => (
            <section key={d.day} className="mb-person">
              <h3>יום {DAY_SHORT_LABELS[d.day as DayCode]} <small>{d.stops.length} סניפים</small></h3>
              <ul className="mb-list">
                {d.stops.map((s) => (
                  <li key={s.id} className={s.done ? 'mb-done' : ''}>
                    <button type="button" onClick={() => props.onOpen(s.id)}>
                      <span>{s.branchName}</span>
                      <small>{s.city} · {s.pallets} מש׳{s.contractor ? ' · 🚛 קבלן' : ''}{s.done ? ' · ✔ סופק' : ''}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="mb-hint">רק הזמנות שמסומן בהן 👷 סדרן.</p>
        </div>
      )}
      <div className={`tt-board-scroll ${mobileDay !== "all" ? "tt-single-day" : ""}`} hidden={mobileDay === "merch"}><table className="tt tt-board" dir="rtl">
        <thead>
          <tr>
            <th scope="col" className="tt-board-index">מס׳</th>
            {visibleCols.map((c) => {
              if (!c.day) {
                return (
                  <th key={c.key} className="tt-ch" onDragOver={e => {if(dragId)e.preventDefault();}} onDrop={e => drop(e,null)}>
                    <b>📦 צ'יטה</b>
                    <small>{c.orders.length} • {c.orders.reduce((s, o) => s + (o.cartons || 1), 0)} קר׳</small>
                  </th>
                );
              }
              const d = c.day;
              const split = props.contractorOn(d);
              const mine = c.orders.filter((o) => truckOf(o) === 'main');
              const theirs = c.orders.filter((o) => truckOf(o) === 'contractor');
              const vans = c.orders.filter((o) => truckOf(o) === 'van');
              const vanOnDay = props.trucksOn(d).includes('van');
              const st = stopsOf(mine);
              return (
                <th key={c.key} onDragOver={e => {if(dragId)e.preventDefault();}} onDrop={e => drop(e,d)}>
                  <b>{DAY_SHORT_LABELS[d]}</b>
                  <small className={palletsOf(mine.filter(o=>!o.delivered&&!o.status)) > 10 || palletsOf(theirs.filter(o=>!o.delivered&&!o.status)) > 10 ? "over" : ""}>ראשית {palletsOf(mine.filter(o=>!o.delivered&&!o.status))}/10{split ? ` · קבלן ${palletsOf(theirs.filter(o=>!o.delivered&&!o.status))}/10` : ""}</small>
                  <small className={st > DAY_STOP_MAX ? 'over' : st > DAY_STOP_LIMIT ? 'warn' : ''}>
                    {split || vanOnDay ? `🚚${st}${split ? ` 🚛${stopsOf(theirs)}` : ''}${vanOnDay ? ` 🚐${stopsOf(vans)}` : ''}` : `${st} • ${palletsOf(c.orders)} מש׳`}
                  </small>
                  {c.orders.length > 0 && (
                    <button type="button" className="tt-route" onClick={() => props.onRoute(d)} title="סדר מסלול ליום הזה">
                      סדר ➔
                    </button>
                  )}
                  {split ? (
                    theirs.length === 0 && (
                      <button type="button" className="tt-add" onClick={() => props.onRemoveContractor(d)} title="בטל משאית קבלן">
                        ✕ 🚛
                      </button>
                    )
                  ) : (
                    c.orders.length > 0 && (
                      <button
                        type="button"
                        className={`tt-add ${st > DAY_STOP_LIMIT ? 'hot' : ''}`}
                        onClick={() => props.onAddContractor(d)}
                        title="הוסף משאית קבלן"
                      >
                        + 🚛
                      </button>
                    )
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i}><th scope="row" className="tt-board-index">{i + 1}</th>{visibleCols.map((c) => { const node = cell(c.items[i], !c.day, `${c.key}-${i}`); return React.cloneElement(node, {onDragOver:(e:React.DragEvent)=>{if(dragId)e.preventDefault();},onDrop:(e:React.DragEvent)=>drop(e,c.day)}); })}</tr>
          ))}
        </tbody>
        <tfoot><tr><th scope="row">+</th>{visibleCols.map(c=><td key={c.key}><button type="button" className="tt-add" onClick={()=>props.onAdd(c.day)}>+ הוסף הזמנה</button></td>)}</tr><tr><th scope="row">סה״כ</th>{visibleCols.map(c => <td key={c.key}>{c.day ? `${palletsOf(c.orders)} משטחים` : `${c.orders.length} הזמנות`}</td>)}</tr></tfoot>
      </table></div>
      <div className="tt-legend">
        לחיצה על סניף פותחת עריכה (יום, משאית, כמות, צ'יטה) • <span className="tt-lg-c">סגול = משאית קבלן 🚛 או רכב מסחרי 🚐</span> • <span className="tt-lg-ch">כתום = צ'יטה</span>
      </div>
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
