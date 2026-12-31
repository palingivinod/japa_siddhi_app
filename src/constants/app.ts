import {Platform} from 'react-native';

export const APP_NAME = 'Japa Siddhi';

export const APP_VERSION = '1.4.0';

export const SUPPORT_EMAIL = 'bilvapatratrust@gmail.com';

export const DEFAULT_LANGUAGE = 'en';

export const DEFAULT_COUNTRY = 'IN';

export const PLAYSTORE_URL = 'https://play.google.com/store/apps/details?id=com.japasiddhi';

export const APPSTORE_URL = 'https://apps.apple.com/app/id6830778361';

/** The store page for the phone this app is running on. */
export const STORE_URL = Platform.OS === 'ios' ? APPSTORE_URL : PLAYSTORE_URL;