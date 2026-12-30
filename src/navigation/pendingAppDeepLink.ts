import AsyncStorage from '@react-native-async-storage/async-storage';

const PENDING_KEY = 'pendingAppDeepLinkUrl';

export const savePendingAppDeepLink = async (url: string) => {
  const value = String(url || '').trim();
  if (!value) {
    return;
  }
  try {
    await AsyncStorage.setItem(PENDING_KEY, value);
  } catch {
    // The user can tap the same link again after login.
  }
};

/** Returns the saved URL once, then clears it. */
export const takePendingAppDeepLink = async (): Promise<string> => {
  try {
    const url = (await AsyncStorage.getItem(PENDING_KEY)) || '';
    if (url) {
      await AsyncStorage.removeItem(PENDING_KEY);
    }
    return url;
  } catch {
    return '';
  }
};
