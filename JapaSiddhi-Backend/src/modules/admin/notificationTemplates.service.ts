import mysql from '../../database/mysql';

/**
 * Reusable admin templates that can be sent as a notification, a Daily
 * Activities Home card, or both.
 *
 * Extra media for a sent notification or Home card lives in
 * template_media_bundles, so the existing notification and activity tables
 * keep their current shape.
 */

export type TemplateMedia = {type: 'image' | 'video' | 'audio'; url: string};
export type TemplateKind = 'annasantharpana' | 'homam' | 'other';
export type TemplateSendMode = 'notification' | 'home' | 'both';

type Translation = {title: string; description: string};

export type NotificationTemplate = {
  id: string;
  kind: TemplateKind;
  title: string;
  description: string;
  media: TemplateMedia[];
  linkUrl: string;
  linkLabel: string;
  translations: Record<string, Translation>;
  createdAt: string;
  updatedAt: string;
  lastSentAt: string;
  lastSentMode: string;
};

const KINDS: TemplateKind[] = ['annasantharpana', 'homam', 'other'];
const MODES: TemplateSendMode[] = ['notification', 'home', 'both'];
const MAX_TEMPLATE_MEDIA = 100;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const str = (value: unknown) => String(value ?? '').trim();

const fail = (message: string, statusCode = 400) => {
  const error: any = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

let tablesReady: Promise<void> | null = null;

const ensureTables = () => {
  if (!tablesReady) {
    tablesReady = (async () => {
      const long = mysql.getEngineName() === 'mysql' ? 'LONGTEXT' : 'TEXT';
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS notification_templates (
          id VARCHAR(60) PRIMARY KEY,
          kind VARCHAR(30) NOT NULL,
          title VARCHAR(255) NOT NULL,
          description ${long} NULL,
          media_json ${long} NULL,
          link_url TEXT NULL,
          link_label VARCHAR(80) NULL,
          translations ${long} NULL,
          created_at VARCHAR(40) NOT NULL,
          updated_at VARCHAR(40) NOT NULL,
          last_sent_at VARCHAR(40) NULL,
          last_sent_mode VARCHAR(20) NULL
        )
      `);
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS template_media_bundles (
          id VARCHAR(120) PRIMARY KEY,
          media_json ${long} NOT NULL,
          created_at VARCHAR(40) NOT NULL
        )
      `);
    })().catch(error => {
      tablesReady = null;
      throw error;
    });
  }
  return tablesReady;
};

const parseJson = (value: unknown): any => {
  if (!value) {
    return null;
  }
  if (typeof value === 'object') {
    return value;
  }
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
};

const cleanMedia = (raw: unknown): TemplateMedia[] => {
  const list = parseJson(raw);
  if (!Array.isArray(list)) {
    return [];
  }
  const seen = new Set<string>();
  const out: TemplateMedia[] = [];
  for (const item of list) {
    const type = str(item?.type);
    const url = str(item?.url).slice(0, 2000);
    if (!url || seen.has(url) || !['image', 'video', 'audio'].includes(type)) {
      continue;
    }
    seen.add(url);
    out.push({type: type as TemplateMedia['type'], url});
  }
  return out;
};

const cleanTranslations = (raw: unknown): Record<string, Translation> => {
  const parsed = parseJson(raw);
  const out: Record<string, Translation> = {};
  if (!parsed || typeof parsed !== 'object') {
    return out;
  }
  for (const [code, value] of Object.entries<any>(parsed)) {
    const title = str(value?.title).slice(0, 200);
    const description = str(value?.description ?? value?.message).slice(0, 2000);
    if (/^[a-z]{2}$/.test(code) && (title || description)) {
      out[code] = {title, description};
    }
  }
  return out;
};

const normalizeLink = (raw: unknown) => {
  const link = str(raw).slice(0, 2000);
  if (!link) {
    return '';
  }
  if (/\s/.test(link)) {
    throw fail('Enter a valid link without spaces.');
  }
  return /^https?:\/\//i.test(link) ? link : `https://${link}`;
};

