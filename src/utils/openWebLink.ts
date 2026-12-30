import {Linking, NativeModules, Platform} from 'react-native';

import {APPSTORE_URL} from '../constants/app';

type InAppSafariNative = {
  open: (url: string) => Promise<void>;
  openAppOrPage: (url: string) => Promise<void>;
};

/** Online classes, WhatsApp and maps work best in their own app, if installed. */
const HAS_OWN_APP =
  /^https?:\/\/(meet\.google\.com|([\w-]+\.)*zoom\.us|([\w-]+\.)?whatsapp\.com|wa\.me|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|(www\.)?google\.[a-z.]+\/maps)/i;

const JAPA_PLAY_STORE =
  /(?:play\.google\.com|market\.android\.com).*[?&]id=com\.japasiddhi\b|^market:\/\/(?:details|search)\?id=com\.japasiddhi\b/i;

const APPSTORE_APP_URL = APPSTORE_URL.replace('https://', 'itms-apps://');

/** True when the link is this app's Google Play listing. */
export const isJapaSiddhiPlayStoreUrl = (url: string): boolean =>
  JAPA_PLAY_STORE.test(String(url || '').trim());

const openAppStoreListing = () =>
  Linking.openURL(APPSTORE_APP_URL).catch(() =>
    Linking.openURL(APPSTORE_URL).catch(() => undefined),
  );

/**
 * iOS: opens the page in Safari View Controller, inside the app, and resolves
 * when the page is closed. A Google Play link for this app opens the App Store.
 * Android: opens the default browser, as before.
 */
export const openWebLink = async (url: string): Promise<void> => {
  if (Platform.OS === 'ios' && isJapaSiddhiPlayStoreUrl(url)) {
    await openAppStoreListing();
    return;
  }
  if (Platform.OS === 'ios' && /^https?:\/\//i.test(url)) {
    const native = NativeModules.InAppSafari as InAppSafariNative;
    await (HAS_OWN_APP.test(url) ? native.openAppOrPage(url) : native.open(url));
    return;
  }
  await Linking.openURL(url);
};

/**
 * iOS only: opens this app's "write a review" form in the App Store app.
 * The itms-apps scheme never falls back to Safari.
 */
export const openAppStoreReview = () =>
  Linking.openURL(`${APPSTORE_APP_URL}?action=write-review`).catch(
    () => undefined,
  );
