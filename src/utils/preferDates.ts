/** Prefer dates for Anna Santharpana / Japa Annadanam — stored as comma-separated YYYY-MM-DD. */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const parsePreferDates = (raw: unknown): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  String(raw || '')
    .split(/[,|;]+/)
    .map(part => part.trim().slice(0, 10))
    .forEach(part => {
      if (!DATE_RE.test(part) || seen.has(part)) {
        return;
      }
      seen.add(part);
      out.push(part);
    });
  out.sort();
  return out;
};

export const serializePreferDates = (dates: string[]): string =>
  parsePreferDates(dates.join(',')).join(',');

export const formatPreferDateLabel = (iso: string): string => {
  if (!DATE_RE.test(iso)) {
    return iso || '—';
  }
  const [y, m, d] = iso.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${d} ${months[m - 1]} ${y}`;
};

export const formatPreferDatesList = (raw: unknown): string => {
  const dates = parsePreferDates(raw);
  if (!dates.length) {
    return '';
  }
  return dates.map(formatPreferDateLabel).join(', ');
};

/** True if any prefer date is today or later (IST stamp YYYY-MM-DD). */
export const hasUpcomingPreferDate = (
  preferDate: unknown,
  today: string,
  fallbackDate = '',
): boolean => {
  const dates = parsePreferDates(preferDate);
  if (dates.length) {
    return dates.some(d => d >= today);
  }
  const fallback = String(fallbackDate || '').trim().slice(0, 10);
  return DATE_RE.test(fallback) ? fallback >= today : false;
};

/** True if any prefer date is before today. */
export const hasPastPreferDate = (
  preferDate: unknown,
  today: string,
  fallbackDate = '',
): boolean => {
  const dates = parsePreferDates(preferDate);
  if (dates.length) {
    return dates.some(d => d < today);
  }
  const fallback = String(fallbackDate || '').trim().slice(0, 10);
  if (!DATE_RE.test(fallback)) {
    return true;
  }
  return fallback < today;
};

export const preferDatesInclude = (
  preferDate: unknown,
  target: string,
): boolean => {
  if (!DATE_RE.test(target)) {
    return false;
  }
  return parsePreferDates(preferDate).includes(target);
};

/** Max length stored in Razorpay notes / DB text (~20 dates). */
export const PREFER_DATES_MAX_LEN = 220;
