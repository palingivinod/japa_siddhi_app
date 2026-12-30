import auth from '@react-native-firebase/auth';
import {Platform} from 'react-native';
import {
  AccessToken,
  AuthenticationToken,
  LoginManager,
  Settings,
} from 'react-native-fbsdk-next';

import ENV from '../../../env';
import apiService from '../../../services/apiService';
import {saveSession} from '../../../services/session';
import {getAppVersionName} from '../../../utils/appVersion';

let sdkReady = false;

const ensureFacebookConfigured = () => {
  const appId = String(ENV.FACEBOOK_APP_ID || '').trim();
  const clientToken = String(ENV.FACEBOOK_CLIENT_TOKEN || '').trim();
  if (!appId || !clientToken) {
    throw new Error(
      'Facebook App ID / Client Token missing. Add FACEBOOK_APP_ID and FACEBOOK_CLIENT_TOKEN in src/env.ts from Meta Developer Console, enable Facebook in Firebase Auth, then rebuild.',
    );
  }
  if (!sdkReady) {
    Settings.setAppID(appId);
    Settings.setClientToken(clientToken);
    Settings.initializeSDK();
    sdkReady = true;
  }
  return {appId, clientToken};
};

const NONCE_CHARS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._';

const randomNonce = () => {
  const bytes = new Uint8Array(32);
  const cryptoRef = (globalThis as {crypto?: {getRandomValues?: (bytes: Uint8Array) => void}}).crypto;
  if (cryptoRef?.getRandomValues) {
    cryptoRef.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let nonce = '';
  for (let i = 0; i < bytes.length; i += 1) {
    nonce += NONCE_CHARS[bytes[i] % NONCE_CHARS.length];
  }
  return nonce;
};

const rotr = (value: number, bits: number) =>
  (value >>> bits) | (value << (32 - bits));

const sha256Hex = (message: string) => {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = unescape(encodeURIComponent(message));
  const bitLength = bytes.length * 8;
  const withOne = bytes.length + 1;
  const paddedLength = ((withOne + 8 + 63) >> 6) << 6;
  const data = new Uint8Array(paddedLength);
  for (let i = 0; i < bytes.length; i += 1) {
    data[i] = bytes.charCodeAt(i);
  }
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLength - 4, bitLength, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < data.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(value => value.toString(16).padStart(8, '0'))
    .join('');
};

const mapFacebookError = (error: unknown): Error => {
  const raw = String((error as any)?.message || error || '');
  if (/cancel|cancelled|USER_CANCELLED/i.test(raw)) {
    const cancelled = new Error('SIGN_IN_CANCELLED');
    (cancelled as any).code = 'SIGN_IN_CANCELLED';
    return cancelled;
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(raw || 'Facebook sign-in failed.');
};

export const signInWithFacebook = async () => {
  ensureFacebookConfigured();

  // Clear a stale Facebook session so the account picker returns a fresh token.
  try {
    LoginManager.logOut();
  } catch {
    // First-time users have nothing to sign out.
  }

  const rawNonce = Platform.OS === 'ios' ? randomNonce() : '';
  let loginResult;
  try {
    loginResult =
      Platform.OS === 'ios'
        ? await LoginManager.logInWithPermissions(
            ['public_profile', 'email'],
            'limited',
            sha256Hex(rawNonce),
          )
        : await LoginManager.logInWithPermissions(['public_profile', 'email']);
  } catch (error) {
    throw mapFacebookError(error);
  }

  if (loginResult.isCancelled) {
    const cancelled = new Error('SIGN_IN_CANCELLED');
    (cancelled as any).code = 'SIGN_IN_CANCELLED';
    throw cancelled;
  }

  let credential;
  if (Platform.OS === 'ios') {
    const authentication = await AuthenticationToken.getAuthenticationTokenIOS();
    const identityToken = String(authentication?.authenticationToken || '').trim();
    if (!identityToken) {
      throw new Error(
        'Facebook did not return a sign-in token. Check the Meta App ID and iOS bundle ID, then try again.',
      );
    }
    credential = auth.FacebookAuthProvider.credential(identityToken, rawNonce);
  } else {
    const data = await AccessToken.getCurrentAccessToken();
    const accessToken = String(data?.accessToken || '').trim();
    if (!accessToken) {
      throw new Error(
        'Facebook did not return an access token. Check Meta App ID, Client Token, package name, and key hashes, then rebuild.',
      );
    }
    credential = auth.FacebookAuthProvider.credential(accessToken);
  }

  let userCredential;
  try {
    userCredential = await auth().signInWithCredential(credential);
  } catch (error) {
    throw mapFacebookError(error);
  }

  const firebaseToken = await userCredential.user.getIdToken(true);

  const response = await apiService.post('/auth/social', {
    provider: 'facebook',
    firebaseToken,
    deviceType: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
    deviceOs: String(Platform.Version),
    appVersion: getAppVersionName(),
  });

  const payload = response.data?.data;
  if (!payload?.token || !payload?.user) {
    throw new Error(
      response.data?.message || 'Facebook sign-in failed on server.',
    );
  }

  let user = {
    ...payload.user,
    authProvider: payload.user?.authProvider || 'facebook',
  };
  await saveSession(payload.token, user);
  try {
    const profileResponse = await apiService.get('/auth/profile');
    const profile = profileResponse.data?.data;
    if (profile) {
      user = {
        ...user,
        ...profile,
        authProvider:
          profile.authProvider ||
          profile.auth_provider ||
          user.authProvider ||
          'facebook',
      };
      await saveSession(payload.token, user);
    }
  } catch {
    // Session from social login is enough if profile refresh fails.
  }

  return {
    token: payload.token,
    user,
    isNewUser: Boolean(payload.isNewUser),
  };
};

export const explainFacebookSignInError = (error: unknown): string =>
  mapFacebookError(error).message;

export default {
  signInWithFacebook,
  explainFacebookSignInError,
};
