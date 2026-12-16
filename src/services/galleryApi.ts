import AsyncStorage from '@react-native-async-storage/async-storage';

import apiService from './apiService';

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
  updatedAt?: string;
  indexUrl?: string;
  categories: GalleryCategory[];
  posts: GalleryPost[];
};

const INDEX_URL_KEY = 'gallery_index_url_v1';

const emptyCatalog = (): GalleryCatalog => ({
  categories: [],
  posts: [],
});

const asCatalog = (raw: any): GalleryCatalog => ({
  updatedAt: raw?.updatedAt,
  indexUrl: raw?.indexUrl,
  categories: Array.isArray(raw?.categories)
    ? raw.categories.map((item: any) => ({
        ...item,
        parentId: String(item?.parentId || '').trim(),
      }))
    : [],
  posts: Array.isArray(raw?.posts) ? raw.posts.map(normalizePost) : [],
});

const fileKindOf = (value: unknown, url: string): GalleryFileKind | '' => {
  if (
    value === 'image' ||
    value === 'video' ||
    value === 'audio' ||
    value === 'document'
  ) {
    return value;
  }
  return url ? 'image' : '';
};

const normalizePost = (item: any): GalleryPost => {
  const listed = Array.isArray(item?.files) ? item.files : [];
  let files: GalleryFile[] = listed
    .map((file: any) => {
      const url = String(file?.url || '').trim();
      const kind = fileKindOf(file?.kind, url);
      if (!url || !kind) {
        return null;
      }
      return {
        kind,
        url,
        fileName: String(file?.fileName || kind).trim() || kind,
        mimeType: String(file?.mimeType || '').trim(),
      };
    })
    .filter(Boolean) as GalleryFile[];
  const mediaUrl = String(item?.mediaUrl || '').trim();
  if (!files.length && mediaUrl) {
    const kind = fileKindOf(item?.kind, mediaUrl) || 'image';
    files = [{kind, url: mediaUrl, fileName: kind, mimeType: ''}];
  }
  const listedLinks = Array.isArray(item?.links) ? item.links : [];
  let links: GalleryLink[] = listedLinks
    .map((link: any) => ({
      url: String(link?.url || link?.linkUrl || '').trim(),
      label: String(link?.label || link?.linkLabel || '').trim(),
    }))
    .filter((link: GalleryLink) => link.url);
  const linkUrl = String(item?.linkUrl || '').trim();
  if (!links.length && linkUrl) {
    links = [{url: linkUrl, label: String(item?.linkLabel || '').trim()}];
  }
  const media = files.find(
    file => file.kind === 'image' || file.kind === 'video' || file.kind === 'audio',
  );
  const kind: GalleryKind = media
    ? media.kind
    : files.some(file => file.kind === 'document')
      ? 'document'
      : 'link';
  return {
    id: String(item?.id || ''),
    categoryId: String(item?.categoryId || ''),
    kind,
    mediaUrl: media?.url || '',
    title: String(item?.title || '').trim(),
    description: String(item?.description || '').trim(),
    linkUrl: links[0]?.url || '',
    linkLabel: links[0]?.label || '',
    files,
    links,
    createdAt: String(item?.createdAt || ''),
  };
};

const rememberIndexUrl = async (url?: string) => {
  const next = String(url || '').trim();
  if (!next) {
    return;
  }
  await AsyncStorage.setItem(INDEX_URL_KEY, next);
};

const fetchFirebaseIndex = async (url: string): Promise<GalleryCatalog | null> => {
  const response = await fetch(url);
  if (!response.ok) {
    return null;
  }
  const data = await response.json();
  return asCatalog(data);
};

/** Reads the gallery index from Firebase Storage. Falls back to the API once. */
export const loadUserGallery = async (): Promise<GalleryCatalog> => {
  const cachedUrl = String(
    (await AsyncStorage.getItem(INDEX_URL_KEY)) || '',
  ).trim();
  if (cachedUrl) {
    try {
      const fromFirebase = await fetchFirebaseIndex(cachedUrl);
      if (fromFirebase) {
        return {...fromFirebase, indexUrl: cachedUrl};
      }
    } catch {
      // Fall through to the API, which reads the same Storage index.
    }
  }

  const response = await apiService.get('/gallery');
  const catalog = asCatalog(response.data?.data || emptyCatalog());
  await rememberIndexUrl(catalog.indexUrl);
  if (catalog.indexUrl) {
    try {
      const fromFirebase = await fetchFirebaseIndex(catalog.indexUrl);
      if (fromFirebase) {
        return {...fromFirebase, indexUrl: catalog.indexUrl};
      }
    } catch {
      // Use the catalog returned by the API.
    }
  }
  return catalog;
};

