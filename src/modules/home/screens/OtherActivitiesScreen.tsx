import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {useRoute} from '@react-navigation/native';

import {useLanguage} from '../../../i18n/LanguageContext';
import {
  ActivityFeedKey,
  fetchFeedPosts,
  OtherPost,
} from '../../../services/activities';
import apiService, {getApiError} from '../../../services/apiService';
import {logEngagement} from '../../../services/engagement';
import {playIntroVideo} from '../../../services/introVideos';
import {resolveMediaUrl} from '../../../services/profilePhoto';
import Colors from '../../../theme/colors';
import FullScreenImage from '../../common/FullScreenImage';
import InlineVideoPlayer from '../../common/InlineVideoPlayer';
import ScreenLayout from '../../common/ScreenLayout';
import {openWebLink} from '../../../utils/openWebLink';

/** The post cards members see. Also used by the admin preview. */
export const OtherActivityPosts = ({
  feed,
  posts,
  homamEnrolled,
}: {
  feed: ActivityFeedKey;
  posts: OtherPost[];
  homamEnrolled: boolean;
}) => {
  const {t} = useLanguage();
  const {width: screenWidth} = useWindowDimensions();
  const [playing, setPlaying] = useState('');
  const [viewerUri, setViewerUri] = useState<string | null>(null);

  // Photos use a fixed 4:3 frame so a mix of sizes lines up.
  const photoWidth = Math.max(160, screenWidth - 64);
  const photoHeight = Math.round(photoWidth * 0.75);

  const playAudio = async (post: OtherPost) => {
    const uri = resolveMediaUrl(post.mediaUrl);
    if (!uri || playing) {
      return;
    }
    setPlaying(post.id);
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

  const renderMedia = (post: OtherPost) => {
    if (post.mediaType === 'text' || !post.mediaUrl) {
      return null;
    }
    if (post.mediaType === 'image') {
      const uri = resolveMediaUrl(post.mediaUrl);
      return (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => setViewerUri(uri)}
          accessibilityLabel="Open photo full screen">
          <Image
            source={{uri: uri || undefined}}
            style={[styles.image, {width: photoWidth, height: photoHeight}]}
            resizeMode="contain"
          />
        </TouchableOpacity>
      );
    }
    if (post.mediaType === 'video') {
      return <InlineVideoPlayer uri={post.mediaUrl} height={220} />;
    }
    return (
      <TouchableOpacity
        style={styles.mediaCard}
        activeOpacity={0.85}
        disabled={Boolean(playing)}
        onPress={() => void playAudio(post)}>
        {playing === post.id ? (
          <ActivityIndicator size="small" color={Colors.templeGold} />
        ) : (
          <Text style={styles.mediaIcon}>🔊</Text>
        )}
        <Text style={styles.mediaLabel}>
          {playing === post.id ? 'Opening audio…' : 'Tap to play audio'}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <>
      {posts.map(post => (
        <View key={post.id} style={styles.post}>
          {feed === 'homam' && homamEnrolled ? (
            <Text style={styles.subscriptionHeading}>
              Monthly Subscription Post
            </Text>
          ) : null}
          {post.dateLabel ? (
            <Text style={styles.date}>{post.dateLabel}</Text>
          ) : null}
          {post.title ? (
            <Text style={styles.postTitle}>{post.title}</Text>
          ) : null}
          {renderMedia(post)}
          {(post.mediaList || [])
            .filter(item => item.url !== post.mediaUrl)
            .map(item => (
              <View key={item.url} style={styles.extraMedia}>
                {renderMedia({
                  ...post,
                  id: `${post.id}:${item.url}`,
                  mediaType: item.type,
                  mediaUrl: item.url,
                })}
              </View>
            ))}
          {post.description ? (
            <Text style={styles.description}>{post.description}</Text>
          ) : null}
          {post.linkUrl &&
          !(
            feed === 'homam' &&
            homamEnrolled &&
            /\/book(\/|$|\?)/i.test(post.linkUrl)
          ) ? (
            <TouchableOpacity
              style={styles.linkBtn}
              activeOpacity={0.85}
              onPress={() => void openLink(post.linkUrl)}>
              <Text style={styles.linkText} numberOfLines={1}>
                🔗{' '}
                {post.linkLabel ||
                  post.linkUrl.replace(/^https?:\/\//i, '')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      <FullScreenImage
        uri={viewerUri || ''}
        visible={Boolean(viewerUri)}
        onClose={() => setViewerUri(null)}
      />
    </>
  );
};

/**
 * Opens from the Home Homam or Other Spiritual Activities card.
 * Shows the latest posts (up to 4), newest on top. A post may be text, a link,
 * and/or one photo, video or audio file.
 */
const OtherActivitiesScreen = () => {
  const {t} = useLanguage();
  const route = useRoute();
  const params = (route.params || {}) as {feed?: ActivityFeedKey};
  const feed: ActivityFeedKey = params.feed === 'homam' ? 'homam' : 'other';
  const title =
    feed === 'homam' ? t('tileHomamActivity') : t('tileOtherActivities');
  const [posts, setPosts] = useState<OtherPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [homamEnrolled, setHomamEnrolled] = useState(false);
  const postOpensLogged = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rows, homamRes] = await Promise.all([
        fetchFeedPosts(feed),
        feed === 'homam'
          ? apiService.get('/donations/homam-status').catch(() => null)
          : Promise.resolve(null),
      ]);
      if (feed === 'homam' && homamRes) {
        const st = homamRes.data?.data || null;
        const pay = String(st?.paymentStatus || '').toUpperCase();
        const ord = String(st?.orderStatus || '').toUpperCase();
        const isInactive = ord === 'INACTIVE' || ord === 'CANCELLED';
        setHomamEnrolled(
          Boolean(st?.id) &&
            !isInactive &&
            (pay === 'SUCCESS' || ord === 'ACTIVE'),
        );
      }
      setPosts(rows);
      // Per-post analytics: one open per visible post when the list is shown.
      if (!postOpensLogged.current && rows.length) {
        postOpensLogged.current = true;
        for (const post of rows) {
          const id = String(post.id || '').trim();
          if (!id) {
            continue;
          }
          logEngagement(
            'ACTIVITY_POST_OPEN',
            `${feed}|${id}`.slice(0, 60),
            'home',
          );
        }
      }
    } catch (err) {
      setPosts([]);
      setError(getApiError(err, 'Could not load this page.'));
    } finally {
      setLoading(false);
    }
  }, [feed]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScreenLayout title="Japa Siddhi" showBack>
      <Text style={styles.cardName}>{title}</Text>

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

      {!loading && !error && posts.length === 0 ? (
        <Text style={styles.messageText}>{t('activityNoData')}</Text>
      ) : null}

      {!loading && !error ? (
        <OtherActivityPosts
          feed={feed}
          posts={posts}
          homamEnrolled={homamEnrolled}
        />
      ) : null}
    </ScreenLayout>
  );
};

export default OtherActivitiesScreen;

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
    fontSize: 18,
    fontWeight: '800',
    color: Colors.leafGreen,
    marginBottom: 4,
  },
  subscriptionHeading: {
    color: '#B45309',
    fontWeight: '900',
    fontSize: 15,
    marginBottom: 6,
  },
  post: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
    marginTop: 14,
  },
  date: {
    marginBottom: 10,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  postTitle: {
    marginBottom: 8,
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  extraMedia: {marginTop: 10},
  image: {
    borderRadius: 12,
    backgroundColor: Colors.cream,
    alignSelf: 'center',
  },
  mediaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.cream,
    borderRadius: 14,
    padding: 16,
  },
  mediaIcon: {fontSize: 22, color: Colors.leafGreen, marginRight: 12},
  mediaLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  description: {
    marginTop: 12,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.textPrimary,
  },
  linkBtn: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: Colors.leafGreen,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  linkText: {color: Colors.leafGreen, fontWeight: '800', fontSize: 15},
});
