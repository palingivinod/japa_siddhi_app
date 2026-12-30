/**
 * When admin publishes a Daily Activities post, send that same post to every
 * user as a notification, with the title and text in the user's language.
 *
 * Silent translation re-saves, edits, deletes, and Notification Template
 * "Home Cards" publishes do not call this. Those stay on the card only.
 */

import {sendAdminNotification} from './adminNotification.service';

const TARGET_LANGS = ['te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn', 'or'] as const;

const FEED_FALLBACK_TITLE: Record<string, string> = {
  annasantharpana: 'Anna Santharpana',
  homam: 'Homam',
  other: 'Daily Activities',
};

const ACTION_BY_KIND: Record<string, string> = {
  annasantharpana: 'DAILY_ACTIVITY_ANNA',
  homam: 'DAILY_ACTIVITY_HOMAM',
  other: 'DAILY_ACTIVITY_OTHER',
};

type MediaItem = {type: 'image' | 'video' | 'audio'; url: string};

type NotifyResult = {
  sent: boolean;
  error: string;
};

const str = (value: unknown) => String(value ?? '').trim();

export const wantsDailyActivityNotify = (value: unknown) =>
  value === true || value === 'true' || value === 1 || value === '1';

const normalizeTranslation = (text: string) => {
  let out = str(text);
  if (!out || /MYMEMORY WARNING/i.test(out)) {
    return '';
  }
  for (let i = 0; i < 3; i += 1) {
    if (!/%[0-9A-Fa-f]{2}/.test(out)) {
      break;
    }
    try {
      const decoded = decodeURIComponent(out.replace(/\+/g, ' '));
      if (!decoded || decoded === out) {
        out = out.replace(/%20/gi, ' ');
        break;
      }
      out = decoded;
    } catch {
      out = out.replace(/%20/gi, ' ');
      break;
    }
  }
  return out.trim();
};

const fetchJson = async (url: string) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
      },
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
};

const translateViaGoogle = async (text: string, targetLang: string) => {
  const url =
    'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=' +
    encodeURIComponent(targetLang) +
    '&q=' +
    encodeURIComponent(text);
  const data = await fetchJson(url);
  if (!Array.isArray(data)) {
    return '';
  }
  const first = data[0];
  if (typeof first === 'string') {
    return normalizeTranslation(first);
  }
  if (Array.isArray(first) && typeof first[0] === 'string') {
    return normalizeTranslation(first[0]);
  }
  return '';
};

const translateViaMyMemory = async (text: string, targetLang: string) => {
  const url =
    'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(text) +
    '&langpair=' +
    encodeURIComponent(`en|${targetLang}`);
  const data: any = await fetchJson(url);
  return normalizeTranslation(data?.responseData?.translatedText || '');
};

