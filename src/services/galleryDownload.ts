import {Alert, Linking, NativeModules, Platform, Share} from 'react-native';

import type {GalleryKind, GalleryPost} from './galleryApi';

const {FileDownload} = NativeModules;

const extFor = (kind: GalleryKind, url: string) => {
  const clean = String(url || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) {
    return 'png';
  }
  if (clean.endsWith('.webp')) {
    return 'webp';
  }
  if (clean.endsWith('.mp4')) {
    return 'mp4';
  }
  if (clean.endsWith('.mov')) {
    return 'mov';
  }
  if (clean.endsWith('.webm')) {
    return 'webm';
  }
  if (clean.endsWith('.m4a')) {
    return 'm4a';
  }
  if (clean.endsWith('.wav')) {
    return 'wav';
  }
  if (clean.endsWith('.mp3')) {
    return 'mp3';
  }
  if (kind === 'video') {
    return 'mp4';
  }
  if (kind === 'audio') {
    return 'mp3';
  }
  return 'jpg';
};

const mimeFor = (kind: GalleryKind, ext: string) => {
  if (ext === 'png') {
    return 'image/png';
  }
  if (ext === 'webp') {
    return 'image/webp';
  }
  if (ext === 'mp4') {
    return 'video/mp4';
  }
  if (ext === 'mov') {
    return 'video/quicktime';
  }
  if (ext === 'webm') {
    return kind === 'audio' ? 'audio/webm' : 'video/webm';
  }
  if (ext === 'm4a') {
    return 'audio/mp4';
  }
  if (ext === 'wav') {
    return 'audio/wav';
  }
  if (ext === 'mp3') {
    return 'audio/mpeg';
  }
  if (kind === 'video') {
    return 'video/mp4';
  }
  if (kind === 'audio') {
    return 'audio/mpeg';
  }
  return 'image/jpeg';
};

export const downloadGalleryPost = async (post: GalleryPost) => {
  const url = String(post.mediaUrl || '').trim();
  if (!url) {
    throw new Error('This post has no file to download.');
  }
  const ext = extFor(post.kind, url);
  const base = String(post.title || `galary-${post.kind}`)
    .replace(/[^\w\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const fileName = `${base || 'galary'}-${Date.now()}.${ext}`;
  const mimeType = mimeFor(post.kind, ext);

  if (Platform.OS === 'android' && FileDownload?.saveUrlFile) {
    const savedUri = await FileDownload.saveUrlFile(url, fileName, mimeType);
    Alert.alert(
      'Downloaded',
      `${fileName} saved to Downloads.${savedUri ? `\n\n${savedUri}` : ''}`,
    );
    return;
  }

  try {
    await Linking.openURL(url);
  } catch {
    await Share.share({title: fileName, url, message: url});
  }
};
