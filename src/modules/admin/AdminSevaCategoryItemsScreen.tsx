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
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import {resolveMediaUrl} from '../../services/profilePhoto';
import PrimaryButton from '../common/PrimaryButton';
import AdminScreenLayout from './AdminScreenLayout';

type ProductItem = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  inStock: boolean;
  japaUnlockCount: number;
  shippedNotifyTitle?: string;
  shippedNotifyMessage?: string;
  shippedNotifyImageUrl?: string;
  shippedNotifyVideoUrl?: string;
  translations?: Record<string, {title?: string; description?: string}>;
};

const AdminSevaCategoryItemsScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const categoryId = String(route.params?.categoryId || '').trim();
  const categoryName = String(route.params?.categoryName || 'Seva item').trim();
  const [items, setItems] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!categoryId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await apiService.get(
        `/admin/seva-hub-categories/${encodeURIComponent(categoryId)}/products`,
      );
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      setItems(
        rows.map((row: any) => ({
          id: String(row.id),
          title: String(row.title || ''),
          description: String(row.description || ''),
          imageUrl: String(row.imageUrl || ''),
          inStock: row.inStock !== false,
          japaUnlockCount: Math.max(
            0,
            Math.floor(Number(row.japaUnlockCount || 0)),
          ),
          translations:
            row.translations && typeof row.translations === 'object'
              ? row.translations
              : undefined,
        })),
      );
    } catch (err) {
      setItems([]);
      Alert.alert(
        'Could not load items',
        getApiError(err, 'Could not load subcategory items.'),
      );
    } finally {
      setLoading(false);
    }
  }, [categoryId, categoryName]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const toggleStock = async (item: ProductItem) => {
    const next = !item.inStock;
    setBusyId(item.id);
    try {
      await apiService.put(
        `/admin/seva-hub-products/${encodeURIComponent(item.id)}`,
        {inStock: next},
      );
      setItems(current =>
        current.map(row =>
          row.id === item.id ? {...row, inStock: next} : row,
        ),
      );
    } catch (err) {
      Alert.alert('Could not update stock', getApiError(err, 'Could not update stock.'));
    } finally {
      setBusyId('');
    }
  };

  const confirmDelete = (item: ProductItem) => {
    Alert.alert('Delete item', `Remove "${item.title}" for devotees?`, [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusyId(item.id);
          try {
            await apiService.delete(
              `/admin/seva-hub-products/${encodeURIComponent(item.id)}`,
            );
            setItems(current => current.filter(row => row.id !== item.id));
          } catch (err) {
            Alert.alert('Delete failed', getApiError(err, 'Could not delete.'));
          } finally {
            setBusyId('');
          }
        },
      },
    ]);
  };

  return (
    <AdminScreenLayout
      title={`${categoryName} items`}
      tab="AdminDashboard"
      showBack>
      <Text style={styles.heading}>Subcategories</Text>
      <Text style={styles.sub}>
        Add items with picture, title and description. Each has its own In/Out
        of stock. Devotees pick one, then fill the normal delivery form.
      </Text>

      <PrimaryButton
        title="ADD SUBCATEGORY ITEM"
        onPress={() =>
          navigation.navigate('AdminSevaCategoryItemEdit', {
            categoryId,
            categoryName,
          })
        }
      />

      {loading ? (
        <ActivityIndicator color={Colors.templeGold} style={{marginTop: 20}} />
      ) : null}

      {!loading && items.length === 0 ? (
        <Text style={styles.empty}>No subcategory items yet. Add the first one.</Text>
      ) : null}

      {items.map(item => (
        <View key={item.id} style={styles.card}>
          {item.imageUrl ? (
            <Image
              source={{uri: resolveMediaUrl(item.imageUrl) || undefined}}
              style={styles.thumb}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              <Text style={styles.thumbEmptyText}>No photo</Text>
            </View>
          )}
          <View style={styles.copy}>
            <Text style={styles.name}>{item.title}</Text>
            <Text selectable style={styles.meta}>
              Item ID: {item.id}
            </Text>
            {item.description ? (
              <Text style={styles.desc} numberOfLines={2}>
                {item.description}
              </Text>
            ) : null}
            <Text
              style={[styles.meta, item.inStock ? styles.metaOn : styles.metaOff]}>
              {item.inStock ? 'In Stock' : 'Out of Stock'}
            </Text>
            <Text style={styles.meta}>
              {item.japaUnlockCount > 0
                ? `Unlocks at ${item.japaUnlockCount.toLocaleString('en-IN')} Japas`
                : 'No japa lock (open for all)'}
            </Text>
            <View style={styles.actions}>
              <TouchableOpacity
                style={styles.linkBtn}
                onPress={() =>
                  navigation.navigate('AdminSevaCategoryItemEdit', {
                    categoryId,
                    categoryName,
                    id: item.id,
                    title: item.title,
                    description: item.description,
                    imageUrl: item.imageUrl,
                    inStock: item.inStock,
                    japaUnlockCount: item.japaUnlockCount,
                    shippedNotifyTitle: item.shippedNotifyTitle,
                    shippedNotifyMessage: item.shippedNotifyMessage,
                    shippedNotifyImageUrl: item.shippedNotifyImageUrl,
                    shippedNotifyVideoUrl: item.shippedNotifyVideoUrl,
                    translations: item.translations,
                  })
                }>
                <Text style={styles.linkText}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.linkBtn}
                disabled={busyId === item.id}
                onPress={() => void toggleStock(item)}>
                <Text style={styles.linkText}>
                  {busyId === item.id
                    ? '…'
                    : item.inStock
                      ? 'Mark OOS'
                      : 'Mark In Stock'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.linkBtn}
                disabled={busyId === item.id}
                onPress={() => confirmDelete(item)}>
                <Text style={[styles.linkText, styles.deleteText]}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ))}
    </AdminScreenLayout>
  );
};

export default AdminSevaCategoryItemsScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 6,
  },
  sub: {
    color: Colors.textSecondary,
    marginBottom: 14,
    fontSize: 13,
    lineHeight: 18,
  },
  empty: {
    marginTop: 16,
    color: Colors.textSecondary,
    fontSize: 13,
  },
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
  thumb: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: Colors.cream,
  },
  thumbEmpty: {alignItems: 'center', justifyContent: 'center'},
  thumbEmptyText: {fontSize: 10, color: Colors.textSecondary},
  copy: {flex: 1},
  name: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 15},
  desc: {marginTop: 4, color: Colors.textSecondary, fontSize: 12, lineHeight: 16},
  meta: {marginTop: 6, fontSize: 12, fontWeight: '700'},
  metaOn: {color: Colors.leafGreen},
  metaOff: {color: '#B45309'},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8},
  linkBtn: {paddingVertical: 2},
  linkText: {color: Colors.leafGreen, fontWeight: '800', fontSize: 13},
  deleteText: {color: '#BE185D'},
});
