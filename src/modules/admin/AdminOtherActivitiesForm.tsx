import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import apiService, {getApiError} from '../../services/apiService';
import {
  pickAudioFiles,
  pickGalleryVideos,
} from '../../services/mediaPick';
import {pickAndCropPhotos} from '../../services/cropPhoto';
import {resolveMediaUrl} from '../../services/profilePhoto';

type MediaKind = 'image' | 'video' | 'audio' | 'text';

/** A post that is live on the member app right now. */
type LivePost = {
  id: string;
  description: string;
  mediaType: MediaKind;
  mediaUrl: string;
  linkUrl: string;
  dateLabel: string;
};

/** A file picked and uploaded, waiting for the admin to press POST. */
type Draft = {
  key: string;
  mediaType: 'image' | 'video' | 'audio';
  mediaUrl: string;
  description: string;
  linkUrl: string;
};

const DEFAULT_MAX_VISIBLE = 4;
/** Soft cap for one admin batch (users still see only the latest 4). */
const MAX_PICK_AT_ONCE = 20;

const KIND_LABEL: Record<MediaKind, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
  text: 'Text / link',
};

const UPLOAD_ENDPOINT: Record<'image' | 'video' | 'audio', string> = {
  image: '/admin/notifications/upload-image',
  video: '/admin/notifications/upload-video',
  audio: '/admin/notifications/upload-audio',
};

const FALLBACK_FILE: Record<
  'image' | 'video' | 'audio',
  {type: string; name: string}
> = {
  image: {type: 'image/jpeg', name: 'activity.jpg'},
  video: {type: 'video/mp4', name: 'activity.mp4'},
  audio: {type: 'audio/mpeg', name: 'activity.mp3'},
};

type PickedFile = {uri: string; type?: string | null; fileName?: string | null};

const toLivePosts = (raw: unknown): LivePost[] =>
  Array.isArray(raw)
    ? raw
        .filter((row: any) => {
          if (!row) {
            return false;
          }
          const type = String(row.mediaType || '');
          const hasMedia =
            row.mediaUrl &&
            (type === 'image' || type === 'video' || type === 'audio');
          const hasText = Boolean(String(row.description || '').trim());
          const hasLink = Boolean(String(row.linkUrl || '').trim());
          return hasMedia || hasText || hasLink || type === 'text';
        })
        .map((row: any) => ({
          id: String(row.id),
          description: String(row.description || ''),
          mediaType:
            row.mediaType === 'image' ||
            row.mediaType === 'video' ||
            row.mediaType === 'audio'
              ? (row.mediaType as MediaKind)
              : 'text',
          mediaUrl: String(row.mediaUrl || ''),
          linkUrl: String(row.linkUrl || ''),
          dateLabel: String(row.dateLabel || ''),
        }))
    : [];

const MediaThumb = ({kind, url}: {kind: MediaKind; url: string}) => {
  if (kind === 'image' && url) {
    return (
      <Image
        source={{uri: resolveMediaUrl(url) || undefined}}
        style={styles.thumb}
        resizeMode="cover"
      />
    );
  }
  return (
    <View style={styles.thumbIconBox}>
      <Text style={styles.thumbIcon}>
        {kind === 'video' ? '▶' : kind === 'audio' ? '🔊' : 'Aa'}
      </Text>
    </View>
  );
};

export type ActivityFeedKey = 'other' | 'homam';

const FEED_API: Record<ActivityFeedKey, string> = {
  other: '/admin/other-activities',
  homam: '/admin/homam-activities',
};

/**
 * Admin multi-post form for Homam or Other Spiritual Activities.
 * Standalone description + link (no media required). Media drafts each have
 * their own description and link. Admin may add more than 4; members see only
 * the latest 4, newest on top.
 */
