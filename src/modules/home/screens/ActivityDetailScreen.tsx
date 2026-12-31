import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {useRoute} from '@react-navigation/native';

import {useLanguage} from '../../../i18n/LanguageContext';
import {logEngagement} from '../../../services/engagement';
import {playIntroVideo} from '../../../services/introVideos';
import {resolveMediaUrl} from '../../../services/profilePhoto';
import apiService, {getApiError} from '../../../services/apiService';
import Colors from '../../../theme/colors';
import {markAnnaUpdatesRead} from '../../donate/annaUpdates';
import FullScreenImage from '../../common/FullScreenImage';
import InlineVideoPlayer from '../../common/InlineVideoPlayer';
import ScreenLayout from '../../common/ScreenLayout';
import {openWebLink} from '../../../utils/openWebLink';

type MediaItem = {type: 'image' | 'video' | 'audio'; url: string};

export type ActivityDetail = {
  key: string;
  hasData: boolean;
  title: string;
  subtitle: string;
  description: string;
  dateLabel: string;
  media: MediaItem[];
  linkUrl: string;
  /** Button name chosen by the admin (or the card's default). Empty with no link. */
  linkLabel: string;
  /** Admin save stamp — used for per-version analytics. */
  version: string;
};

/** Used when the server did not send the media list (older responses). */
const mediaFromRow = (row: any): MediaItem[] => {
  if (Array.isArray(row?.media)) {
    return row.media
      .filter(
        (item: any) =>
          item &&
          (item.type === 'image' || item.type === 'video' || item.type === 'audio') &&
          item.url,
      )
      .map((item: any) => ({type: item.type, url: String(item.url)}));
  }
  const legacy: MediaItem[] = [];
  if (row?.imageUrl) legacy.push({type: 'image', url: String(row.imageUrl)});
  if (row?.videoUrl) legacy.push({type: 'video', url: String(row.videoUrl)});
  if (row?.audioUrl) legacy.push({type: 'audio', url: String(row.audioUrl)});
  return legacy;
};

