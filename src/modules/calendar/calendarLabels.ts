import {TranslationKey} from '../../i18n';
import {parseIso, weekdayOf} from '../../services/calendarDates';

export type Translate = (key: TranslationKey, vars?: any) => string;

export const DAY_KEYS: TranslationKey[] = [
  'daySun',
  'dayMon',
  'dayTue',
  'dayWed',
  'dayThu',
  'dayFri',
  'daySat',
];

export const MONTH_KEYS: TranslationKey[] = [
  'monthJan',
  'monthFeb',
  'monthMar',
  'monthApr',
  'monthMay',
  'monthJun',
  'monthJul',
  'monthAug',
  'monthSep',
  'monthOct',
  'monthNov',
  'monthDec',
];

/** "Fri, 27 Nov 2026" */
export const dayLabel = (iso: string, t: Translate) => {
  const p = parseIso(iso);
  return `${t(DAY_KEYS[weekdayOf(iso)])}, ${p.d} ${t(MONTH_KEYS[p.m - 1])} ${
    p.y
  }`;
};

export const remindLabel = (minutes: number, t: Translate) => {
  if (minutes <= 0) {
    return t('calRemindAtTime');
  }
  if (minutes >= 1440) {
    return t('calRemindDay');
  }
  if (minutes === 60) {
    return t('calRemindHour');
  }
  return t('calRemindMinutes', {n: minutes});
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const dayPartKey = (hour: number): TranslationKey => {
  if (hour >= 4 && hour < 12) {
    return 'calPartMorning';
  }
  if (hour >= 12 && hour < 16) {
    return 'calPartNoon';
  }
  if (hour >= 16 && hour < 20) {
    return 'calPartEvening';
  }
  return 'calPartNight';
};

const to12 = (hour: number) => (hour % 12 === 0 ? 12 : hour % 12);

/**
 * "9:30 AM" in English; Telugu reads times with the part of the day
 * ("???? 9:30"), so the AM/PM suffix is not shown there.
 */
export const formatClock = (hhmm: string, t: Translate, language: string) => {
  const [hhRaw, mmRaw] = String(hhmm).split(':').map(Number);
  const hh = Number.isFinite(hhRaw) ? hhRaw : 0;
  const mm = Number.isFinite(mmRaw) ? mmRaw : 0;
  if (language === 'te') {
    return `${t(dayPartKey(hh))} ${to12(hh)}:${pad2(mm)}`;
  }
  return `${to12(hh)}:${pad2(mm)} ${hh >= 12 ? 'PM' : 'AM'}`;
};

/** Timeline row label: "9 AM" / "???? 9". */
export const formatHourLabel = (hour: number, t: Translate, language: string) =>
  language === 'te'
    ? `${t(dayPartKey(hour))} ${to12(hour)}`
    : `${to12(hour)} ${hour >= 12 ? 'PM' : 'AM'}`;
