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
import ScreenLayout from '../common/ScreenLayout';

type YantraItem = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
};

/**
 * Member: list of Yantra subcategories. Tap an in-stock item → normal
 * SevaRequest delivery form (YantrasForm), not BanaLingam.
 */
const YantrasCatalogScreen = () => {
  const {t} = useLanguage();
  const navigation = useNavigation<any>();
  const [items, setItems] = useState<YantraItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/home/yantra-products');
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      setItems(
        rows.map((row: any) => ({
          id: String(row.id),
          title: String(row.title || ''),
          description: String(row.description || ''),
          imageUrl: String(row.imageUrl || ''),
          inStock: row.inStock !== false,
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
    if (!item.inStock) {
      Alert.alert(
        item.title || t('tileYantras'),
        t('outOfStockMessage') ||
          'This item is currently out of stock. Please check again later.',
        [{text: t('ok') || 'OK'}],
      );
      return;
    }
    navigation.navigate('YantrasForm', {
      yantraId: item.id,
      yantraTitle: item.title,
      yantraDescription: item.description,
      yantraImageUrl: item.imageUrl,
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
        ? items.map(item => (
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
                <Text style={styles.title}>{item.title}</Text>
                {item.description ? (
                  <Text style={styles.desc} numberOfLines={3}>
                    {item.description}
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
              </View>
            </TouchableOpacity>
          ))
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
});
