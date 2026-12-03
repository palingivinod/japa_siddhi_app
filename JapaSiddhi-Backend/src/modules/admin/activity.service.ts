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
        media_json TEXT NULL,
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
        media_json TEXT,
        updated_at TEXT NOT NULL
      )
    `);
  }
  // Tables created before the media list existed get the column here.
  try {
    await mysql.query(`ALTER TABLE app_activities ADD COLUMN media_json TEXT NULL`);
  } catch {
    // Column already exists.
  }
  // Name shown on the link button (admin types it; blank = default per card).
  try {
    await mysql.query(`ALTER TABLE app_activities ADD COLUMN link_label TEXT NULL`);
  } catch {
    // Column already exists.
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
  link_label AS linkLabel,
  event_date AS eventDate,
  translations,
  media_json AS mediaJson,
  updated_at AS updatedAt
`;

/** One photo, video or audio file on a card. A card can hold several. */
export type ActivityMedia = {type: 'image' | 'video' | 'audio'; url: string};

export const MAX_ACTIVITY_MEDIA = 10;
const MEDIA_TYPES = ['image', 'video', 'audio'];

/** Keeps only valid, unique entries (type + URL). Used for reads and saves. */
const cleanMediaList = (items: unknown[]): ActivityMedia[] => {
  const seen = new Set<string>();
  const out: ActivityMedia[] = [];
  for (const item of items) {
    const raw = item as any;
    const type = String(raw?.type ?? '').trim();
    const url = String(raw?.url ?? '').trim().slice(0, 2000);
    if (!url || !MEDIA_TYPES.includes(type) || seen.has(url)) {
      continue;
    }
    seen.add(url);
    out.push({type: type as ActivityMedia['type'], url});
  }
  return out;
};

const parseMediaJson = (value: unknown): unknown[] => {
  if (!value) {
    return [];
  }
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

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

/** Link button name used when the admin leaves it blank (only shown with a link). */
const DEFAULT_LINK_LABELS: Record<string, string> = {
  homam: 'Enroll here',
  annasantharpana: 'Support Anna Seva',
};

const MAX_LINK_LABEL = 60;

/**
 * Turns whatever is in the admin Link box into a working web address.
 * The box sometimes holds words plus the address (e.g. "Enroll here:  https://x.org/book/",
 * or that text with "https://" already put in front). The real address is the last
 * http(s) address in the text; the words before it become the button name.
 */
export const parseActivityLink = (raw: unknown): {url: string; hint: string} => {
  const text = str(raw);
  if (!text) {
    return {url: '', hint: ''};
  }
  const matches = text.match(/https?:\/\/\S+/gi);
  if (matches?.length) {
    const last = matches[matches.length - 1];
    const url = last.replace(/[),.;]+$/, '');
    const hint = text
      .slice(0, text.lastIndexOf(last))
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/[\s:–—-]+$/, '')
      .trim();
    return {url, hint};
  }
  // No http(s) address: accept a plain "example.com/path" if there is one.
  const domain = text.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/i);
  if (domain) {
    const hint = text
      .replace(domain[0], '')
      .trim()
      .replace(/[\s:–—-]+$/, '')
      .trim();
    return {url: `https://${domain[0].replace(/[),.;]+$/, '')}`, hint};
  }
  return {url: '', hint: ''};
};

const localize = (row: any, lang?: string) => {
  const translations = parseJsonSafely(row.translations);
  const code = String(lang || 'en').toLowerCase().slice(0, 2);
  const pack = translations[code] || translations.en || {};
  const title = str(pack.title || row.title);
  const subtitle = str(pack.subtitle || row.subtitle);
  const description = str(pack.description || row.description);
  // Several files per card. Rows saved before the list existed use the
  // single photo / video / audio columns instead.
  const stored = cleanMediaList(parseMediaJson(row.mediaJson));
  const media = stored.length
    ? stored
    : cleanMediaList([
        {type: 'image', url: row.imageUrl},
        {type: 'video', url: row.videoUrl},
        {type: 'audio', url: row.audioUrl},
      ]);
  const firstOf = (type: ActivityMedia['type']) =>
    media.find(item => item.type === type)?.url || '';
  // First of each kind, kept so app versions from before the list still work.
  const imageUrl = firstOf('image');
  const videoUrl = firstOf('video');
  const audioUrl = firstOf('audio');
  // Always a clean, openable address. No link means no button and no label.
  const parsedLink = parseActivityLink(row.linkUrl);
  const linkUrl = parsedLink.url;
  const linkLabel = linkUrl
    ? (
        str(row.linkLabel) ||
        parsedLink.hint ||
        DEFAULT_LINK_LABELS[String(row.activityKey)] ||
        ''
      ).slice(0, MAX_LINK_LABEL)
    : '';
  const hasData = Boolean(
    title || subtitle || description || media.length || linkUrl,
  );
  return {
    key: String(row.activityKey),
    hasData,
    title,
    subtitle,
    description,
    media,
    imageUrl,
    videoUrl,
    audioUrl,
    linkUrl,
    linkLabel,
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
    /** Full list of files on the card (the admin app sends this). */
    media?: unknown;
    /** Single-file fields, still accepted from app versions before the list. */
    imageUrl?: string;
    videoUrl?: string;
    audioUrl?: string;
    linkUrl?: string;
    /** Name on the link button. Blank = default for the card. */
    linkLabel?: string;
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

  const media = Array.isArray(input.media)
    ? cleanMediaList(input.media)
    : cleanMediaList([
        {type: 'image', url: input.imageUrl},
        {type: 'video', url: input.videoUrl},
        {type: 'audio', url: input.audioUrl},
      ]);
  if (media.length > MAX_ACTIVITY_MEDIA) {
    const error: any = new Error(
      `You can add up to ${MAX_ACTIVITY_MEDIA} files to one card.`,
    );
    error.statusCode = 400;
    throw error;
  }
  const firstOf = (type: ActivityMedia['type']) =>
    media.find(item => item.type === type)?.url || '';

  const translations = JSON.stringify(parseJsonSafely(input.translations));
  // Store a clean address. With no link, the name is dropped too, so
  // devotees never see a label without a link.
  const parsedLink = parseActivityLink(input.linkUrl);
  const linkLabel = parsedLink.url
    ? (str(input.linkLabel) || parsedLink.hint).slice(0, MAX_LINK_LABEL)
    : '';
  const values = [
    title.slice(0, 255),
    str(input.subtitle).slice(0, 500),
    str(input.description),
    firstOf('image'),
    firstOf('video'),
    firstOf('audio'),
    parsedLink.url,
    linkLabel,
    eventDate,
    translations,
    JSON.stringify(media),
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
          video_url = ?, audio_url = ?, link_url = ?, link_label = ?, event_date = ?,
          translations = ?, media_json = ?, updated_at = ?
      WHERE activity_key = ?
      `,
      [...values, key],
    );
  } else {
    await mysql.query(
      `
      INSERT INTO app_activities (
        title, subtitle, description, image_url, video_url, audio_url,
        link_url, link_label, event_date, translations, media_json, updated_at, activity_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
