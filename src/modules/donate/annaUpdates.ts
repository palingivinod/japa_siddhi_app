import apiService from '../../services/apiService';
import {parseTemplateMedia, TemplateMedia} from '../../services/activities';
import {filterVisibleSevaUpdates} from '../../services/sevaUpdateVisibility';

/** Notification type the admin uses for Anna Santharpana messages. */
export const ANNA_ACTION_TYPE = 'ANNADANAM_ANNOUNCEMENT';

export type AnnaUpdate = {
  id: number;
  title: string;
  message: string;
  imageUrl: string;
  videoUrl: string;
  audioUrl: string;
  linkUrl: string;
  linkLabel: string;
  isRead: boolean;
  createdAt: string;
  mediaList?: TemplateMedia[];
};

const text = (value: unknown) => String(value ?? '').trim();

const mapRows = (rows: any[]): AnnaUpdate[] =>
  rows.map(row => {
    const extra = row?.extraData || {};
    return {
      id: Number(row.id),
      title: text(extra.pushTitle || row.title),
      message: text(extra.detail || extra.pushBody || row.message),
      imageUrl: text(row.imageUrl || extra.imageUrl),
      videoUrl: text(row.videoUrl || extra.videoUrl),
      audioUrl: text(extra.audioUrl),
      linkUrl: text(extra.url || extra.link),
      linkLabel: text(extra.linkLabel || extra.linkName),
      isRead: Number(row.isRead) === 1 || row.isRead === true,
      createdAt: text(row.sentAt || row.createdAt),
      ...(Array.isArray(row.mediaList)
        ? {mediaList: parseTemplateMedia(row.mediaList)}
        : {}),
    };
  });

/** All Anna Santharpana messages for this devotee (no 48h / day filter). */
export const fetchAnnaUpdatesRaw = async (): Promise<AnnaUpdate[]> => {
  const response = await apiService.get('/notifications', {
    params: {actionType: ANNA_ACTION_TYPE, limit: 50},
  });
  const rows: any[] = Array.isArray(response.data?.data)
    ? response.data.data
    : [];
  return mapRows(rows);
};

/**
 * Messages sent to this devotee, newest first.
 * Only the latest admin update day is shown, and nothing older than 48 hours
 * from that update time.
 */
export const fetchAnnaUpdates = async (): Promise<AnnaUpdate[]> => {
  return filterVisibleSevaUpdates(await fetchAnnaUpdatesRaw());
};

/**
 * How many visible Anna Santharpana messages this devotee has not opened yet.
 * Hidden (older-day or expired) messages do not count toward the badge.
 */
export const fetchAnnaUnreadCount = async (): Promise<number> => {
  try {
    const rows = await fetchAnnaUpdates();
    return rows.filter(row => !row.isRead).length;
  } catch {
    return 0;
  }
};

/** Opening the updates screen clears the badge. */
export const markAnnaUpdatesRead = async (): Promise<void> => {
  try {
    await apiService.put('/notifications/action/read', {
      actionType: ANNA_ACTION_TYPE,
    });
  } catch {
    // Badge simply stays until the next successful open.
  }
};