const COLUMNS = `
  id, kind, title, description, media_json AS mediaJson, link_url AS linkUrl,
  link_label AS linkLabel, translations, created_at AS createdAt,
  updated_at AS updatedAt, last_sent_at AS lastSentAt, last_sent_mode AS lastSentMode
`;

const toTemplate = (row: any): NotificationTemplate => ({
  id: str(row.id),
  kind: (KINDS.includes(row.kind) ? row.kind : 'other') as TemplateKind,
  title: str(row.title),
  description: str(row.description),
  media: cleanMedia(row.mediaJson),
  linkUrl: str(row.linkUrl),
  linkLabel: str(row.linkLabel),
  translations: cleanTranslations(row.translations),
  createdAt: str(row.createdAt),
  updatedAt: str(row.updatedAt),
  lastSentAt: str(row.lastSentAt),
  lastSentMode: str(row.lastSentMode),
});

export const listTemplates = async () => {
  await ensureTables();
  const rows = await mysql.query<any[]>(
    `SELECT ${COLUMNS} FROM notification_templates ORDER BY updated_at DESC`,
  );
  return (rows || []).map(toTemplate);
};

export const getTemplate = async (id: string) => {
  await ensureTables();
  const rows = await mysql.query<any[]>(
    `SELECT ${COLUMNS} FROM notification_templates WHERE id = ? LIMIT 1`,
    [str(id)],
  );
  if (!rows?.[0]) {
    throw fail('Template not found.', 404);
  }
  return toTemplate(rows[0]);
};

const cleanInput = (input: any) => {
  const kind = str(input?.kind) as TemplateKind;
  if (!KINDS.includes(kind)) {
    throw fail('Choose a template type.');
  }
  const title = str(input?.title).slice(0, 200);
  const description = str(input?.description).slice(0, 2000);
  if (!title) {
    throw fail('Enter a title.');
  }
  if (!description) {
    throw fail('Enter a description.');
  }
  const media = cleanMedia(input?.media);
  if (media.length > MAX_TEMPLATE_MEDIA) {
    throw fail(`A template can hold up to ${MAX_TEMPLATE_MEDIA} files.`);
  }
  const linkUrl = normalizeLink(input?.linkUrl);
  const linkLabel = linkUrl ? str(input?.linkLabel).slice(0, 60) : '';
  const translations = cleanTranslations(input?.translations);
  translations.en = {title, description};
  return [kind, title, description, JSON.stringify(media), linkUrl, linkLabel, JSON.stringify(translations)];
};

