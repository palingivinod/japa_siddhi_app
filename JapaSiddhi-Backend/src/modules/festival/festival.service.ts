import festivalRepository from './festival.repository';
import {getPanchang} from './panchang';
import {
  FestivalResponse,
  FestivalSummary,
  PanchangResponse,
} from './festival.types';
import {
  ensureDailyPanchang,
  istCalendarDate,
} from './panchangDailyCache';
import {
  festivalsInWindow,
  festivalsOnDate,
  nextFestivalFrom,
} from './festivalCalendar';
import {isVedicOrbitConfigured, VedicOrbitFestival} from './vedicOrbitPanchang';

/** Dates within about 3 years of today use the cached provider source. */
const API_WINDOW_DAYS = 3 * 366;

const dayDiffFrom = (fromIso: string, toIso: string) => {
  const toUtc = (value: string) => {
    const [y, m, d] = value.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(toIso) - toUtc(fromIso)) / 86400000);
};

const nextCalendarDay = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return next.toISOString().slice(0, 10);
};

/** Shape the app already reads, built from a VedicOrbit festival. */
const apiFestivalToResponse = (
  item: VedicOrbitFestival,
  index: number,
): FestivalResponse => ({
  id: Number(item.date.replace(/-/g, '')) * 10 + index,
  festivalName: item.name,
  description: null,
  festivalDate: item.date,
  festivalType: 'HINDU',
  isPublicHoliday: false,
});

const apiFestivalToSummary = (
  item: VedicOrbitFestival | null | undefined,
  index = 0,
): FestivalSummary | null =>
  item ? apiFestivalToResponse(item, index) : null;

class FestivalService {
  async getUpcomingFestivals(): Promise<FestivalResponse[]> {
    if (isVedicOrbitConfigured()) {
      const today = istCalendarDate();
      const items = (await festivalsInWindow()).filter(
        item => item.date >= today,
      );
      return items.map((item, index) => apiFestivalToResponse(item, index));
    }
    return festivalRepository.getUpcomingFestivals();
  }

  /** The next festival from today, for the Home card. */
  async getNextUpcomingFestival(): Promise<FestivalResponse | null> {
    if (isVedicOrbitConfigured()) {
      const next = await nextFestivalFrom(istCalendarDate());
      return next ? apiFestivalToResponse(next, 0) : null;
    }
    const rows = await festivalRepository.getUpcomingFestivals();
    return (rows[0] as FestivalResponse) || null;
  }

  async getTodayFestival() {
    const today = istCalendarDate();
    if (isVedicOrbitConfigured()) {
      const [first] = await festivalsOnDate(today);
      return apiFestivalToSummary(first);
    }
    return festivalRepository.getFestivalOnDate(today);
  }

  /**
   * Serve panchang from the once-per-IST-day backend cache.
   * External providers are called at most once per calendar day (all users share it).
   * `lang` is ignored for provider calls — app translates terms client-side.
   */
  async getPanchang(date?: string, _lang?: string): Promise<PanchangResponse> {
    const requested = String(date || '').trim().slice(0, 10);
    const isoDate = requested || istCalendarDate();
    const today = istCalendarDate();

    // Today and dates near today: cached per date (one provider call each, then
    // stored). Dates far away use the local calculation so browsing years of
    // dates cannot use up provider credits.
    const useCachedSource =
      !requested ||
      requested === today ||
      Math.abs(dayDiffFrom(today, isoDate)) <= API_WINDOW_DAYS;
    let panchang = useCachedSource
      ? await ensureDailyPanchang(isoDate)
      : getPanchang(isoDate);

    const useApiFestivals = isVedicOrbitConfigured();
    let festival: FestivalSummary | null;
    let nextFestival: FestivalSummary | null;

    if (useApiFestivals) {
      const [onDay] = await festivalsOnDate(panchang.date);
      festival = apiFestivalToSummary(onDay);
      const nextFrom = onDay ? nextCalendarDay(panchang.date) : panchang.date;
      nextFestival = apiFestivalToSummary(await nextFestivalFrom(nextFrom));
    } else {
      festival = await festivalRepository.getFestivalOnDate(panchang.date);
      const nextFrom = festival
        ? nextCalendarDay(panchang.date)
        : panchang.date;
      nextFestival = await festivalRepository.getNextFestival(nextFrom);
    }

    return {
      ...panchang,
      festival,
      nextFestival,
    };
  }
}

export default new FestivalService();
