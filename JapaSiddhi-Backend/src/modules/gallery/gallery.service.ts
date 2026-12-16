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

export type GalleryKind = 'image' | 'video' | 'audio' | 'link' | 'document';

export type GalleryFileKind = 'image' | 'video' | 'audio' | 'document';

export type GalleryFile = {
  kind: GalleryFileKind;
  url: string;
  fileName: string;
  mimeType: string;
};

export type GalleryLink = {
  url: string;
  label: string;
};

export type GalleryCategory = {
  id: string;
  parentId: string;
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
  files: GalleryFile[];
  links: GalleryLink[];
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

const parseJson = (value: unknown) => {
  if (Array.isArray(value)) {
    return value;
  }
  const raw = text(value);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const normalizeLinks = (
  rawLinks: unknown,
  linkUrl?: unknown,
  linkLabel?: unknown,
): GalleryLink[] => {
  const fromList = parseJson(rawLinks)
    .map((item: any) => ({
      url: normalizeLink(item?.url ?? item?.linkUrl),
      label: text(item?.label ?? item?.linkLabel),
    }))
    .filter(item => item.url);
  if (fromList.length) {
    return fromList;
  }
  const url = normalizeLink(linkUrl);
  if (!url) {
    return [];
  }
  return [{url, label: text(linkLabel)}];
};

const fileKind = (value: unknown, mediaUrl = ''): GalleryFileKind | '' => {
  if (value === 'image' || value === 'video' || value === 'audio' || value === 'document') {
    return value;
  }
  return mediaUrl ? 'image' : '';
};

const normalizeFiles = (item: any): GalleryFile[] => {
  const listed = Array.isArray(item?.files) ? item.files : [];
  const files = listed
    .map((file: any) => {
      const url = text(file?.url);
      const kind = fileKind(file?.kind, url);
      if (!url || !kind) {
        return null;
      }
      return {
        kind,
        url,
        fileName: text(file?.fileName) || kind,
        mimeType: text(file?.mimeType),
      };
    })
    .filter(Boolean) as GalleryFile[];
  if (files.length) {
    return files;
  }
  const mediaUrl = text(item?.mediaUrl);
  const kind = fileKind(item?.kind, mediaUrl);
  if (!mediaUrl || !kind) {
    return [];
  }
  return [
    {
      kind,
      url: mediaUrl,
      fileName: kind,
      mimeType: '',
    },
  ];
};

const primaryFromFiles = (
  files: GalleryFile[],
  _links: GalleryLink[],
): {kind: GalleryKind; mediaUrl: string} => {
  const media = files.find(
    file => file.kind === 'image' || file.kind === 'video' || file.kind === 'audio',
  );
  if (media) {
    return {kind: media.kind, mediaUrl: media.url};
  }
  if (files.some(file => file.kind === 'document')) {
    return {kind: 'document', mediaUrl: ''};
  }
  return {kind: 'link', mediaUrl: ''};
};

const postFileUrls = (post: GalleryPost) => {
  const urls = new Set<string>();
  if (post.mediaUrl) {
    urls.add(post.mediaUrl);
  }
  for (const file of post.files || []) {
    if (file.url) {
      urls.add(file.url);
    }
  }
  return [...urls];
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
      parentId: text(item?.parentId),
      title: text(item?.title),
      description: text(item?.description),
      iconUrl: text(item?.iconUrl),
      imageUrl: text(item?.imageUrl),
      createdAt: text(item?.createdAt) || new Date().toISOString(),
    })),
    posts: posts.map((item: any) => {
      const files = normalizeFiles(item);
      const links = normalizeLinks(item?.links, item?.linkUrl, item?.linkLabel);
      const primary = primaryFromFiles(files, links);
      return {
        id: text(item?.id),
        categoryId: text(item?.categoryId),
        kind: primary.kind,
        mediaUrl: primary.mediaUrl,
        title: text(item?.title),
        description: text(item?.description),
        linkUrl: links[0]?.url || '',
        linkLabel: links[0]?.label || '',
        files,
        links,
        createdAt: text(item?.createdAt) || new Date().toISOString(),
      };
    }),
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
  parentId?: string;
  iconFile?: Express.Multer.File;
  imageFile?: Express.Multer.File;
}) => {
  assertStorage();
  const title = text(opts.title);
  const description = text(opts.description);
  const parentId = text(opts.parentId);
  if (!title && !description && !opts.iconFile && !opts.imageFile) {
    throw fail('Add a title, description, icon, or image for this category.');
  }

  const existing = await loadGalleryCatalog();
  if (parentId) {
    const parent = existing.categories.find(item => item.id === parentId);
    if (!parent) {
      throw fail('Category not found.', 404);
    }
    if (parent.parentId) {
      throw fail('A subcategory cannot hold another subcategory.');
    }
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
  if (parentId) {
    const parent = catalog.categories.find(item => item.id === parentId);
    if (!parent) {
      throw fail('Category not found.', 404);
    }
    if (parent.parentId) {
      throw fail('A subcategory cannot hold another subcategory.');
    }
  }

  const category: GalleryCategory = {
    id,
    parentId,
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

  const removeIds = new Set<string>([id]);
  if (!category.parentId) {
    for (const item of catalog.categories) {
      if (item.parentId === id) {
        removeIds.add(item.id);
      }
    }
  }

  for (const item of catalog.categories) {
    if (!removeIds.has(item.id)) {
      continue;
    }
    await deleteUrlQuietly(item.iconUrl);
    await deleteUrlQuietly(item.imageUrl);
  }
  for (const post of catalog.posts) {
    if (!removeIds.has(post.categoryId)) {
      continue;
    }
    for (const url of postFileUrls(post)) {
      await deleteUrlQuietly(url);
    }
  }

  catalog.categories = catalog.categories.filter(item => !removeIds.has(item.id));
  catalog.posts = catalog.posts.filter(item => !removeIds.has(item.categoryId));
  return saveGalleryCatalog(catalog);
};

const DOCUMENT_EXT = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|rtf)$/i;

const kindFromMime = (
  mime: string,
  requested: string,
  fileName = '',
): GalleryFileKind => {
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
  if (
    type === 'application/pdf' ||
    type.includes('officedocument') ||
    type.includes('msword') ||
    type.includes('ms-excel') ||
    type.includes('ms-powerpoint') ||
    type === 'text/plain' ||
    type === 'application/rtf' ||
    DOCUMENT_EXT.test(fileName)
  ) {
    return 'document';
  }
  if (
    requested === 'video' ||
    requested === 'audio' ||
    requested === 'image' ||
    requested === 'document'
  ) {
    return requested;
  }
  throw fail('Choose a photo, video, audio, or document file.');
};

const uploadPostFiles = async (
  postId: string,
  files: Express.Multer.File[],
  kinds: string[],
) => {
  const uploaded: GalleryFile[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file?.path) {
      continue;
    }
    const kind = kindFromMime(
      file.mimetype,
      text(kinds[index]),
      file.originalname || file.filename,
    );
    const url = await uploadGalleryFile({
      localPath: file.path,
      filename: `posts/${postId}/${file.filename}`,
      contentType: file.mimetype,
    });
    uploaded.push({
      kind,
      url,
      fileName: text(file.originalname) || file.filename,
      mimeType: text(file.mimetype),
    });
  }
  return uploaded;
};

