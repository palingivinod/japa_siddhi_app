import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import PrimaryButton from '../common/PrimaryButton';
import AdminScreenLayout from './AdminScreenLayout';
import AdminSevaOrderPrefixes from './AdminSevaOrderPrefixes';

type SevaOffering = {
  key: string;
  name: string;
  inStock: boolean;
  hasSubcategories?: boolean;
  custom?: boolean;
  categoryId?: string;
  description?: string;
  imageUrl?: string;
  translations?: Record<string, {title?: string; description?: string}>;
};

/** Keep in sync with backend SEVA_OFFERING_KEYS (incl. Yantras). */
const EXPECTED_SEVA_OFFERINGS: Array<{
  key: string;
  name: string;
  defaultInStock: boolean;
}> = [
  {key: 'BanaLingam', name: 'Baanalingam', defaultInStock: true},
  {key: 'RamakotiBooks', name: 'Ramakoti Books', defaultInStock: true},
  {key: 'HomaBhasma', name: 'Homa Bhasmam', defaultInStock: true},
  {key: 'BiravaPendant', name: 'Bhirava Pendant', defaultInStock: true},
  {key: 'ShivakotiBooks', name: 'Siva Koti Books', defaultInStock: true},
  {key: 'GouMayaBhasma', name: 'Pooja Bhasmam', defaultInStock: true},
  {key: 'Yantras', name: 'Yantras', defaultInStock: false},
];

const mergeSevaOfferings = (rows: any[]): SevaOffering[] => {
  const byKey = new Map<string, SevaOffering>();
  for (const row of rows) {
    const key = String(row?.key || '').trim();
    if (!key) {
      continue;
    }
    byKey.set(key, {
      key,
      name: String(row?.name || key),
      inStock: row?.inStock !== false,
      hasSubcategories: Boolean(row?.hasSubcategories),
      custom: Boolean(row?.custom),
      categoryId: row?.categoryId ? String(row.categoryId) : undefined,
      description: row?.description ? String(row.description) : undefined,
      imageUrl: row?.imageUrl ? String(row.imageUrl) : undefined,
      translations:
        row?.translations && typeof row.translations === 'object'
          ? row.translations
          : undefined,
    });
  }
  const fixed = EXPECTED_SEVA_OFFERINGS.map(expected => {
    const existing = byKey.get(expected.key);
    if (existing) {
      return {
        ...existing,
        name: expected.name,
        hasSubcategories: expected.key === 'Yantras',
        custom: false,
      };
    }
    return {
      key: expected.key,
      name: expected.name,
      inStock: expected.defaultInStock,
      hasSubcategories: expected.key === 'Yantras',
      custom: false,
    };
  });
  const custom = Array.from(byKey.values()).filter(
    row => row.custom || String(row.key).startsWith('Hub_'),
  );
  return [...fixed, ...custom];
};

