import AsyncStorage from '@react-native-async-storage/async-storage';

import apiService from './apiService';
import {userScopedKey} from './session';

export type ActivityKey = 'annasantharpana' | 'homam' | 'other';

/** One post: title, text, link, and/or one file (photo, video or audio). */
export type OtherPost = {
  id: string;
  title: string;
  description: string;
  mediaType: 'image' | 'video' | 'audio' | 'text';
  mediaUrl: string;
  linkUrl: string;
  /** Button text; empty → show the raw URL. */
  linkLabel: string;
  dateLabel: string;
  /** Every file on a post sent from a Notification Template. */
  mediaList?: TemplateMedia[];
};

export type TemplateMedia = {type: 'image' | 'video' | 'audio'; url: string};

export const parseTemplateMedia = (raw: unknown): TemplateMedia[] =>
  Array.isArray(raw)
    ? raw
        .filter(
          (item: any) =>
            item?.url &&
            (item.type === 'image' || item.type === 'video' || item.type === 'audio'),
        )
        .map((item: any) => ({type: item.type, url: String(item.url)}))
    : [];

export type ActivityFeedKey = 'other' | 'homam';

const FEED_PATH: Record<ActivityFeedKey, string> = {
  other: '/activities/other',
  homam: '/activities/homam',
};

/** Latest posts (newest first) for Homam or Other Spiritual Activities. */
export const fetchFeedPosts = async (
  feed: ActivityFeedKey = 'other',
): Promise<OtherPost[]> => {
  const response = await apiService.get(FEED_PATH[feed] || FEED_PATH.other);
  const rows: any[] = Array.isArray(response.data?.data?.posts)
    ? response.data.data.posts
    : [];
  return rows
    .filter(row => {
      if (!row) {
        return false;
      }
      const type = String(row.mediaType || '');
      const hasMedia =
        row.mediaUrl &&
        (type === 'image' || type === 'video' || type === 'audio');
      const hasTitle = Boolean(String(row.title || '').trim());
      const hasText = Boolean(String(row.description || '').trim());
      const hasLink = Boolean(String(row.linkUrl || '').trim());
      return hasMedia || hasTitle || hasText || hasLink || type === 'text';
    })
    .map(row => ({
      id: String(row.id),
      title: String(row.title || ''),
      description: String(row.description || ''),
      mediaType:
        row.mediaType === 'image' ||
        row.mediaType === 'video' ||
        row.mediaType === 'audio'
          ? row.mediaType
          : 'text',
      mediaUrl: String(row.mediaUrl || ''),
      linkUrl: String(row.linkUrl || ''),
      linkLabel: String(row.linkLabel || '').trim(),
      dateLabel: String(row.dateLabel || ''),
      ...(Array.isArray(row.mediaList)
        ? {mediaList: parseTemplateMedia(row.mediaList)}
        : {}),
    }));
};

/** @deprecated Prefer fetchFeedPosts('other'). */
export const fetchOtherPosts = () => fetchFeedPosts('other');

export type ActivitySummary = {
  key: ActivityKey;
  hasData: boolean;
  /** e.g. "28 Nov 2026" (empty when there is no content yet). */
  dateLabel: string;
  /** Changes every time the admin saves new content. */
  version: string;
};

const SEEN_KEY = 'activities_seen_versions';

const emptySummary = (key: ActivityKey): ActivitySummary => ({
  key,
  hasData: false,
  dateLabel: '',
  version: '',
});

export const EMPTY_ACTIVITIES: Record<ActivityKey, ActivitySummary> = {
  annasantharpana: emptySummary('annasantharpana'),
  homam: emptySummary('homam'),
  other: emptySummary('other'),
};

export const fetchActivitySummaries = async (
  lang: string,
): Promise<Record<ActivityKey, ActivitySummary>> => {
  const response = await apiService.get('/activities/summary', {
    params: {lang: lang || 'en'},
  });
  const rows: any[] = Array.isArray(response.data?.data)
    ? response.data.data
    : [];
  const out = {...EMPTY_ACTIVITIES};
  rows.forEach(row => {
    const key = String(row?.key || '') as ActivityKey;
    if (key === 'annasantharpana' || key === 'homam' || key === 'other') {
      out[key] = {
        key,
        hasData: Boolean(row.hasData),
        dateLabel: String(row.dateLabel || ''),
        version: String(row.version || ''),
      };
    }
  });
  return out;
};

/** Versions this member has already opened, per activity. */
export const getSeenActivityVersions = async (): Promise<
  Partial<Record<ActivityKey, string>>
> => {
  try {
    const raw = await AsyncStorage.getItem(await userScopedKey(SEEN_KEY));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const markActivitySeen = async (key: ActivityKey, version: string) => {
  try {
    const storageKey = await userScopedKey(SEEN_KEY);
    const current = await getSeenActivityVersions();
    current[key] = version;
    await AsyncStorage.setItem(storageKey, JSON.stringify(current));
  } catch {
    // Not being able to remember is harmless: the card just stays highlighted.
  }
};
