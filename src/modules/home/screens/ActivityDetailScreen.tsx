import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useRoute} from '@react-navigation/native';

import {useLanguage} from '../../../i18n/LanguageContext';
import {playIntroVideo} from '../../../services/introVideos';
import {resolveMediaUrl} from '../../../services/profilePhoto';
import apiService, {getApiError} from '../../../services/apiService';
import Colors from '../../../theme/colors';
import FullScreenImage from '../../common/FullScreenImage';
import ScreenLayout from '../../common/ScreenLayout';

type ActivityDetail = {
  key: string;
  hasData: boolean;
  title: string;
  subtitle: string;
  description: string;
  dateLabel: string;
  imageUrl: string;
  videoUrl: string;
  audioUrl: string;
  linkUrl: string;
};

/**
 * Opens from the Home "Our Activities" cards (Anna Santharpana / Homam).
 * Shows what the admin added: photo, video, audio, description and link.
 */
const ActivityDetailScreen = () => {
  const route = useRoute<any>();
  const {t, language} = useLanguage();
  const activityKey: string = route.params?.activityKey || '';
  const [item, setItem] = useState<ActivityDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState<'video' | 'audio' | ''>('');
  const [viewerOpen, setViewerOpen] = useState(false);
  const [imageRatio, setImageRatio] = useState(4 / 3);

  const cardName =
    activityKey === 'homam' ? t('tileHomamActivity') : t('tileAnnadanam');

  const load = useCallback(async () => {
    if (!activityKey) {
      setError(t('activityNoData'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get(`/activities/${activityKey}`, {
        params: {lang: language || 'en'},
      });
      const row = response.data?.data;
      if (!row) {
        throw new Error(t('activityNoData'));
      }
      setItem({
        key: String(row.key || activityKey),
        hasData: Boolean(row.hasData),
        title: String(row.title || ''),
        subtitle: String(row.subtitle || ''),
        description: String(row.description || ''),
        dateLabel: String(row.dateLabel || ''),
        imageUrl: String(row.imageUrl || ''),
        videoUrl: String(row.videoUrl || ''),
        audioUrl: String(row.audioUrl || ''),
        linkUrl: String(row.linkUrl || ''),
      });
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

  const imageUri = item ? resolveMediaUrl(item.imageUrl) : null;

  useEffect(() => {
    if (!imageUri) {
      return;
    }
    Image.getSize(
      imageUri,
      (w, h) => {
        if (w > 0 && h > 0) {
          setImageRatio(w / h);
        }
      },
      () => {},
    );
  }, [imageUri]);

  const playMedia = async (kind: 'video' | 'audio', url: string) => {
    const uri = resolveMediaUrl(url);
    if (!uri || playing) {
      return;
    }
    setPlaying(kind);
    const ok = await playIntroVideo(uri);
    setPlaying('');
    if (!ok) {
      Alert.alert(
        kind === 'video' ? 'Video' : 'Audio',
        `Could not play this ${kind}. Check your connection.`,
      );
    }
  };

  const openLink = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Link', 'Could not open this link.');
    }
  };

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
        <View>
          <Text style={styles.cardName}>{cardName}</Text>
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

          {imageUri ? (
            <>
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => setViewerOpen(true)}
                accessibilityLabel="Open photo full screen">
                <Image
                  source={{uri: imageUri}}
                  style={[styles.image, {aspectRatio: imageRatio}]}
                  resizeMode="contain"
                />
              </TouchableOpacity>
              <Text style={styles.imageHint}>Tap photo to view full screen</Text>
              <FullScreenImage
                uri={imageUri}
                visible={viewerOpen}
                onClose={() => setViewerOpen(false)}
              />
            </>
          ) : null}

          {item.videoUrl ? (
            <TouchableOpacity
              style={styles.mediaCard}
              activeOpacity={0.85}
              disabled={Boolean(playing)}
              onPress={() => void playMedia('video', item.videoUrl)}>
              {playing === 'video' ? (
                <ActivityIndicator size="small" color={Colors.templeGold} />
              ) : (
                <Text style={styles.mediaIcon}>▶</Text>
              )}
              <Text style={styles.mediaLabel}>
                {playing === 'video' ? 'Opening video…' : 'Tap to play video'}
              </Text>
            </TouchableOpacity>
          ) : null}

          {item.audioUrl ? (
            <TouchableOpacity
              style={styles.mediaCard}
              activeOpacity={0.85}
              disabled={Boolean(playing)}
              onPress={() => void playMedia('audio', item.audioUrl)}>
              {playing === 'audio' ? (
                <ActivityIndicator size="small" color={Colors.templeGold} />
              ) : (
                <Text style={styles.mediaIcon}>🔊</Text>
              )}
              <Text style={styles.mediaLabel}>
                {playing === 'audio' ? 'Opening audio…' : 'Tap to play audio'}
              </Text>
            </TouchableOpacity>
          ) : null}

          {item.description ? (
            <Text style={styles.description}>{item.description}</Text>
          ) : null}

          {item.linkUrl ? (
            <TouchableOpacity
              style={styles.linkBtn}
              activeOpacity={0.85}
              onPress={() => void openLink(item.linkUrl)}>
              <Text style={styles.linkText} numberOfLines={1}>
                🔗 {item.linkUrl.replace(/^https?:\/\//i, '')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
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
  image: {
    width: '100%',
    borderRadius: 16,
    marginTop: 16,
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