const translateText = async (
  text: string,
  targetLang: string,
  cache: Map<string, string>,
) => {
  const source = str(text);
  if (!source || targetLang === 'en') {
    return source;
  }
  const key = `${targetLang}\n${source}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  let translated = '';
  try {
    translated = await translateViaGoogle(source, targetLang);
  } catch {
    translated = '';
  }
  if (!translated || translated === source) {
    try {
      const memory = await translateViaMyMemory(source, targetLang);
      if (memory) {
        translated = memory;
      }
    } catch {
      // Keep English when both translators are unavailable.
    }
  }
  const result = translated || source;
  cache.set(key, result);
  return result;
};

const packField = (pack: any, field: string) => str(pack?.[field]);

const messageFrom = (title: string, subtitle: string, description: string) => {
  if (subtitle && description) {
    return `${subtitle}\n${description}`;
  }
  return description || subtitle || title;
};

const buildTranslations = async (input: {
  title: string;
  subtitle: string;
  description: string;
  translations?: unknown;
}) => {
  const raw =
    input.translations && typeof input.translations === 'object'
      ? (input.translations as Record<string, any>)
      : {};
  const englishTitle = packField(raw.en, 'title') || input.title;
  const englishSubtitle = packField(raw.en, 'subtitle') || input.subtitle;
  const englishDescription =
    packField(raw.en, 'description') || input.description;
  const englishMessage = messageFrom(
    englishTitle,
    englishSubtitle,
    englishDescription,
  );
  const translations: Record<string, {title: string; message: string}> = {
    en: {title: englishTitle, message: englishMessage},
  };
  const cache = new Map<string, string>();

  await Promise.all(
    TARGET_LANGS.map(async lang => {
      const pack = raw[lang] || {};
      const title =
        packField(pack, 'title') ||
        (await translateText(englishTitle, lang, cache));
      const subtitle =
        packField(pack, 'subtitle') ||
        (englishSubtitle
          ? await translateText(englishSubtitle, lang, cache)
          : '');
      const description =
        packField(pack, 'description') ||
        (englishDescription
          ? await translateText(englishDescription, lang, cache)
          : '');
      translations[lang] = {
        title: title || englishTitle,
        message:
          messageFrom(title || englishTitle, subtitle, description) ||
          englishMessage,
      };
    }),
  );

  return {
    title: englishTitle,
    message: englishMessage,
    translations,
  };
};

const cleanMedia = (raw: unknown): MediaItem[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  const media: MediaItem[] = [];
  for (const item of raw) {
    const type = str((item as any)?.type).toLowerCase();
    const url = str((item as any)?.url);
    if ((type === 'image' || type === 'video' || type === 'audio') && url) {
      media.push({type, url});
    }
  }
  return media;
};

const mediaFromPost = (post: any): MediaItem[] => {
  const listed = cleanMedia(post?.mediaList || post?.media);
  if (listed.length) {
    return listed;
  }
  const type = str(post?.mediaType).toLowerCase();
  const url = str(post?.mediaUrl);
  if ((type === 'image' || type === 'video' || type === 'audio') && url) {
    return [{type, url}];
  }
  return [];
};

const saveMediaBundle = async (
  media: MediaItem[],
  toAbsolute: (url: string) => string,
) => {
  try {
    const templates = await import('./notificationTemplates.service');
    return await templates.saveNotificationMedia(media, toAbsolute);
  } catch {
    return '';
  }
};

const sendOne = async (input: {
  kind: 'annasantharpana' | 'homam' | 'other';
  postId?: string;
  title: string;
  subtitle?: string;
  description: string;
  translations?: unknown;
  media: MediaItem[];
  linkUrl?: string;
  linkLabel?: string;
  toAbsolute: (url: string) => string;
}): Promise<NotifyResult> => {
  const fallback = FEED_FALLBACK_TITLE[input.kind] || 'Daily Activities';
  const built = await buildTranslations({
    title: input.title || fallback,
    subtitle: str(input.subtitle),
    description: input.description,
    translations: input.translations,
  });
  if (!built.title || !built.message) {
    return {sent: false, error: 'This post has no text to send.'};
  }

  const media = input.media.map(item => ({
    type: item.type,
    url: input.toAbsolute(item.url) || item.url,
  }));
  const firstOf = (type: MediaItem['type']) =>
    media.find(item => item.type === type)?.url || undefined;
  const audioUrl = firstOf('audio');
  const mediaBundleId = await saveMediaBundle(media, url => url);
  const linkUrl = str(input.linkUrl);
  const linkLabel = linkUrl ? str(input.linkLabel) : '';

  try {
    await sendAdminNotification({
      title: built.title,
      message: built.message,
      translations: built.translations,
      targetRaw: 'All users',
      scheduleRaw: 'Now',
      imageUrl: firstOf('image'),
      videoUrl: firstOf('video'),
      url: linkUrl || undefined,
      link: linkUrl || undefined,
      linkLabel: linkLabel || undefined,
      actionType: ACTION_BY_KIND[input.kind],
      extraData: {
        activityKind: input.kind,
        feed: input.kind === 'annasantharpana' ? '' : input.kind,
        postId: str(input.postId),
        screen:
          input.kind === 'annasantharpana' ? 'ActivityDetail' : 'OtherActivities',
        mediaList: media,
        ...(audioUrl ? {audioUrl} : {}),
        ...(mediaBundleId ? {mediaBundleId} : {}),
        ...(linkUrl ? {url: linkUrl, link: linkUrl} : {}),
        ...(linkLabel ? {linkLabel, linkName: linkLabel} : {}),
      },
    });
    return {sent: true, error: ''};
  } catch (error: any) {
    return {
      sent: false,
      error: str(error?.message) || 'Could not send the notification.',
    };
  }
};

export const notifyAnnaActivity = async (
  activity: any,
  toAbsolute: (url: string) => string,
) =>
  sendOne({
    kind: 'annasantharpana',
    title: str(activity?.title),
    subtitle: str(activity?.subtitle),
    description: str(activity?.description),
    translations: activity?.translations,
    media: cleanMedia(activity?.media),
    linkUrl: str(activity?.linkUrl),
    linkLabel: str(activity?.linkLabel),
    toAbsolute,
  });

export const notifyFeedPosts = async (
  kind: 'homam' | 'other',
  posts: any[],
  toAbsolute: (url: string) => string,
) => {
  const results: NotifyResult[] = [];
  for (const post of posts || []) {
    results.push(
      await sendOne({
        kind,
        postId: str(post?.id),
        title: str(post?.title),
        description: str(post?.description),
        media: mediaFromPost(post),
        linkUrl: str(post?.linkUrl),
        linkLabel: str(post?.linkLabel),
        toAbsolute,
      }),
    );
  }
  const failed = results.find(item => !item.sent);
  return {
    sent: results.length > 0 && results.every(item => item.sent),
    sentCount: results.filter(item => item.sent).length,
    error: failed?.error || '',
  };
};
