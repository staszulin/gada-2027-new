// Read an unloading point the way people paste it on a phone and turn it into "lat, lon".
// Accepts: "32.06969, 34.86561" (with extra spaces or a trailing full stop),
// degrees/minutes/seconds from Google Maps: 32°04'10.9"N 34°51'56.2"E,
// and full Google Maps links that carry the point (@lat,lon / q= / ll= / !3d..!4d..).
// Returns null when no point inside Israel can be read.

const IN_ISRAEL = (lat: number, lon: number) => lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36;

function fmt(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !IN_ISRAEL(lat, lon)) return null;
  const r = (n: number) => String(Math.round(n * 1e6) / 1e6);
  return `${r(lat)}, ${r(lon)}`;
}

function fromDms(text: string): string | null {
  // 32°04'10.9"N 34°51'56.2"E (also with ′ ″ ’ ” and without seconds)
  const part = String.raw`(\d{1,3})\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|″|”|''|′′)\s*)?([NSEW])`;
  const re = new RegExp(part + String.raw`[\s,]*` + part, 'i');
  const m = re.exec(text);
  if (!m) return null;
  const val = (d: string, mi?: string, s?: string, h?: string) => {
    const v = Number(d) + Number(mi || 0) / 60 + Number(s || 0) / 3600;
    return /[SW]/i.test(h || '') ? -v : v;
  };
  let a = val(m[1], m[2], m[3], m[4]);
  let b = val(m[5], m[6], m[7], m[8]);
  if (/[EW]/i.test(m[4])) [a, b] = [b, a];
  return fmt(a, b);
}

export function parseGpsPoint(input?: string): string | null {
  const text = String(input || '').trim();
  if (!text) return null;

  const dms = fromDms(text);
  if (dms) return dms;

  // Google Maps place links keep the exact pin as !3d<lat>!4d<lon>; prefer it over the map view.
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(text);
  if (pin) { const p = fmt(Number(pin[1]), Number(pin[2])); if (p) return p; }

  // Any "number, number" pair (decimal), e.g. plain paste, @lat,lon, q=lat,lon, ll=lat%2Clon.
  const cleaned = text.replace(/%2C/gi, ',').replace(/%20/g, ' ');
  const pairs = cleaned.matchAll(/(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/g);
  for (const m of pairs) {
    const p = fmt(Number(m[1]), Number(m[2]));
    if (p) return p;
  }
  // Plain whole-number style is still allowed when it is the whole field ("32, 35" is rare but valid).
  const plain = /^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\.?$/.exec(cleaned);
  if (plain) return fmt(Number(plain[1]), Number(plain[2]));
  return null;
}

// Short share links (maps.app.goo.gl / goo.gl/maps) don't carry the point in the text.
export function isShortMapsLink(input?: string): boolean {
  return /(maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(String(input || ''));
}
