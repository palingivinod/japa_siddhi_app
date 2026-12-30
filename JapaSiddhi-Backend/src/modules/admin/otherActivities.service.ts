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
  title: string;
  description: string;
  mediaType: OtherMediaType;
  mediaUrl: string;
  linkUrl: string;
  /** Button text on the member app; empty → show the raw URL. */
  linkLabel: string;
  createdAt: string;
  dateLabel: string;
};

const MAX_LINK_LABEL = 60;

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
        title TEXT NULL,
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
        title TEXT,
        description TEXT,
        media_type TEXT NOT NULL,
        media_url TEXT,
        link_url TEXT,
        created_at TEXT NOT NULL
      )
    `);
  }
  // Older deploys may lack link_url / title / link_label; add if missing.
  try {
    await mysql.query(`ALTER TABLE ${table} ADD COLUMN link_url TEXT`);
  } catch {
    // Column already exists.
  }
  try {
    await mysql.query(`ALTER TABLE ${table} ADD COLUMN title TEXT`);
  } catch {
    // Column already exists.
  }
  try {
    await mysql.query(`ALTER TABLE ${table} ADD COLUMN link_label TEXT`);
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
  const linkUrl = str(row.linkUrl);
  return {
    id: String(row.id),
    title: str(row.title),
    description: str(row.description),
    mediaType,
    mediaUrl: str(row.mediaUrl),
    linkUrl,
    linkLabel: linkUrl ? str(row.linkLabel).slice(0, MAX_LINK_LABEL) : '',
    createdAt: str(row.createdAt),
    dateLabel: dateLabelOf(str(row.createdAt)),
  };
};

/** The posts members see: newest first, at most MAX_OTHER_POSTS. */
export const listFeedPosts = async (
  feed: ActivityFeedKey,
  withExtras = true,
): Promise<OtherPost[]> => {
  await ensureTable(feed);
  const table = TABLE_BY_FEED[feed];
  const rows = await mysql.query<any[]>(
    `
    SELECT id, title, description, media_type AS mediaType, media_url AS mediaUrl,
           link_url AS linkUrl, link_label AS linkLabel, created_at AS createdAt
    FROM ${table}
    ORDER BY created_at DESC
    LIMIT ${MAX_OTHER_POSTS}
    `,
  );
  const posts = (rows || []).map(toPost);
  if (!withExtras || !posts.length) {
    return posts;
  }
  try {
    const {withFeedMedia} = await import('./notificationTemplates.service');
    return await withFeedMedia(feed, posts);
  } catch {
    return posts;
  }
};

/** For the Home card: whether there is anything, the latest date, and a version. */
export const getFeedSummary = async (feed: ActivityFeedKey) => {
  const posts = await listFeedPosts(feed, false);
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
  /** Several files shown together in this one post. */
  mediaList?: unknown;
  title?: unknown;
  description?: unknown;
  linkUrl?: unknown;
  linkLabel?: unknown;
};

/**
 * Adds one or more posts. Admin may send more than MAX_OTHER_POSTS; the feed
 * is trimmed afterward so members only see the latest MAX_OTHER_POSTS.
 * A post may be text-only, link-only, media, or any mix.
 * The first post in the list ends up on top.
 */
export type CreatedFeedPost = OtherPost & {
  mediaList: Array<{type: string; url: string}>;
};

export const addFeedPostsDetailed = async (
  feed: ActivityFeedKey,
  items: unknown,
): Promise<{posts: OtherPost[]; created: CreatedFeedPost[]}> => {
  await ensureTable(feed);
  const table = TABLE_BY_FEED[feed];
  const list = Array.isArray(items) ? (items as NewPostInput[]) : [];
  if (list.length < 1) {
    const error: any = new Error(
      'Add a title, description, link, or at least one photo, video or audio file.',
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

  const hasLists = list.some(item => Array.isArray(item?.mediaList));
  const bundles = hasLists ? await import('./notificationTemplates.service') : null;

  const clean = list.map(item => {
    const mediaList = bundles ? bundles.cleanFeedMedia(item?.mediaList) : [];
    const mediaUrl = mediaList[0]?.url || str(item?.mediaUrl).slice(0, 2000);
    let mediaType: string = mediaList[0]?.type || str(item?.mediaType);
    const title = str(item?.title).slice(0, 200);
    const description = str(item?.description).slice(0, 2000);
    const linkUrl = normalizeLink(str(item?.linkUrl));
    const linkLabel = linkUrl
      ? str(item?.linkLabel).slice(0, MAX_LINK_LABEL)
      : '';

    if (mediaUrl && (MEDIA_TYPES as readonly string[]).includes(mediaType)) {
      // Keep image / video / audio.
    } else if (title || description || linkUrl) {
      mediaType = 'text';
    } else {
      const error: any = new Error(
        'Each post needs a title, description, link, or a photo, video or audio file.',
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
      mediaList,
      title,
      description,
      linkUrl,
      linkLabel,
    };
  });

  // Newest timestamp goes to the first post; 1 ms apart keeps the order stable.
  const base = Date.now();
  const count = clean.length;
  const created: CreatedFeedPost[] = [];
  for (let index = 0; index < count; index += 1) {
    const post = clean[index];
    const id = `${base}-${index}-${Math.random().toString(36).slice(2, 8)}`;
    const createdAt = new Date(base + (count - 1 - index)).toISOString();
    if (bundles && post.mediaList.length > 1) {
      await bundles.saveFeedMedia(feed, id, post.mediaList);
    }
    await mysql.query(
      `
      INSERT INTO ${table}
        (id, title, description, media_type, media_url, link_url, link_label, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        id,
        post.title,
        post.description,
        post.mediaType,
        post.mediaUrl,
        post.linkUrl,
        post.linkLabel,
        createdAt,
      ],
    );
    created.push({
      id,
      title: post.title,
      description: post.description,
      mediaType: post.mediaType,
      mediaUrl: post.mediaUrl,
      linkUrl: post.linkUrl,
      linkLabel: post.linkLabel,
      createdAt,
      dateLabel: '',
      mediaList: post.mediaList.length
        ? post.mediaList
        : post.mediaUrl
          ? [{type: post.mediaType, url: post.mediaUrl}]
          : [],
    });
  }

  await trimToLimit(feed);
  return {posts: await listFeedPosts(feed), created};
};

