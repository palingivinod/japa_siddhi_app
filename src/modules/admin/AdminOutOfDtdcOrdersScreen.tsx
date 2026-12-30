import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import PreviousOutOfDtdcTrackHint from './PreviousOutOfDtdcTrackHint';
import {
  mapPreviousOutOfDtdcTrackIds,
  pickPreviousOutOfDtdcTrackId,
  suggestPreviousOutOfDtdcTrackId,
  PreviousOutOfDtdcTrackId as PreviousTrackRow,
} from './previousOutOfDtdcTrackId';

type Platform = {
  id: number;
  name: string;
  trackingUrl: string;
};

type OutOrder = {
  id: string;
  orderNo: string;
  product: string;
  customer: string;
  status: string;
  customerMobile?: string;
  shippingChannel?: string;
  updatedAt?: string;
  outDtdcPlatformId?: number | null;
  outDtdcPlatformName?: string;
  outDtdcTrackId?: string;
  courierTrackingUrl?: string;
};

type Draft = {
  platformId: string;
  trackId: string;
};

/**
 * Shipped orders marked "Sent to out of DTDC" — no DTDC AWB.
 * Admin selects the platform, enters the track ID, and marks Delivered.
 */
const AdminOutOfDtdcOrdersScreen = () => {
  const navigation = useNavigation<any>();
  const [orders, setOrders] = useState<OutOrder[]>([]);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [previousTrackIds, setPreviousTrackIds] = useState<PreviousTrackRow[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [orderRes, platformRes, previousRes] = await Promise.all([
        apiService.get('/admin/orders/out-of-dtdc'),
        apiService.get('/admin/delivery-platforms'),
        apiService
          .get('/admin/orders/out-of-dtdc/previous-track-id')
          .catch(() => null),
      ]);
      const rows = Array.isArray(orderRes.data?.data)
        ? orderRes.data.data
        : [];
      const platformRows = Array.isArray(platformRes.data?.data)
        ? platformRes.data.data
        : [];
      const nextPlatforms = platformRows.map((row: any) => ({
        id: Number(row.id),
        name: String(row.name || ''),
        trackingUrl: String(row.trackingUrl || row.tracking_url || ''),
      }));
      const nextOrders: OutOrder[] = rows.map((row: any) => ({
        id: String(row.id),
        orderNo: String(row.orderNo || `#${row.id}`),
        product: String(row.product || 'Item'),
        customer: String(row.customer || 'Devotee'),
        status: String(row.status || 'Shipped'),
        customerMobile: String(row.customerMobile || ''),
        shippingChannel: String(row.shippingChannel || 'OUT_OF_DTDC'),
        updatedAt: String(row.updatedAt || row.createdAt || ''),
        outDtdcPlatformId: Number(row.outDtdcPlatformId || 0) || null,
        outDtdcPlatformName: String(row.outDtdcPlatformName || ''),
        outDtdcTrackId: String(row.outDtdcTrackId || ''),
        courierTrackingUrl: String(row.courierTrackingUrl || ''),
      }));
      const nextDrafts: Record<string, Draft> = {};
      nextOrders.forEach(order => {
        nextDrafts[order.id] = {
          platformId: order.outDtdcPlatformId
            ? String(order.outDtdcPlatformId)
            : '',
          trackId: order.outDtdcTrackId || '',
        };
      });
      setPlatforms(nextPlatforms);
      setOrders(nextOrders);
      setDrafts(nextDrafts);
      setPreviousTrackIds(
        mapPreviousOutOfDtdcTrackIds(previousRes?.data?.data),
      );
    } catch (err) {
      setOrders([]);
      setPreviousTrackIds([]);
      setError(getApiError(err, 'Could not load out-of-DTDC orders.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const setDraft = (orderId: string, patch: Partial<Draft>) => {
    setDrafts(prev => ({
      ...prev,
      [orderId]: {
        platformId: prev[orderId]?.platformId || '',
        trackId: prev[orderId]?.trackId || '',
        ...patch,
      },
    }));
  };

  const saveTracking = async (order: OutOrder) => {
    const draft = drafts[order.id] || {platformId: '', trackId: ''};
    if (!draft.platformId) {
      Alert.alert('Required', 'Select a delivery platform.');
      return;
    }
    if (!draft.trackId.trim()) {
      Alert.alert('Required', 'Enter the track ID.');
      return;
    }
    setBusyId(order.id);
    try {
      const response = await apiService.put(
        `/admin/orders/${order.id}/out-of-dtdc-tracking`,
        {
          platformId: Number(draft.platformId),
          trackId: draft.trackId.trim(),
        },
      );
      const saved = response.data?.data || {};
      setOrders(prev =>
        prev.map(row =>
          row.id === order.id
            ? {
                ...row,
                outDtdcPlatformId:
                  Number(saved.platformId || saved.outDtdcPlatformId) || null,
                outDtdcPlatformName: String(
                  saved.platformName || saved.outDtdcPlatformName || '',
                ),
                outDtdcTrackId: String(
                  saved.trackId || saved.outDtdcTrackId || '',
                ),
                courierTrackingUrl: String(
                  saved.trackingUrl || saved.courierTrackingUrl || '',
                ),
              }
            : row,
        ),
      );
      const savedTrackId = String(
        saved.trackId || saved.outDtdcTrackId || draft.trackId.trim(),
      );
      setPreviousTrackIds(prev => [
        {
          orderId: order.id,
          trackId: savedTrackId,
          platformId: Number(draft.platformId) || null,
        },
        ...prev.filter(row => row.orderId !== order.id),
      ]);
      Alert.alert('Saved', `${order.orderNo} track ID saved.`);
    } catch (err) {
      Alert.alert(
        'Save failed',
        getApiError(err, 'Could not save track ID.'),
      );
    } finally {
      setBusyId('');
    }
  };

  const markDelivered = async (order: OutOrder) => {
    setBusyId(order.id);
    try {
      await apiService.put(`/admin/orders/${order.id}/status`, {
        status: 'Delivered',
      });
      setOrders(prev => prev.filter(row => row.id !== order.id));
      Alert.alert('Updated', `${order.orderNo} marked Delivered.`);
    } catch (err) {
      Alert.alert(
        'Update failed',
        getApiError(err, 'Could not mark Delivered.'),
      );
    } finally {
      setBusyId('');
    }
  };

  return (
    <AdminScreenLayout
      title="Out of DTDC"
      tab="AdminOrders"
      showBack
      enableScrollToTop
      enableScrollBottom
      enableFastScroll>
      <Text style={styles.heading}>Out of DTDC</Text>
      <Text style={styles.sub}>
        Select the platform and enter the track ID. The devotee then sees that
        ID and the matching tracking link. Mark Delivered when the parcel is
        handed over.
      </Text>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && error ? (
        <TouchableOpacity onPress={() => void load()}>
          <Text style={styles.error}>{error} Tap to retry.</Text>
        </TouchableOpacity>
      ) : null}

      {!loading && !error && orders.length === 0 ? (
        <Text style={styles.empty}>
          No out-of-DTDC shipments waiting. After Shipped, use Sent to out of
          DTDC on the order screen.
        </Text>
      ) : null}

      {orders.map(order => {
        const busy = busyId === order.id;
        const draft = drafts[order.id] || {platformId: '', trackId: ''};
        const previousTrackId = pickPreviousOutOfDtdcTrackId(
          previousTrackIds,
          order.id,
          draft.platformId,
        );
        return (
          <View key={order.id} style={styles.card}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() =>
                navigation.navigate('AdminOrderDetails', {orderId: order.id})
              }>
              <Text style={styles.orderNo}>{order.orderNo}</Text>
              <Text style={styles.product}>{order.product}</Text>
              <Text style={styles.meta}>
                {order.customer}
                {order.customerMobile ? ` · ${order.customerMobile}` : ''}
              </Text>
              <Text style={styles.status}>Status: {order.status}</Text>
            </TouchableOpacity>

            <Text style={styles.fieldLabel}>Delivery platform</Text>
            <View style={styles.chips}>
              {platforms.map(platform => {
                const selected = draft.platformId === String(platform.id);
                return (
                  <TouchableOpacity
                    key={platform.id}
                    style={[styles.chip, selected && styles.chipOn]}
                    disabled={busy}
                    onPress={() =>
                      setDraft(order.id, {platformId: String(platform.id)})
                    }>
                    <Text
                      style={[styles.chipText, selected && styles.chipTextOn]}>
                      {platform.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {!platforms.length ? (
              <Text style={styles.hint}>
                Add a platform under Delivery Platforms first.
              </Text>
            ) : null}

            <Text style={styles.fieldLabel}>Track ID</Text>
            <TextInput
              style={styles.input}
              value={draft.trackId}
              onChangeText={trackId => setDraft(order.id, {trackId})}
              placeholder="Enter track ID"
              placeholderTextColor={Colors.textSecondary}
              autoCapitalize="characters"
              editable={!busy}
            />
            <PreviousOutOfDtdcTrackHint
              trackId={suggestPreviousOutOfDtdcTrackId(
                previousTrackId,
                draft.trackId,
              )}
              disabled={busy}
              onUse={(trackId: string) => setDraft(order.id, {trackId})}
            />
            {order.outDtdcTrackId ? (
              <Text style={styles.saved}>
                Saved: {order.outDtdcPlatformName || 'Platform'} ·{' '}
                {order.outDtdcTrackId}
              </Text>
            ) : (
              <Text style={styles.hint}>
                Devotee sees the tracking card after this ID is saved.
              </Text>
            )}
            {order.courierTrackingUrl ? (
              <TouchableOpacity
                onPress={() =>
                  Linking.openURL(order.courierTrackingUrl || '').catch(() => {
                    Alert.alert('Link error', 'Unable to open tracking link.');
                  })
                }>
                <Text style={styles.link}>Open saved tracking link</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[styles.saveBtn, busy && styles.disabled]}
              disabled={busy}
              onPress={() => void saveTracking(order)}>
              <Text style={styles.saveBtnText}>
                {busy ? '...' : 'SAVE TRACK ID'}
              </Text>
            </TouchableOpacity>

            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.openBtn, busy && styles.disabled]}
                disabled={busy}
                onPress={() =>
                  navigation.navigate('AdminOrderDetails', {
                    orderId: order.id,
                  })
                }>
                <Text style={styles.openBtnText}>OPEN</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.deliverBtn, busy && styles.disabled]}
                disabled={busy}
                onPress={() => void markDelivered(order)}>
                <Text style={styles.deliverBtnText}>
                  {busy ? '...' : 'MARK DELIVERED'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </AdminScreenLayout>
  );
};

export default AdminOutOfDtdcOrdersScreen;

const styles = StyleSheet.create({
  heading: {fontSize: 26, fontWeight: '800', color: Colors.sacredBrown},
  sub: {
    marginTop: 6,
    marginBottom: 14,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  center: {paddingVertical: 28, alignItems: 'center'},
  error: {color: '#B3261E', fontWeight: '700', marginBottom: 12},
  empty: {color: Colors.textSecondary, lineHeight: 20, marginTop: 8},
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 10,
  },
  orderNo: {fontSize: 16, fontWeight: '800', color: Colors.sacredBrown},
  product: {marginTop: 4, fontWeight: '700', color: Colors.textPrimary},
  meta: {marginTop: 4, color: Colors.textSecondary, fontSize: 13},
  status: {
    marginTop: 6,
    fontWeight: '700',
    color: Colors.leafGreen,
    fontSize: 13,
  },
  fieldLabel: {
    marginTop: 12,
    marginBottom: 6,
    fontWeight: '700',
    color: Colors.sacredBrown,
    fontSize: 13,
  },
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  chip: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipOn: {
    backgroundColor: Colors.templeGold,
    borderColor: Colors.templeGold,
  },
  chipText: {fontWeight: '800', color: Colors.sacredBrown, fontSize: 12},
  chipTextOn: {color: Colors.white},
  input: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.textPrimary,
    backgroundColor: '#FFFDF8',
  },
  hint: {marginTop: 6, color: Colors.textSecondary, fontSize: 12, lineHeight: 18},
  saved: {
    marginTop: 6,
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 12,
  },
  link: {
    marginTop: 6,
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 13,
  },
  saveBtn: {
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: Colors.templeGold,
    paddingVertical: 11,
    alignItems: 'center',
  },
  saveBtnText: {fontWeight: '800', color: Colors.white, fontSize: 13},
  actions: {flexDirection: 'row', gap: 8, marginTop: 12},
  openBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    paddingVertical: 11,
    alignItems: 'center',
  },
  openBtnText: {fontWeight: '800', color: Colors.sacredBrown, fontSize: 13},
  deliverBtn: {
    flex: 1.2,
    borderRadius: 12,
    backgroundColor: Colors.leafGreen,
    paddingVertical: 11,
    alignItems: 'center',
  },
  deliverBtnText: {fontWeight: '800', color: Colors.white, fontSize: 13},
  disabled: {opacity: 0.6},
});
