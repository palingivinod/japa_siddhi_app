import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {
  categoryCover,
  categoryLabel,
  GalleryCategory,
  isTopLevelCategory,
  loadUserGallery,
} from '../../services/galleryApi';
import {getApiError} from '../../services/apiService';
import Colors from '../../theme/colors';
import ScreenLayout from '../common/ScreenLayout';
import ApiErrorPanel from '../common/ApiErrorPanel';

const GalleryScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [categories, setCategories] = useState<GalleryCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);

  const load = useCallback(async () => {
    setError('');
    setRawError(null);
    setLoading(true);
    try {
      const catalog = await loadUserGallery();
      setCategories((catalog.categories || []).filter(isTopLevelCategory));
    } catch (err: any) {
      setRawError(err);
      setError(getApiError(err, t('galleryLoadFailed')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <ScreenLayout title={t('galary')} showBack>
      {loading ? (
        <ActivityIndicator color={Colors.templeGold} style={styles.loader} />
      ) : error ? (
        <ApiErrorPanel error={error} rawError={rawError} onRetry={load} />
      ) : categories.length === 0 ? (
        <Text style={styles.empty}>{t('galleryEmpty')}</Text>
      ) : (
        categories.map(category => {
          const cover = categoryCover(category);
          return (
            <TouchableOpacity
              key={category.id}
              style={styles.card}
              activeOpacity={0.85}
              onPress={() =>
                navigation.navigate('GalleryCategory', {
                  categoryId: category.id,
                  title: categoryLabel(category, t('galary')),
                })
              }>
              {cover ? (
                <Image source={{uri: cover}} style={styles.cover} />
              ) : (
                <View style={[styles.cover, styles.coverFallback]}>
                  <Text style={styles.coverEmoji}>🖼️</Text>
                </View>
              )}
              {category.iconUrl && category.imageUrl ? (
                <Image source={{uri: category.iconUrl}} style={styles.icon} />
              ) : null}
              <View style={styles.copy}>
                {category.title ? (
                  <Text style={styles.title}>{category.title}</Text>
                ) : null}
                {category.description ? (
                  <Text style={styles.desc}>{category.description}</Text>
                ) : null}
                {!category.title && !category.description ? (
                  <Text style={styles.title}>{t('galleryOpenCategory')}</Text>
                ) : null}
              </View>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          );
        })
      )}
    </ScreenLayout>
  );
};

export default GalleryScreen;

const styles = StyleSheet.create({
  loader: {marginTop: 24},
  empty: {
    marginTop: 24,
    textAlign: 'center',
    color: Colors.leafGreen,
    fontSize: 15,
    fontWeight: '600',
  },
  card: {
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
  cover: {
    width: 88,
    height: 88,
    backgroundColor: Colors.iconBackground,
  },
  coverFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverEmoji: {fontSize: 28},
  icon: {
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
  copy: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  title: {
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '800',
  },
  desc: {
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
