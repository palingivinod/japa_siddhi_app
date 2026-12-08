import mysql from '../../database/mysql';

/**
 * Multi-post feeds for Daily Activities cards:
 * - other  → "Other Spiritual Activities" (other_spiritual_posts)
 * - homam  → "Homam" (homam_activity_posts)
 *
 * Each post is text, a link, and/or one file (photo, video or audio).
 * Members see only the latest MAX_OTHER_POSTS posts, newest on top.
 * Admin may add more than that at once; older posts are trimmed after save.
 */
export const MAX_OTHER_POSTS = 4;
/** Soft cap so one request cannot flood the table. */
export const MAX_OTHER_POSTS_PER_REQUEST = 20;
const MEDIA_TYPES = ['image', 'video', 'audio', 'text'] as const;
export type OtherMediaType = (typeof MEDIA_TYPES)[number];

export const ACTIVITY_FEED_KEYS = ['other', 'homam'] as const;
export type ActivityFeedKey = (typeof ACTIVITY_FEED_KEYS)[number];

export const isActivityFeedKey = (value: unknown): value is ActivityFeedKey =>
  (ACTIVITY_FEED_KEYS as readonly string[]).includes(String(value || ''));

const TABLE_BY_FEED: Record<ActivityFeedKey, string> = {
  other: 'other_spiritual_posts',
  homam: 'homam_activity_posts',
};

export type OtherPost = {
  id: string;
  description: string;
  mediaType: OtherMediaType;
  mediaUrl: string;
  linkUrl: string;
  createdAt: string;
  dateLabel: string;
};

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

const tableReady: Record<ActivityFeedKey, boolean> = {
  other: false,
  homam: false,
};

