import appleAuth from '@invertase/react-native-apple-authentication';
import {Platform} from 'react-native';

import apiService from '../../../services/apiService';
import {saveSession} from '../../../services/session';
import {getAppVersionName} from '../../../utils/appVersion';

const appleDisplayName = (response: {
  fullName?: {
    givenName?: string | null;
    familyName?: string | null;
  } | null;
}) =>
  [response.fullName?.givenName, response.fullName?.familyName]
    .map(part => String(part || '').trim())
    .filter(Boolean)
    .join(' ');

const mapAppleError = (error: unknown): Error => {
  const code = String((error as {code?: string})?.code || '');
  const raw = error instanceof Error ? error.message : String(error || '');
  if (
    code === appleAuth.Error.CANCELED ||
    code === '1001' ||
    /cancel/i.test(raw)
  ) {
    const cancelled = new Error('SIGN_IN_CANCELLED');
    return cancelled;
  }
  const serverMessage = String(
    (error as {response?: {data?: {message?: string}}})?.response?.data?.message ||
      '',
  ).trim();
  if (serverMessage) {
    return new Error(serverMessage);
  }
  if (/operation-not-allowed|auth\/operation-not-allowed|__\/auth\/handler/i.test(`${code} ${raw}`)) {
    return new Error(
      'Apple sign-in could not be completed. Try again in a moment.',
    );
  }
  if (error instanceof Error && !/status code 400/i.test(raw)) {
    return error;
  }
  return new Error(raw || 'Apple sign-in failed.');
};

export const signInWithApple = async () => {
  if (Platform.OS !== 'ios') {
    throw new Error('Sign in with Apple is available on iPhone and iPad only.');
  }
  if (!appleAuth.isSupported) {
    throw new Error('Sign in with Apple needs iOS 13 or later.');
  }

  let response;
  try {
    response = await appleAuth.performRequest({
      requestedOperation: appleAuth.Operation.LOGIN,
      requestedScopes: [appleAuth.Scope.EMAIL, appleAuth.Scope.FULL_NAME],
    });
  } catch (error) {
    throw mapAppleError(error);
  }

  const identityToken = String(response.identityToken || '').trim();
  if (!identityToken) {
    throw new Error('Apple did not return a sign-in token. Try again.');
  }

  const appleName = appleDisplayName(response);
  const apiResponse = await apiService.post('/auth/social', {
    provider: 'apple',
    identityToken,
    fullName: appleName || undefined,
    deviceType: 'IOS',
    deviceOs: String(Platform.Version),
    appVersion: getAppVersionName(),
  });

  const data = apiResponse.data?.data;
  if (!data?.token || !data?.user) {
    throw new Error(apiResponse.data?.message || 'Apple sign-in failed on server.');
  }

  let user = {...data.user, authProvider: data.user?.authProvider || 'apple'};
  await saveSession(data.token, user);
  try {
    const profileResponse = await apiService.get('/auth/profile');
    const profile = profileResponse.data?.data;
    if (profile) {
      user = {
        ...user,
        ...profile,
        authProvider:
          profile.authProvider || profile.auth_provider || user.authProvider || 'apple',
      };
      await saveSession(data.token, user);
    }
  } catch {
    // Session from social login is enough if profile refresh fails.
  }

  return {
    token: data.token,
    user,
    isNewUser: Boolean(data.isNewUser),
  };
};

export const explainAppleSignInError = (error: unknown): string =>
  mapAppleError(error).message;
