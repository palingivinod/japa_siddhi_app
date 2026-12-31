/** Admin-only date labels. Storage, filters, and APIs stay YYYY-MM-DD. */

const pad = (value: string | number) => String(value).padStart(2, '0');

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

const isValidYmd = (year: string, month: string, day: string) => {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const stamp = new Date(y, m - 1, d);
  return (
    stamp.getFullYear() === y &&
    stamp.getMonth() === m - 1 &&
    stamp.getDate() === d
  );
};

/** Calendar date from a stored YYYY-MM-DD value, without timezone shifting. */
export const formatAdminDate = (raw?: string | null, empty = ''): string => {
  const str = String(raw || '').trim();
  if (!str) {
    return empty;
  }
  if (str === 'Recent' || str === '—' || str === 'Any') {
    return str;
  }

  const ymd = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd && isValidYmd(ymd[1], ymd[2], ymd[3])) {
    return `${pad(ymd[3])}-${pad(ymd[2])}-${ymd[1]}`;
  }

  const dmy = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy && isValidYmd(dmy[3], dmy[2], dmy[1])) {
    return `${pad(dmy[1])}-${pad(dmy[2])}-${dmy[3]}`;
  }

  return str;
};

/**
 * Wall-clock stamp already converted to India time.
 * Rewrites a leading YYYY-MM-DD to DD-MM-YYYY and keeps the time text.
 * Leaves zoned ISO strings unchanged so the calendar day is not shifted.
 */
export const formatAdminDateTime = (raw?: string | null, empty = ''): string => {
  const str = String(raw || '').trim();
  if (!str) {
    return empty;
  }
  if (str === '—' || str === 'Recent') {
    return str;
  }
  if (/Z$/i.test(str) || /[+-]\d{2}:?\d{2}$/.test(str)) {
    const ms = Date.parse(str.includes(' ') ? str.replace(' ', 'T') : str);
    if (!Number.isFinite(ms)) {
      return str;
    }
    const withSeconds = /\d{2}:\d{2}:\d{2}/.test(str);
    return formatAdminIstDateTime(ms, {seconds: withSeconds});
  }

  const ymd = str.match(
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](.*))?$/,
  );
  if (ymd && isValidYmd(ymd[1], ymd[2], ymd[3])) {
    const date = `${pad(ymd[3])}-${pad(ymd[2])}-${ymd[1]}`;
    const time = String(ymd[4] || '')
      .replace(/\.\d+.*$/, '')
      .trim();
    return time ? `${date} ${time}` : date;
  }

  const dmy = str.match(
    /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[T ](.*))?$/,
  );
  if (dmy && isValidYmd(dmy[3], dmy[2], dmy[1])) {
    const date = `${pad(dmy[1])}-${pad(dmy[2])}-${dmy[3]}`;
    const time = String(dmy[4] || '').trim();
    return time ? `${date} ${time}` : date;
  }

  return str;
};

/** Local picker date -> DD-MM-YYYY. */
export const formatAdminLocalDate = (date: Date): string =>
  `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;

/** Local picker date and time -> DD-MM-YYYY, time unchanged by the caller. */
export const formatAdminLocalDateTime = (
  date: Date,
  timeLabel: string,
): string => `${formatAdminLocalDate(date)} ${timeLabel}`.trim();

/** Instant -> DD-MM-YYYY HH:mm in India time. */
export const formatAdminIstDateTime = (
  ms: number,
  options?: {seconds?: boolean; hour12?: boolean},
): string => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: options?.seconds ? '2-digit' : undefined,
    hour12: Boolean(options?.hour12),
  }).formatToParts(new Date(ms));
  const get = (type: string) =>
    parts.find(part => part.type === type)?.value || '';
  let hour = get('hour');
  if (hour === '24') {
    hour = '00';
  }
  const date = `${get('day')}-${get('month')}-${get('year')}`;
  const time = options?.seconds
    ? `${hour}:${get('minute')}:${get('second')}`
    : `${hour}:${get('minute')}`;
  const period = options?.hour12 ? ` ${get('dayPeriod').toUpperCase()}` : '';
  return `${date} ${time}${period}`.trim();
};

/** Instant -> DD-MM-YYYY in India time. Date-only YYYY-MM-DD stays on that day. */
export const formatAdminIstDate = (raw?: string | null, empty = ''): string => {
  const str = String(raw || '').trim();
  if (!str) {
    return empty;
  }
  const calendar = formatAdminDate(str);
  if (/^\d{2}-\d{2}-\d{4}$/.test(calendar) && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    return calendar;
  }
  const ms = Date.parse(
    str.includes(' ') && !str.includes('T') ? str.replace(' ', 'T') : str,
  );
  if (!Number.isFinite(ms)) {
    return calendar || str;
  }
  return formatAdminIstDateTime(ms).slice(0, 10);
};

/** Comma-separated prefer dates -> DD-MM-YYYY, DD-MM-YYYY. */
export const formatAdminDateList = (dates: string[]): string =>
  dates.map(date => formatAdminDate(date)).filter(Boolean).join(', ');

/**
 * Admin-typed DD-MM-YYYY, or an existing YYYY-MM-DD, back to YYYY-MM-DD for the API.
 * Unrecognized text is returned unchanged.
 */
export const adminDateToYmd = (raw?: string | null): string => {
  const str = String(raw || '').trim();
  if (!str) {
    return '';
  }
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd && isValidYmd(ymd[1], ymd[2], ymd[3])) {
    return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }
  const dmy = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy && isValidYmd(dmy[3], dmy[2], dmy[1])) {
    return `${dmy[3]}-${pad(dmy[2])}-${pad(dmy[1])}`;
  }
  const named = str.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (month && isValidYmd(named[3], month, named[1])) {
      return `${named[3]}-${month}-${pad(named[1])}`;
    }
  }
  return str;
};
