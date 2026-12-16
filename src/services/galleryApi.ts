import AsyncStorage from '@react-native-async-storage/async-storage';

import apiService from './apiService';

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
  categories: Array.isArray(raw?.categories) ? raw.categories : [],
  posts: Array.isArray(raw?.posts)
    ? raw.posts.map((item: any) => ({
        ...item,
        linkUrl: String(item?.linkUrl || '').trim(),
        linkLabel: String(item?.linkLabel || '').trim(),
      }))
    : [],
});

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
  icon?: {uri: string; type: string; fileName: string} | null;
  image?: {uri: string; type: string; fileName: string} | null;
}) => {
  const formData = new FormData();
  formData.append('title', payload.title || '');
  formData.append('description', payload.description || '');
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

export const createAdminGalleryPost = async (payload: {
  categoryId: string;
  kind: GalleryKind;
  title: string;
  description: string;
  linkUrl: string;
  linkLabel: string;
  media: {uri: string; type: string; fileName: string};
}) => {
  const formData = new FormData();
  formData.append('categoryId', payload.categoryId);
  formData.append('kind', payload.kind);
  formData.append('title', payload.title || '');
  formData.append('description', payload.description || '');
  formData.append('linkUrl', payload.linkUrl || '');
  formData.append('linkLabel', payload.linkLabel || '');
  formData.append('media', {
    uri: payload.media.uri,
    type: payload.media.type || 'application/octet-stream',
    name: payload.media.fileName || 'gallery-file',
  } as any);
  const response = await apiService.post('/admin/gallery/posts', formData);
  const catalog = asCatalog(response.data?.data?.catalog || response.data?.data);
  await rememberIndexUrl(catalog.indexUrl);
  return catalog;
};

export const updateAdminGalleryPost = async (payload: {
  id: string;
  kind: GalleryKind;
  title: string;
  description: string;
  linkUrl: string;
  linkLabel: string;
  media?: {uri: string; type: string; fileName: string} | null;
}) => {
  const formData = new FormData();
  formData.append('kind', payload.kind);
  formData.append('title', payload.title || '');
  formData.append('description', payload.description || '');
  formData.append('linkUrl', payload.linkUrl || '');
  formData.append('linkLabel', payload.linkLabel || '');
  if (payload.media?.uri) {
    formData.append('media', {
      uri: payload.media.uri,
      type: payload.media.type || 'application/octet-stream',
      name: payload.media.fileName || 'gallery-file',
    } as any);
  }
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

export const categoryCover = (category: GalleryCategory) =>
  category.imageUrl || category.iconUrl || '';

export const categoryLabel = (category: GalleryCategory, fallback: string) =>
  category.title || fallback;
