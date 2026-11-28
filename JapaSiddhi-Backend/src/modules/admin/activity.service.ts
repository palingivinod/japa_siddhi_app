import mysql from '../../database/mysql';

/**
 * "Our Activities" cards on Home (Anna Santharpana and Homam). Each activity
 * has exactly ONE live entry: saving new content replaces the old one, and it
 * stays until the admin saves again.
 */
export const ACTIVITY_KEYS = ['annasantharpana', 'homam'] as const;
export type ActivityKey = (typeof ACTIVITY_KEYS)[number];

export const isActivityKey = (value: unknown): value is ActivityKey =>
  (ACTIVITY_KEYS as readonly string[]).includes(String(value || ''));

const MONTHS_SHORT = [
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
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

let tableReady = false;

const ensureTable = async () => {
  if (tableReady) {
    return;
  }
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS app_activities (
        activity_key VARCHAR(30) PRIMARY KEY,
        title VARCHAR(255) NULL,
        subtitle VARCHAR(500) NULL,
        description TEXT NULL,
        image_url TEXT NULL,
        video_url TEXT NULL,
        audio_url TEXT NULL,
        link_url TEXT NULL,
        event_date VARCHAR(10) NULL,
        translations TEXT NULL,
        updated_at VARCHAR(40) NOT NULL
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS app_activities (
        activity_key TEXT PRIMARY KEY,
        title TEXT,
        subtitle TEXT,
        description TEXT,
        image_url TEXT,
        video_url TEXT,
        audio_url TEXT,
        link_url TEXT,
        event_date TEXT,
        translations TEXT,
        updated_at TEXT NOT NULL
      )
    `);
  }
  tableReady = true;
};

const COLUMNS = `
  activity_key AS activityKey,
  title,
  subtitle,
  description,
  image_url AS imageUrl,
  video_url AS videoUrl,
  audio_url AS audioUrl,
  link_url AS linkUrl,
  event_date AS eventDate,
  translations,
  updated_at AS updatedAt
`;

const parseJsonSafely = (value: unknown): Record<string, any> => {
  if (!value) {
    return {};
  }
  if (typeof value === 'object') {
    return value as Record<string, any>;
  }
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

/** Today's date in India, as YYYY-MM-DD. */
const istToday = () =>
  new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** "2026-11-28" -> "28 Nov 2026". */
const formatDateLabel = (isoDate: unknown): string => {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return '';
  }
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return '';
  }
  return `${Number(match[3])} ${MONTHS_SHORT[month - 1]} ${match[1]}`;
};

const str = (value: unknown) => String(value ?? '').trim();

const localize = (row: any, lang?: string) => {
  const translations = parseJsonSafely(row.translations);
  const code = String(lang || 'en').toLowerCase().slice(0, 2);
  const pack = translations[code] || translations.en || {};
  const title = str(pack.title || row.title);
  const subtitle = str(pack.subtitle || row.subtitle);
  const description = str(pack.description || row.description);
  const imageUrl = str(row.imageUrl);
  const videoUrl = str(row.videoUrl);
  const audioUrl = str(row.audioUrl);
  const linkUrl = str(row.linkUrl);
  const hasData = Boolean(
    title || subtitle || description || imageUrl || videoUrl || audioUrl || linkUrl,
  );
  return {
    key: String(row.activityKey),
    hasData,
    title,
    subtitle,
    description,
    imageUrl,
    videoUrl,
    audioUrl,
    linkUrl,
    eventDate: str(row.eventDate),
    dateLabel: hasData ? formatDateLabel(row.eventDate) : '',
    // Changes every time the admin saves; the app uses it to show the
    // "new" border until the member opens the card.
    version: hasData ? str(row.updatedAt) : '',
  };
};

const emptyActivity = (key: ActivityKey) =>
  localize({activityKey: key}, 'en');

const findRow = async (key: ActivityKey) => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `SELECT ${COLUMNS} FROM app_activities WHERE activity_key = ? LIMIT 1`,
    [key],
  );
  return rows?.[0] || null;
};

/** For the Home screen: both cards (date + whether there is any content). */
export const getActivitySummaries = async (lang?: string) => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `SELECT ${COLUMNS} FROM app_activities`,
  );
  const byKey = new Map<string, any>();
  for (const row of rows || []) {
    byKey.set(String(row.activityKey), row);
  }
  return ACTIVITY_KEYS.map(key => {
    const row = byKey.get(key);
    const item = row ? localize(row, lang) : emptyActivity(key);
    return {
      key: item.key,
      hasData: item.hasData,
      title: item.title,
      dateLabel: item.dateLabel,
      version: item.version,
    };
  });
};

/** Full content for the member-facing detail screen. */
export const getActivity = async (key: ActivityKey, lang?: string) => {
  const row = await findRow(key);
  return row ? localize(row, lang) : emptyActivity(key);
};

/** Admin form: raw content including every language. */
export const getActivityForAdmin = async (key: ActivityKey) => {
  const row = await findRow(key);
  if (!row) {
    return {...emptyActivity(key), translations: {}};
  }
  return {
    ...localize(row, 'en'),
    translations: parseJsonSafely(row.translations),
  };
};

export const saveActivity = async (
  key: ActivityKey,
  input: {
    title?: string;
    subtitle?: string;
    description?: string;
    imageUrl?: string;
    videoUrl?: string;
    audioUrl?: string;
    linkUrl?: string;
    eventDate?: string;
    translations?: unknown;
  },
) => {
  await ensureTable();
  const title = str(input.title);
  if (!title) {
    const error: any = new Error('Title is required.');
    error.statusCode = 400;
    throw error;
  }

  let eventDate: string;
  if (key === 'homam') {
    // Homam shows the day the admin uploaded the content.
    eventDate = istToday();
  } else {
    eventDate = str(input.eventDate).slice(0, 10);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) ||
      !formatDateLabel(eventDate)
    ) {
      const error: any = new Error('Choose the date to show on the card.');
      error.statusCode = 400;
      throw error;
    }
  }

  const translations = JSON.stringify(parseJsonSafely(input.translations));
  const values = [
    title.slice(0, 255),
    str(input.subtitle).slice(0, 500),
    str(input.description),
    str(input.imageUrl),
    str(input.videoUrl),
    str(input.audioUrl),
    str(input.linkUrl),
    eventDate,
    translations,
    new Date().toISOString(),
  ];

  const existing = await mysql.query<any[]>(
    `SELECT activity_key FROM app_activities WHERE activity_key = ? LIMIT 1`,
    [key],
  );
  if (existing?.length) {
    await mysql.query(
      `
      UPDATE app_activities
      SET title = ?, subtitle = ?, description = ?, image_url = ?,
          video_url = ?, audio_url = ?, link_url = ?, event_date = ?,
          translations = ?, updated_at = ?
      WHERE activity_key = ?
      `,
      [...values, key],
    );
  } else {
    await mysql.query(
      `
      INSERT INTO app_activities (
        title, subtitle, description, image_url, video_url, audio_url,
        link_url, event_date, translations, updated_at, activity_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [...values, key],
    );
  }
  return getActivityForAdmin(key);
};

/** Removes the content so Home shows "No data yet" again. */
export const clearActivity = async (key: ActivityKey) => {
  await ensureTable();
  await mysql.query(`DELETE FROM app_activities WHERE activity_key = ?`, [key]);
  return getActivityForAdmin(key);
};
