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
import {useFocusEffect, useRoute} from '@react-navigation/native';
import AudioRecorderPlayer from 'react-native-audio-recorder-player';

import {useLanguage} from '../../i18n/LanguageContext';
import {getApiError} from '../../services/apiService';
import {
  galleryPostFiles,
  galleryPostLinks,
  GalleryFile,
  GalleryPost,
  loadUserGallery,
} from '../../services/galleryApi';
import {
  downloadGalleryFile,
  downloadGalleryPost,
} from '../../services/galleryDownload';
import Colors from '../../theme/colors';
import FullScreenImage from '../common/FullScreenImage';
import InlineVideoPlayer from '../common/InlineVideoPlayer';
import ScreenLayout from '../common/ScreenLayout';
import ApiErrorPanel from '../common/ApiErrorPanel';
import {openWebLink} from '../../utils/openWebLink';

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
  const [fullUri, setFullUri] = useState('');
  const [playing, setPlaying] = useState(false);
  const [playingUrl, setPlayingUrl] = useState('');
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
    setPlayingUrl('');
  }, []);

  const load = useCallback(async () => {
    setError('');
    setRawError(null);
    setLoading(true);
    try {
      const catalog = await loadUserGallery();
      const next = (catalog.posts || []).find(item => item.id === postId) || null;
      setPost(next);
      setFullImage(false);
      setFullUri('');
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

  const toggleAudio = async (url: string) => {
    if (!url || audioBusy) {
      return;
    }
    setAudioBusy(true);
    try {
      if (playing && playingUrl === url) {
        await stopAudio();
        return;
      }
      if (playing) {
        await stopAudio();
      }
      await playerRef.current.startPlayer(url);
      setPlaying(true);
      setPlayingUrl(url);
      playerRef.current.addPlayBackListener(meta => {
        const current = Number(meta.currentPosition || 0);
        const duration = Number(meta.duration || 0);
        if (duration > 0 && current >= duration - 80) {
          void stopAudio();
        }
      });
    } catch (err: any) {
      setPlaying(false);
      Alert.alert(t('alertCouldNotPlayAudio'), err?.message || t('galleryPlayFailed'));
    } finally {
      setAudioBusy(false);
    }
  };

  const onDownload = async (file?: GalleryFile) => {
    if (!post || downloading) {
      return;
    }
    setDownloading(true);
    try {
      if (file) {
        await downloadGalleryFile({
          url: file.url,
          kind: file.kind,
          title: post.title,
          fileName: file.fileName,
        });
      } else {
        await downloadGalleryPost(post);
      }
    } catch (err: any) {
      Alert.alert(
        t('alertCouldNotDownload'),
        err?.message || t('galleryDownloadFailed'),
      );
    } finally {
      setDownloading(false);
    }
  };

  const openLink = async (url: string) => {
    try {
      await openWebLink(url);
    } catch {
      Alert.alert(t('alertCouldNotOpenLink'), t('galleryLinkFailed'));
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
          {galleryPostFiles(post)
            .filter(file => file.kind === 'image')
            .map(file => (
              <TouchableOpacity
                key={file.url}
                activeOpacity={0.95}
                onPress={() => {
                  setFullUri(file.url);
                  setFullImage(true);
                }}>
                <Image
                  source={{uri: file.url}}
                  style={{
                    width: width - 32,
                    height: Math.min(height * 0.62, 520),
                  }}
                  resizeMode="contain"
                />
                <Text style={styles.hint}>{t('galleryTapFull')}</Text>
              </TouchableOpacity>
            ))}
          {galleryPostFiles(post)
            .filter(file => file.kind === 'video')
            .map(file => (
              <View key={file.url} style={styles.mediaBlock}>
                <InlineVideoPlayer
                  uri={file.url}
                  height={Math.min(height * 0.55, 420)}
                />
              </View>
            ))}
          {galleryPostFiles(post)
            .filter(file => file.kind === 'audio')
            .map(file => {
              const active = playing && playingUrl === file.url;
              return (
                <TouchableOpacity
                  key={file.url}
                  style={styles.audioCard}
                  activeOpacity={0.85}
                  onPress={() => void toggleAudio(file.url)}>
                  {audioBusy && playingUrl === file.url ? (
                    <ActivityIndicator color={Colors.templeGold} />
                  ) : (
                    <Text style={styles.audioIcon}>{active ? '❚❚' : '▶'}</Text>
                  )}
                  <Text style={styles.audioLabel}>
                    {active ? t('galleryPauseAudio') : t('galleryPlayAudio')}
                  </Text>
                  {file.fileName ? (
                    <Text style={styles.fileName}>{file.fileName}</Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          {post.title ? <Text style={styles.title}>{post.title}</Text> : null}
          {post.description ? (
            <Text style={styles.desc}>{post.description}</Text>
          ) : null}
          {galleryPostLinks(post).map(link => (
            <TouchableOpacity
              key={link.url}
              style={styles.linkBtn}
              activeOpacity={0.85}
              onPress={() => void openLink(link.url)}>
              <Text style={styles.linkText}>{link.label || link.url}</Text>
            </TouchableOpacity>
          ))}
          {galleryPostFiles(post)
            .filter(file => file.kind === 'document')
            .map(file => (
              <View key={file.url} style={styles.docCard}>
                <Text style={styles.docTitle}>
                  {file.fileName || t('galleryDocument')}
                </Text>
                <View style={styles.docActions}>
                  <TouchableOpacity
                    style={styles.docBtn}
                    onPress={() => void openLink(file.url)}>
                    <Text style={styles.docBtnText}>
                      {t('galleryOpenDocument')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.docBtn}
                    disabled={downloading}
                    onPress={() => void onDownload(file)}>
                    <Text style={styles.docBtnText}>{t('galleryDownload')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          {galleryPostFiles(post).length ? (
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
          ) : null}
        </ScrollView>
      )}
      {fullUri ? (
        <FullScreenImage
          uri={fullUri}
          visible={fullImage}
          onClose={() => setFullImage(false)}
          onDownload={() => {
            const file = post
              ? galleryPostFiles(post).find(item => item.url === fullUri)
              : undefined;
            void onDownload(file);
          }}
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
  mediaBlock: {width: '100%', marginTop: 12},
  fileName: {
    marginTop: 8,
    color: Colors.lightGold,
    fontWeight: '700',
  },
  docCard: {
    width: '100%',
    marginTop: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
    padding: 12,
  },
  docTitle: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
  docActions: {flexDirection: 'row', gap: 8, marginTop: 10},
  docBtn: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    paddingVertical: 10,
    alignItems: 'center',
  },
  docBtnText: {color: Colors.templeGold, fontWeight: '800'},
});
