import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import {NextFunction, Request, RequestHandler, Response} from 'express';

import environment from '../config/environment';
import apiResponse from '../utils/apiResponse';

const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const VIDEO_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-m4v',
  'video/webm',
  'video/3gpp',
  'video/3gpp2',
]);

const AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
]);

const DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'application/rtf',
  'text/rtf',
  'application/octet-stream',
]);

const LOCAL_UPLOADS = path.join(process.cwd(), 'uploads');

const canUseDir = (dir: string): boolean => {
  try {
    fs.mkdirSync(dir, {recursive: true});
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * Prefer UPLOAD_PATH (e.g. /var/data/uploads on Render Disk).
 * If that path is not writable yet (disk missing / wrong mount), fall back
 * so the server still boots instead of crashing with EACCES.
 */
const resolveUploadsRoot = (): string => {
  const configured = String(environment.UPLOAD_PATH || 'uploads').trim();
  const preferred = path.isAbsolute(configured)
    ? configured
    : path.join(process.cwd(), configured);

  if (canUseDir(preferred)) {
    if (preferred !== LOCAL_UPLOADS) {
      console.log(`Uploads directory: ${preferred}`);
    }
    return preferred;
  }

  console.warn(
    `UPLOAD_PATH "${preferred}" is not writable (EACCES). ` +
      'On Render, attach a Disk with Mount Path /var/data, then set ' +
      'UPLOAD_PATH=/var/data/uploads. Falling back to local ./uploads for now.',
  );
  canUseDir(LOCAL_UPLOADS);
  return LOCAL_UPLOADS;
};

export const uploadsRoot = resolveUploadsRoot();

const profileDir = path.join(uploadsRoot, 'profiles');
const feedbackDir = path.join(uploadsRoot, 'feedback');
const supportDir = path.join(uploadsRoot, 'support');
const rewardsDir = path.join(uploadsRoot, 'rewards');
const notifyDir = path.join(uploadsRoot, 'notifications');
const todosDir = path.join(uploadsRoot, 'todos');

const ensureDir = (dir: string) => {
  fs.mkdirSync(dir, {recursive: true});
};

// Best-effort at boot; real ensure happens again in multer destination.
try {
  ensureDir(profileDir);
  ensureDir(feedbackDir);
  ensureDir(supportDir);
  ensureDir(rewardsDir);
  ensureDir(notifyDir);
  ensureDir(todosDir);
} catch (error) {
  console.warn('Could not pre-create upload subfolders:', error);
}

const makeFilename = (file: Express.Multer.File, fallbackExt: string) => {
  const originalExt = path.extname(file.originalname || '').toLowerCase();
  let ext = originalExt;
  if (!ext || ext.length > 8) {
    if (file.mimetype === 'image/png') {
      ext = '.png';
    } else if (file.mimetype === 'image/webp') {
      ext = '.webp';
    } else if (file.mimetype === 'video/webm') {
      ext = '.webm';
    } else if (file.mimetype === 'video/quicktime') {
      ext = '.mov';
    } else if (file.mimetype.startsWith('video/')) {
      ext = '.mp4';
    } else if (
      file.mimetype === 'audio/mpeg' ||
      file.mimetype === 'audio/mp3'
    ) {
      ext = '.mp3';
    } else if (
      file.mimetype === 'audio/mp4' ||
      file.mimetype === 'audio/m4a' ||
      file.mimetype === 'audio/x-m4a'
    ) {
      ext = '.m4a';
    } else if (file.mimetype === 'audio/wav' || file.mimetype === 'audio/x-wav') {
      ext = '.wav';
    } else if (file.mimetype.startsWith('audio/')) {
      ext = '.mp3';
    } else {
      ext = fallbackExt;
    }
  }
  return `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
};

const diskDestination = (dir: string) =>
  (_req: Request, _file: Express.Multer.File, cb: (error: Error | null, destination: string) => void) => {
    try {
      ensureDir(dir);
      cb(null, dir);
    } catch (error: any) {
      cb(error, dir);
    }
  };

const profileStorage = multer.diskStorage({
  destination: diskDestination(profileDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.jpg')),
});

const feedbackStorage = multer.diskStorage({
  destination: diskDestination(feedbackDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.mp4')),
});

const supportStorage = multer.diskStorage({
  destination: diskDestination(supportDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.jpg')),
});

const rewardStorage = multer.diskStorage({
  destination: diskDestination(rewardsDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.jpg')),
});

const notifyStorage = multer.diskStorage({
  destination: diskDestination(notifyDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.jpg')),
});

const profileUploader = multer({
  storage: profileStorage,
  limits: {fileSize: 5 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only JPEG, PNG, or WebP images are allowed'));
  },
});

const feedbackUploader = multer({
  storage: feedbackStorage,
  limits: {fileSize: 40 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (VIDEO_TYPES.has(file.mimetype) || IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only MP4/MOV/WebM video (or image) is allowed for feedback'));
  },
});

const supportUploader = multer({
  storage: supportStorage,
  limits: {fileSize: 8 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only JPEG, PNG, or WebP screenshots are allowed'));
  },
});

const wrapUpload =
  (middleware: RequestHandler, tooLargeMessage: string) =>
  (req: Request, res: Response, next: NextFunction) => {
    middleware(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return apiResponse.error(res, tooLargeMessage, 400);
        }
        return apiResponse.error(res, err.message, 400);
      }
      const message = err instanceof Error ? err.message : '';
      return apiResponse.error(res, message || 'Could not upload file', 400);
    });
  };

export const handleProfilePhotoUpload = wrapUpload(
  profileUploader.single('photo'),
  'Photo must be 5 MB or smaller',
);

export const handleFeedbackVideoUpload = wrapUpload(
  feedbackUploader.single('video'),
  'Feedback video must be 40 MB or smaller',
);

export const handleSupportScreenshotUpload = wrapUpload(
  supportUploader.single('screenshot'),
  'Screenshot must be 8 MB or smaller',
);

const rewardUploader = multer({
  storage: rewardStorage,
  limits: {fileSize: 8 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only JPEG, PNG, or WebP reward images are allowed'));
  },
});

const notifyUploader = multer({
  storage: notifyStorage,
  limits: {fileSize: 8 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only JPEG, PNG, or WebP notification images are allowed'));
  },
});

const notifyVideoStorage = multer.diskStorage({
  destination: diskDestination(notifyDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.mp4')),
});

const notifyVideoUploader = multer({
  storage: notifyVideoStorage,
  limits: {fileSize: 40 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (VIDEO_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only MP4/MOV/WebM notification videos are allowed'));
  },
});

export const handleRewardImageUpload = wrapUpload(
  rewardUploader.single('image'),
  'Reward image must be 8 MB or smaller',
);

export const handleNotifyImageUpload = wrapUpload(
  notifyUploader.single('image'),
  'Notification image must be 8 MB or smaller',
);

export const handleNotifyVideoUpload = wrapUpload(
  notifyVideoUploader.single('video'),
  'Notification video must be 40 MB or smaller',
);

const notifyAudioStorage = multer.diskStorage({
  destination: diskDestination(notifyDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.mp3')),
});

const notifyAudioUploader = multer({
  storage: notifyAudioStorage,
  limits: {fileSize: 20 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (AUDIO_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only MP3/M4A/AAC/WAV audio is allowed'));
  },
});

export const handleNotifyAudioUpload = wrapUpload(
  notifyAudioUploader.single('audio'),
  'Notification audio must be 20 MB or smaller',
);

const todoAudioStorage = multer.diskStorage({
  destination: diskDestination(todosDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.m4a')),
});

const todoAudioUploader = multer({
  storage: todoAudioStorage,
  limits: {fileSize: 20 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (AUDIO_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only MP3/M4A/AAC/WAV audio is allowed'));
  },
});

export const handleTodoAudioUpload = wrapUpload(
  todoAudioUploader.single('audio'),
  'Todo audio must be 20 MB or smaller',
);

const galleryDir = path.join(uploadsRoot, 'gallery');
try {
  ensureDir(galleryDir);
} catch (error) {
  console.warn('Could not pre-create gallery upload folder:', error);
}

const galleryImageStorage = multer.diskStorage({
  destination: diskDestination(galleryDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.jpg')),
});

const galleryMediaStorage = multer.diskStorage({
  destination: diskDestination(galleryDir),
  filename: (_req, file, cb) => cb(null, makeFilename(file, '.bin')),
});

const galleryCategoryUploader = multer({
  storage: galleryImageStorage,
  limits: {fileSize: 8 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new Error('Only JPEG, PNG, or WebP gallery images are allowed'));
  },
});

const galleryPostUploader = multer({
  storage: galleryMediaStorage,
  limits: {fileSize: 40 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    if (
      IMAGE_TYPES.has(file.mimetype) ||
      VIDEO_TYPES.has(file.mimetype) ||
      AUDIO_TYPES.has(file.mimetype) ||
      DOCUMENT_TYPES.has(file.mimetype)
    ) {
      cb(null, true);
      return;
    }
    cb(new Error('Gallery posts allow a photo, video, audio, or document file'));
  },
});

export const handleGalleryCategoryUpload = wrapUpload(
  galleryCategoryUploader.fields([
    {name: 'icon', maxCount: 1},
    {name: 'image', maxCount: 1},
  ]),
  'Gallery category image must be 8 MB or smaller',
);

export const handleGalleryPostUpload = wrapUpload(
  galleryPostUploader.fields([
    {name: 'files', maxCount: 20},
    {name: 'media', maxCount: 1},
    {name: 'documents', maxCount: 10},
  ]),
  'Gallery post must be 40 MB or smaller',
);

export const publicPhotoPath = (filename: string) =>
  `/uploads/profiles/${filename}`;

export const publicFeedbackPath = (filename: string) =>
  `/uploads/feedback/${filename}`;

export const publicSupportPath = (filename: string) =>
  `/uploads/support/${filename}`;

export const publicRewardPath = (filename: string) =>
  `/uploads/rewards/${filename}`;

export const publicNotifyPath = (filename: string) =>
  `/uploads/notifications/${filename}`;

export const publicTodoAudioPath = (filename: string) =>
  `/uploads/todos/${filename}`;
