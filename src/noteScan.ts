// Reads a photo of a delivery note on the phone itself (free, no account) and finds which branch it is for.
// The reading part loads only when the camera button is used, so the app stays light.

export type ScanBranch = { id: string; chain: string; name: string; city: string; address?: string };
export type ScanMatch<B extends ScanBranch> = { branch: B; score: number };

const FINALS: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

/** Hebrew text without spaces, quotes, niqqud or final letters, so OCR spacing and spelling slips still match. */
export function flatHe(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/[^0-9a-zA-Z\u05D0-\u05EA]/g, '')
    .replace(/יי/g, 'י')
    .replace(/וו/g, 'ו')
    .toLowerCase();
}

// short forms that appear on notes instead of the full chain name, Hebrew or English ("BOOM קרית גת")
const CHAIN_KEYS: Record<string, string[]> = {
  'מקס סטוק': ['מקס סטוק', 'מקססטוק', 'max stock'],
  'זול סטוק': ['זול סטוק', 'zol stock'],
  'הסטוק': ['הסטוק', 'hastock'],
  'ביג סטוק': ['ביג סטוק', 'big stock'],
  'רמי לוי': ['רמי לוי', 'rami levy'],
  'רמי לוי סטוק': ['רמי לוי', 'rami levy'],
  'דן דיל': ['דן דיל', 'dan deal'],
  'גמה דיל': ['גמה דיל', 'gama deal', 'gamma deal'],
  'סיטי מרקט': ['סיטי מרקט', 'city market'],
  'בום': ['בום', 'boom'],
  'ויקטורי': ['ויקטורי', 'victory'],
  'גוד פארם': ['גוד פארם', 'good pharm'],
  'קינג סטור': ['קינג סטור', 'king store'],
};

// a chain's short form that notes write right before the city ("מקס נתיבות", "זול עפולה"); too short to count alone
const CHAIN_SHORT: Record<string, string[]> = {
  'מקס סטוק': ['מקס'],
  'זול סטוק': ['זול'],
  'ביג סטוק': ['ביג'],
};

function chainKeys(chain: string): string[] {
  const own = CHAIN_KEYS[chain] || [];
  return [chain, ...own].map(flatHe).filter((k) => k.length >= 3);
}

function cityKeys(city: string): string[] {
  const parts = city.split(/[-–\s]+/).filter((p) => p.length >= 3);
  return [city, ...(parts.length > 1 ? [parts[0]] : [])].map(flatHe).filter((k) => k.length >= 3);
}

/**
 * Ranks the known branches by how well the note's text fits them: chain, city, the branch's own words,
 * its nicknames and its street. Returns the best few, best first; empty when nothing fits well enough.
 */
