import https from 'https';
import {URL} from 'url';

import environment from '../../config/environment';
import {ChoghadiyaPeriod, PanchangResult} from './panchang';

type LocalizedName = {
  en?: string;
  te?: string;
  hi?: string;
  ta?: string;
  kn?: string;
};

type NamedField = {
  number?: number;
  name?: string;
  paksha?: string;
  pada?: number;
  weekday?: string;
  teluguName?: string;
  localizedName?: LocalizedName;
  localizedWeekday?: LocalizedName;
  localizedPaksha?: LocalizedName;
  sunLongitude?: number;
};

type TimeWindow = {
  local?: string;
  startLocal?: string;
  endLocal?: string;
  startIso?: string;
  endIso?: string;
};

type AmritKalamPeriod = TimeWindow & {
  startLocal?: string;
  endLocal?: string;
  startIso?: string;
  endIso?: string;
};

type AmritKalam = {
  activePeriod?: AmritKalamPeriod | null;
  currentNakshatraPeriod?: AmritKalamPeriod | null;
  nextNakshatraPeriod?: AmritKalamPeriod | null;
};

type RawFestival = {
  date?: string;
  name?: string;
  teluguName?: string;
  localizedName?: LocalizedName;
  type?: string;
};

/** A festival the VedicOrbit API reports for one IST date. */
export type VedicOrbitFestival = {
  date: string;
  name: string;
  type: string;
};

type Astronomical = {
  festivals?: RawFestival[];
  sunrise?: TimeWindow;
  sunset?: TimeWindow;
  moonrise?: TimeWindow;
  moonset?: TimeWindow;
  tithi?: NamedField;
  vara?: NamedField;
  nakshatra?: NamedField;
  yoga?: NamedField;
  karana?: NamedField;
  rasi?: NamedField;
  suryaRasi?: NamedField;
  rahuKalam?: TimeWindow;
  yamagandam?: TimeWindow;
  gulikaKalam?: TimeWindow;
  amritKalam?: AmritKalam;
  choghadiya?: {
    currentChoghadiya?: ChoghadiyaSlot;
    dayChoghadiya?: ChoghadiyaSlot[];
    nightChoghadiya?: ChoghadiyaSlot[];
  };
};

type ChoghadiyaSlot = {
  number?: number;
  period?: string;
  name?: string;
  teluguName?: string;
  localizedName?: LocalizedName;
  effect?: string;
  startIso?: string;
  endIso?: string;
  startLocal?: string;
  endLocal?: string;
};

type VedicOrbitResponse = {
  success?: boolean;
  error?: string;
  source?: string;
  version?: string;
  mode?: string;
  language?: string;
  input?: {
    date?: string;
    latitude?: number;
    longitude?: number;
    timezone?: string;
  };
  location?: {
    name?: string;
    state?: string;
    country?: string;
  };
  data?: {
    status?: string;
    astronomical?: Astronomical;
  };
};

export type ExternalPanchangResult = PanchangResult & {
  source: string;
  /** Festivals the API lists for this date (empty when none). VedicOrbit only. */
  festivals?: VedicOrbitFestival[];
  locationName?: string;
  sunrise?: string;
  sunset?: string;
  moonrise?: string;
  moonset?: string;
  rahuKalam?: string;
  yamagandam?: string;
  gulikaKalam?: string;
  /** Only Amrutha Gadiyalu — other muhurtams intentionally omitted for the app. */
  auspiciousTimings?: {
    amruthaGadiyalu: Array<{startTime: string; endTime: string}>;
  };
  ritu?: {
    name: string;
    vedicName: string;
    drikName?: string;
    drikVedicName?: string;
  };
};

type FetchOptions = {
  date?: string;
  lang?: string;
  mode?: 'summary' | 'full';
};

const cache = new Map<
  string,
  {expiresAt: number; value: ExternalPanchangResult}
>();
const CACHE_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const MAX_ATTEMPTS = 3;

