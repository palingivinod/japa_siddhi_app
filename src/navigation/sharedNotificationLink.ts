import AsyncStorage from '@react-native-async-storage/async-storage';

import {getValidSession} from '../services/session';
import {navigateTo, resetToLogin} from './navigationRef';

const PENDING_KEY = 'pendingSharedNotificationSlug';

/**
 * Slug from japasiddhi://shared-notification/<id> or https://<host>/n/<id>.
 * Returns '' when the link is not a shared notification link.
 */
export const parseSharedNotificationSlug = (raw: string): string => {
  const value = String(raw || '').trim();
  const custom = value.match(
    /^japasiddhi:\/\/shared-notification\/([A-Za-z0-9_-]+)/i,
  );
  if (custom) {
    return custom[1];
  }
  const web = value.match(
    /^https?:\/\/[^/]+\/n\/([A-Za-z0-9_-]+)(?:[/?#]|$)/i,
  );
  return web ? web[1] : '';
};

export const savePendingSharedNotification = async (slug: string) => {
  try {
    await AsyncStorage.setItem(PENDING_KEY, slug);
  } catch {
    // ignore: the user can tap the link again
  }
};

/** Returns the saved slug once, then clears it. */
export const takePendingSharedNotification = async (): Promise<string> => {
  try {
    const slug = (await AsyncStorage.getItem(PENDING_KEY)) || '';
    if (slug) {
      await AsyncStorage.removeItem(PENDING_KEY);
    }
    return slug;
  } catch {
    return '';
  }
};

/**
 * Logged in: open that notification now.
 * Logged out: remember it, stop at the Login screen, and open it right after login.
 */
export const openSharedNotification = async (slug: string) => {
  let loggedIn = false;
  try {
    const session = await getValidSession();
    loggedIn = Boolean(session?.token);
  } catch {
    loggedIn = false;
  }
  if (loggedIn) {
    navigateTo('SharedNotification', {slug});
    return;
  }
  await savePendingSharedNotification(slug);
  resetToLogin();
};