export function findBranchesInText<B extends ScanBranch>(
  text: string,
  branches: B[],
  aliases: Record<string, string[]> = {},
  limit = 3
): ScanMatch<B>[] {
  const hay = flatHe(text);
  if (hay.length < 4) return [];
  const has = (k: string) => k.length >= 3 && hay.includes(k);

  const scored: ScanMatch<B>[] = [];
  for (const b of branches) {
    let score = 0;
    // the city as the note may write it: the branch's city, or a town named in its address
    const addrTowns = (b.address || '').split(',').slice(1).map((p) => p.trim());
    const cityHit = [b.city, ...addrTowns].some((c) => cityKeys(c).some(has));
    const chainHit =
      chainKeys(b.chain).some(has) ||
      (CHAIN_SHORT[b.chain] || []).some((sh) => [b.city, ...addrTowns].some((c) => has(flatHe(sh) + flatHe(c))));
    if (chainHit) score += 3;
    if (cityHit) score += 3;
    // the branch's own words, beyond the chain and city (for example "קרית אליעזר", "עזריאלי")
    const skip = new Set([...chainKeys(b.chain), ...cityKeys(b.city), flatHe('סניף')]);
    const ownWords = b.name.split(/[\s\-–,()]+/).map(flatHe).filter((w) => w.length >= 3 && !skip.has(w) && ![...skip].some((s) => s.includes(w)));
    // a full name that is only chain + city tells little more than those two did
    if (has(flatHe(b.name))) score += ownWords.length ? 6 : 1;
    const aliasHit = (aliases[b.id] || []).some((a) => has(flatHe(a)));
    if (aliasHit) score += 5;
    ownWords.forEach((w) => { if (has(w)) score += 2; });
    // the street, without a leading "רחוב" or "רח'" that notes leave out
    const street = (b.address || '').split(/[,\d]/)[0].trim().replace(/^(רחוב|רח['׳]|שדרות|שד['׳])\s*/, '');
    const streetHit = street.length >= 3 && has(flatHe(street));
    if (streetHit) score += 3;
    // a branch needs its chain or its own name to count, or else its street or nickname together with its city:
    // real notes often name the franchise company ("מקס פולג 2018 בע"מ") and not the chain.
    // a short street ("יפו", "הרצל") could turn up by chance among the items, so it is not enough on its own
    const streetAndCity = streetHit && cityHit && flatHe(street).length >= 5;
    if (score >= 5 && (chainHit || has(flatHe(b.name)) || streetAndCity || (aliasHit && cityHit))) scored.push({ branch: b, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.branch.name.length - b.branch.name.length).slice(0, limit);
}

/**
 * When no branch fits, the branches in a city that the note names in full ("קרית גת"), so he can pick one
 * instead of a dead end. Empty when no city is named or the city has too many branches to list.
 */
export function branchesInCityOf<B extends ScanBranch>(text: string, branches: B[], max = 15): B[] {
  const hay = flatHe(text);
  const named = (c: string) => { const k = flatHe(c); return k.length >= 4 && hay.includes(k); };
  const found = branches.filter((b) => named(b.city) || (b.address || '').split(',').slice(1).some((t) => named(t.trim())));
  return found.length <= max ? found.sort((a, b) => a.name.localeCompare(b.name, 'he')) : [];
}

type OcrWorker = { recognize: (img: Blob | HTMLCanvasElement) => Promise<{ data: { text: string } }> };
let workerPromise: Promise<OcrWorker> | null = null;

function getWorker(): Promise<OcrWorker> {
  if (!workerPromise) {
    workerPromise = import('tesseract.js')
      .then((t) => t.createWorker('heb+eng') as unknown as Promise<OcrWorker>)
      .catch((e) => {
        workerPromise = null;
        throw e;
      });
  }
  return workerPromise;
}

/** Shrinks a large phone photo so reading takes seconds, not a minute. */
async function shrink(file: Blob, maxSide = 2000): Promise<Blob | HTMLCanvasElement> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext('2d');
    if (!ctx) return file;
    ctx.filter = 'grayscale(1) contrast(1.3)';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c;
  } catch {
    return file;
  }
}

/** Reads the text of a photographed delivery note, on the phone, in Hebrew and English (chains like "BOOM" are written in English). The first use downloads the readers once. */
export async function readNotePhoto(file: Blob): Promise<string> {
  const [worker, img] = await Promise.all([getWorker(), shrink(file)]);
  const res = await worker.recognize(img);
  return res.data.text || '';
}

/**
 * The customer's name as the note writes it, from the "לכבוד" block: for example "מקס פולג" from
 * "מקס פולג 2018 בע"מ ניר אטיאס". Cut at the first number or "בע"מ"; empty when nothing clear is found.
 */
export function noteCustomerName(text: string): string {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => l.includes('לכבוד'));
  if (at < 0) return '';
  const candidates = [lines[at].replace(/^.*?לכבוד\s*:?/, ''), lines[at + 1] || '', lines[at + 2] || ''];
  for (const raw of candidates) {
    const cut = raw
      .replace(/סוכן.*$/, '')
      // the branch's size tag in brackets: (S), (L), (XL)
      .replace(/\([^)]{0,4}\)/g, ' ')
      // "ל.משלם: 855" is the payer's account number, not a name
      .replace(/(ל\s*\.?\s*)?משלם\s*:?\s*\d*/g, ' ')
      .split(/\d|בע["'״׳]?מ/)[0]
      .replace(/[^\u05D0-\u05EA\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = cut.split(' ').filter((w) => w.length >= 2);
    if (words.length && cut.length >= 3) return words.slice(0, 4).join(' ');
  }
  return '';
}

/** True when the branch's name or one of its nicknames already holds this name, so there is nothing to save. */
export function nameKnown(name: string, branchName: string, aliases: string[] = []): boolean {
  const f = flatHe(name);
  return !f || [branchName, ...aliases].some((a) => { const k = flatHe(a); return k.includes(f) || (k.length >= 3 && f.includes(k)); });
}