const VEDICORBIT_LANGS = new Set(['en', 'te', 'hi', 'ta', 'kn']);

const LOCALE_BY_LANG: Record<string, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  ta: 'ta-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
  or: 'or-IN',
};

const FALLBACK_BASE_URLS = [
  'https://vedicorbit-website.vercel.app/api/panchangam',
  'https://www.vedicorbit.in/api/panchangam',
];

/** Map app language codes to VedicOrbit-supported langs. */
export const toVedicOrbitLang = (lang?: string | null) => {
  const code = String(lang || '')
    .trim()
    .toLowerCase()
    .slice(0, 2);
  if (VEDICORBIT_LANGS.has(code)) {
    return code;
  }
  if (code === 'mr') {
    return 'hi';
  }
  return 'en';
};

const pickName = (field?: NamedField, lang = 'en') => {
  if (!field) {
    return '';
  }
  const localized = field.localizedName?.[lang as keyof LocalizedName];
  return localized || field.name || field.teluguName || '';
};

const RASHI_NAMES = [
  'Mesha',
  'Vrishabha',
  'Mithuna',
  'Karka',
  'Simha',
  'Kanya',
  'Tula',
  'Vrischika',
  'Dhanu',
  'Makara',
  'Kumbha',
  'Meena',
];

const pickPaksha = (field?: NamedField, lang = 'en') => {
  if (!field) {
    return '';
  }
  const localized = field.localizedPaksha?.[lang as keyof LocalizedName];
  return normalizePaksha(localized || field.paksha);
};

const rashiFromLongitude = (longitude?: number) => {
  if (!Number.isFinite(longitude)) {
    return '';
  }
  const index = Math.floor((((longitude as number) % 360) + 360) % 360 / 30);
  return RASHI_NAMES[index] || '';
};

const pickWeekday = (field?: NamedField, lang = 'en') => {
  if (!field) {
    return '';
  }
  const localized = field.localizedWeekday?.[lang as keyof LocalizedName];
  return localized || field.weekday || pickName(field, lang);
};

const normalizePaksha = (value?: string) => {
  if (!value) {
    return '';
  }
  return value.replace(/\s*Paksha\s*$/i, '').trim();
};

const formatWindow = (window?: TimeWindow) => {
  if (!window) {
    return '';
  }
  if (window.startLocal && window.endLocal) {
    return `${window.startLocal} – ${window.endLocal}`;
  }
  return window.local || '';
};

/** Normalize "08 Sept, 10:40 am" / "04:15 PM" → "10:40 AM". */
const clockLabel = (local?: string) => {
  if (!local) {
    return '';
  }
  const match = String(local).match(/(\d{1,2}:\d{2}\s*[AaPp][Mm])/);
  if (match) {
    return match[1].replace(/\s+/g, ' ').toUpperCase();
  }
  return String(local).trim();
};

const periodToAmrutha = (period?: AmritKalamPeriod | null) => {
  if (!period?.startLocal || !period?.endLocal) {
    return null;
  }
  return {
    startTime: clockLabel(period.startLocal),
    endTime: clockLabel(period.endLocal),
  };
};

/**
 * Map VedicOrbit amritKalam → amrutha_gadiyalu only.
 * Abhijit / Brahma / other muhurtams are intentionally not exposed.
 */