const ensureTable = async (feed: ActivityFeedKey) => {
  if (tableReady[feed]) {
    return;
  }
  const table = TABLE_BY_FEED[feed];
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS ${table} (
        id VARCHAR(40) PRIMARY KEY,
        description TEXT NULL,
        media_type VARCHAR(10) NOT NULL,
        media_url TEXT NULL,
        link_url TEXT NULL,
        created_at VARCHAR(40) NOT NULL
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS ${table} (
        id TEXT PRIMARY KEY,
        description TEXT,
        media_type TEXT NOT NULL,
        media_url TEXT,
        link_url TEXT,
        created_at TEXT NOT NULL
      )
    `);
  }
  // Older deploys of "other" may lack link_url; homam is created with it.
  try {
    await mysql.query(`ALTER TABLE ${table} ADD COLUMN link_url TEXT`);
  } catch {
    // Column already exists.
  }
  tableReady[feed] = true;
};

const str = (value: unknown) => String(value ?? '').trim();

/** "example.com" -> "https://example.com". Leaves full URLs and empty alone. */
const normalizeLink = (raw: string): string => {
  const link = str(raw).slice(0, 2000);
  if (!link) {
    return '';
  }
  if (/\s/.test(link)) {
    return link;
  }
  if (/^https?:\/\//i.test(link)) {
    return link;
  }
  return `https://${link}`;
};

/** "2026-11-29T12:05:00.000Z" -> "29 Nov 2026" (India date). */
const dateLabelOf = (iso: string): string => {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) {
    return '';
  }
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCDate()} ${MONTHS_SHORT[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
};

const toPost = (row: any): OtherPost => {
  const mediaTypeRaw = str(row.mediaType) || 'text';
  const mediaType = (MEDIA_TYPES as readonly string[]).includes(mediaTypeRaw)
    ? (mediaTypeRaw as OtherMediaType)
    : 'text';
  return {
    id: String(row.id),
    description: str(row.description),
    mediaType,
    mediaUrl: str(row.mediaUrl),
    linkUrl: str(row.linkUrl),
    createdAt: str(row.createdAt),
    dateLabel: dateLabelOf(str(row.createdAt)),
  };
};

/** The posts members see: newest first, at most MAX_OTHER_POSTS. */
export const listFeedPosts = async (
  feed: ActivityFeedKey,
): Promise<OtherPost[]> => {
  await ensureTable(feed);
  const table = TABLE_BY_FEED[feed];
  const rows = await mysql.query<any[]>(
    `
    SELECT id, description, media_type AS mediaType, media_url AS mediaUrl,
           link_url AS linkUrl, created_at AS createdAt
    FROM ${table}
    ORDER BY created_at DESC
    LIMIT ${MAX_OTHER_POSTS}
    `,
  );
  return (rows || []).map(toPost);
};

/** For the Home card: whether there is anything, the latest date, and a version. */
export const getFeedSummary = async (feed: ActivityFeedKey) => {
  const posts = await listFeedPosts(feed);
  const latest = posts[0];
  return {
    key: feed,
    hasData: posts.length > 0,
    title: '',
    dateLabel: latest ? latest.dateLabel : '',
    // Changes whenever a newer post is added, so the card highlights again.
    version: latest ? latest.createdAt : '',
  };
};

/** Deletes everything older than the newest MAX_OTHER_POSTS posts. */
const trimToLimit = async (feed: ActivityFeedKey) => {
  const table = TABLE_BY_FEED[feed];
  const rows = await mysql.query<any[]>(
    `SELECT id FROM ${table} ORDER BY created_at DESC`,
  );
  const extra = (rows || []).slice(MAX_OTHER_POSTS);
  for (const row of extra) {
    await mysql.query(`DELETE FROM ${table} WHERE id = ?`, [String(row.id)]);
  }
};

type NewPostInput = {
  mediaType?: unknown;
  mediaUrl?: unknown;
  description?: unknown;
  linkUrl?: unknown;
};

/**
 * Adds one or more posts. Admin may send more than MAX_OTHER_POSTS; the feed
 * is trimmed afterward so members only see the latest MAX_OTHER_POSTS.
 * A post may be text-only, link-only, media, or any mix.
 * The first post in the list ends up on top.
 */
export const addFeedPosts = async (
  feed: ActivityFeedKey,
  items: unknown,
): Promise<OtherPost[]> => {
  await ensureTable(feed);
  const table = TABLE_BY_FEED[feed];
  const list = Array.isArray(items) ? (items as NewPostInput[]) : [];
  if (list.length < 1) {
    const error: any = new Error(
      'Add a description, a link, or at least one photo, video or audio file.',
    );
    error.statusCode = 400;
    throw error;
  }
  if (list.length > MAX_OTHER_POSTS_PER_REQUEST) {
    const error: any = new Error(
      `You can add up to ${MAX_OTHER_POSTS_PER_REQUEST} posts at a time.`,
    );
    error.statusCode = 400;
    throw error;
  }

  const clean = list.map(item => {
    const mediaUrl = str(item?.mediaUrl).slice(0, 2000);
    let mediaType = str(item?.mediaType);
    const description = str(item?.description).slice(0, 2000);
    const linkUrl = normalizeLink(str(item?.linkUrl));

    if (mediaUrl && (MEDIA_TYPES as readonly string[]).includes(mediaType)) {
      // Keep image / video / audio.
    } else if (description || linkUrl) {
      mediaType = 'text';
    } else {
      const error: any = new Error(
        'Each post needs a description, a link, or a photo, video or audio file.',
      );
      error.statusCode = 400;
      throw error;
    }

    if (
      mediaType !== 'text' &&
      (!(MEDIA_TYPES as readonly string[]).includes(mediaType) || !mediaUrl)
    ) {
      const error: any = new Error(
        'Each media post needs a photo, video or audio file.',
      );
      error.statusCode = 400;
      throw error;
    }

    return {
      mediaType: mediaType as OtherMediaType,
      mediaUrl: mediaType === 'text' ? '' : mediaUrl,
      description,
      linkUrl,
    };
  });

  // Newest timestamp goes to the first post; 1 ms apart keeps the order stable.
  const base = Date.now();
  const count = clean.length;
  for (let index = 0; index < count; index += 1) {
    const post = clean[index];
    const id = `${base}-${index}-${Math.random().toString(36).slice(2, 8)}`;
    const createdAt = new Date(base + (count - 1 - index)).toISOString();
    await mysql.query(
      `
      INSERT INTO ${table}
        (id, description, media_type, media_url, link_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      `,
      [
        id,
        post.description,
        post.mediaType,
        post.mediaUrl,
        post.linkUrl,
        createdAt,
      ],
    );
  }

  await trimToLimit(feed);
  return listFeedPosts(feed);
};

export const deleteFeedPost = async (
  feed: ActivityFeedKey,
  id: string,
): Promise<OtherPost[]> => {
  await ensureTable(feed);
  const table = TABLE_BY_FEED[feed];
  await mysql.query(`DELETE FROM ${table} WHERE id = ?`, [str(id)]);
  return listFeedPosts(feed);
};

// ---- Backward-compatible aliases for the "other" feed ----

export const listOtherPosts = () => listFeedPosts('other');
export const getOtherSummary = () => getFeedSummary('other');
export const addOtherPosts = (items: unknown) => addFeedPosts('other', items);
export const deleteOtherPost = (id: string) => deleteFeedPost('other', id);

export const listHomamPosts = () => listFeedPosts('homam');
export const getHomamSummary = () => getFeedSummary('homam');
export const addHomamPosts = (items: unknown) => addFeedPosts('homam', items);
export const deleteHomamPost = (id: string) => deleteFeedPost('homam', id);