const AdminProductsScreen = () => {
  const navigation = useNavigation<any>();
  const [sevaOfferings, setSevaOfferings] = useState<SevaOffering[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sevaRes = await apiService.get('/admin/seva-offerings-stock');
      const sevaRows = Array.isArray(sevaRes?.data?.data)
        ? sevaRes.data.data
        : [];
      setSevaOfferings(mergeSevaOfferings(sevaRows));
    } catch (err) {
      setSevaOfferings(mergeSevaOfferings([]));
      Alert.alert(
        'Could not load stock',
        getApiError(err, 'Could not load seva offerings.'),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const toggleSevaStock = async (item: SevaOffering) => {
    const nextInStock = !item.inStock;
    setBusyId(item.key);
    try {
      await apiService.put(`/admin/seva-offerings-stock/${item.key}`, {
        inStock: nextInStock,
      });
      setSevaOfferings(current =>
        current.map(row =>
          row.key === item.key ? {...row, inStock: nextInStock} : row,
        ),
      );
    } catch (err) {
      Alert.alert(
        'Could not update stock',
        getApiError(err, 'Could not update seva offering stock.'),
      );
    } finally {
      setBusyId('');
    }
  };

  const confirmDeleteCategory = (item: SevaOffering) => {
    if (!item.categoryId) {
      return;
    }
    Alert.alert(
      'Delete Seva item',
      `Remove "${item.name}" and all its subcategories?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusyId(item.key);
            try {
              await apiService.delete(
                `/admin/seva-hub-categories/${encodeURIComponent(item.categoryId!)}`,
              );
              setSevaOfferings(current =>
                current.filter(row => row.key !== item.key),
              );
            } catch (err) {
              Alert.alert('Delete failed', getApiError(err, 'Could not delete.'));
            } finally {
              setBusyId('');
            }
          },
        },
      ],
    );
  };

  return (
    <AdminScreenLayout title="Seva Hub Stock" tab="AdminDashboard" showBack>
      <Text style={styles.heading}>Seva Hub Stock</Text>
      <Text style={styles.sub}>
        Mark Seva Hub offerings In or Out of Stock for devotees. Add new items
        with subcategories below. Rewards are managed under Configure Rewards.
      </Text>

      <PrimaryButton
        title="ADD SEVA ITEM"
        onPress={() => navigation.navigate('AdminSevaCategoryEdit', {})}
      />

      <Text style={styles.section}>Seva Hub offerings</Text>
      <Text style={styles.hint}>
        Fixed offerings keep stock toggle only. Yantras and any item you add get
        Manage items for subcategories (picture, title, description, stock).
      </Text>

      {loading ? <ActivityIndicator color={Colors.templeGold} /> : null}

      {!loading && sevaOfferings.length === 0 ? (
        <Text style={styles.empty}>No seva offerings found.</Text>
      ) : null}

      {sevaOfferings.map(item => {
        const inStock = item.inStock;
        const isYantras = item.key === 'Yantras';
        const canManage = isYantras || Boolean(item.custom);
        return (
          <View key={item.key} style={styles.card}>
            <View style={styles.copy}>
              <Text style={styles.name}>{item.name}</Text>
              {item.categoryId || item.key ? (
                <Text selectable style={styles.meta}>
                  ID: {item.categoryId || item.key}
                </Text>
              ) : null}
              <Text
                style={[
                  styles.meta,
                  inStock ? styles.metaOn : styles.metaOff,
                ]}>
                {inStock ? 'In Stock' : 'Out of Stock'}
                {item.custom ? ' · Custom' : ''}
              </Text>
              {canManage ? (
                <TouchableOpacity
                  style={styles.manageBtn}
                  onPress={() => {
                    if (isYantras) {
                      navigation.navigate('AdminYantras');
                      return;
                    }
                    navigation.navigate('AdminSevaCategoryItems', {
                      categoryId: item.categoryId,
                      categoryName: item.name,
                    });
                  }}>
                  <Text style={styles.manageText}>
                    {isYantras
                      ? 'Manage yantra items →'
                      : 'Manage subcategory items →'}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {item.custom ? (
                <View style={styles.customActions}>
                  <TouchableOpacity
                    onPress={() =>
                      navigation.navigate('AdminSevaCategoryEdit', {
                        id: item.categoryId,
                        key: item.key,
                        name: item.name,
                        description: item.description,
                        imageUrl: item.imageUrl,
                        inStock: item.inStock,
                        translations: item.translations,
                      })
                    }>
                    <Text style={styles.linkText}>Edit category</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={busyId === item.key}
                    onPress={() => confirmDeleteCategory(item)}>
                    <Text style={[styles.linkText, styles.deleteText]}>
                      Delete
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
            <TouchableOpacity
              style={[styles.pill, inStock ? styles.pillOn : styles.pillOff]}
              onPress={() => toggleSevaStock(item)}
              disabled={busyId === item.key}>
              <Text
                style={[
                  styles.pillText,
                  inStock ? styles.pillTextOn : styles.pillTextOff,
                ]}>
                {busyId === item.key
                  ? '...'
                  : inStock
                    ? 'Mark Out of Stock'
                    : 'Mark In Stock'}
              </Text>
            </TouchableOpacity>
          </View>
        );
      })}

      <AdminSevaOrderPrefixes />
    </AdminScreenLayout>
  );
};

export default AdminProductsScreen;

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
  section: {
    marginTop: 18,
    marginBottom: 6,
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  hint: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  empty: {
    marginTop: 16,
    color: Colors.textSecondary,
    fontSize: 13,
  },
  card: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  copy: {flex: 1},
  name: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 16},
  meta: {marginTop: 4, fontSize: 12, fontWeight: '700'},
  metaOn: {color: Colors.leafGreen},
  metaOff: {color: '#B45309'},
  manageBtn: {marginTop: 8},
  manageText: {color: Colors.leafGreen, fontWeight: '800', fontSize: 13},
  customActions: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 8,
  },
  linkText: {color: Colors.leafGreen, fontWeight: '800', fontSize: 13},
  deleteText: {color: '#BE185D'},
  pill: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1.5,
  },
  pillOn: {
    backgroundColor: '#EAF4E2',
    borderColor: Colors.leafGreen,
  },
  pillOff: {
    backgroundColor: '#FCE7F3',
    borderColor: '#BE185D',
  },
  pillText: {fontWeight: '800', fontSize: 12},
  pillTextOn: {color: Colors.leafGreen},
  pillTextOff: {color: '#BE185D'},
});