const mapAmruthaGadiyalu = (amrit?: AmritKalam, date = '') => {
  if (!amrit) {
    return [];
  }
  const candidates = [
    amrit.activePeriod,
    amrit.currentNakshatraPeriod,
    amrit.nextNakshatraPeriod,
  ];
  const slots = candidates
    .map(period => {
      const mapped = periodToAmrutha(period);
      if (!mapped) {
        return null;
      }
      if (date && period?.startIso) {
        const day = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(period.startIso));
        if (day !== date) {
          return null;
        }
      }
      return mapped;
    })
    .filter((item): item is {startTime: string; endTime: string} =>
      Boolean(item),
    );

  const seen = new Set<string>();
  return slots.filter(item => {
    const key = `${item.startTime}|${item.endTime}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

const mapChoghadiyaSlot = (
  slot?: ChoghadiyaSlot,
  lang = 'en',
): ChoghadiyaPeriod | null => {
  if (!slot) {
    return null;
  }
  const localized = slot.localizedName?.[lang as keyof LocalizedName];
  const name = localized || slot.name || slot.teluguName || '';
  if (!name && !slot.startLocal) {
    return null;
  }
  return {
    name,
    period: slot.period === 'night' ? 'night' : 'day',
    effect: slot.effect || '',
    startLocal: slot.startLocal || '',
    endLocal: slot.endLocal || '',
    startIso: slot.startIso || '',
    endIso: slot.endIso || '',
  };
};

const pickCurrentChoghadiya = (periods: ChoghadiyaPeriod[]) => {
  const now = Date.now();
  return (
    periods.find(item => {
      const start = new Date(item.startIso).getTime();
      const end = new Date(item.endIso).getTime();
      return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
    }) || null
  );
};

const mapChoghadiya = (astro: Astronomical, lang: string) => {
  const block = astro.choghadiya;
  if (!block) {
    return undefined;
  }
  const periods = [
    ...(block.dayChoghadiya || []),
    ...(block.nightChoghadiya || []),
  ]
    .map(item => mapChoghadiyaSlot(item, lang))
    .filter((item): item is ChoghadiyaPeriod => Boolean(item));
  const current =
    pickCurrentChoghadiya(periods) ||
    mapChoghadiyaSlot(block.currentChoghadiya, lang);
  return {
    current,
    periods,
  };
};

const formatDisplayDate = (date: string, lang: string) => {
  const parsed = new Date(`${date}T12:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    return date;
  }
  const locale = LOCALE_BY_LANG[lang] || 'en-IN';
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
};

const mapFestivals = (
  items: RawFestival[] | undefined,
  fallbackDate: string,
): VedicOrbitFestival[] =>
  (items || [])
    .map(item => ({
      date: String(item.date || fallbackDate).slice(0, 10),
      name: String(item.name || item.localizedName?.en || '').trim(),
      type: String(item.type || 'festival'),
    }))
    .filter(item => item.date && item.name);

const mapResponse = (
  payload: VedicOrbitResponse,
  lang: string,
): ExternalPanchangResult => {
  const astro = payload.data?.astronomical || {};
  const date = payload.input?.date || '';
  const paksha = pickPaksha(astro.tithi, lang);
  const tithiName = pickName(astro.tithi, lang) || astro.tithi?.name || '';
  const weekday = pickWeekday(astro.vara, lang);
  const locationParts = [
    payload.location?.name,
    payload.location?.state,
    payload.location?.country,
  ].filter(Boolean);

  return {
    date,
    displayDate: formatDisplayDate(date, lang),
    weekday: weekday || '',
    vara: pickName(astro.vara, lang) || astro.vara?.name || '',
    nakshatra: pickName(astro.nakshatra, lang) || '',
    pada: Number(astro.nakshatra?.pada || 0),
    tithi: paksha && tithiName ? `${paksha} ${tithiName}` : tithiName,
    tithiName,
    tithiNumber: Number(astro.tithi?.number || 0),
    paksha,
    yoga: pickName(astro.yoga, lang) || '',
    karana: pickName(astro.karana, lang) || '',
    moonRashi: pickName(astro.rasi, lang) || '',
    sunRashi:
      pickName(astro.suryaRasi, lang) ||
      rashiFromLongitude(astro.tithi?.sunLongitude),
    timezone: 'Asia/Kolkata',
    computedAt: new Date().toISOString(),
    source: payload.source || 'VedicOrbit Panchangam API',
    locationName: locationParts.join(', '),
    sunrise: formatWindow(astro.sunrise),
    sunset: formatWindow(astro.sunset),
    moonrise: formatWindow(astro.moonrise),
    moonset: formatWindow(astro.moonset),
    rahuKalam: formatWindow(astro.rahuKalam),
    yamagandam: formatWindow(astro.yamagandam),
    gulikaKalam: formatWindow(astro.gulikaKalam),
    auspiciousTimings: {
      amruthaGadiyalu: mapAmruthaGadiyalu(astro.amritKalam, date),
    },
    choghadiya: mapChoghadiya(astro, lang),
    festivals: mapFestivals(astro.festivals, date),
  };
};

