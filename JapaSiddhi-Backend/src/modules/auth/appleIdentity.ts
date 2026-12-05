import crypto from 'crypto';
import jwt from 'jsonwebtoken';

import AppError from '../../utils/appError';

const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_KEYS_URL = 'https://appleid.apple.com/auth/keys';
const APPLE_AUDIENCE = 'com.japasiddhi';

type AppleJwk = {
  kid?: string;
  kty?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
};

let cachedKeys: {fetchedAt: number; keys: AppleJwk[]} | null = null;

const loadAppleKeys = async (): Promise<AppleJwk[]> => {
  const now = Date.now();
  if (cachedKeys && now - cachedKeys.fetchedAt < 60 * 60 * 1000) {
    return cachedKeys.keys;
  }
  const response = await fetch(APPLE_KEYS_URL);
  if (!response.ok) {
    throw new AppError('Apple sign-in could not be verified. Try again.', 503);
  }
  const body = (await response.json()) as {keys?: AppleJwk[]};
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedKeys = {fetchedAt: now, keys};
  return keys;
};

export const verifyAppleIdentityToken = async (identityToken: string) => {
  const decoded = jwt.decode(identityToken, {complete: true});
  if (!decoded || typeof decoded === 'string') {
    throw new AppError('Invalid Apple sign-in token.', 401);
  }
  const kid = String(decoded.header.kid || '');
  let keys = await loadAppleKeys();
  let jwk = keys.find(key => key.kid === kid);
  if (!jwk) {
    cachedKeys = null;
    keys = await loadAppleKeys();
    jwk = keys.find(key => key.kid === kid);
  }
  if (!jwk) {
    throw new AppError('Invalid Apple sign-in token.', 401);
  }

  let payload: jwt.JwtPayload;
  try {
    const key = crypto.createPublicKey({key: jwk as crypto.JsonWebKey, format: 'jwk'});
    payload = jwt.verify(identityToken, key, {
      algorithms: ['RS256'],
      issuer: APPLE_ISSUER,
      audience: APPLE_AUDIENCE,
    }) as jwt.JwtPayload;
  } catch {
    throw new AppError('Invalid Apple sign-in token.', 401);
  }

  const sub = String(payload.sub || '').trim();
  if (!sub) {
    throw new AppError('Invalid Apple sign-in token.', 401);
  }
  return {
    sub,
    email: String(payload.email || '').trim().toLowerCase(),
  };
};
