import {NativeModules, Platform, Share} from 'react-native';

type ShareOptions = {
  title?: string;
  /** iOS only: Android ignores this and uses the message text. */
  url?: string;
};

/**
 * Shares a message with the small Japa Siddhi logo attached (Android).
 * If the logo can't be attached, the message is shared as plain text.
 */
export const shareWithLogo = async (
  message: string,
  options: ShareOptions = {},
): Promise<void> => {
  if (Platform.OS === 'android' && NativeModules.AppShare?.shareLogo) {
    try {
      await NativeModules.AppShare.shareLogo(message);
      return;
    } catch {
      // Fall back to a plain text share below.
    }
  }
  await Share.share(
    Platform.OS === 'ios'
      ? {message, url: options.url}
      : {title: options.title, message},
  );
};