export const createTemplate = async (input: any) => {
  await ensureTables();
  const values = cleanInput(input);
  const id = newId();
  const now = new Date().toISOString();
  await mysql.query(
    `INSERT INTO notification_templates
      (id, kind, title, description, media_json, link_url, link_label, translations, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, ...values, now, now],
  );
  return getTemplate(id);
};

export const updateTemplate = async (id: string, input: any) => {
  await getTemplate(id);
  const values = cleanInput(input);
  await mysql.query(
    `UPDATE notification_templates
     SET kind = ?, title = ?, description = ?, media_json = ?, link_url = ?,
         link_label = ?, translations = ?, updated_at = ?
     WHERE id = ?`,
    [...values, new Date().toISOString(), str(id)],
  );
  return getTemplate(id);
};

export const deleteTemplate = async (id: string) => {
  await getTemplate(id);
  await mysql.query(`DELETE FROM notification_templates WHERE id = ?`, [str(id)]);
  return {id: str(id)};
};

const saveBundle = async (id: string, media: TemplateMedia[]) => {
  await ensureTables();
  await mysql.query(`DELETE FROM template_media_bundles WHERE id = ?`, [id]);
  await mysql.query(
    `INSERT INTO template_media_bundles (id, media_json, created_at) VALUES (?, ?, ?)`,
    [id, JSON.stringify(media), new Date().toISOString()],
  );
};

/** Never throws: missing bundles just mean no extra media. */
const loadBundles = async (ids: string[]) => {
  const out = new Map<string, TemplateMedia[]>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) {
    return out;
  }
  try {
    await ensureTables();
    const rows = await mysql.query<any[]>(
      `SELECT id, media_json AS mediaJson FROM template_media_bundles
       WHERE id IN (${unique.map(() => '?').join(',')})`,
      unique,
    );
    for (const row of rows || []) {
      const media = cleanMedia(row.mediaJson);
      if (media.length) {
        out.set(str(row.id), media);
      }
    }
  } catch (error) {
    console.warn('[notificationTemplates] media lookup failed', error);
  }
  return out;
};

const feedBundleId = (feed: string, postId: string) => `${feed}:${postId}`;
const activityBundleId = (key: string, version: string) => `${key}:${version}`;

export const cleanFeedMedia = (raw: unknown) => {
  const media = cleanMedia(raw);
  if (media.length > MAX_TEMPLATE_MEDIA) {
    throw fail(`A post can hold up to ${MAX_TEMPLATE_MEDIA} files.`);
  }
  return media;
};

export const saveFeedMedia = (feed: string, postId: string, media: TemplateMedia[]) =>
  saveBundle(feedBundleId(feed, postId), media);

export const withFeedMedia = async <T extends {id: string; mediaUrl: string}>(
  feed: string,
  posts: T[],
) => {
  const bundles = await loadBundles(posts.map(post => feedBundleId(feed, post.id)));
  if (!bundles.size) {
    return posts;
  }
  return posts.map(post => {
    const mediaList = bundles.get(feedBundleId(feed, post.id));
    // A later edit that replaced the post's media drops the old set.
    return mediaList && mediaList[0].url === post.mediaUrl ? {...post, mediaList} : post;
  });
};

export const activityExtraMedia = async (key: string, version: string) => {
  if (!version) {
    return [];
  }
  const id = activityBundleId(key, version);
  return (await loadBundles([id])).get(id) || [];
};

/**
 * Stores a notification's full media list when it has more than one file of
 * any kind. Returns the bundle id, or '' when the single-file fields suffice.
 */
export const saveNotificationMedia = async (
  raw: unknown,
  toAbsolute: (url: string) => string = url => url,
) => {
  const media = cleanFeedMedia(raw).map(item => ({
    type: item.type,
    url: toAbsolute(item.url) || item.url,
  }));
  const hasExtras = media.some(
    (item, index) => media.findIndex(other => other.type === item.type) !== index,
  );
  if (!hasExtras) {
    return '';
  }
  const id = `notify:${newId()}`;
  await saveBundle(id, media);
  return id;
};

/** Temple Reclaim replies keep their file lists inside extraData. */
const templeReplyMedia = (row: any): TemplateMedia[] => {
  if (row?.actionType !== 'TEMPLE_RECLAIM_UPDATE') {
    return [];
  }
  const extra = row.extraData || {};
  return cleanMedia(
    (['image', 'video', 'audio'] as const).flatMap(type => {
      const urls = extra[`${type}Urls`];
      return Array.isArray(urls) ? urls.map(url => ({type, url})) : [];
    }),
  );
};

export const withNotificationMedia = async <T extends {extraData?: any}>(rows: T[]) => {
  if (!Array.isArray(rows)) {
    return rows;
  }
  const ids = rows.map(row => str(row?.extraData?.mediaBundleId)).filter(Boolean);
  const bundles = await loadBundles(ids);
  return rows.map(row => {
    const mediaList = bundles.get(str(row?.extraData?.mediaBundleId));
    if (mediaList) {
      return {...row, mediaList};
    }
    const temple = templeReplyMedia(row);
    return temple.length > 1 ? {...row, mediaList: temple} : row;
  });
};

const publishHomeCard = async (template: NotificationTemplate) => {
  if (template.kind === 'annasantharpana') {
    const {saveActivity, MAX_ACTIVITY_MEDIA} = await import('./activity.service');
    const saved = await saveActivity('annasantharpana', {
      title: template.title,
      subtitle: '',
      description: template.description,
      media: template.media.slice(0, MAX_ACTIVITY_MEDIA),
      linkUrl: template.linkUrl,
      linkLabel: template.linkLabel,
      eventDate: new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10),
      translations: template.translations,
    });
    const extra = template.media.slice(MAX_ACTIVITY_MEDIA);
    if (extra.length && saved.version) {
      await saveBundle(activityBundleId('annasantharpana', saved.version), extra);
    }
    return;
  }

  const {addFeedPosts} = await import('./otherActivities.service');
  const first = template.media[0];
  await addFeedPosts(template.kind, [
    {
      mediaType: first ? first.type : 'text',
      mediaUrl: first ? first.url : '',
      title: template.title,
      description: template.description,
      linkUrl: template.linkUrl,
      linkLabel: template.linkLabel,
      mediaList: template.media,
    },
  ]);
};

const sending = new Set<string>();

export const sendTemplate = async (
  id: string,
  options: {
    mode: unknown;
    target?: unknown;
    testQuery?: unknown;
    toAbsolute: (url: string) => string;
  },
) => {
  const mode = str(options.mode) as TemplateSendMode;
  if (!MODES.includes(mode)) {
    throw fail('Choose how to send this template.');
  }
  const template = await getTemplate(id);
  const isTest = str(options.target).toLowerCase() === 'test';
  const testQuery = str(options.testQuery);
  if (mode !== 'home' && isTest && !testQuery) {
    throw fail('Enter the test user.');
  }
  if (sending.has(template.id)) {
    throw fail('This template is already being sent.', 409);
  }
  sending.add(template.id);
  try {
    let notification: any = null;
    if (mode !== 'home') {
      const {sendAdminNotification} = await import('./adminNotification.service');
      const media = template.media.map(item => ({
        type: item.type,
        url: options.toAbsolute(item.url),
      }));
      const firstOf = (type: TemplateMedia['type']) =>
        media.find(item => item.type === type)?.url || undefined;
      const audioUrl = firstOf('audio');
      const mediaBundleId = await saveNotificationMedia(media);
      const translations: Record<string, {title: string; message: string}> = {};
      for (const [code, value] of Object.entries(template.translations)) {
        translations[code] = {
          title: value.title || template.title,
          message: value.description || template.description,
        };
      }
      notification = await sendAdminNotification({
        title: template.title,
        message: template.description,
        translations,
        targetRaw: isTest ? 'Test' : 'All users',
        testQuery: isTest ? testQuery : undefined,
        scheduleRaw: 'Now',
        imageUrl: firstOf('image'),
        videoUrl: firstOf('video'),
        url: template.linkUrl || undefined,
        link: template.linkUrl || undefined,
        linkLabel: template.linkLabel || undefined,
        extraData: {
          ...(template.linkUrl ? {url: template.linkUrl, link: template.linkUrl} : {}),
          ...(audioUrl ? {audioUrl} : {}),
          ...(mediaBundleId ? {mediaBundleId} : {}),
        },
      });
    }

    let homeError = '';
    if (mode !== 'notification') {
      try {
        await publishHomeCard(template);
      } catch (error: any) {
        if (!notification) {
          throw error;
        }
        homeError = error?.message || 'Could not publish the Home card.';
      }
    }

    await mysql.query(
      `UPDATE notification_templates SET last_sent_at = ?, last_sent_mode = ? WHERE id = ?`,
      [new Date().toISOString(), homeError ? 'notification' : mode, template.id],
    );
    return {
      template: await getTemplate(template.id),
      mode,
      notification,
      homePublished: mode !== 'notification' && !homeError,
      homeError,
    };
  } finally {
    sending.delete(template.id);
  }
};
