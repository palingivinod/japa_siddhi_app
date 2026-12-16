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
  categoryCover,
  categoryLabel,
  childCategories,
  GalleryCategory,
  galleryCoverFile,
  galleryPostFiles,
  galleryPostLinks,
  GalleryPost,
  isTopLevelCategory,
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
  const [subcategories, setSubcategories] = useState<GalleryCategory[]>([]);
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
      setSubcategories(
        nextCategory && isTopLevelCategory(nextCategory)
          ? childCategories(catalog.categories || [], categoryId)
          : [],
      );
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
      ) : subcategories.length === 0 && posts.length === 0 ? (
        <Text style={styles.empty}>{t('galleryCategoryEmpty')}</Text>
      ) : (
        <>
          {subcategories.length > 0 ? (
            <View style={styles.subBlock}>
              <Text style={styles.section}>{t('gallerySubcategories')}</Text>
              {subcategories.map(item => {
                const cover = categoryCover(item);
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.subCard}
                    activeOpacity={0.85}
                    onPress={() =>
                      navigation.push('GalleryCategory', {
                        categoryId: item.id,
                        title: categoryLabel(item, t('galary')),
                      })
                    }>
                    {cover ? (
                      <Image source={{uri: cover}} style={styles.subCover} />
                    ) : (
                      <View style={[styles.subCover, styles.coverFallback]}>
                        <Text style={styles.coverEmoji}>🖼️</Text>
                      </View>
                    )}
                    {item.iconUrl && item.imageUrl ? (
                      <Image
                        source={{uri: item.iconUrl}}
                        style={styles.subIcon}
                      />
                    ) : null}
                    <View style={styles.subCopy}>
                      {item.title ? (
                        <Text style={styles.subTitle}>{item.title}</Text>
                      ) : null}
                      {item.description ? (
                        <Text style={styles.subDesc}>{item.description}</Text>
                      ) : null}
                      {!item.title && !item.description ? (
                        <Text style={styles.subTitle}>
                          {t('galleryOpenCategory')}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={styles.chevron}>›</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          {posts.length === 0 ? (
            subcategories.length > 0 ? null : (
              <Text style={styles.empty}>{t('galleryNoPosts')}</Text>
            )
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
              {galleryCoverFile(post) ? (
                <Image
                  source={{uri: galleryCoverFile(post)?.url}}
                  style={[styles.thumb, {height: tile}]}
                />
              ) : (
                <View style={[styles.thumb, styles.mediaThumb, {height: tile}]}>
                  <Text style={styles.mediaIcon}>
                    {post.kind === 'video'
                      ? '▶'
                      : post.kind === 'audio'
                        ? '♪'
                        : post.kind === 'document'
                          ? '📄'
                          : '↗'}
                  </Text>
                  <Text style={styles.mediaKind}>
                    {post.kind === 'video'
                      ? t('galleryVideo')
                      : post.kind === 'audio'
                        ? t('galleryAudio')
                        : post.kind === 'document'
                          ? t('galleryDocument')
                          : t('galleryLinkPost')}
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
              {galleryPostLinks(post).length ? (
                <Text style={styles.postDesc} numberOfLines={1}>
                  {galleryPostLinks(post)
                    .map(link => link.label || link.url)
                    .join(' · ')}
                </Text>
              ) : null}
              {galleryPostFiles(post).some(file => file.kind === 'document') ? (
                <Text style={styles.postDesc} numberOfLines={1}>
                  {t('galleryDocument')}
                </Text>
              ) : null}
            </TouchableOpacity>
          ))}
            </View>
          )}
        </>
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
  subBlock: {marginBottom: 8},
  section: {
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
  },
  subCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    marginBottom: 12,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 12,
  },
  subCover: {
    width: 88,
    height: 88,
    backgroundColor: Colors.iconBackground,
  },
  coverFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverEmoji: {fontSize: 28},
  subIcon: {
    position: 'absolute',
    left: 58,
    bottom: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.white,
    backgroundColor: Colors.white,
  },
  subCopy: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  subTitle: {
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '800',
  },
  subDesc: {
    marginTop: 4,
    color: Colors.leafGreen,
    fontSize: 13,
    fontWeight: '600',
  },
  chevron: {
    fontSize: 28,
    color: Colors.templeGold,
    fontWeight: '300',
  },
});
