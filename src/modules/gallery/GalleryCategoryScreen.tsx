import React, {useCallback, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {getApiError} from '../../services/apiService';
import {
  GalleryCategory,
  GalleryPost,
  loadUserGallery,
} from '../../services/galleryApi';
import Colors from '../../theme/colors';
import ScreenLayout from '../common/ScreenLayout';
import ApiErrorPanel from '../common/ApiErrorPanel';

const GalleryCategoryScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const {width} = useWindowDimensions();
  const categoryId = String(route.params?.categoryId || '');
  const fallbackTitle = String(route.params?.title || t('galary'));

  const [category, setCategory] = useState<GalleryCategory | null>(null);
  const [posts, setPosts] = useState<GalleryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);

  const tile = Math.floor((width - 48) / 2);

  const load = useCallback(async () => {
    setError('');
    setRawError(null);
    setLoading(true);
    try {
      const catalog = await loadUserGallery();
      const nextCategory =
        catalog.categories.find(item => item.id === categoryId) || null;
      setCategory(nextCategory);
      setPosts(
        (catalog.posts || []).filter(item => item.categoryId === categoryId),
      );
    } catch (err: any) {
      setRawError(err);
      setError(getApiError(err, t('galleryLoadFailed')));
    } finally {
      setLoading(false);
    }
  }, [categoryId, t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const title = useMemo(
    () => category?.title || fallbackTitle,
    [category?.title, fallbackTitle],
  );

  return (
    <ScreenLayout title={title} showBack>
      {category?.description ? (
        <Text style={styles.intro}>{category.description}</Text>
      ) : null}
      {loading ? (
        <ActivityIndicator color={Colors.templeGold} style={styles.loader} />
      ) : error ? (
        <ApiErrorPanel error={error} rawError={rawError} onRetry={load} />
      ) : posts.length === 0 ? (
        <Text style={styles.empty}>{t('galleryNoPosts')}</Text>
      ) : (
        <View style={styles.grid}>
          {posts.map(post => (
            <TouchableOpacity
              key={post.id}
              style={[styles.tile, {width: tile}]}
              activeOpacity={0.88}
              onPress={() =>
                navigation.navigate('GalleryPost', {postId: post.id})
              }>
              {post.kind === 'image' ? (
                <Image
                  source={{uri: post.mediaUrl}}
                  style={[styles.thumb, {height: tile}]}
                />
              ) : (
                <View style={[styles.thumb, styles.mediaThumb, {height: tile}]}>
                  <Text style={styles.mediaIcon}>
                    {post.kind === 'video' ? '▶' : '♪'}
                  </Text>
                  <Text style={styles.mediaKind}>
                    {post.kind === 'video' ? t('galleryVideo') : t('galleryAudio')}
                  </Text>
                </View>
              )}
              {post.title ? (
                <Text style={styles.postTitle} numberOfLines={2}>
                  {post.title}
                </Text>
              ) : null}
              {post.description ? (
                <Text style={styles.postDesc} numberOfLines={2}>
                  {post.description}
                </Text>
              ) : null}
              {post.linkUrl ? (
                <Text style={styles.postDesc} numberOfLines={1}>
                  {post.linkLabel || post.linkUrl}
                </Text>
              ) : null}
            </TouchableOpacity>
          ))}
        </View>
      )}
    </ScreenLayout>
  );
};

export default GalleryCategoryScreen;

const styles = StyleSheet.create({
  intro: {
    color: Colors.leafGreen,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 12,
  },
  loader: {marginTop: 24},
  empty: {
    marginTop: 24,
    textAlign: 'center',
    color: Colors.leafGreen,
    fontSize: 15,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  tile: {
    marginBottom: 14,
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    backgroundColor: Colors.iconBackground,
  },
  mediaThumb: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2A2118',
  },
  mediaIcon: {
    color: Colors.white,
    fontSize: 28,
    fontWeight: '800',
  },
  mediaKind: {
    marginTop: 6,
    color: Colors.lightGold,
    fontSize: 13,
    fontWeight: '700',
  },
  postTitle: {
    paddingHorizontal: 8,
    paddingTop: 8,
    color: Colors.sacredBrown,
    fontSize: 13,
    fontWeight: '800',
  },
  postDesc: {
    paddingHorizontal: 8,
    paddingBottom: 8,
    paddingTop: 2,
    color: Colors.leafGreen,
    fontSize: 12,
    fontWeight: '600',
  },
});
