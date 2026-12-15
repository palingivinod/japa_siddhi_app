/**
 * Date helpers for the calendar. Task times are wall-clock times on the
 * phone, so these use the phone's own timezone (not forced to IST).
 */

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * UTC midnight for a calendar day. Date.UTC maps years 0-99 to 1900-1999, so
 * the year is set explicitly to keep very early years correct.
 */
const utcDay = (y: number, m: number, d: number) => {
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date;
};

export const toIso = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;

export const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** month is 1-12. */
export const parseIso = (iso: string) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return {y, m, d};
};

export const localIsoToday = () => {
  const now = new Date();
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

export const addDaysIso = (iso: string, days: number) => {
  const {y, m, d} = parseIso(iso);
  const next = utcDay(y, m, d + days);
  return toIso(
    next.getUTCFullYear(),
    next.getUTCMonth() + 1,
    next.getUTCDate(),
  );
};

/** 0 = Sunday. */
export const weekdayOf = (iso: string) => {
  const {y, m, d} = parseIso(iso);
  return utcDay(y, m, d).getUTCDay();
};

export const daysInMonth = (year: number, month: number) =>
  utcDay(year, month + 1, 0).getUTCDate();

export type MonthCell = {
  iso: string;
  day: number;
  inMonth: boolean;
};

/** Six Sunday-first weeks, so the grid never changes height. */
export const monthMatrix = (year: number, month: number): MonthCell[] => {
  const first = toIso(year, month, 1);
  const lead = weekdayOf(first);
  const cells: MonthCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const iso = addDaysIso(first, i - lead);
    const {m, d} = parseIso(iso);
    cells.push({iso, day: d, inMonth: m === month});
  }
  return cells;
};

/** Epoch ms for a calendar day + HH:mm on this phone. */
export const dueAtMsFor = (iso: string, hhmm: string) => {
  const {y, m, d} = parseIso(iso);
  const [hh, mm] = String(hhmm).split(':').map(Number);
  const date = new Date(2000, 0, 1, hh || 0, mm || 0, 0, 0);
  date.setFullYear(y, m - 1, d);
  return date.getTime();
};

/** "07:05" -> "7:05 AM" */
export const formatTime12 = (hhmm: string) => {
  const [hh, mm] = String(hhmm).split(':').map(Number);
  const h = Number.isFinite(hh) ? hh : 0;
  const m = Number.isFinite(mm) ? mm : 0;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${suffix}`;
};

export const hhmmFromDate = (date: Date) =>
  `${pad(date.getHours())}:${pad(date.getMinutes())}`;

export const dateFromHhmm = (hhmm: string) => {
  const [hh, mm] = String(hhmm).split(':').map(Number);
  const date = new Date();
  date.setHours(hh || 0, mm || 0, 0, 0);
  return date;
};

/** Next full hour, used as the default time for a new task. */
export const defaultNewTaskTime = () => {
  const now = new Date();
  const next = new Date(now.getTime() + 60 * 60 * 1000);
  return `${pad(next.getHours())}:00`;
};