export const loadAdminGallery = async (): Promise<GalleryCatalog> => {
  const response = await apiService.get('/admin/gallery');
  const catalog = asCatalog(response.data?.data || emptyCatalog());
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

export const createAdminGalleryCategory = async (payload: {
  title: string;
  description: string;
  parentId?: string;
  icon?: {uri: string; type: string; fileName: string} | null;
  image?: {uri: string; type: string; fileName: string} | null;
}) => {
  const formData = new FormData();
  formData.append('title', payload.title || '');
  formData.append('description', payload.description || '');
  formData.append('parentId', payload.parentId || '');
  if (payload.icon?.uri) {
    formData.append('icon', {
      uri: payload.icon.uri,
      type: payload.icon.type || 'image/jpeg',
      name: payload.icon.fileName || 'icon.jpg',
    } as any);
  }
  if (payload.image?.uri) {
    formData.append('image', {
      uri: payload.image.uri,
      type: payload.image.type || 'image/jpeg',
      name: payload.image.fileName || 'category.jpg',
    } as any);
  }
  const response = await apiService.post('/admin/gallery/categories', formData);
  const catalog = asCatalog(response.data?.data?.catalog || response.data?.data);
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

export const deleteAdminGalleryCategory = async (id: string) => {
  const response = await apiService.delete(`/admin/gallery/categories/${id}`);
  const catalog = asCatalog(response.data?.data || emptyCatalog());
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

const appendGalleryFiles = (
  formData: FormData,
  files: {uri: string; type: string; fileName: string; kind: string}[],
) => {
  files.forEach(file => {
    formData.append('files', {
      uri: file.uri,
      type: file.type || 'application/octet-stream',
      name: file.fileName || 'gallery-file',
    } as any);
  });
  formData.append('kinds', JSON.stringify(files.map(file => file.kind)));
};

export const createAdminGalleryPost = async (payload: {
  categoryId: string;
  title: string;
  description: string;
  links: GalleryLink[];
  files?: {uri: string; type: string; fileName: string; kind: GalleryFileKind}[];
}) => {
  const links = (payload.links || []).filter(link => String(link.url || '').trim());
  const formData = new FormData();
  formData.append('categoryId', payload.categoryId);
  formData.append('title', payload.title || '');
  formData.append('description', payload.description || '');
  formData.append('links', JSON.stringify(links));
  formData.append('linkUrl', links[0]?.url || '');
  formData.append('linkLabel', links[0]?.label || '');
  appendGalleryFiles(formData, payload.files || []);
  const response = await apiService.post('/admin/gallery/posts', formData);
  const catalog = asCatalog(response.data?.data?.catalog || response.data?.data);
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

export const updateAdminGalleryPost = async (payload: {
  id: string;
  title: string;
  description: string;
  links: GalleryLink[];
  files?: {uri: string; type: string; fileName: string; kind: GalleryFileKind}[];
  removeUrls?: string[];
}) => {
  const links = (payload.links || []).filter(link => String(link.url || '').trim());
  const formData = new FormData();
  formData.append('title', payload.title || '');
  formData.append('description', payload.description || '');
  formData.append('links', JSON.stringify(links));
  formData.append('linkUrl', links[0]?.url || '');
  formData.append('linkLabel', links[0]?.label || '');
  formData.append('removeUrls', JSON.stringify(payload.removeUrls || []));
  appendGalleryFiles(formData, payload.files || []);
  const response = await apiService.put(
    `/admin/gallery/posts/${payload.id}`,
    formData,
  );
  const catalog = asCatalog(response.data?.data?.catalog || response.data?.data);
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

export const deleteAdminGalleryPost = async (id: string) => {
  const response = await apiService.delete(`/admin/gallery/posts/${id}`);
  const catalog = asCatalog(response.data?.data || emptyCatalog());
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

export const galleryPostFiles = (post: GalleryPost) =>
  Array.isArray(post.files) ? post.files : [];

export const galleryPostLinks = (post: GalleryPost) =>
  Array.isArray(post.links) && post.links.length
    ? post.links
    : post.linkUrl
      ? [{url: post.linkUrl, label: post.linkLabel || ''}]
      : [];

export const hasGalleryMedia = (post: GalleryPost) =>
  galleryPostFiles(post).some(
    file => file.kind === 'image' || file.kind === 'video' || file.kind === 'audio',
  ) || Boolean(String(post.mediaUrl || '').trim());

export const galleryCoverFile = (post: GalleryPost) =>
  galleryPostFiles(post).find(file => file.kind === 'image') || null;

export const categoryCover = (category: GalleryCategory) =>
  category.imageUrl || category.iconUrl || '';

export const categoryLabel = (category: GalleryCategory, fallback: string) =>
  category.title || fallback;

export const isTopLevelCategory = (category: GalleryCategory) =>
  !String(category.parentId || '').trim();

export const childCategories = (
  categories: GalleryCategory[],
  parentId: string,
) =>
  categories.filter(
    item => String(item.parentId || '').trim() === String(parentId || '').trim(),
  );