/** The post content members see. Also used by the admin preview. */
export const ActivityDetailContent = ({
  item,
  annaEnrolled = false,
}: {
  item: ActivityDetail;
  annaEnrolled?: boolean;
}) => {
  const {t} = useLanguage();
  const {width: screenWidth} = useWindowDimensions();
  const [playing, setPlaying] = useState<string>('');
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const cardName =
    item.key === 'homam' ? t('tileHomamActivity') : t('tileAnnadanam');

  const photos = (item?.media || []).filter(entry => entry.type === 'image');
  const videos = (item?.media || []).filter(entry => entry.type === 'video');
  const audios = (item?.media || []).filter(entry => entry.type === 'audio');

  // Photos are shown at a fixed 4:3 frame so a gallery of mixed sizes lines up.
  const photoWidth = Math.max(160, screenWidth - 32);
  const photoHeight = Math.round(photoWidth * 0.75);

  const playAudio = async (url: string, slot: string) => {
    const uri = resolveMediaUrl(url);
    if (!uri || playing) {
      return;
    }
    setPlaying(slot);
    const ok = await playIntroVideo(uri);
    setPlaying('');
    if (!ok) {
      Alert.alert(t('alertCouldNotPlayAudio'), 'Could not play this audio. Check your connection.');
    }
  };

  const openLink = async (url: string) => {
    try {
      await openWebLink(url);
    } catch {
      Alert.alert(t('alertCouldNotOpenLink'), 'Could not open this link.');
    }
  };

  return (
    <View>
      <Text style={styles.cardName}>{cardName}</Text>
      {item.key === 'annasantharpana' && annaEnrolled && item.hasData ? (
        <Text style={styles.subscriptionHeading}>
          Monthly Subscription Post
        </Text>
      ) : null}
      {item.dateLabel ? (
        <Text style={styles.date}>{item.dateLabel}</Text>
      ) : null}

      {!item.hasData ? (
        <Text style={styles.messageText}>{t('activityNoData')}</Text>
      ) : null}

      {item.title ? <Text style={styles.title}>{item.title}</Text> : null}
      {item.subtitle ? (
        <Text style={styles.subtitle}>{item.subtitle}</Text>
      ) : null}

      {photos.length > 0 ? (
        <>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={photos.length > 1}
            style={styles.gallery}>
            {photos.map((photo, index) => {
              const uri = resolveMediaUrl(photo.url);
              return (
                <TouchableOpacity
                  key={`photo-${index}-${photo.url}`}
                  activeOpacity={0.9}
                  onPress={() => setViewerUri(uri)}
                  accessibilityLabel="Open photo full screen"
                  style={{width: photoWidth, marginRight: 8}}>
                  <Image
                    source={{uri: uri || undefined}}
                    style={[styles.image, {width: photoWidth, height: photoHeight}]}
                    resizeMode="contain"
                  />
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <Text style={styles.imageHint}>
            {photos.length > 1
              ? `${photos.length} photos · swipe to see more · tap to view full screen`
              : 'Tap photo to view full screen'}
          </Text>
          <FullScreenImage
            uri={viewerUri || ''}
            visible={Boolean(viewerUri)}
            onClose={() => setViewerUri(null)}
          />
        </>
      ) : null}

      {videos.map((video, index) => (
        <InlineVideoPlayer
          key={`video-${index}-${video.url}`}
          uri={video.url}
          height={220}
        />
      ))}

      {audios.map((audio, index) => {
        const slot = `audio-${index}`;
        return (
          <TouchableOpacity
            key={slot}
            style={styles.mediaCard}
            activeOpacity={0.85}
            disabled={Boolean(playing)}
            onPress={() => void playAudio(audio.url, slot)}>
            {playing === slot ? (
              <ActivityIndicator size="small" color={Colors.templeGold} />
            ) : (
              <Text style={styles.mediaIcon}>🔊</Text>
            )}
            <Text style={styles.mediaLabel}>
              {playing === slot
                ? 'Opening audio…'
                : audios.length > 1
                  ? `Tap to play audio ${index + 1}`
                  : 'Tap to play audio'}
            </Text>
          </TouchableOpacity>
        );
      })}

      {item.description ? (
        <Text style={styles.description}>{item.description}</Text>
      ) : null}

      {item.linkUrl ? (
        <TouchableOpacity
          style={styles.linkBtn}
          activeOpacity={0.85}
          onPress={() => void openLink(item.linkUrl)}>
          <Text style={styles.linkText} numberOfLines={1}>
            🔗{' '}
            {item.linkLabel || item.linkUrl.replace(/^https?:\/\//i, '')}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

/**
 * Opens from the Home "Our Activities" cards (Anna Santharpana / Homam).
 * Shows everything the admin added: photos (swipe through), videos, audio,
 * description and link.
 */
const ActivityDetailScreen = () => {
  const route = useRoute<any>();
  const {t, language} = useLanguage();
  const activityKey: string = route.params?.activityKey || '';
  const [item, setItem] = useState<ActivityDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [annaEnrolled, setAnnaEnrolled] = useState(false);
  const postOpenLogged = useRef(false);

  const load = useCallback(async () => {
    if (!activityKey) {
      setError(t('activityNoData'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [response, annaRes] = await Promise.all([
        apiService.get(`/activities/${activityKey}`, {
          params: {lang: language || 'en'},
        }),
        activityKey === 'annasantharpana'
          ? apiService.get('/donations/anna-status').catch(() => null)
          : Promise.resolve(null),
      ]);
      setAnnaEnrolled(
        activityKey === 'annasantharpana' && Boolean(annaRes?.data?.data?.id),
      );
      const row = response.data?.data;
      if (!row) {
        throw new Error(t('activityNoData'));
      }
      const version = String(row.version || '').trim();
      setItem({
        key: String(row.key || activityKey),
        hasData: Boolean(row.hasData),
        title: String(row.title || ''),
        subtitle: String(row.subtitle || ''),
        description: String(row.description || ''),
        dateLabel: String(row.dateLabel || ''),
        media: mediaFromRow(row),
        linkUrl: String(row.linkUrl || ''),
        linkLabel: String(row.linkLabel || ''),
        version,
      });
      // Per-version analytics for Daily Activities (Anna Home page).
      if (!postOpenLogged.current && version) {
        postOpenLogged.current = true;
        logEngagement(
          'ACTIVITY_POST_OPEN',
          `${activityKey}|${version}`.slice(0, 60),
          'home',
        );
        // Home Anna page open also counts as opening Anna notification messages
        // for admin "Opened" analytics (same devotee expectation).
        if (activityKey === 'annasantharpana') {
          void markAnnaUpdatesRead();
        }
      }
    } catch (err) {
      setItem(null);
      setError(getApiError(err, 'Could not load this page.'));
    } finally {
      setLoading(false);
    }
  }, [activityKey, language, t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScreenLayout title="Japa Siddhi" showBack>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && error ? (
        <View style={styles.center}>
          <Text style={styles.messageText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => void load()}>
            <Text style={styles.retryText}>↻</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!loading && !error && item ? (
        <ActivityDetailContent item={item} annaEnrolled={annaEnrolled} />
      ) : null}
    </ScreenLayout>
  );
};

export default ActivityDetailScreen;

const styles = StyleSheet.create({
  center: {paddingVertical: 40, alignItems: 'center'},
  messageText: {
    color: Colors.textSecondary,
    fontSize: 15,
    textAlign: 'center',
    marginTop: 12,
  },
  retryBtn: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  retryText: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 18},
  cardName: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  subscriptionHeading: {
    marginTop: 8,
    color: '#B45309',
    fontWeight: '900',
    fontSize: 15,
  },
  date: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  title: {
    marginTop: 8,
    fontSize: 22,
    fontWeight: '800',
    color: Colors.sacredBrown,
    lineHeight: 30,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 15,
    color: Colors.textSecondary,
    lineHeight: 22,
  },
  gallery: {marginTop: 16},
  image: {
    borderRadius: 16,
    backgroundColor: Colors.cream,
  },
  imageHint: {
    marginTop: 6,
    fontSize: 12,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  mediaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
    marginTop: 14,
  },
  mediaIcon: {fontSize: 22, color: Colors.leafGreen, marginRight: 12},
  mediaLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  description: {
    marginTop: 16,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.textPrimary,
  },
  linkBtn: {
    marginTop: 16,
    borderWidth: 1.5,
    borderColor: Colors.leafGreen,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  linkText: {color: Colors.leafGreen, fontWeight: '800', fontSize: 15},
});
