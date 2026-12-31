import React, {useCallback, useMemo, useState} from 'react';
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
import {AdminOrder} from './adminData';
import {isTemplePrathistaYantraOrder} from './adminOrderFilters';
import {formatAdminDate} from './adminDateDisplay';

const STATUS_FILTERS = [
  {id: 'ALL', label: 'All'},
  {id: 'UNDER_REVIEW', label: 'Under Review'},
  {id: 'CONFIRMED', label: 'Confirmed'},
  {id: 'SHIPPED', label: 'Shipped'},
  {id: 'DELIVERED', label: 'Delivered'},
  {id: 'CANCELLED', label: 'Cancelled'},
] as const;

type StatusFilterId = (typeof STATUS_FILTERS)[number]['id'];

const mapStatus = (raw: string): AdminOrder['status'] => {
  const r = String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (r === 'DELIVERED') return 'Delivered';
  if (r === 'SHIPPED') return 'Shipped';
  if (r === 'PACKING') return 'Packing';
  if (r === 'CONFIRMED' || r === 'PROCESSING' || r === 'READY') return 'Confirmed';
  if (r === 'SANKALP_TAKEN' || r === 'SANKALP') return 'Sankalp Taken';
  if (r === 'CALLED_DEVOTEE' || r === 'CALLED_TALKED' || r === 'CALLED') {
    return 'Called Devotee';
  }
  if (r === 'CANCELLED' || r === 'CANCELED') return 'Cancelled';
  if (r === 'UNDER_REVIEW' || r === 'PENDING') return 'Under Review';
  return 'Processing';
};

const handleCall = (mobile?: string) => {
  if (!mobile) return;
  const clean = mobile.replace(/[^\d+]/g, '');
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Could not open phone dialer', 'Unable to open phone dialer.');
  });
};

const handleWhatsApp = (mobile?: string) => {
  if (!mobile) return;
  let clean = mobile.replace(/[^\d]/g, '');
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('Could not open WhatsApp', 'Unable to open WhatsApp.');
  });
};

const AdminTemplePrathistaYantraScreen = () => {
  const navigation = useNavigation<any>();
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterId>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiService.get('/admin/orders', {
        params: {limit: 500, offset: 0},
      });
      const rows: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
      const mapped: AdminOrder[] = rows
        .map(row => {
          const orderNoRaw = row.orderNo || row.orderNumber || `#${row.id}`;
          return {
            id: String(row.id),
            orderNo: String(orderNoRaw).startsWith('#')
              ? String(orderNoRaw)
              : `#${orderNoRaw}`,
            itemSequence: Number(row.itemSequence || 0) || null,
            product:
              row.itemName ||
              row.product ||
              'Temple Prathista Yantras',
            customer: row.customer || row.customerName || 'Devotee',
            date: row.createdAt ? String(row.createdAt).slice(0, 10) : 'Recent',
            createdAt: row.createdAt || '',
            status: mapStatus(row.status || row.orderStatus),
            remarks: row.remarks || '',
            orderType: String(row.orderType || ''),
            orderSource: String(row.orderSource || ''),
            orderGroup: 'normal',
            userId: row.userId != null ? Number(row.userId) : undefined,
            customerMobile: row.customerMobile || row.mobileNumber || '',
            mobileNumber: row.mobileNumber || row.customerMobile || '',
            mobileCountryCode: row.mobileCountryCode || '',
            courierName: row.courierName || '',
            trackingNumber: row.trackingNumber || '',
            trackingUrl: row.trackingUrl || '',
            userReceived: Boolean(row.userReceived),
            userReceivedAt: row.userReceivedAt || '',
          } as AdminOrder;
        })
        .filter(o => isTemplePrathistaYantraOrder(o));
      setOrders(mapped);
    } catch (err) {
      setError(getApiError(err, 'Unable to load Temple Prathista Yantra requests.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter(order => {
      if (statusFilter !== 'ALL') {
        const st = String(order.status || '')
          .toUpperCase()
          .replace(/[\s-]+/g, '_');
        if (st !== statusFilter) {
          return false;
        }
      }
      if (!q) {
        return true;
      }
      const haystack = [
        order.orderNo,
        order.product,
        order.customer,
        order.customerMobile,
        order.mobileNumber,
        order.remarks,
        String(order.userId || ''),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [orders, search, statusFilter]);

  return (
    <AdminScreenLayout
      title="Temple Prathista Yantra"
      tab="AdminOrders"
      showBack>
      <View style={styles.summaryRow}>
        <Text style={styles.summaryText}>
          Total Requests: {filtered.length}
        </Text>
      </View>

      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search by devotee, mobile, order no, yantra..."
        placeholderTextColor="#8B7B6B"
        style={styles.searchInput}
      />

      <View style={styles.filterRow}>
        {STATUS_FILTERS.map(f => {
          const active = statusFilter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setStatusFilter(f.id)}>
              <Text
                style={[
                  styles.filterChipText,
                  active && styles.filterChipTextActive,
                ]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={Colors.leafGreen} />
        </View>
      ) : error ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={load}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={styles.emptyText}>
            No Temple Prathista Yantra requests found.
          </Text>
        </View>
      ) : (
        filtered.map(order => {
          const phone = order.mobileNumber || order.customerMobile || '';
          return (
            <TouchableOpacity
              key={order.id}
              style={styles.card}
              activeOpacity={0.85}
              onPress={() =>
                navigation.navigate('AdminOrderDetails', {
                  orderId: order.id,
                  order,
                })
              }>
              <View style={styles.cardTop}>
                <Text style={styles.orderNo}>{order.orderNo}</Text>
                <View style={styles.statusBadge}>
                  <Text style={styles.statusText}>{order.status}</Text>
                </View>
              </View>
              <Text style={styles.productTitle}>{order.product}</Text>
              <Text style={styles.metaText}>
                Devotee: {order.customer}
                {order.userId ? ` (ID: ${order.userId})` : ''}
              </Text>
              {phone ? (
                <Text style={styles.metaText}>Mobile: {phone}</Text>
              ) : null}
              <Text style={styles.dateText}>Date: {formatAdminDate(order.date, order.date)}</Text>
              {phone ? (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.callBtn}
                    onPress={() => handleCall(phone)}>
                    <Text style={styles.actionBtnText}>Call</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.waBtn}
                    onPress={() => handleWhatsApp(phone)}>
                    <Text style={styles.actionBtnText}>WhatsApp</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })
      )}
    </AdminScreenLayout>
  );
};

const styles = StyleSheet.create({
  summaryRow: {
    marginBottom: 10,
  },
  summaryText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6D8C5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.sacredBrown,
    marginBottom: 10,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#FFFDF8',
    borderWidth: 1,
    borderColor: '#E0D2BE',
  },
  filterChipActive: {
    backgroundColor: Colors.leafGreen,
    borderColor: Colors.leafGreen,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  centerBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  errorText: {
    color: '#B42318',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 10,
  },
  retryBtn: {
    backgroundColor: Colors.leafGreen,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  emptyText: {
    color: '#7A6B5C',
    fontSize: 14,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EFE4D2',
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  orderNo: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  statusBadge: {
    backgroundColor: '#F3EFE6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  productTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#2B2118',
    marginBottom: 4,
  },
  metaText: {
    fontSize: 13,
    color: '#5C4D3C',
    marginBottom: 2,
  },
  dateText: {
    fontSize: 12,
    color: '#8B7B6B',
    marginTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  callBtn: {
    backgroundColor: Colors.leafGreen,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  waBtn: {
    backgroundColor: '#1E8E3E',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});

export default AdminTemplePrathistaYantraScreen;