const discardLocalFiles = (files: Express.Multer.File[]) => {
  for (const file of files) {
    if (file?.path) {
      deleteLocalUploadQuietly(file.path);
    }
  }
};

export const createGalleryPost = async (opts: {
  categoryId?: string;
  title?: string;
  description?: string;
  linkUrl?: string;
  linkLabel?: string;
  links?: unknown;
  kind?: string;
  kinds?: unknown;
  file?: Express.Multer.File;
  files?: Express.Multer.File[];
}) => {
  assertStorage();
  const categoryId = text(opts.categoryId);
  const incoming = [
    ...(opts.files || []),
    ...(opts.file?.path ? [opts.file] : []),
  ];
  const title = text(opts.title);
  const description = text(opts.description);
  const links = normalizeLinks(opts.links, opts.linkUrl, opts.linkLabel);
  if (!categoryId) {
    discardLocalFiles(incoming);
    throw fail('Choose a category.');
  }
  if (!incoming.length && !title && !description && !links.length) {
    throw fail('Add a title, description, link, photo, video, audio, or document.');
  }

  const catalog = await loadGalleryCatalog();
  if (!catalog.categories.some(item => item.id === categoryId)) {
    discardLocalFiles(incoming);
    throw fail('Category not found.', 404);
  }

  const id = randomUUID();
  const kinds = parseJson(opts.kinds).map((item: unknown) => text(item));
  if (!kinds.length && opts.kind) {
    kinds.push(text(opts.kind));
  }
  const files = await uploadPostFiles(id, incoming, kinds);
  const primary = primaryFromFiles(files, links);

  const post: GalleryPost = {
    id,
    categoryId,
    kind: primary.kind,
    mediaUrl: primary.mediaUrl,
    title,
    description,
    linkUrl: links[0]?.url || '',
    linkLabel: links[0]?.label || '',
    files,
    links,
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
  links?: unknown;
  kind?: string;
  kinds?: unknown;
  file?: Express.Multer.File;
  files?: Express.Multer.File[];
  removeUrls?: unknown;
}) => {
  assertStorage();
  const id = text(opts.postId);
  const incoming = [
    ...(opts.files || []),
    ...(opts.file?.path ? [opts.file] : []),
  ];
  const catalog = await loadGalleryCatalog();
  const index = catalog.posts.findIndex(item => item.id === id);
  if (index < 0) {
    discardLocalFiles(incoming);
    throw fail('Post not found.', 404);
  }

  const current = catalog.posts[index];
  const removeUrls = new Set(
    parseJson(opts.removeUrls).map((item: unknown) => text(item)).filter(Boolean),
  );
  const kept = (current.files || []).filter(file => {
    if (!removeUrls.has(file.url)) {
      return true;
    }
    return false;
  });
  for (const url of removeUrls) {
    await deleteUrlQuietly(url);
  }

  const kinds = parseJson(opts.kinds).map((item: unknown) => text(item));
  if (!kinds.length && opts.kind) {
    kinds.push(text(opts.kind));
  }
  const added = await uploadPostFiles(id, incoming, kinds);
  const files = [...kept, ...added];
  const links =
    opts.links !== undefined || opts.linkUrl !== undefined
      ? normalizeLinks(opts.links, opts.linkUrl, opts.linkLabel)
      : current.links || [];
  const primary = primaryFromFiles(files, links);

  const post: GalleryPost = {
    ...current,
    kind: primary.kind,
    mediaUrl: primary.mediaUrl,
    title: text(opts.title),
    description: text(opts.description),
    linkUrl: links[0]?.url || '',
    linkLabel: links[0]?.label || '',
    files,
    links,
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
  for (const url of postFileUrls(post)) {
    await deleteUrlQuietly(url);
  }
  catalog.posts = catalog.posts.filter(item => item.id !== id);
  return saveGalleryCatalog(catalog);
};
