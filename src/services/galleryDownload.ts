import {Alert, NativeModules, Platform, Share} from 'react-native';

import type {GalleryKind, GalleryPost} from './galleryApi';
import {openWebLink} from '../utils/openWebLink';
import {translateNow} from '../i18n';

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
  if (kind === 'document') {
    return 'pdf';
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
  if (ext === 'pdf') {
    return 'application/pdf';
  }
  if (ext === 'doc' || ext === 'docx') {
    return 'application/msword';
  }
  if (ext === 'xls' || ext === 'xlsx') {
    return 'application/vnd.ms-excel';
  }
  if (ext === 'ppt' || ext === 'pptx') {
    return 'application/vnd.ms-powerpoint';
  }
  if (ext === 'txt') {
    return 'text/plain';
  }
  if (kind === 'document') {
    return 'application/octet-stream';
  }
  return 'image/jpeg';
};

export const downloadGalleryFile = async (opts: {
  url: string;
  kind: GalleryKind;
  title?: string;
  fileName?: string;
  quiet?: boolean;
}) => {
  const url = String(opts.url || '').trim();
  if (!url) {
    throw new Error('This post has no file to download.');
  }
  const named = String(opts.fileName || '').trim();
  const extFromName = named.includes('.')
    ? named.split('.').pop()!.toLowerCase()
    : '';
  const ext = extFromName || extFor(opts.kind, url);
  const base = String(opts.title || named || `galary-${opts.kind}`)
    .replace(/[^\w\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const fileName = named || `${base || 'galary'}-${Date.now()}.${ext}`;
  const mimeType = mimeFor(opts.kind, ext);

  if (Platform.OS === 'android' && FileDownload?.saveUrlFile) {
    const savedUri = await FileDownload.saveUrlFile(url, fileName, mimeType);
    if (!opts.quiet) {
      Alert.alert(
        translateNow('alertDownloaded'),
        `${fileName} saved to Downloads.${savedUri ? `\n\n${savedUri}` : ''}`,
      );
    }
    return savedUri;
  }

  try {
    await openWebLink(url);
  } catch {
    await Share.share({title: fileName, url, message: url});
  }
};

export const downloadGalleryPost = async (post: GalleryPost) => {
  const files = Array.isArray(post.files) ? post.files : [];
  if (files.length > 1) {
    for (const file of files) {
      await downloadGalleryFile({
        url: file.url,
        kind: file.kind,
        title: post.title,
        fileName: file.fileName,
        quiet: true,
      });
    }
    Alert.alert(translateNow('alertDownloaded'), `${files.length} files saved to Downloads.`);
    return;
  }
  if (files.length === 1) {
    await downloadGalleryFile({
      url: files[0].url,
      kind: files[0].kind,
      title: post.title,
      fileName: files[0].fileName,
    });
    return;
  }
  await downloadGalleryFile({
    url: post.mediaUrl,
    kind: post.kind,
    title: post.title,
  });
};
