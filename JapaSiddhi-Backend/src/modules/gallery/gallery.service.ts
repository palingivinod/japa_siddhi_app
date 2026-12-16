import {randomUUID} from 'crypto';

import {
  deleteLocalUploadQuietly,
  deleteStoragePathQuietly,
  isFirebaseStorageReady,
  readStorageJson,
  storagePathFromDownloadUrl,
  uploadFileToFirebase,
  writeStorageJson,
} from '../../firebase/firebaseStorage';

const INDEX_PATH = 'gallery/index.json';

export type GalleryKind = 'image' | 'video' | 'audio';

export type GalleryCategory = {
  id: string;
  title: string;
  description: string;
  iconUrl: string;
  imageUrl: string;
  createdAt: string;
};

export type GalleryPost = {
  id: string;
  categoryId: string;
  kind: GalleryKind;
  mediaUrl: string;
  title: string;
  description: string;
  linkUrl: string;
  linkLabel: string;
  createdAt: string;
};

export type GalleryCatalog = {
  updatedAt: string;
  indexUrl?: string;
  categories: GalleryCategory[];
  posts: GalleryPost[];
};

const fail = (message: string, statusCode = 400) => {
  const error: any = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const text = (value: unknown) => String(value ?? '').trim();

const normalizeLink = (value: unknown) => {
  const raw = text(value);
  if (!raw) {
    return '';
  }
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  return `https://${raw}`;
};

const emptyCatalog = (): GalleryCatalog => ({
  updatedAt: new Date().toISOString(),
  categories: [],
  posts: [],
});

const assertStorage = () => {
  if (!isFirebaseStorageReady()) {
    throw fail(
      'Firebase Storage is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_* keys) on Render.',
      503,
    );
  }
};

const normalizeCatalog = (raw: any): GalleryCatalog => {
  const categories = Array.isArray(raw?.categories) ? raw.categories : [];
  const posts = Array.isArray(raw?.posts) ? raw.posts : [];
  return {
    updatedAt: text(raw?.updatedAt) || new Date().toISOString(),
    categories: categories.map((item: any) => ({
      id: text(item?.id),
      title: text(item?.title),
      description: text(item?.description),
      iconUrl: text(item?.iconUrl),
      imageUrl: text(item?.imageUrl),
      createdAt: text(item?.createdAt) || new Date().toISOString(),
    })),
    posts: posts.map((item: any) => ({
      id: text(item?.id),
      categoryId: text(item?.categoryId),
      kind:
        item?.kind === 'video' || item?.kind === 'audio' ? item.kind : 'image',
      mediaUrl: text(item?.mediaUrl),
      title: text(item?.title),
      description: text(item?.description),
      linkUrl: normalizeLink(item?.linkUrl),
      linkLabel: text(item?.linkLabel),
      createdAt: text(item?.createdAt) || new Date().toISOString(),
    })),
  };
};

export const loadGalleryCatalog = async (): Promise<GalleryCatalog> => {
  assertStorage();
  const {data, url} = await readStorageJson<GalleryCatalog>(INDEX_PATH);
  const catalog = data ? normalizeCatalog(data) : emptyCatalog();
  return {...catalog, indexUrl: url || undefined};
};

const saveGalleryCatalog = async (catalog: GalleryCatalog) => {
  const payload = {
    updatedAt: new Date().toISOString(),
    categories: catalog.categories,
    posts: catalog.posts,
  };
  const indexUrl = await writeStorageJson(INDEX_PATH, payload);
  return {...payload, indexUrl};
};

const deleteUrlQuietly = async (url: string) => {
  const pathName = storagePathFromDownloadUrl(url);
  if (pathName) {
    await deleteStoragePathQuietly(pathName);
  }
};

const uploadGalleryFile = async (opts: {
  localPath: string;
  filename: string;
  contentType?: string;
}) => {
  const url = await uploadFileToFirebase({
    localPath: opts.localPath,
    filename: opts.filename,
    folder: 'gallery',
    contentType: opts.contentType,
  });
  deleteLocalUploadQuietly(opts.localPath);
  return url;
};

export const createGalleryCategory = async (opts: {
  title?: string;
  description?: string;
  iconFile?: Express.Multer.File;
  imageFile?: Express.Multer.File;
}) => {
  assertStorage();
  const title = text(opts.title);
  const description = text(opts.description);
  if (!title && !description && !opts.iconFile && !opts.imageFile) {
    throw fail('Add a title, description, icon, or image for this category.');
  }

  const id = randomUUID();
  let iconUrl = '';
  let imageUrl = '';

  if (opts.iconFile?.path) {
    iconUrl = await uploadGalleryFile({
      localPath: opts.iconFile.path,
      filename: `categories/${id}/icon-${opts.iconFile.filename}`,
      contentType: opts.iconFile.mimetype,
    });
  }
  if (opts.imageFile?.path) {
    imageUrl = await uploadGalleryFile({
      localPath: opts.imageFile.path,
      filename: `categories/${id}/image-${opts.imageFile.filename}`,
      contentType: opts.imageFile.mimetype,
    });
  }

  const catalog = await loadGalleryCatalog();
  const category: GalleryCategory = {
    id,
    title,
    description,
    iconUrl,
    imageUrl,
    createdAt: new Date().toISOString(),
  };
  catalog.categories = [category, ...catalog.categories];
  const saved = await saveGalleryCatalog(catalog);
  return {category, catalog: saved};
};

export const deleteGalleryCategory = async (categoryId: string) => {
  assertStorage();
  const id = text(categoryId);
  const catalog = await loadGalleryCatalog();
  const category = catalog.categories.find(item => item.id === id);
  if (!category) {
    throw fail('Category not found.', 404);
  }
  const posts = catalog.posts.filter(item => item.categoryId === id);
  await deleteUrlQuietly(category.iconUrl);
  await deleteUrlQuietly(category.imageUrl);
  for (const post of posts) {
    await deleteUrlQuietly(post.mediaUrl);
  }
  catalog.categories = catalog.categories.filter(item => item.id !== id);
  catalog.posts = catalog.posts.filter(item => item.categoryId !== id);
  return saveGalleryCatalog(catalog);
};

const kindFromMime = (mime: string, requested: string): GalleryKind => {
  const type = String(mime || '').toLowerCase();
  if (type.startsWith('video/')) {
    return 'video';
  }
  if (type.startsWith('audio/')) {
    return 'audio';
  }
  if (type.startsWith('image/')) {
    return 'image';
  }
  if (requested === 'video' || requested === 'audio' || requested === 'image') {
    return requested;
  }
  throw fail('Choose an image, video, or audio file.');
};

export const createGalleryPost = async (opts: {
  categoryId?: string;
  title?: string;
  description?: string;
  linkUrl?: string;
  linkLabel?: string;
  kind?: string;
  file?: Express.Multer.File;
}) => {
  assertStorage();
  const categoryId = text(opts.categoryId);
  const file = opts.file;
  if (!categoryId) {
    throw fail('Choose a category.');
  }
  if (!file?.path) {
    throw fail('Choose an image, video, or audio file.');
  }

  const catalog = await loadGalleryCatalog();
  if (!catalog.categories.some(item => item.id === categoryId)) {
    deleteLocalUploadQuietly(file.path);
    throw fail('Category not found.', 404);
  }

  const kind = kindFromMime(file.mimetype, text(opts.kind));
  const id = randomUUID();
  const mediaUrl = await uploadGalleryFile({
    localPath: file.path,
    filename: `posts/${id}/${file.filename}`,
    contentType: file.mimetype,
  });

  const post: GalleryPost = {
    id,
    categoryId,
    kind,
    mediaUrl,
    title: text(opts.title),
    description: text(opts.description),
    linkUrl: normalizeLink(opts.linkUrl),
    linkLabel: normalizeLink(opts.linkUrl) ? text(opts.linkLabel) : '',
    createdAt: new Date().toISOString(),
  };
  catalog.posts = [post, ...catalog.posts];
  const saved = await saveGalleryCatalog(catalog);
  return {post, catalog: saved};
};

export const updateGalleryPost = async (opts: {
  postId?: string;
  title?: string;
  description?: string;
  linkUrl?: string;
  linkLabel?: string;
  kind?: string;
  file?: Express.Multer.File;
}) => {
  assertStorage();
  const id = text(opts.postId);
  const catalog = await loadGalleryCatalog();
  const index = catalog.posts.findIndex(item => item.id === id);
  if (index < 0) {
    if (opts.file?.path) {
      deleteLocalUploadQuietly(opts.file.path);
    }
    throw fail('Post not found.', 404);
  }

  const current = catalog.posts[index];
  let mediaUrl = current.mediaUrl;
  let kind = current.kind;
  if (opts.file?.path) {
    kind = kindFromMime(opts.file.mimetype, text(opts.kind) || current.kind);
    mediaUrl = await uploadGalleryFile({
      localPath: opts.file.path,
      filename: `posts/${id}/${opts.file.filename}`,
      contentType: opts.file.mimetype,
    });
    await deleteUrlQuietly(current.mediaUrl);
  }

  const post: GalleryPost = {
    ...current,
    kind,
    mediaUrl,
    title: text(opts.title),
    description: text(opts.description),
    linkUrl: normalizeLink(opts.linkUrl),
    linkLabel: normalizeLink(opts.linkUrl) ? text(opts.linkLabel) : '',
  };
  catalog.posts[index] = post;
  const saved = await saveGalleryCatalog(catalog);
  return {post, catalog: saved};
};

export const deleteGalleryPost = async (postId: string) => {
  assertStorage();
  const id = text(postId);
  const catalog = await loadGalleryCatalog();
  const post = catalog.posts.find(item => item.id === id);
  if (!post) {
    throw fail('Post not found.', 404);
  }
  await deleteUrlQuietly(post.mediaUrl);
  catalog.posts = catalog.posts.filter(item => item.id !== id);
  return saveGalleryCatalog(catalog);
};
