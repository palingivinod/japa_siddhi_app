import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';
/** Survives logout: this phone has signed in at least once (show fingerprint on Login). */
const DEVICE_SIGNED_IN_KEY = 'device_has_signed_in_v1';

let memoryToken: string | null = null;
let memoryUser: any = null;
const tokenListeners = new Set<(token: string | null) => void>();

/** Register a listener for JWT changes. Returns an unsubscribe function. */
export const setTokenListener = (listener: (token: string | null) => void) => {
  tokenListeners.add(listener);
  listener(memoryToken);
  return () => {
    tokenListeners.delete(listener);
  };
};

const notify = (token: string | null) => {
  memoryToken = token;
  tokenListeners.forEach(listener => {
    try {
      listener(token);
    } catch {
      // One bad listener must not break auth header updates.
    }
  });
};

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Hermes does not always provide atob, and Buffer only exists once a Node
 * shim is loaded. Decoding by hand keeps token inspection working everywhere,
 * which matters because a decode failure used to disable the silent refresh.
 */
const base64Decode = (input: string) => {
  const clean = input.replace(/[^A-Za-z0-9+/]/g, '');
  let output = '';
  for (let i = 0; i < clean.length; i += 4) {
    const chunk =
      (BASE64_ALPHABET.indexOf(clean[i]) << 18) |
      (BASE64_ALPHABET.indexOf(clean[i + 1]) << 12) |
      ((clean[i + 2] ? BASE64_ALPHABET.indexOf(clean[i + 2]) : 0) << 6) |
      (clean[i + 3] ? BASE64_ALPHABET.indexOf(clean[i + 3]) : 0);
    output += String.fromCharCode((chunk >> 16) & 0xff);
    if (clean[i + 2]) {
      output += String.fromCharCode((chunk >> 8) & 0xff);
    }
    if (clean[i + 3]) {
      output += String.fromCharCode(chunk & 0xff);
    }
  }
  return output;
};

export const decodeJwtPayload = (
  token: string | null | undefined,
): {exp?: number; id?: number} | null => {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) {
      return null;
    }
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(base64Decode(normalized));
  } catch {
    return null;
  }
};

/** True when JWT has an exp claim that is already past (with small skew). */
export const isTokenExpired = (token: string | null | undefined) => {
  if (!token) {
    return true;
  }
  const payload = decodeJwtPayload(token);
  if (!payload?.exp) {
    return false;
  }
  return payload.exp * 1000 <= Date.now() + 5000;
};

export const saveSession = async (token: string, user?: unknown) => {
  notify(token);
  memoryUser = user ?? memoryUser;
  await AsyncStorage.setItem(TOKEN_KEY, token);
  if (user) {
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
  }
  // Remember returning users on this device (fingerprint button after logout).
  try {
    await AsyncStorage.setItem(DEVICE_SIGNED_IN_KEY, '1');
  } catch {
    // Non-fatal.
  }
};

/** True when this install has completed a devotee login at least once. */
export const hasDeviceSignedInBefore = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(DEVICE_SIGNED_IN_KEY)) === '1';
  } catch {
    return false;
  }
};

export const getToken = async () => {
  if (memoryToken) {
    return memoryToken;
  }
  memoryToken = await AsyncStorage.getItem(TOKEN_KEY);
  notify(memoryToken);
  return memoryToken;
};

export const getStoredUser = async () => {
  if (memoryUser) {
    return memoryUser;
  }
  const raw = await AsyncStorage.getItem(USER_KEY);
  memoryUser = raw ? JSON.parse(raw) : null;
  return memoryUser;
};

/** Id of the signed-in devotee, or 0 when nobody is signed in. */
export const getSessionUserId = async (): Promise<number> => {
  const user = await getStoredUser();
  return Number(user?.id ?? user?.userId ?? 0) || 0;
};

/**
 * Local caches must be stored per devotee. A shared key would show one
 * devotee's japa progress and addresses to whoever signs in next.
 */
export const userScopedKey = async (base: string) => {
  const id = await getSessionUserId();
  return `${base}:${id || 'guest'}`;
};