export const isVedicOrbitConfigured = () =>
  Boolean(environment.VEDICORBIT_API_KEY?.trim());

const baseUrls = () => {
  const preferred = environment.VEDICORBIT_API_BASE_URL?.trim();
  const list = preferred
    ? [preferred, ...FALLBACK_BASE_URLS.filter(item => item !== preferred)]
    : FALLBACK_BASE_URLS;
  return list;
};

const httpsGetJson = (url: string, apiKey: string) =>
  new Promise<VedicOrbitResponse>((resolve, reject) => {
    const parsed = new URL(url);
    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
          Connection: 'close',
        },
        timeout: REQUEST_TIMEOUT_MS,
        servername: parsed.hostname,
        family: 4,
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          let payload: VedicOrbitResponse = {};
          try {
            payload = body ? (JSON.parse(body) as VedicOrbitResponse) : {};
          } catch {
            reject(new Error('VedicOrbit returned invalid JSON'));
            return;
          }
          if ((res.statusCode || 500) >= 400 || payload.success === false) {
            reject(
              new Error(
                payload.error ||
                  `VedicOrbit request failed (${res.statusCode || 0})`,
              ),
            );
            return;
          }
          resolve(payload);
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('VedicOrbit request timed out'));
    });
    req.on('error', reject);
    req.end();
  });

const fetchWithRetry = async (url: string, apiKey: string) => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await httpsGetJson(url, apiKey);
    } catch (error) {
      lastError = error;
      if (attempt < MAX_ATTEMPTS) {
        await new Promise(resolve => setTimeout(resolve, 400 * attempt));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('VedicOrbit request failed');
};

export const fetchVedicOrbitPanchang = async (
  options: FetchOptions = {},
): Promise<ExternalPanchangResult> => {
  if (!isVedicOrbitConfigured()) {
    throw new Error('VedicOrbit API key is not configured');
  }

  const date =
    options.date ||
    new Intl.DateTimeFormat('en-CA', {
      timeZone: environment.VEDICORBIT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  const lang = toVedicOrbitLang(
    options.lang || environment.VEDICORBIT_LANG || 'en',
  );
  const mode = options.mode || 'full';
  const cacheKey = [
    date,
    lang,
    mode,
    environment.VEDICORBIT_LAT,
    environment.VEDICORBIT_LON,
  ].join('|');

  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const params = new URLSearchParams({
    mode,
    date,
    lat: String(environment.VEDICORBIT_LAT),
    lon: String(environment.VEDICORBIT_LON),
    timezone: environment.VEDICORBIT_TIMEZONE,
    lang,
  });

  let payload: VedicOrbitResponse | null = null;
  let lastError: unknown;
  for (const base of baseUrls()) {
    const url = `${base}?${params.toString()}`;
    try {
      payload = await fetchWithRetry(url, environment.VEDICORBIT_API_KEY);
      break;
    } catch (error) {
      lastError = error;
    }
  }

  if (!payload) {
    const detail =
      lastError instanceof Error ? lastError.message : String(lastError);
    throw new Error(`VedicOrbit unavailable: ${detail}`);
  }

  const mapped = mapResponse(payload, lang);
  if (!mapped.date) {
    throw new Error('VedicOrbit response missing date');
  }

  cache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value: mapped,
  });

  return mapped;
};
