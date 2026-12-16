import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {useFocusEffect, useRoute} from '@react-navigation/native';
import AudioRecorderPlayer from 'react-native-audio-recorder-player';

import {useLanguage} from '../../i18n/LanguageContext';
import {getApiError} from '../../services/apiService';
import {GalleryPost, loadUserGallery} from '../../services/galleryApi';
import {downloadGalleryPost} from '../../services/galleryDownload';
import Colors from '../../theme/colors';
import FullScreenImage from '../common/FullScreenImage';
import InlineVideoPlayer from '../common/InlineVideoPlayer';
import ScreenLayout from '../common/ScreenLayout';
import ApiErrorPanel from '../common/ApiErrorPanel';

const GalleryPostScreen = () => {
  const route = useRoute<any>();
  const {t} = useLanguage();
  const {width, height} = useWindowDimensions();
  const postId = String(route.params?.postId || '');
  const playerRef = useRef(new AudioRecorderPlayer());

  const [post, setPost] = useState<GalleryPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);
  const [fullImage, setFullImage] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const stopAudio = useCallback(async () => {
    try {
      await playerRef.current.stopPlayer();
    } catch {
      // ignore
    }
    playerRef.current.removePlayBackListener();
    setPlaying(false);
  }, []);

  const load = useCallback(async () => {
    setError('');
    setRawError(null);
    setLoading(true);
    try {
      const catalog = await loadUserGallery();
      const next = (catalog.posts || []).find(item => item.id === postId) || null;
      setPost(next);
      if (next?.kind === 'image') {
        setFullImage(true);
      }
    } catch (err: any) {
      setRawError(err);
      setError(getApiError(err, t('galleryLoadFailed')));
    } finally {
      setLoading(false);
    }
  }, [postId, t]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        void stopAudio();
      };
    }, [load, stopAudio]),
  );

  useEffect(() => {
    return () => {
      void stopAudio();
    };
  }, [stopAudio]);

  const toggleAudio = async () => {
    if (!post?.mediaUrl || audioBusy) {
      return;
    }
    setAudioBusy(true);
    try {
      if (playing) {
        await stopAudio();
        return;
      }
      await playerRef.current.startPlayer(post.mediaUrl);
      setPlaying(true);
      playerRef.current.addPlayBackListener(meta => {
        const current = Number(meta.currentPosition || 0);
        const duration = Number(meta.duration || 0);
        if (duration > 0 && current >= duration - 80) {
          void stopAudio();
        }
      });
    } catch (err: any) {
      setPlaying(false);
      Alert.alert(t('galleryAudio'), err?.message || t('galleryPlayFailed'));
    } finally {
      setAudioBusy(false);
    }
  };

  const onDownload = async () => {
    if (!post || downloading) {
      return;
    }
    setDownloading(true);
    try {
      await downloadGalleryPost(post);
    } catch (err: any) {
      Alert.alert(
        t('galleryDownload'),
        err?.message || t('galleryDownloadFailed'),
      );
    } finally {
      setDownloading(false);
    }
  };

  const screenTitle = post?.title || t('galary');

  return (
    <ScreenLayout title={screenTitle} showBack scroll={false}>
      {loading ? (
        <ActivityIndicator color={Colors.templeGold} style={styles.loader} />
      ) : error ? (
        <ApiErrorPanel error={error} rawError={rawError} onRetry={load} />
      ) : !post ? (
        <Text style={styles.empty}>{t('galleryPostMissing')}</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          {post.kind === 'image' ? (
            <TouchableOpacity
              activeOpacity={0.95}
              onPress={() => setFullImage(true)}>
              <Image
                source={{uri: post.mediaUrl}}
                style={{width: width - 32, height: Math.min(height * 0.62, 520)}}
                resizeMode="contain"
              />
              <Text style={styles.hint}>{t('galleryTapFull')}</Text>
            </TouchableOpacity>
          ) : null}
          {post.kind === 'video' ? (
            <InlineVideoPlayer
              uri={post.mediaUrl}
              height={Math.min(height * 0.55, 420)}
            />
          ) : null}
          {post.kind === 'audio' ? (
            <TouchableOpacity
              style={styles.audioCard}
              activeOpacity={0.85}
              onPress={() => void toggleAudio()}>
              {audioBusy ? (
                <ActivityIndicator color={Colors.templeGold} />
              ) : (
                <Text style={styles.audioIcon}>{playing ? '❚❚' : '▶'}</Text>
              )}
              <Text style={styles.audioLabel}>
                {playing ? t('galleryPauseAudio') : t('galleryPlayAudio')}
              </Text>
            </TouchableOpacity>
          ) : null}
          {post.title ? <Text style={styles.title}>{post.title}</Text> : null}
          {post.description ? (
            <Text style={styles.desc}>{post.description}</Text>
          ) : null}
          {post.linkUrl ? (
            <TouchableOpacity
              style={styles.linkBtn}
              activeOpacity={0.85}
              onPress={async () => {
                try {
                  await Linking.openURL(post.linkUrl);
                } catch {
                  Alert.alert(t('galleryLink'), t('galleryLinkFailed'));
                }
              }}>
              <Text style={styles.linkText}>
                {post.linkLabel || post.linkUrl}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.downloadBtn}
            activeOpacity={0.85}
            disabled={downloading}
            onPress={() => void onDownload()}>
            {downloading ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.downloadText}>{t('galleryDownload')}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
      {post?.kind === 'image' ? (
        <FullScreenImage
          uri={post.mediaUrl}
          visible={fullImage}
          onClose={() => setFullImage(false)}
          onDownload={() => void onDownload()}
          downloadLabel={
            downloading ? t('galleryDownloading') : t('galleryDownload')
          }
          downloading={downloading}
        />
      ) : null}
    </ScreenLayout>
  );
};

export default GalleryPostScreen;

const styles = StyleSheet.create({
  loader: {marginTop: 24},
  empty: {
    marginTop: 24,
    textAlign: 'center',
    color: Colors.leafGreen,
    fontSize: 15,
    fontWeight: '600',
  },
  body: {
    paddingBottom: 40,
    alignItems: 'center',
  },
  hint: {
    marginTop: 8,
    textAlign: 'center',
    color: Colors.leafGreen,
    fontWeight: '700',
  },
  audioCard: {
    width: '100%',
    minHeight: 180,
    borderRadius: 16,
    backgroundColor: '#2A2118',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  audioIcon: {
    color: Colors.white,
    fontSize: 36,
    fontWeight: '800',
  },
  audioLabel: {
    marginTop: 10,
    color: Colors.lightGold,
    fontSize: 16,
    fontWeight: '700',
  },
  title: {
    width: '100%',
    marginTop: 16,
    color: Colors.sacredBrown,
    fontSize: 20,
    fontWeight: '800',
  },
  desc: {
    width: '100%',
    marginTop: 8,
    color: Colors.leafGreen,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  linkBtn: {
    marginTop: 12,
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    backgroundColor: Colors.white,
  },
  linkText: {
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 16,
    textAlign: 'center',
  },
  downloadBtn: {
    marginTop: 18,
    width: '100%',
    backgroundColor: Colors.templeGold,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  downloadText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 16,
  },
});