const AdminOtherActivitiesForm = ({
  feed = 'other',
}: {
  feed?: ActivityFeedKey;
}) => {
  const apiBase = FEED_API[feed] || FEED_API.other;
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<'' | 'image' | 'video' | 'audio'>(
    '',
  );
  const [maxVisible, setMaxVisible] = useState(DEFAULT_MAX_VISIBLE);
  const [live, setLive] = useState<LivePost[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [standaloneDescription, setStandaloneDescription] = useState('');
  const [standaloneLink, setStandaloneLink] = useState('');
  const uploading = uploadingKind !== '';

  const applyServerData = useCallback((data: any) => {
    setLive(toLivePosts(data?.posts));
    const serverMax = Number(data?.max);
    if (Number.isFinite(serverMax) && serverMax > 0) {
      setMaxVisible(serverMax);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiService.get(apiBase);
      applyServerData(response.data?.data || {});
    } catch (err) {
      Alert.alert('Error', getApiError(err, 'Could not load these posts.'));
    } finally {
      setLoading(false);
    }
  }, [apiBase, applyServerData]);

  useEffect(() => {
    void load();
  }, [load]);

  const uploadOne = async (
    kind: 'image' | 'video' | 'audio',
    picked: PickedFile,
  ): Promise<string> => {
    const formData = new FormData();
    formData.append(kind, {
      uri: picked.uri,
      type: picked.type || FALLBACK_FILE[kind].type,
      name: picked.fileName || FALLBACK_FILE[kind].name,
    } as any);
    const response = await apiService.post(UPLOAD_ENDPOINT[kind], formData);
    const data = response.data?.data || {};
    const uploaded =
      (kind === 'image'
        ? data.imageUrl
        : kind === 'video'
          ? data.videoUrl
          : data.audioUrl) ||
      data.path ||
      '';
    if (!uploaded) {
      throw new Error(`No ${kind} URL returned`);
    }
    return String(uploaded);
  };

  const reportUploadError = (err: any, kind: 'image' | 'video' | 'audio') => {
    const message = String(err?.message || '');
    if (message === 'native_module_missing') {
      Alert.alert(
        'Picker unavailable',
        'Rebuild the app so the media picker native module is linked.',
      );
      return;
    }
    if (message === 'permission') {
      Alert.alert(
        'Permission needed',
        'Please allow gallery access to attach this file.',
      );
      return;
    }
    if (message === 'not_audio') {
      Alert.alert('Audio only', 'Please select an audio file (MP3, M4A, WAV).');
      return;
    }
    Alert.alert(
      'Upload failed',
      getApiError(err, `Could not upload ${KIND_LABEL[kind].toLowerCase()}.`),
    );
  };

  /** Picks files, uploads them, and adds each as its own draft post. */
  const addFiles = async (kind: 'image' | 'video' | 'audio') => {
    const room = MAX_PICK_AT_ONCE - drafts.length;
    if (room <= 0) {
      Alert.alert(
        'Limit reached',
        `You can prepare up to ${MAX_PICK_AT_ONCE} media posts at a time. Press POST first.`,
      );
      return;
    }
    const uploaded: string[] = [];
    try {
      const picked =
        kind === 'image'
          ? await pickAndCropPhotos(room)
          : kind === 'video'
            ? await pickGalleryVideos(room)
            : await pickAudioFiles(room);
      if (!picked.length) {
        return;
      }
      setUploadingKind(kind);
      for (const file of picked.slice(0, room)) {
        uploaded.push(await uploadOne(kind, file));
      }
    } catch (err: any) {
      reportUploadError(err, kind);
    } finally {
      if (uploaded.length) {
        setDrafts(prev => [
          ...prev,
          ...uploaded.map((url, index) => ({
            key: `${Date.now()}-${prev.length + index}-${url}`,
            mediaType: kind,
            mediaUrl: url,
            description: '',
            linkUrl: '',
          })),
        ]);
      }
      setUploadingKind('');
    }
  };

  const updateDraft = (
    key: string,
    field: 'description' | 'linkUrl',
    value: string,
  ) =>
    setDrafts(prev =>
      prev.map(item => (item.key === key ? {...item, [field]: value} : item)),
    );

  const removeDraft = (key: string) =>
    setDrafts(prev => prev.filter(item => item.key !== key));

  const standaloneReady =
    Boolean(standaloneDescription.trim()) || Boolean(standaloneLink.trim());
  const postCount = drafts.length + (standaloneReady ? 1 : 0);

  const postNow = async () => {
    if (!postCount) {
      Alert.alert(
        'Nothing to post',
        'Add a description, a link, or at least one photo, video or audio.',
      );
      return;
    }
    const posts: Array<{
      mediaType: string;
      mediaUrl: string;
      description: string;
      linkUrl: string;
    }> = [];
    // Standalone text/link goes on top (newest) when posted with media.
    if (standaloneReady) {
      posts.push({
        mediaType: 'text',
        mediaUrl: '',
        description: standaloneDescription.trim(),
        linkUrl: standaloneLink.trim(),
      });
    }
    drafts.forEach(item => {
      posts.push({
        mediaType: item.mediaType,
        mediaUrl: item.mediaUrl,
        description: item.description.trim(),
        linkUrl: item.linkUrl.trim(),
      });
    });

    setPosting(true);
    try {
      const response = await apiService.post(apiBase, {
        posts,
      });
      applyServerData(response.data?.data || {});
      setDrafts([]);
      setStandaloneDescription('');
      setStandaloneLink('');
      Alert.alert(
        'Posted',
        `Members now see the latest ${maxVisible} posts, newest on top.`,
      );
    } catch (err) {
      Alert.alert('Post failed', getApiError(err, 'Could not post.'));
    } finally {
      setPosting(false);
    }
  };

  const confirmDelete = (post: LivePost) =>
    Alert.alert('Delete post', 'Members will no longer see this post.', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setPosting(true);
          try {
            const response = await apiService.delete(
              `${apiBase}/${encodeURIComponent(post.id)}`,
            );
            applyServerData(response.data?.data || {});
          } catch (err) {
            Alert.alert('Failed', getApiError(err, 'Could not delete.'));
          } finally {
            setPosting(false);
          }
        },
      },
    ]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Colors.templeGold} />
      </View>
    );
  }

  const overflow = Math.max(0, live.length + postCount - maxVisible);

  return (
    <View>
      <Text style={styles.title}>
        Live on Home now ({live.length}/{maxVisible})
      </Text>
      {live.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.hint}>
            No posts yet. Members see "No data yet" on the card.
          </Text>
        </View>
      ) : (
        live.map((post, index) => (
          <View key={post.id} style={styles.liveRow}>
            <MediaThumb kind={post.mediaType} url={post.mediaUrl} />
            <View style={styles.liveCopy}>
              <Text style={styles.liveHead}>
                {index === 0 ? 'Top · ' : ''}
                {KIND_LABEL[post.mediaType]}
                {post.dateLabel ? ` · ${post.dateLabel}` : ''}
              </Text>
              <Text style={styles.liveDesc} numberOfLines={2}>
                {post.description ||
                  (post.linkUrl ? post.linkUrl : 'No description')}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => confirmDelete(post)}
              disabled={posting || uploading}>
              <Text style={styles.deleteText}>DELETE</Text>
            </TouchableOpacity>
          </View>
        ))
      )}

      <Text style={styles.sectionTitle}>Description (optional)</Text>
      <Text style={styles.hint}>
        Outside media — use this alone to post text with no photo, video or
        audio.
      </Text>
      <TextInput
        style={[styles.input, styles.inputMultiline]}
        value={standaloneDescription}
        onChangeText={setStandaloneDescription}
        multiline
        textAlignVertical="top"
        maxLength={2000}
        placeholder="Description only (no media needed)"
        placeholderTextColor={Colors.placeholder}
      />

      <Text style={styles.sectionTitle}>Link (optional)</Text>
      <Text style={styles.hint}>
        Outside media — use this alone to post only a link.
      </Text>
      <TextInput
        style={styles.inputSingle}
        value={standaloneLink}
        onChangeText={setStandaloneLink}
        autoCapitalize="none"
        keyboardType="url"
        maxLength={2000}
        placeholder="https://example.com"
        placeholderTextColor={Colors.placeholder}
      />

      <Text style={styles.sectionTitle}>
        Media posts ({drafts.length})
      </Text>
      <Text style={styles.hint}>
        Add as many files as you need. Each file becomes its own post with its
        own description and link. Members still see only the latest{' '}
        {maxVisible}, newest on top.
      </Text>

      {drafts.map((item, index) => (
        <View key={item.key} style={styles.draftCard}>
          <View style={styles.draftTop}>
            <MediaThumb kind={item.mediaType} url={item.mediaUrl} />
            <Text style={styles.draftLabel}>
              {index + 1}. {KIND_LABEL[item.mediaType]}
            </Text>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => removeDraft(item.key)}
              disabled={posting || uploading}>
              <Text style={styles.deleteText}>REMOVE</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={[styles.input, styles.inputMultiline]}
            value={item.description}
            onChangeText={value => updateDraft(item.key, 'description', value)}
            multiline
            textAlignVertical="top"
            maxLength={2000}
            placeholder="Description for this post (optional)"
            placeholderTextColor={Colors.placeholder}
          />
          <TextInput
            style={styles.inputSingle}
            value={item.linkUrl}
            onChangeText={value => updateDraft(item.key, 'linkUrl', value)}
            autoCapitalize="none"
            keyboardType="url"
            maxLength={2000}
            placeholder="Link for this post (optional)"
            placeholderTextColor={Colors.placeholder}
          />
        </View>
      ))}

      <View style={styles.mediaRow}>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void addFiles('image')}
          disabled={uploading || posting}>
          <Text style={styles.mediaBtnText}>
            {uploadingKind === 'image' ? 'UPLOADING...' : 'ADD PHOTOS'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void addFiles('video')}
          disabled={uploading || posting}>
          <Text style={styles.mediaBtnText}>
            {uploadingKind === 'video' ? 'UPLOADING...' : 'ADD VIDEOS'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void addFiles('audio')}
          disabled={uploading || posting}>
          <Text style={styles.mediaBtnText}>
            {uploadingKind === 'audio' ? 'UPLOADING...' : 'ADD AUDIO'}
          </Text>
        </TouchableOpacity>
      </View>

      {postCount > 0 && overflow > 0 ? (
        <Text style={styles.warn}>
          Posting {postCount} will remove the {overflow} oldest live{' '}
          {overflow === 1 ? 'post' : 'posts'}. Members will see the latest{' '}
          {maxVisible}.
        </Text>
      ) : null}

      <View style={styles.postWrap}>
        <PrimaryButton
          title={posting ? 'POSTING...' : 'POST'}
          onPress={() => void postNow()}
          disabled={posting || uploading || postCount === 0}
        />
      </View>
    </View>
  );
};