export const updateStoredUser = async (patch: Record<string, unknown>) => {
  const current = (await getStoredUser()) || {};
  memoryUser = {...current, ...patch};
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(memoryUser));
  return memoryUser;
};

export const hydrateSession = async () => {
  memoryToken = await AsyncStorage.getItem(TOKEN_KEY);
  const raw = await AsyncStorage.getItem(USER_KEY);
  memoryUser = raw ? JSON.parse(raw) : null;
  notify(memoryToken);
  // Older installs: treat a restored session as proof this device has signed in.
  if (memoryToken) {
    try {
      await AsyncStorage.setItem(DEVICE_SIGNED_IN_KEY, '1');
    } catch {
      // Non-fatal.
    }
  }
  return {token: memoryToken, user: memoryUser};
};

/**
 * A stored token keeps the devotee signed in until they tap Logout. An aged
 * token is still handed back: the API layer swaps it through /auth/refresh,
 * and only a token the server refuses clears the session.
 */
export const getValidSession = async () => {
  const session = await hydrateSession();
  if (!session.token) {
    return {token: null as string | null, user: null};
  }
  return session;
};

export type LastChantedJapa = {
  goalId?: number;
  challengeId?: number;
  mantraId?: number;
  personalMantraId?: number;
  mantraName?: string;
  mantraType?: string;
  mode?: 'private' | 'community';
  timestamp: number;
};

export const saveLastChantedJapa = async (item: LastChantedJapa) => {
  try {
    const key = await userScopedKey('last_chanted_japa');
    await AsyncStorage.setItem(key, JSON.stringify(item));
  } catch {
    // Ignore storage errors
  }
};

export const getLastChantedJapa = async (): Promise<LastChantedJapa | null> => {
  try {
    const key = await userScopedKey('last_chanted_japa');
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as LastChantedJapa) : null;
  } catch {
    return null;
  }
};

/**
 * Credentials written by the older redux auth thunk. Nothing reads them now,
 * but leaving them behind would let a previous account be restored.
 */
const ORPHAN_AUTH_KEYS = ['JWT_TOKEN', 'USER', 'FIREBASE_TOKEN'];

export const clearSession = async () => {
  const scopedKeys = await Promise.all([
    userScopedKey('japa_goal_drafts'),
    userScopedKey('saved_delivery_addresses'),
    userScopedKey('last_chanted_japa'),
    // Offline copy of Your Japas cards (display only).
    userScopedKey('japa_cards_offline_v1'),
    // Calendar tasks + their sync cursor (calendarTasks.ts).
    userScopedKey('calendar_tasks_v1'),
    userScopedKey('calendar_sync_cursor_v1'),
  ]);
  // Drop this devotee's local task reminders so the next sign-in never sees
  // them. Imported lazily because calendarTasks itself depends on session.
  try {
    const {cancelAllTaskReminders} = await import('./calendarReminders');
    await cancelAllTaskReminders();
    const {resetCalendarCache} = await import('./calendarTasks');
    resetCalendarCache();
  } catch {
    // Signing out must never fail because of calendar cleanup.
  }
  memoryUser = null;
  notify(null);
  const keys = [
    TOKEN_KEY,
    USER_KEY,
    ...ORPHAN_AUTH_KEYS,
    // Shared keys from before caches were scoped per devotee.
    'japa_goal_drafts',
    'japa_goal_draft',
    'saved_delivery_addresses',
    'last_chanted_japa',
    ...scopedKeys,
  ];
  // AsyncStorage v3 renamed multiRemove to removeMany; fall back per key so a
  // failed sign-out never blocks login or account creation.
  try {
    const storage = AsyncStorage as unknown as {
      removeMany?: (items: string[]) => Promise<void>;
      multiRemove?: (items: string[]) => Promise<void>;
    };
    if (typeof storage.removeMany === 'function') {
      await storage.removeMany(keys);
      return;
    }
    if (typeof storage.multiRemove === 'function') {
      await storage.multiRemove(keys);
      return;
    }
  } catch {
    // Fall through to removing them one by one.
  }
  for (const key of keys) {
    await AsyncStorage.removeItem(key).catch(() => undefined);
  }
};
