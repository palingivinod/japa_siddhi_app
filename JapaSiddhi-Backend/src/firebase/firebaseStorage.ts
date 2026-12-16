import fs from 'fs';
import path from 'path';
import {randomUUID} from 'crypto';

import {admin, isFirebaseReady} from './firebase';

const DEFAULT_BUCKET = 'japa-siddhi-a1626.firebasestorage.app';

const resolveBucketName = () =>
  String(process.env.FIREBASE_STORAGE_BUCKET || DEFAULT_BUCKET).trim() ||
  DEFAULT_BUCKET;

export const isFirebaseStorageReady = () => isFirebaseReady();

type UploadFolder =
  | 'notifications'
  | 'feedback'
  | 'support'
  | 'rewards'
  | 'gallery';

const bucketRef = () => admin.storage().bucket(resolveBucketName());

export const firebaseDownloadUrl = (destination: string, token: string) => {
  const encoded = encodeURIComponent(destination);
  return `https://firebasestorage.googleapis.com/v0/b/${resolveBucketName()}/o/${encoded}?alt=media&token=${token}`;
};

export const storagePathFromDownloadUrl = (url: string): string | null => {
  const raw = String(url || '').trim();
  const match = raw.match(/\/o\/([^?]+)/);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};

export const readStorageJson = async <T>(
  destination: string,
): Promise<{data: T | null; url: string | null}> => {
  if (!isFirebaseReady()) {
    throw new Error(
      'Firebase Admin is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_* keys) on Render.',
    );
  }
  const file = bucketRef().file(destination);
  const [exists] = await file.exists();
  if (!exists) {
    return {data: null, url: null};
  }
  const [buf] = await file.download();
  const [meta] = await file.getMetadata();
  const token = String(
    (meta as any)?.metadata?.firebaseStorageDownloadTokens || '',
  )
    .split(',')[0]
    .trim();
  let data: T | null = null;
  try {
    data = JSON.parse(buf.toString('utf8')) as T;
  } catch {
    data = null;
  }
  return {
    data,
    url: token ? firebaseDownloadUrl(destination, token) : null,
  };
};

export const writeStorageJson = async (
  destination: string,
  data: unknown,
): Promise<string> => {
  if (!isFirebaseReady()) {
    throw new Error(
      'Firebase Admin is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_* keys) on Render.',
    );
  }
  const file = bucketRef().file(destination);
  let token: string = randomUUID();
  try {
    const [exists] = await file.exists();
    if (exists) {
      const [meta] = await file.getMetadata();
      const existing = String(
        (meta as any)?.metadata?.firebaseStorageDownloadTokens || '',
      )
        .split(',')[0]
        .trim();
      if (existing) {
        token = existing;
      }
    }
  } catch {
    // Keep a fresh token if metadata cannot be read.
  }
  await file.save(JSON.stringify(data), {
    contentType: 'application/json; charset=utf-8',
    resumable: false,
    metadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'no-cache',
      metadata: {
        firebaseStorageDownloadTokens: token,
      },
    },
  });
  return firebaseDownloadUrl(destination, token);
};

export const deleteStoragePathQuietly = async (destination: string) => {
  const pathName = String(destination || '').trim();
  if (!pathName || !isFirebaseReady()) {
    return;
  }
  try {
    await bucketRef().file(pathName).delete({ignoreNotFound: true});
  } catch {
    // ignore
  }
};

/**
 * Upload a local file to Firebase Storage and return a durable public
 * download URL (survives Render redeploys).
 */
export const uploadFileToFirebase = async (opts: {
  localPath: string;
  filename: string;
  folder: UploadFolder;
  contentType?: string;
}): Promise<string> => {
  if (!isFirebaseReady()) {
    throw new Error(
      'Firebase Admin is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_* keys) on Render.',
    );
  }

  const localPath = String(opts.localPath || '').trim();
  if (!localPath || !fs.existsSync(localPath)) {
    throw new Error('Upload file is missing on disk.');
  }

  const folder = String(opts.folder || 'notifications').trim() || 'notifications';
  const filename =
    String(opts.filename || path.basename(localPath)).trim() ||
    `file-${Date.now()}`;
  const destination = `${folder}/${filename}`.replace(/\\/g, '/');
  const token = randomUUID();
  const contentType =
    String(opts.contentType || '').trim() || 'application/octet-stream';

  const bucket = admin.storage().bucket(resolveBucketName());
  await bucket.upload(localPath, {
    destination,
    metadata: {
      contentType,
      metadata: {
        firebaseStorageDownloadTokens: token,
      },
      cacheControl: 'public,max-age=31536000',
    },
    resumable: false,
  });

  const encoded = encodeURIComponent(destination);
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encoded}?alt=media&token=${token}`;
};

/** @deprecated Prefer uploadFileToFirebase({ folder: 'notifications', ... }) */
export const uploadNotifyFileToFirebase = async (opts: {
  localPath: string;
  filename: string;
  contentType?: string;
}): Promise<string> =>
  uploadFileToFirebase({
    ...opts,
    folder: 'notifications',
  });

/** Best-effort delete of the ephemeral local copy after a successful cloud upload. */
export const deleteLocalUploadQuietly = (localPath: string) => {
  try {
    if (localPath && fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } catch {
    // ignore
  }
};
