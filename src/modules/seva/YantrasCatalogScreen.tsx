import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService, {getApiError} from '../../services/apiService';
import {resolveMediaUrl} from '../../services/profilePhoto';
import Colors from '../../theme/colors';
import {getLocalizedYantra} from '../../utils/localizedContent';
import {
  checkJapaUnlock,
  fetchUserTotalJapas,
  parseJapaUnlockCount,
} from '../../utils/japaUnlockGate';
import ScreenLayout from '../common/ScreenLayout';

type YantraItem = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
  japaUnlockCount: number;
  translations?: Record<string, {title?: string; description?: string}>;
};

/**
 * Member: list of Yantra subcategories. Tap an in-stock item → normal
 * SevaRequest delivery form (YantrasForm), not BanaLingam.
 */
const YantrasCatalogScreen = () => {
  const {t, language} = useLanguage();
  const navigation = useNavigation<any>();
  const [items, setItems] = useState<YantraItem[]>([]);
  const [userTotalJapas, setUserTotalJapas] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [response, total] = await Promise.all([
        apiService.get('/home/yantra-products'),
        fetchUserTotalJapas(path => apiService.get(path)),
      ]);
      setUserTotalJapas(total);
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      setItems(
        rows.map((row: any) => ({
          id: String(row.id),
          title: String(row.title || ''),
          description: String(row.description || ''),
          imageUrl: String(row.imageUrl || ''),
          inStock: row.inStock !== false,
          japaUnlockCount: parseJapaUnlockCount(row.japaUnlockCount),
          translations:
            row.translations && typeof row.translations === 'object'
              ? row.translations
              : undefined,
        })),
      );
    } catch (err) {
      setItems([]);
      setError(getApiError(err, 'Could not load yantras.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onSelect = (item: YantraItem) => {
    const localized = getLocalizedYantra(item, language);
    const title = localized.title || item.title || t('tileYantras');
    if (!item.inStock) {
      Alert.alert(
        t('alertItemOutOfStock'),
        t('outOfStockMessage') ||
          'This item is currently out of stock. Please check again later.',
        [{text: t('ok') || 'OK'}],
      );
      return;
    }
    const unlock = checkJapaUnlock(item.japaUnlockCount, userTotalJapas);
    if (unlock.locked) {
      Alert.alert(
        t('yantraUnlockTitle') || 'Complete more Japas to unlock',
        t('yantraUnlockMessage', {
          title,
          required: unlock.required.toLocaleString('en-IN'),
          current: unlock.current.toLocaleString('en-IN'),
          remaining: unlock.remaining.toLocaleString('en-IN'),
        }) ||
          `Complete ${unlock.required.toLocaleString('en-IN')} Japas to unlock ${title}. You have completed ${unlock.current.toLocaleString('en-IN')} Japas so far.`,
        [{text: t('ok') || 'OK'}],
      );
      return;
    }
    navigation.navigate('YantrasForm', {
      yantraId: item.id,
      yantraTitle: title,
      yantraDescription: localized.description,
      yantraImageUrl: item.imageUrl,
      yantraJapaUnlockCount: item.japaUnlockCount,
    });
  };

  return (
    <ScreenLayout title={t('tileYantras')} showBack tab="SevaHub">
      <Text style={styles.heading}>{t('tileYantras')}</Text>
      <Text style={styles.sub}>
        {t('yantrasPickSub') ||
          'Choose a yantra, then enter delivery details.'}
      </Text>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && error ? (
        <View style={styles.center}>
          <Text style={styles.message}>{error}</Text>
          <TouchableOpacity style={styles.retry} onPress={() => void load()}>
            <Text style={styles.retryText}>↻</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!loading && !error && items.length === 0 ? (
        <Text style={styles.message}>
          {t('activityNoData') || 'No yantras available yet.'}
        </Text>
      ) : null}

      {!loading && !error
        ? items.map(item => {
            const localized = getLocalizedYantra(item, language);
            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.card, !item.inStock && styles.cardOos]}
                activeOpacity={0.85}
                onPress={() => onSelect(item)}>
                {item.imageUrl ? (
                  <Image
                    source={{uri: resolveMediaUrl(item.imageUrl) || undefined}}
                    style={styles.thumb}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={[styles.thumb, styles.thumbEmpty]}>
                    <Text style={styles.thumbEmptyText}>ॐ</Text>
                  </View>
                )}
                <View style={styles.copy}>
                  <Text style={styles.title}>{localized.title}</Text>
                  {localized.description ? (
                    <Text style={styles.desc} numberOfLines={3}>
                      {localized.description}
                    </Text>
                  ) : null}
                  <Text
                    style={[
                      styles.stock,
                      item.inStock ? styles.stockOn : styles.stockOff,
                    ]}>
                    {item.inStock
                      ? t('inStock') || 'In Stock'
                      : t('outOfStock') || 'Out of Stock'}
                  </Text>
                  {item.japaUnlockCount > 0 ? (
                    <Text
                      style={[
                        styles.unlock,
                        checkJapaUnlock(item.japaUnlockCount, userTotalJapas)
                          .locked
                          ? styles.unlockLocked
                          : styles.unlockOpen,
                      ]}>
                      {t('yantraUnlockAt', {
                        count: item.japaUnlockCount.toLocaleString('en-IN'),
                      }) ||
                        `Unlocks at ${item.japaUnlockCount.toLocaleString('en-IN')} Japas`}
                    </Text>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })
        : null}
    </ScreenLayout>
  );
};

export default YantrasCatalogScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  sub: {
    marginTop: 6,
    marginBottom: 8,
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  center: {paddingVertical: 36, alignItems: 'center'},
  message: {
    marginTop: 16,
    color: Colors.textSecondary,
    textAlign: 'center',
    fontSize: 14,
  },
  retry: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  retryText: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 18},
  card: {
    marginTop: 12,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
    flexDirection: 'row',
    gap: 12,
  },
  cardOos: {opacity: 0.72},
  thumb: {
    width: 88,
    height: 88,
    borderRadius: 14,
    backgroundColor: Colors.cream,
  },
  thumbEmpty: {alignItems: 'center', justifyContent: 'center'},
  thumbEmptyText: {fontSize: 28, color: Colors.leafGreen},
  copy: {flex: 1},
  title: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 16},
  desc: {
    marginTop: 4,
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  stock: {marginTop: 8, fontSize: 12, fontWeight: '800'},
  stockOn: {color: Colors.leafGreen},
  stockOff: {color: '#B45309'},
  unlock: {marginTop: 4, fontSize: 12, fontWeight: '700'},
  unlockLocked: {color: '#B45309'},
  unlockOpen: {color: Colors.leafGreen},
});