export default AdminOtherActivitiesForm;

const styles = StyleSheet.create({
  center: {paddingVertical: 40, alignItems: 'center'},
  title: {fontSize: 15, fontWeight: '800', color: Colors.sacredBrown},
  sectionTitle: {
    marginTop: 20,
    fontSize: 15,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  hint: {
    marginTop: 6,
    fontSize: 12.5,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  warn: {
    marginTop: 10,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#B26A00',
    lineHeight: 18,
  },
  card: {
    marginTop: 8,
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 8,
    marginTop: 8,
  },
  liveCopy: {flex: 1, marginHorizontal: 8},
  liveHead: {fontSize: 12.5, fontWeight: '800', color: Colors.sacredBrown},
  liveDesc: {marginTop: 2, fontSize: 12.5, color: Colors.textSecondary},
  thumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: Colors.cream,
  },
  thumbIconBox: {
    width: 52,
    height: 52,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4EFE6',
  },
  thumbIcon: {fontSize: 20, color: Colors.leafGreen},
  deleteBtn: {
    borderWidth: 1,
    borderColor: '#D32F2F',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  deleteText: {fontSize: 10.5, fontWeight: '800', color: '#D32F2F'},
  draftCard: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 10,
  },
  draftTop: {flexDirection: 'row', alignItems: 'center'},
  draftLabel: {
    flex: 1,
    marginHorizontal: 10,
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  input: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  inputMultiline: {minHeight: 80},
  inputSingle: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  mediaRow: {flexDirection: 'row', gap: 8, marginTop: 12},
  mediaBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  mediaBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  postWrap: {marginTop: 20},
});
