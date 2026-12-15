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
import AdminScreenLayout from './AdminScreenLayout';

type OutOrder = {
  id: string;
  orderNo: string;
  product: string;
  customer: string;
  status: string;
  customerMobile?: string;
  shippingChannel?: string;
  updatedAt?: string;
};

/**
 * Shipped orders marked "Sent to out of DTDC" — no DTDC AWB.
 * Admin updates next status (Delivered) here or from order details.
 */
const AdminOutOfDtdcOrdersScreen = () => {
  const navigation = useNavigation<any>();
  const [orders, setOrders] = useState<OutOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/orders/out-of-dtdc');
      const rows = Array.isArray(response.data?.data)
        ? response.data.data
        : [];
      setOrders(
        rows.map((row: any) => ({
          id: String(row.id),
          orderNo: String(row.orderNo || `#${row.id}`),
          product: String(row.product || 'Item'),
          customer: String(row.customer || 'Devotee'),
          status: String(row.status || 'Shipped'),
          customerMobile: String(row.customerMobile || ''),
          shippingChannel: String(row.shippingChannel || 'OUT_OF_DTDC'),
          updatedAt: String(row.updatedAt || row.createdAt || ''),
        })),
      );
    } catch (err) {
      setOrders([]);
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
    <AdminScreenLayout title="Out of DTDC" tab="AdminOrders" showBack>
      <Text style={styles.heading}>Out of DTDC</Text>
      <Text style={styles.sub}>
        Shipped orders sent outside DTDC. Devotee already sees Shipped. Mark
        Delivered when the parcel is handed over.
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