export const addFeedPosts = async (
  feed: ActivityFeedKey,
  items: unknown,
): Promise<OtherPost[]> => (await addFeedPostsDetailed(feed, items)).posts;

/**
 * Update title / description / link on an existing post. Media and created_at
 * stay the same so order on Home does not change.
 */
export const updateFeedPost = async (
  feed: ActivityFeedKey,
  id: string,
  patch: {
    title?: unknown;
    description?: unknown;
    linkUrl?: unknown;
    linkLabel?: unknown;
  },
): Promise<OtherPost[]> => {
  await ensureTable(feed);
  const table = TABLE_BY_FEED[feed];
  const postId = str(id);
  if (!postId) {
    const error: any = new Error('Post id is required.');
    error.statusCode = 400;
    throw error;
  }

  const existing = await mysql.query<any[]>(
    `
    SELECT id, title, description, media_type AS mediaType, media_url AS mediaUrl,
           link_url AS linkUrl, link_label AS linkLabel, created_at AS createdAt
    FROM ${table}
    WHERE id = ?
    LIMIT 1
    `,
    [postId],
  );
  const row = existing?.[0];
  if (!row) {
    const error: any = new Error('Post not found.');
    error.statusCode = 404;
    throw error;
  }

  const title =
    patch.title !== undefined
      ? str(patch.title).slice(0, 200)
      : str(row.title);
  const description =
    patch.description !== undefined
      ? str(patch.description).slice(0, 2000)
      : str(row.description);
  const linkUrl =
    patch.linkUrl !== undefined
      ? normalizeLink(str(patch.linkUrl))
      : str(row.linkUrl);
  const linkLabel = linkUrl
    ? (patch.linkLabel !== undefined
        ? str(patch.linkLabel)
        : str(row.linkLabel)
      ).slice(0, MAX_LINK_LABEL)
    : '';
  const mediaUrl = str(row.mediaUrl);

  if (!title && !description && !linkUrl && !mediaUrl) {
    const error: any = new Error(
      'Keep at least a title, description, link, or media on the post.',
    );
    error.statusCode = 400;
    throw error;
  }

  await mysql.query(
    `
    UPDATE ${table}
    SET title = ?, description = ?, link_url = ?, link_label = ?
    WHERE id = ?
    `,
    [title, description, linkUrl, linkLabel, postId],
  );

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
export const addOtherPostsDetailed = (items: unknown) =>
  addFeedPostsDetailed('other', items);
export const updateOtherPost = (
  id: string,
  patch: {
    title?: unknown;
    description?: unknown;
    linkUrl?: unknown;
    linkLabel?: unknown;
  },
) => updateFeedPost('other', id, patch);
export const deleteOtherPost = (id: string) => deleteFeedPost('other', id);

export const listHomamPosts = () => listFeedPosts('homam');
export const getHomamSummary = () => getFeedSummary('homam');
export const addHomamPosts = (items: unknown) => addFeedPosts('homam', items);
export const addHomamPostsDetailed = (items: unknown) =>
  addFeedPostsDetailed('homam', items);
export const updateHomamPost = (
  id: string,
  patch: {
    title?: unknown;
    description?: unknown;
    linkUrl?: unknown;
    linkLabel?: unknown;
  },
) => updateFeedPost('homam', id, patch);
export const deleteHomamPost = (id: string) => deleteFeedPost('homam', id);
