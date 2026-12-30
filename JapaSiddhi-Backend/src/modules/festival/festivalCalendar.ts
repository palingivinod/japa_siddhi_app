import appSettingsService from '../admin/appSettings.service';
import {istCalendarDate} from './panchangDailyCache';
import {
  fetchVedicOrbitPanchang,
  isVedicOrbitConfigured,
  VedicOrbitFestival,
} from './vedicOrbitPanchang';

/**
 * Festivals come from the VedicOrbit panchang API, one IST date per call.
 * A background job fills the next FESTIVAL_WINDOW_DAYS days, one call per date,
 * and stores each date in app_settings. Requests only read what is stored, so
 * no user request waits on the provider.
 */
export const FESTIVAL_WINDOW_DAYS = 60;
const FILL_DELAY_MS = 1000;
const SYNC_INTERVAL_MS = 60 * 60 * 1000;
const WINDOW_CACHE_MS = 5 * 60 * 1000;

const settingKeyFor = (isoDate: string) => `vo_festivals_${isoDate}`;

const addDays = (isoDate: string, days: number) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Stored festivals for one date, or null when that date was never fetched. */
const readStoredDate = async (
  isoDate: string,
): Promise<VedicOrbitFestival[] | null> => {
  const raw = await appSettingsService.getSetting(settingKeyFor(isoDate), '');
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VedicOrbitFestival[]) : null;
  } catch {
    return null;
  }
};

const fetchAndStore = async (isoDate: string) => {
  const payload = await fetchVedicOrbitPanchang({
    date: isoDate,
    lang: 'en',
    mode: 'full',
  });
  const festivals = (payload.festivals || []).map(item => ({
    date: isoDate,
    name: item.name,
    type: item.type,
  }));
  await appSettingsService.setSetting(
    settingKeyFor(isoDate),
    JSON.stringify(festivals),
  );
  return festivals.length;
};

let windowCache: {builtAt: number; items: VedicOrbitFestival[]} | null = null;

const buildWindow = async (): Promise<VedicOrbitFestival[]> => {
  const today = istCalendarDate();
  const items: VedicOrbitFestival[] = [];
  for (let i = 0; i <= FESTIVAL_WINDOW_DAYS; i += 1) {
    const stored = await readStoredDate(addDays(today, i));
    if (stored) {
      items.push(...stored);
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
};

/** Festivals from today through the window, sorted by date. Reads storage only. */
export const festivalsInWindow = async (): Promise<VedicOrbitFestival[]> => {
  if (windowCache && Date.now() - windowCache.builtAt < WINDOW_CACHE_MS) {
    return windowCache.items;
  }
  const items = await buildWindow();
  windowCache = {builtAt: Date.now(), items};
  return items;
};

/** Festivals on one IST date, from the stored calendar. */
export const festivalsOnDate = async (
  isoDate: string,
): Promise<VedicOrbitFestival[]> => {
  const all = await festivalsInWindow();
  return all.filter(item => item.date === isoDate);
};

/** First festival on or after the given IST date within the window. */
export const nextFestivalFrom = async (
  isoDate: string,
): Promise<VedicOrbitFestival | null> => {
  const all = await festivalsInWindow();
  return all.find(item => item.date >= isoDate) || null;
};

let filling = false;

/** Fetch every window date not yet stored. One provider call per date. */
export const fillFestivalWindow = async () => {
  if (filling) {
    return;
  }
  filling = true;
  try {
    const today = istCalendarDate();
    let fetched = 0;
    for (let i = 0; i <= FESTIVAL_WINDOW_DAYS; i += 1) {
      const isoDate = addDays(today, i);
      if ((await readStoredDate(isoDate)) !== null) {
        continue;
      }
      try {
        await fetchAndStore(isoDate);
        fetched += 1;
      } catch (error) {
        // Not stored, so the next run retries this date.
        console.warn(
          `[festival-calendar] ${isoDate} fetch failed:`,
          error instanceof Error ? error.message : String(error),
        );
      }
      await sleep(FILL_DELAY_MS);
    }
    if (fetched > 0) {
      console.log(`[festival-calendar] Stored ${fetched} new date(s)`);
    }
    windowCache = null;
  } finally {
    filling = false;
  }
};

let syncTimer: ReturnType<typeof setInterval> | null = null;

export const startFestivalCalendarSync = () => {
  if (!isVedicOrbitConfigured()) {
    console.log(
      '[festival-calendar] VEDICORBIT_API_KEY not set; using database festivals',
    );
    return;
  }
  if (syncTimer) {
    return;
  }
  const run = () =>
    void import('../../database/minuteSchedulerLeader').then(
      ({isMinuteSchedulerLeader}) => {
        if (!isMinuteSchedulerLeader()) {
          return;
        }
        return fillFestivalWindow();
      },
    ).catch(error =>
      console.warn('[festival-calendar] sync failed:', error),
    );
  setTimeout(run, 20_000);
  syncTimer = setInterval(run, SYNC_INTERVAL_MS);
};
