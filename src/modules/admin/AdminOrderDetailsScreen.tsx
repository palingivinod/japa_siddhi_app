import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import {useLanguage} from '../../i18n/LanguageContext';
import apiService, {getApiError} from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import PreviousOutOfDtdcTrackHint from './PreviousOutOfDtdcTrackHint';
import {
  mapPreviousOutOfDtdcTrackIds,
  pickPreviousOutOfDtdcTrackId,
  suggestPreviousOutOfDtdcTrackId,
  PreviousOutOfDtdcTrackId as PreviousTrackRow,
} from './previousOutOfDtdcTrackId';
import {AdminOrderStatus} from './adminData';

type DtdcFailKind = 'missing' | 'not_deliverable' | 'other';

const describeDtdcFail = (
  raw: unknown,
  flaggedLocation?: boolean,
  kindFromServer?: string,
): {kind: DtdcFailKind; title: string; message: string} => {
  const original = String(raw || '').trim() || 'DTDC booking failed.';
  const text = original.toLowerCase();
  const serverKind = String(kindFromServer || '').trim();

  const missingMessage = (() => {
    if (
      text.includes('api key') ||
      text.includes('dtdc_api_key') ||
      text.includes('customer_code') ||
      text.includes('dtdc api keys')
    ) {
      return 'DTDC API keys are missing.';
    }
    if (text.includes('dtdc_origin_phone') || text.includes('origin phone')) {
      return 'DTDC origin phone is missing on the server.';
    }
    if (
      (text.includes('mobile') || text.includes('phone')) &&
      (text.includes('missing') || text.includes('invalid'))
    ) {
      return 'Delivery mobile number is missing.';
    }
    if (
      (text.includes('pin') || text.includes('pincode')) &&
      (text.includes('missing') ||
        text.includes('invalid for dtdc') ||
        text.includes('invalid pin'))
    ) {
      return 'Delivery PIN code is missing.';
    }
    if (
      (text.includes('city') || text.includes('state')) &&
      text.includes('missing')
    ) {
      return 'Delivery city / state is missing.';
    }
    if (text.includes('address') && text.includes('missing')) {
      return 'Delivery address is missing.';
    }
    return '';
  })();

  if (serverKind === 'missing' || missingMessage) {
    return {
      kind: 'missing',
      title: 'Missing for DTDC',
      message: missingMessage || original,
    };
  }

  const locationNeedles = [
    'not serviceable',
    'not servicable',
    'non serviceable',
    'nonserviceable',
    'unserviceable',
    'serviceability',
    'special destination',
    'destination not enabled',
    'destination not serv',
    'pincode not',
    'pin code not',
    'pin not service',
    'location not',
    'not covered',
    'out of delivery',
    'out of service',
    'oda',
    'embargo',
    'not deliverable',
    'cannot deliver',
    'no service available',
  ];
  const isLocation =
    Boolean(flaggedLocation) ||
    serverKind === 'not_deliverable' ||
    locationNeedles.some(item => text.includes(item));
  if (isLocation) {
    const body = text.includes('not deliverable by dtdc')
      ? original
      : `This address is not deliverable by DTDC.\n\nDTDC: ${original}`;
    return {
      kind: 'not_deliverable',
      title: 'Not deliverable by DTDC',
      message: body,
    };
  }

  return {
    kind: 'other',
    title: 'DTDC booking failed',
    message: original,
  };
};

const adminStatus = (raw: string): AdminOrderStatus => {
  if (raw === 'Delivered') return 'Delivered';
  if (raw === 'Shipped') return 'Shipped';
  if (raw === 'Packing') return 'Packing';
  if (raw === 'Confirmed') return 'Confirmed';
  if (raw === 'Sankalp Taken') return 'Sankalp Taken';
  if (raw === 'Called Devotee') return 'Called Devotee';
  if (raw === 'Cancelled') return 'Cancelled';
  if (raw === 'Under Review') return 'Under Review';
  return 'Processing';
};

/** Joins address parts, dropping blanks and repeats (e.g. region and city both "Guntur"). */
/**
 * Joins address parts with ", " and leaves out any part that is already there:
 * an identical part (e.g. region and city both "Guntur") or one already written
 * inside an earlier part (e.g. the pincode typed in the address line).
 */
const joinUniqueParts = (parts: Array<string | null | undefined>): string => {
  const kept: string[] = [];
  parts.forEach(raw => {
    const part = String(raw || '').trim();
    if (!part) {
      return;
    }
    const key = part.toLowerCase();
    const alreadyThere = kept.some(existing => {
      const text = existing.toLowerCase();
      return text === key || (key.length >= 3 && text.includes(key));
    });
    if (!alreadyThere) {
      kept.push(part);
    }
  });
  return kept.join(', ');
};

type OrderDetail = {
  id: string;
  orderNo: string;
  /** Admin-only per-item running count. */
  itemSequence?: number | null;
  product: string;
  customer: string;
  status: AdminOrderStatus;
  orderType?: string;
  orderSource?: string;
  paymentStatus?: string;
  quantity?: number;
  remarks?: string;
  cancelReason?: string;
  createdAt?: string;
  updatedAt?: string;
  customerEmail?: string;
  customerMobile?: string;
  userId?: string | null;
  challengeId?: number | null;
  rewardName?: string | null;
  delivery?: {
    fullName?: string;
    mobile?: string;
    alternateMobile?: string;
    email?: string;
    address?: string;
    city?: string;
    state?: string;
    pinCode?: string;
    region?: string;
    gothram?: string;
    nakshatram?: string;
  };
  /** Profile / user_addresses — for admin reference only. */
  savedAddresses?: Array<{
    id: string;
    address: string;
    createdAt?: string;
    source?: string;
  }>;
  merge?: {
    groupId?: string | null;
    primaryOrderId?: string;
    isMerged?: boolean;
    canUndo?: boolean;
    itemsSummary?: string;
    dtdcAddress?: {
      fullName?: string;
      address?: string;
      pinCode?: string;
    } | null;
    members?: Array<{
      id: string;
      orderNo: string;
      product: string;
      quantity?: number;
      status?: string;
      pinCode?: string;
      address?: string;
    }>;
    candidates?: Array<{
      id: string;
      orderNo: string;
      product: string;
      quantity?: number;
      status?: string;
      pinCode?: string;
      address?: string;
      mergeGroupId?: number | null;
    }>;
  } | null;
  userReceived?: boolean;
  userReceivedAt?: string;
  courierAwb?: string;
  courierName?: string;
  courierStatus?: string;
  courierTrackingUrl?: string;
  courierBookedAt?: string;
  courierLastSyncedAt?: string;
  courierError?: string;
  courierRawStatus?: string;
  /** '' | DTDC | OUT_OF_DTDC — set after Shipped when admin chooses channel. */
  shippingChannel?: '' | 'DTDC' | 'OUT_OF_DTDC';
  outDtdcPlatformId?: number | null;
  outDtdcPlatformName?: string;
  outDtdcTrackId?: string;
  /** Present only when Shopify sync is switched on in the backend. */
  shopify?: {
    enabled?: boolean;
    status?: string;
    shopifyOrderName?: string;
    error?: string;
    syncedAt?: string;
  } | null;
  statusHistory?: Array<{
    status: string;
    statusCode?: string;
    at: string;
  }>;
  userJapaCount?: number;
  userLastChantedAt?: string;
  previousOrders?: Array<{
    id: string;
    orderNo: string;
    product: string;
    orderType?: string;
    status: string;
    createdAt: string;
    userReceived: boolean;
    userReceivedAt?: string;
  }>;
  donations?: Array<{
    id: string;
    date: string;
    amount: number;
    purpose: string;
  }>;
  autopayRequests?: Array<{
    id: string;
    date: string;
    amount: number;
    status: string;
    purpose: string;
  }>;
};

const formatWhen = (raw?: string | null): string => {
  if (!raw) {
    return '—';
  }
  const str = String(raw).trim();
  if (!str) {
    return '—';
  }

  const toIstWall = (ms: number) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ms));
    const get = (type: string) =>
      parts.find(part => part.type === type)?.value || '00';
    let hour = get('hour');
    if (hour === '24') {
      hour = '00';
    }
    return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get(
      'minute',
    )}`;
  };

  // Backend may already send IST wall (no zone) after cleanTimestamp fix.
  if (/\+05:30$/.test(str)) {
    const m = str.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    return m ? `${m[1]} ${m[2]}` : str.replace('T', ' ').slice(0, 16);
  }
  if (/Z$/i.test(str) || /[+-]\d{2}:\d{2}$/.test(str)) {
    const ms = Date.parse(str.includes(' ') ? str.replace(' ', 'T') : str);
    if (Number.isFinite(ms)) {
      return toIstWall(ms);
    }
  }
  // Prefer backend IST wall "YYYY-MM-DD HH:mm" as-is (no second conversion).
  const wall = str.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?/);
  if (wall) {
    return `${wall[1]} ${wall[2]}`;
  }
  const parsed = new Date(
    str.includes(' ') && !str.includes('T') ? str.replace(' ', 'T') : str,
  );
  if (!Number.isNaN(parsed.getTime())) {
    return toIstWall(parsed.getTime());
  }
  return str.replace(/\.\d+.*$/, '').replace('T', ' ').slice(0, 16) || str;
};

const copyToClipboard = (text: string, label = 'Text') => {
  if (!text || text === '—') return;
  Clipboard.setString(text);
  if (Platform.OS === 'android') {
    ToastAndroid.show(`${label} copied to clipboard`, ToastAndroid.SHORT);
  } else {
    Alert.alert('Copied', `${label} copied to clipboard`);
  }
};

const DetailRow = ({label, value}: {label: string; value?: string | number | null}) => {
  const text = value === undefined || value === null || value === '' ? '—' : String(value);
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text selectable={true} style={styles.detailValue}>{text}</Text>
    </View>
  );
};

const handleCall = (mobile?: string) => {
  if (!mobile) return;
  const clean = mobile.replace(/[^\d+]/g, '');
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Call Error', 'Unable to open phone dialer.');
  });
};

const handleWhatsApp = (mobile?: string) => {
  if (!mobile) return;
  let clean = mobile.replace(/[^\d]/g, '');
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('WhatsApp Error', 'Unable to open WhatsApp.');
  });
};

const MobileDetailRow = ({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) => {
  const text =
    value === undefined || value === null || value === ''
      ? '—'
      : String(value);
  const hasNumber = Boolean(
    value &&
      value.trim() &&
      value.trim() !== '—' &&
      value.replace(/[^\d]/g, '').length >= 5,
  );

  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text selectable={true} style={styles.detailValue}>
        {text}
      </Text>
      {hasNumber ? (
        <View style={styles.contactActions}>
          <TouchableOpacity
            style={[styles.contactBtn, styles.copyBtn]}
            onPress={() => copyToClipboard(value!, label || 'Mobile number')}
            activeOpacity={0.7}
            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
            <Text style={styles.contactBtnIcon}>📋</Text>
            <Text style={styles.contactBtnText}>Copy</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.contactBtn, styles.phoneBtn]}
            onPress={() => handleCall(value!)}
            activeOpacity={0.7}
            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
            <Text style={styles.contactBtnIcon}>📞</Text>
            <Text style={styles.contactBtnText}>Call</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.contactBtn, styles.whatsappBtn]}
            onPress={() => handleWhatsApp(value!)}
            activeOpacity={0.7}
            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
            <Text style={styles.contactBtnIcon}>💬</Text>
            <Text style={styles.contactBtnText}>WhatsApp</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};

const EmailDetailRow = ({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) => {
  const text =
    value === undefined || value === null || value === ''
      ? '—'
      : String(value);
  const hasEmail = Boolean(value && value.trim() && value.trim() !== '—');

  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.mobileValueRow}>
        <Text selectable={true} style={styles.detailValue}>{text}</Text>
        {hasEmail ? (
          <View style={styles.contactActions}>
            <TouchableOpacity
              style={[styles.contactBtn, styles.copyBtn]}
              onPress={() => copyToClipboard(value!.trim(), label || 'Email')}
              activeOpacity={0.7}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
              <Text style={styles.contactBtnIcon}>📋</Text>
              <Text style={styles.contactBtnText}>Copy</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const AdminOrderDetailsScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const orderId = String(
    route.params?.orderId || route.params?.id || '',
  );
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editingAddress, setEditingAddress] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editAltMobile, setEditAltMobile] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editState, setEditState] = useState('');
  const [editPin, setEditPin] = useState('');
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);
  const [platforms, setPlatforms] = useState<
    Array<{id: number; name: string; trackingUrl: string}>
  >([]);
  const [trackPlatformId, setTrackPlatformId] = useState('');
  const [trackIdDraft, setTrackIdDraft] = useState('');
  const [previousTrackIds, setPreviousTrackIds] = useState<PreviousTrackRow[]>(
    [],
  );

  const mapMerge = (raw: any): OrderDetail['merge'] => {
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    return {
      groupId: raw.groupId != null ? String(raw.groupId) : null,
      primaryOrderId: raw.primaryOrderId
        ? String(raw.primaryOrderId)
        : undefined,
      isMerged: Boolean(raw.isMerged),
      canUndo: Boolean(raw.canUndo),
      itemsSummary: String(raw.itemsSummary || ''),
      dtdcAddress: raw.dtdcAddress
        ? {
            fullName: String(raw.dtdcAddress.fullName || ''),
            address: String(raw.dtdcAddress.address || ''),
            pinCode: String(raw.dtdcAddress.pinCode || ''),
          }
        : null,
      members: Array.isArray(raw.members)
        ? raw.members.map((row: any) => ({
            id: String(row.id),
            orderNo: String(row.orderNo || `#${row.id}`),
            product: String(row.product || 'Item'),
            quantity: Number(row.quantity || 1),
            status: String(row.status || ''),
            pinCode: String(row.pinCode || ''),
            address: String(row.address || ''),
          }))
        : [],
      candidates: Array.isArray(raw.candidates)
        ? raw.candidates.map((row: any) => ({
            id: String(row.id),
            orderNo: String(row.orderNo || `#${row.id}`),
            product: String(row.product || 'Item'),
            quantity: Number(row.quantity || 1),
            status: String(row.status || ''),
            pinCode: String(row.pinCode || ''),
            address: String(row.address || ''),
            mergeGroupId: row.mergeGroupId != null ? Number(row.mergeGroupId) : null,
          }))
        : [],
    };
  };

  const applyOrder = (data: any): OrderDetail => {
    const merge = mapMerge(data.merge);
    return {
      id: String(data.id),
      orderNo: data.orderNo || `#${data.id}`,
      itemSequence: Number(data.itemSequence || 0) || null,
      product: data.product || 'Item',
      customer: data.customer || 'Devotee',
      status: adminStatus(String(data.status || '')),
      cancelReason: data.cancelReason || '',
      orderType: data.orderType || '',
      orderSource: data.orderSource || '',
      paymentStatus: data.paymentStatus || '',
      quantity: Number(data.quantity || 1),
      remarks: data.remarks || '',
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      customerEmail: data.customerEmail || '',
      customerMobile: data.customerMobile || '',
      userId: data.userId || null,
      challengeId: data.challengeId || null,
      rewardName: data.rewardName || null,
      userReceived: Boolean(data.userReceived ?? data.user_received),
      userReceivedAt: data.userReceivedAt || data.user_received_at || '',
      courierAwb: String(data.courierAwb || data.dtdc?.awb || '').trim(),
      courierName: String(data.courierName || '').trim(),
      courierStatus: String(data.courierStatus || '').trim(),
      courierTrackingUrl: String(
        data.courierTrackingUrl || data.dtdc?.trackingUrl || '',
      ).trim(),
      courierBookedAt: data.courierBookedAt || '',
      courierLastSyncedAt: data.courierLastSyncedAt || '',
      courierError: String(data.courierError || data.dtdc?.error || '').trim(),
      courierRawStatus: String(data.courierRawStatus || '').trim(),
      shippingChannel: (() => {
        const raw = String(data.shippingChannel || '')
          .trim()
          .toUpperCase()
          .replace(/[\s-]+/g, '_');
        if (raw === 'DTDC') {
          return 'DTDC' as const;
        }
        if (raw === 'OUT_OF_DTDC') {
          return 'OUT_OF_DTDC' as const;
        }
        if (String(data.courierAwb || data.dtdc?.awb || '').trim()) {
          return 'DTDC' as const;
        }
        return '' as const;
      })(),
      outDtdcPlatformId: Number(data.outDtdcPlatformId || 0) || null,
      outDtdcPlatformName: String(data.outDtdcPlatformName || '').trim(),
      outDtdcTrackId: String(data.outDtdcTrackId || '').trim(),
      delivery: data.delivery || {},
      savedAddresses: Array.isArray(data.savedAddresses)
        ? data.savedAddresses
            .map((row: any) => ({
              id: String(row.id || ''),
              address: String(row.address || '').trim(),
              createdAt: row.createdAt ? String(row.createdAt) : undefined,
              source: row.source ? String(row.source) : undefined,
            }))
            .filter((row: {address: string}) => Boolean(row.address))
        : [],
      merge,
      shopify: data.shopify || null,
      statusHistory: Array.isArray(data.statusHistory)
        ? data.statusHistory.map((row: any) => ({
            status: String(row.status || row.statusCode || ''),
            statusCode: String(row.statusCode || ''),
            at: String(row.at || ''),
          }))
        : [],
      userJapaCount: Number(data.userJapaCount || 0) || 0,
      userLastChantedAt: String(data.userLastChantedAt || ''),
      previousOrders: Array.isArray(data.previousOrders)
        ? data.previousOrders.map((row: any) => ({
            id: String(row.id || ''),
            orderNo: String(row.orderNo || ''),
            product: String(row.product || 'Order'),
            orderType: String(row.orderType || ''),
            status: String(row.status || ''),
            createdAt: String(row.createdAt || ''),
            userReceived: Boolean(row.userReceived),
            userReceivedAt: String(row.userReceivedAt || ''),
          }))
        : [],
      donations: Array.isArray(data.donations)
        ? data.donations.map((row: any) => ({
            id: String(row.id || ''),
            date: String(row.date || ''),
            amount: Number(row.amount || 0) || 0,
            purpose: String(row.purpose || 'Donation'),
          }))
        : [],
      autopayRequests: Array.isArray(data.autopayRequests)
        ? data.autopayRequests.map((row: any) => ({
            id: String(row.id || ''),
            date: String(row.date || ''),
            amount: Number(row.amount || 0) || 0,
            status: String(row.status || 'Pending'),
            purpose: String(row.purpose || 'Auto Pay request'),
          }))
        : [],
    };
  };

  const syncMergeSelection = (detail: OrderDetail) => {
    if (detail.merge?.isMerged && (detail.merge.members || []).length) {
      setSelectedMergeIds((detail.merge.members || []).map(m => m.id));
      return;
    }
    setSelectedMergeIds([detail.id]);
  };

  const loadOrder = useCallback(async () => {
    if (!orderId) {
      setError('Missing order id.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get(`/admin/orders/${orderId}`);
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      setTrackPlatformId(
        detail.outDtdcPlatformId ? String(detail.outDtdcPlatformId) : '',
      );
      setTrackIdDraft(detail.outDtdcTrackId || '');
      if (detail.shippingChannel === 'OUT_OF_DTDC') {
        try {
          const [platformRes, previousRes] = await Promise.all([
            apiService.get('/admin/delivery-platforms'),
            apiService
              .get('/admin/orders/out-of-dtdc/previous-track-id')
              .catch(() => null),
          ]);
          const rows = Array.isArray(platformRes.data?.data)
            ? platformRes.data.data
            : [];
          setPlatforms(
            rows.map((row: any) => ({
              id: Number(row.id),
              name: String(row.name || ''),
              trackingUrl: String(row.trackingUrl || row.tracking_url || ''),
            })),
          );
          setPreviousTrackIds(
            mapPreviousOutOfDtdcTrackIds(previousRes?.data?.data),
          );
        } catch {
          setPlatforms([]);
          setPreviousTrackIds([]);
        }
      } else {
        setPreviousTrackIds([]);
      }
    } catch (err) {
      setOrder(null);
      setError(getApiError(err, 'Could not load order.'));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useFocusEffect(
    useCallback(() => {
      loadOrder();
    }, [loadOrder]),
  );

  const resendToShopify = async () => {
    if (!order) {
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.post(
        `/admin/orders/${order.id}/shopify-resend`,
      );
      const shopify = response.data?.data?.shopify || null;
      setOrder(prev => (prev ? {...prev, shopify} : prev));
      Alert.alert(
        response.data?.success ? 'Shopify' : 'Shopify not updated',
        String(response.data?.message || ''),
      );
    } catch (err) {
      Alert.alert('Shopify', getApiError(err, 'Could not send to Shopify.'));
    } finally {
      setSaving(false);
    }
  };

  const confirmOrder = async () => {
    if (!order) {
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.put(`/admin/orders/${order.id}/confirm`);
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      Alert.alert('Order Confirmed', `Order ${order.orderNo} is now confirmed.`);
    } catch (err) {
      Alert.alert(
        'Confirmation failed',
        getApiError(err, 'Could not confirm order.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const startEditAddress = () => {
    const d = order?.delivery || {};
    setEditFullName(String(d.fullName || order?.customer || '').trim());
    setEditMobile(String(d.mobile || '').trim());
    setEditAltMobile(String(d.alternateMobile || '').trim());
    setEditEmail(String(d.email || order?.customerEmail || '').trim());
    setEditAddress(String(d.address || '').trim());
    setEditCity(String(d.city || '').trim());
    setEditState(String(d.state || '').trim());
    setEditPin(String(d.pinCode || '').trim());
    setEditingAddress(true);
  };

  const cancelEditAddress = () => {
    setEditingAddress(false);
  };

  const saveDeliveryAddress = async () => {
    if (!order) {
      return;
    }
    const address = editAddress.trim();
    const fullName = editFullName.trim();
    if (!fullName) {
      Alert.alert('Required', 'Enter the full name.');
      return;
    }
    if (!address) {
      Alert.alert('Required', 'Enter the delivery address.');
      return;
    }
    const email = editEmail.trim();
    if (email && !email.includes('@')) {
      Alert.alert('Required', 'Enter a valid email.');
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.put(
        `/admin/orders/${order.id}/delivery-address`,
        {
          fullName,
          mobile: editMobile.trim(),
          alternateMobile: editAltMobile.trim(),
          email,
          address,
          city: editCity.trim(),
          state: editState.trim(),
          pinCode: editPin.trim(),
        },
      );
      const refreshed = await apiService.get(`/admin/orders/${order.id}`);
      const detail = applyOrder(
        refreshed.data?.data || response.data?.data || {},
      );
      setOrder(detail);
      syncMergeSelection(detail);
      setEditingAddress(false);
      Alert.alert('Saved', 'Order delivery details updated.');
    } catch (err) {
      Alert.alert(
        'Update failed',
        getApiError(err, 'Could not update delivery details.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleMergeId = (id: string) => {
    if (id === order?.id) {
      return; // Current order always stays selected.
    }
    setSelectedMergeIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id],
    );
  };

  const mergeSelectedOrders = async () => {
    if (!order) {
      return;
    }
    const ids = Array.from(new Set([order.id, ...selectedMergeIds]));
    if (ids.length < 2) {
      Alert.alert('Select orders', 'Check at least one more order to merge.');
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.post(`/admin/orders/${order.id}/merge`, {
        orderIds: ids,
      });
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      Alert.alert(
        'Merged',
        String(
          response.data?.message ||
            'Orders merged. Verify the DTDC address below, then ship.',
        ),
      );
    } catch (err) {
      Alert.alert('Merge failed', getApiError(err, 'Could not merge orders.'));
    } finally {
      setSaving(false);
    }
  };

  const undoMergeOrders = async () => {
    if (!order) {
      return;
    }
    Alert.alert(
      'Undo merge',
      'Split these orders again? You can re-select and merge later.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Undo merge',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              const response = await apiService.post(
                `/admin/orders/${order.id}/merge-undo`,
              );
              const detail = applyOrder(response.data?.data || {});
              setOrder(detail);
              syncMergeSelection(detail);
              Alert.alert('Undone', 'Orders are separate again.');
            } catch (err) {
              Alert.alert(
                'Undo failed',
                getApiError(err, 'Could not undo merge.'),
              );
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  };

  const advanceStatus = async (next: AdminOrderStatus) => {
    if (!order) {
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.put(`/admin/orders/${order.id}/status`, {
        status: next,
      });
      const payload = response.data?.data || {};
      const detail = applyOrder(payload);
      setOrder(detail);
      syncMergeSelection(detail);
      if (next === 'Shipped') {
        Alert.alert(
          'Status updated',
          `Order ${order.orderNo} is now Shipped.\n\nChoose Sent to DTDC or Sent to out of DTDC below (buttons on this screen — not a popup).`,
        );
      } else {
        Alert.alert('Status updated', `Order is now ${next}.`);
      }
    } catch (err) {
      Alert.alert(
        'Update failed',
        getApiError(err, 'Could not update order status.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const retryDtdcBook = async () => {
    if (!order) {
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.post(
        `/admin/orders/${order.id}/dtdc-book`,
      );
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      if (response.data?.success) {
        Alert.alert('Sent to DTDC', String(response.data?.message || ''));
        return;
      }
      promptOutOfDtdcIfLocation(
        String(response.data?.message || 'DTDC booking failed.'),
        Boolean(response.data?.data?.dtdc?.locationNotServiceable),
        String(response.data?.data?.dtdc?.errorKind || ''),
      );
    } catch (err: any) {
      const payload = err?.response?.data;
      if (payload?.data) {
        const detail = applyOrder(payload.data);
        setOrder(detail);
        syncMergeSelection(detail);
      }
      promptOutOfDtdcIfLocation(
        getApiError(err, 'Could not book DTDC consignment.'),
        Boolean(payload?.data?.dtdc?.locationNotServiceable),
        String(payload?.data?.dtdc?.errorKind || ''),
      );
    } finally {
      setSaving(false);
    }
  };

  const markOutOfDtdc = async (fromLocationPrompt = false) => {
    if (!order) {
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.post(
        `/admin/orders/${order.id}/ship-out-of-dtdc`,
      );
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      setTrackPlatformId(
        detail.outDtdcPlatformId ? String(detail.outDtdcPlatformId) : '',
      );
      setTrackIdDraft(detail.outDtdcTrackId || '');
      try {
        const platformRes = await apiService.get('/admin/delivery-platforms');
        const rows = Array.isArray(platformRes.data?.data)
          ? platformRes.data.data
          : [];
        setPlatforms(
          rows.map((row: any) => ({
            id: Number(row.id),
            name: String(row.name || ''),
            trackingUrl: String(row.trackingUrl || row.tracking_url || ''),
          })),
        );
      } catch {
        setPlatforms([]);
      }
      Alert.alert(
        'Out of DTDC',
        String(
          response.data?.message ||
            'Order marked Sent to out of DTDC. Select the platform and save the track ID.',
        ),
      );
    } catch (err) {
      Alert.alert(
        fromLocationPrompt ? 'Could not send to out of DTDC' : 'Update failed',
        getApiError(err, 'Could not mark out of DTDC.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const saveOutOfDtdcTracking = async () => {
    if (!order) {
      return;
    }
    if (!trackPlatformId) {
      Alert.alert('Required', 'Select a delivery platform.');
      return;
    }
    if (!trackIdDraft.trim()) {
      Alert.alert('Required', 'Enter the track ID.');
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.put(
        `/admin/orders/${order.id}/out-of-dtdc-tracking`,
        {
          platformId: Number(trackPlatformId),
          trackId: trackIdDraft.trim(),
        },
      );
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      setTrackPlatformId(
        detail.outDtdcPlatformId ? String(detail.outDtdcPlatformId) : '',
      );
      setTrackIdDraft(detail.outDtdcTrackId || '');
      if (detail.outDtdcTrackId) {
        setPreviousTrackIds(prev => [
          {
            orderId: detail.id,
            trackId: detail.outDtdcTrackId || '',
            platformId: detail.outDtdcPlatformId ?? null,
          },
          ...prev.filter(row => row.orderId !== detail.id),
        ]);
      }
      Alert.alert('Saved', `${detail.orderNo} track ID saved.`);
    } catch (err) {
      Alert.alert(
        'Save failed',
        getApiError(err, 'Could not save track ID.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const promptOutOfDtdcIfLocation = (
    message: string,
    locationNotServiceable?: boolean,
    errorKind?: string,
  ) => {
    const described = describeDtdcFail(
      message,
      locationNotServiceable,
      errorKind,
    );
    if (described.kind === 'not_deliverable') {
      Alert.alert(
        described.title,
        `${described.message}\n\nDo you want to push this order to out of DTDC?`,
        [
          {text: 'Cancel', style: 'cancel'},
          {
            text: 'Send',
            onPress: () => void markOutOfDtdc(true),
          },
        ],
      );
      return;
    }
    Alert.alert(described.title, described.message);
  };

  const syncDtdcTracking = async () => {
    if (!order) {
      return;
    }
    setSaving(true);
    try {
      const response = await apiService.post(
        `/admin/orders/${order.id}/dtdc-sync`,
      );
      const detail = applyOrder(response.data?.data || {});
      setOrder(detail);
      syncMergeSelection(detail);
      Alert.alert(
        response.data?.success ? 'Tracking synced' : 'Tracking sync failed',
        String(response.data?.message || ''),
      );
    } catch (err) {
      Alert.alert(
        'Tracking sync failed',
        getApiError(err, 'Could not sync DTDC tracking.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const revertStatus = async (prev: AdminOrderStatus) => {
    if (!order) {
      return;
    }
    Alert.alert(
      'Undo Order Status',
      `Revert order ${order.orderNo} status back to "${prev}"? This will immediately update the devotee's order tracking.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Undo Status',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              const response = await apiService.put(
                `/admin/orders/${order.id}/status`,
                {
                  status: prev,
                  isUndo: true,
                },
              );
              const detail = applyOrder(response.data?.data || {});
              setOrder(detail);
              syncMergeSelection(detail);
              Alert.alert(
                'Status Reverted',
                `Order status is now "${prev}". Devotee's order tracking has been updated.`,
              );
            } catch (err) {
              Alert.alert(
                'Undo failed',
                getApiError(err, 'Could not undo order status.'),
              );
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  };

  const orderText = `${order?.product || ''} ${order?.orderType || ''} ${order?.orderNo || ''} ${order?.remarks || ''}`.toLowerCase();
  const orderNoUpper = String(order?.orderNo || '')
    .replace(/^#/, '')
    .toUpperCase();
  const orderTypeUpper = String(order?.orderType || '').toUpperCase();
  const isBooksOrBhasmam =
    orderTypeUpper === 'GOU_MAYA_BHASMA' ||
    orderTypeUpper === 'HOMA_BHASMA' ||
    orderTypeUpper === 'RAMAKOTI_BOOKS' ||
    orderTypeUpper === 'SHIVAKOTI_BOOKS' ||
    orderTypeUpper === 'BIRAVA_PENDANT' ||
    orderTypeUpper === 'YANTRAS' ||
    orderNoUpper.startsWith('PB') ||
    orderNoUpper.startsWith('GM') ||
    orderNoUpper.startsWith('HB') ||
    orderNoUpper.startsWith('RK') ||
    orderNoUpper.startsWith('SK') ||
    orderNoUpper.startsWith('BP') ||
    orderNoUpper.startsWith('YT') ||
    orderText.includes('pooja bhasmam') ||
    orderText.includes('pooja bhasma') ||
    orderText.includes('gou maya') ||
    (orderText.includes('homa') && orderText.includes('bhasma')) ||
    orderText.includes('ramakoti') ||
    orderText.includes('shivakoti') ||
    orderText.includes('siva koti') ||
    orderText.includes('yantra');
  const isBaanalingam =
    !isBooksOrBhasmam &&
    (orderTypeUpper === 'BANA_LINGAM' ||
      orderNoUpper.includes('BL-') ||
      orderText.includes('banalingam') ||
      orderText.includes('baanalingam'));
  const isSreeChakra =
    orderText.includes('sree chakra') ||
    orderText.includes('sri chakra') ||
    orderText.includes('sri chakram') ||
    orderText.includes('maha meru');
  const isMarakataShivling =
    !isBooksOrBhasmam &&
    !isSreeChakra &&
    (((orderText.includes('marakata') || orderText.includes('marakatha')) &&
      (orderText.includes('shiv') || orderText.includes('ling'))) ||
      (orderText.includes('aventurine') &&
        (orderText.includes('shiv') || orderText.includes('ling'))));
  /** Called → Sankalp only for Baanalingam / Marakata — not Pooja/Homa Bhasmam or books. */
  const requiresCallSankalp = isBaanalingam || isMarakataShivling;
  const isRequestOrder =
    requiresCallSankalp ||
    orderText.includes('ramakoti') ||
    orderText.includes('rk') ||
    orderText.includes('homa bhasma') ||
    orderText.includes('homa_bhasma') ||
    orderText.includes('birava') ||
    orderText.includes('yantra') ||
    orderText.includes('hb0') ||
    orderText.includes('bp0') ||
    orderText.includes('yt0');

  const nextAction = (() => {
    if (!order) {
      return null;
    }
    if (order.status === 'Delivered') {
      return {
        title: '✓ ORDER DELIVERED (COMPLETED)',
        onPress: () =>
          Alert.alert(
            'Order Completed',
            'This order has already been delivered. Use the Undo button below if this was marked by mistake.',
          ),
      };
    }
    if (order.status === 'Cancelled') {
      return null;
    }
    if (requiresCallSankalp) {
      if (order.status === 'Under Review') {
        return {
          title: saving
            ? 'UPDATING...'
            : '📞 CALLED AND TALKED WITH DEVOTEE',
          onPress: () => advanceStatus('Called Devotee'),
        };
      }
      if (order.status === 'Called Devotee') {
        return {
          title: saving ? 'UPDATING...' : '🙏 SANKALP TAKEN BY DEVOTEE',
          onPress: () => advanceStatus('Sankalp Taken'),
        };
      }
      if (order.status === 'Sankalp Taken') {
        return {
          title: saving ? t('updating') : `✓ ${t('confirmApproveOrder')}`,
          onPress: () => advanceStatus('Confirmed'),
        };
      }
    } else if (order.status === 'Under Review') {
      return {
        title: saving ? t('updating') : `✓ ${t('confirmApproveOrder')}`,
        onPress: confirmOrder,
      };
    }
    if (order.status === 'Confirmed') {
      return {
        title: saving ? t('updating') : `📦 ${t('markAsPacking')}`,
        onPress: () => advanceStatus('Packing'),
      };
    }
    if (order.status === 'Packing') {
      return {
        title: saving ? t('updating') : `🚚 ${t('markAsShipped')}`,
        onPress: () => advanceStatus('Shipped'),
      };
    }
    if (order.status === 'Shipped') {
      // Wait for DTDC / out-of-DTDC choice before offering Delivered here.
      // Out-of-DTDC and DTDC orders can mark Delivered; pending choice cannot.
      const channel = order.shippingChannel || '';
      if (!channel && !order.courierAwb) {
        return null;
      }
      return {
        title: saving ? t('updating') : `✓ ${t('markAsDelivered')}`,
        onPress: () => advanceStatus('Delivered'),
      };
    }
    return {
      title: saving ? t('updating') : `📦 ${t('markAsPacking')}`,
      onPress: () => advanceStatus('Packing'),
    };
  })();

  const previousAction = (() => {
    if (!order || order.status === 'Cancelled' || order.status === 'Under Review') {
      return null;
    }
    let prevStatus: AdminOrderStatus | null = null;
    if (order.status === 'Delivered') {
      prevStatus = 'Shipped';
    } else if (order.status === 'Shipped') {
      prevStatus = 'Packing';
    } else if (order.status === 'Packing') {
      prevStatus = 'Confirmed';
    } else if (order.status === 'Confirmed') {
      prevStatus = requiresCallSankalp ? 'Sankalp Taken' : 'Under Review';
    } else if (order.status === 'Sankalp Taken') {
      prevStatus = 'Called Devotee';
    } else if (order.status === 'Called Devotee') {
      prevStatus = 'Under Review';
    }

    if (!prevStatus) return null;

    return {
      title: `↩ ${t('undoStatusTo')} ${prevStatus.toUpperCase()}`,
      prevStatus,
      onPress: () => revertStatus(prevStatus!),
    };
  })();

  const delivery = order?.delivery || {};
  const addressText = String(delivery.address || '').trim();
  // City / state / PIN only — region removed from this form (was dumping street).
  const addressLines = joinUniqueParts([
    addressText,
    delivery.city,
    delivery.state,
    delivery.pinCode,
  ]);
  const deliveryName = String(delivery.fullName || order?.customer || '').trim();
  const deliveryPhone = String(
    delivery.mobile || order?.customerMobile || '',
  ).trim();
  const alternatePhone = String(delivery.alternateMobile || '').trim();
  const alternatePhoneLine = alternatePhone
    ? `Alternative number: ${alternatePhone}`
    : '';
  // Order number and user code for every order type, e.g. "#PB72 • BPJS28".
  const orderNumberText = String(order?.orderNo || '').replace(/^#/, '').trim();
  const userIdNum = Number(order?.userId || 0);
  const userCodeText =
    userIdNum > 0 ? `BPJS${String(userIdNum).padStart(2, '0')}` : '';
  const idLine = [
    orderNumberText ? `#${orderNumberText}` : '',
    userCodeText,
  ]
    .filter(Boolean)
    .join(' • ');
  // Full address includes name, IDs, phones so admin can copy once.
  const fullAddress = [
    deliveryName,
    idLine,
    deliveryPhone,
    alternatePhoneLine,
    addressLines,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <AdminScreenLayout title="Order Details" tab="AdminOrders" showBack>
      <Text style={styles.heading}>Order Details</Text>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {error ? (
        <TouchableOpacity onPress={loadOrder}>
          <Text style={styles.errorText}>{error} Tap to retry.</Text>
        </TouchableOpacity>
      ) : null}

      {order ? (
        <>
          <Text selectable={true} style={styles.sub}>
            Order {order.orderNo}
            {order.itemSequence ? ` • Item #${order.itemSequence}` : ''} •{' '}
            {order.product}
          </Text>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>Order</Text>
            <DetailRow label="Order number" value={order.orderNo} />
            {order.itemSequence ? (
              <DetailRow label="Item #" value={order.itemSequence} />
            ) : null}
            <DetailRow label="Item" value={order.product} />
            <DetailRow label="Quantity" value={order.quantity} />
            <DetailRow label="Order type" value={order.orderType} />
            <DetailRow label="Source" value={order.orderSource} />
            {!isRequestOrder ? (
              <DetailRow label="Payment status" value={order.paymentStatus} />
            ) : null}
            <DetailRow label="Order status" value={order.status} />
            {order.status === 'Delivered' ? (
              <DetailRow
                label="Devotee receipt"
                value={
                  order.userReceived
                    ? `Delivered ✓ (Confirmed by devotee${
                        order.userReceivedAt
                          ? ` at ${formatWhen(order.userReceivedAt)}`
                          : ''
                      })`
                    : 'Pending confirmation from devotee'
                }
              />
            ) : null}
            {order.cancelReason ? (
              <DetailRow label="Cancel reason" value={order.cancelReason} />
            ) : null}
            <DetailRow label="Placed at" value={formatWhen(order.createdAt)} />
            <DetailRow label="Updated at" value={formatWhen(order.updatedAt)} />
            {order.rewardName ? (
              <DetailRow label="Reward" value={order.rewardName} />
            ) : null}
            {order.challengeId ? (
              <DetailRow label="Challenge id" value={order.challengeId} />
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>Status history</Text>
            <Text style={styles.historyHint}>
              When each status was set (admin updates + devotee receipt).
            </Text>
            {(order.statusHistory || []).length === 0 ? (
              <DetailRow label="Placed" value={formatWhen(order.createdAt)} />
            ) : (
              (order.statusHistory || []).map((row, index) => (
                <DetailRow
                  key={`${row.statusCode || row.status}-${row.at}-${index}`}
                  label={row.status || row.statusCode || 'Status'}
                  value={formatWhen(row.at)}
                />
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>Devotee</Text>
            <View style={styles.row}>
              <Text selectable={true} style={styles.customer}>{order.customer}</Text>
              <View
                style={[
                  styles.pill,
                  order.status === 'Under Review' ||
                  order.status === 'Called Devotee' ||
                  order.status === 'Sankalp Taken'
                    ? styles.pillReview
                    : order.status === 'Confirmed'
                      ? styles.pillConfirmed
                      : order.status === 'Packing'
                        ? styles.pillPacking
                        : order.status === 'Delivered'
                          ? styles.pillDelivered
                          : styles.pillShipped,
                ]}>
                <Text
                  style={[
                    styles.pillText,
                    order.status === 'Under Review' ||
                    order.status === 'Called Devotee' ||
                    order.status === 'Sankalp Taken'
                      ? styles.pillTextReview
                      : order.status === 'Confirmed'
                        ? styles.pillTextConfirmed
                        : order.status === 'Packing'
                          ? styles.pillTextPacking
                          : order.status === 'Delivered'
                            ? styles.pillTextDelivered
                            : styles.pillTextShipped,
                  ]}>
                  {order.status.toUpperCase()}
                </Text>
              </View>
            </View>
            <DetailRow label="User id" value={order.userId} />
            <DetailRow
              label="Overall Japa Count"
              value={Number(order.userJapaCount || 0).toLocaleString('en-IN')}
            />
            <DetailRow
              label="Last Chanted Date"
              value={formatWhen(order.userLastChantedAt)}
            />
            <EmailDetailRow label="Email" value={order.customerEmail} />
            <MobileDetailRow
              label="Mobile"
              value={order.customerMobile}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>
              Previous / Received Orders ({(order.previousOrders || []).length})
            </Text>
            {(order.previousOrders || []).length === 0 ? (
              <Text style={styles.historyHint}>No previous orders</Text>
            ) : (
              (order.previousOrders || []).map(prev => (
                <TouchableOpacity
                  key={prev.id}
                  style={styles.prevOrderRow}
                  activeOpacity={0.75}
                  onPress={() =>
                    navigation.push('AdminOrderDetails', {orderId: prev.id})
                  }>
                  <View style={styles.prevOrderTop}>
                    <Text style={styles.prevOrderNo} numberOfLines={1}>
                      {prev.orderNo} · {prev.product}
                    </Text>
                    <Text style={styles.prevOrderStatus}>{prev.status}</Text>
                  </View>
                  <View style={styles.prevOrderMetaRow}>
                    <Text style={styles.prevOrderDate}>
                      {formatWhen(prev.createdAt)}
                    </Text>
                    {prev.userReceived ? (
                      <Text style={styles.prevOrderReceived}>✓ Received</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>
              Donations ({(order.donations || []).length})
            </Text>
            {(order.donations || []).length === 0 ? (
              <Text style={styles.historyHint}>No donations</Text>
            ) : (
              (order.donations || []).map(donation => (
                <View key={donation.id} style={styles.prevOrderRow}>
                  <View style={styles.prevOrderTop}>
                    <Text style={styles.prevOrderNo} numberOfLines={1}>
                      {donation.purpose}
                    </Text>
                    <Text style={styles.prevOrderStatus}>
                      ₹{donation.amount.toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <Text style={styles.prevOrderDate}>
                    {formatWhen(donation.date)}
                  </Text>
                </View>
              ))
            )}
            {(order.autopayRequests || []).length > 0 ? (
              <>
                <Text style={[styles.cardLabel, {marginTop: 12}]}>
                  Auto Pay requests ({(order.autopayRequests || []).length})
                </Text>
                {(order.autopayRequests || []).map(request => (
                  <View key={request.id} style={styles.prevOrderRow}>
                    <View style={styles.prevOrderTop}>
                      <Text style={styles.prevOrderNo} numberOfLines={1}>
                        {request.purpose}
                        {request.status ? ` · ${request.status}` : ''}
                      </Text>
                      <Text style={styles.prevOrderStatus}>
                        {request.amount > 0
                          ? `₹${request.amount.toLocaleString('en-IN')}`
                          : '—'}
                      </Text>
                    </View>
                    <Text style={styles.prevOrderDate}>
                      {formatWhen(request.date)}
                    </Text>
                  </View>
                ))}
              </>
            ) : null}
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardLabel, styles.cardLabelInline]}>
                Order form address
              </Text>
              <View style={styles.headerActions}>
                {!editingAddress ? (
                  <TouchableOpacity
                    style={styles.editAddressBtn}
                    onPress={startEditAddress}
                    activeOpacity={0.7}
                    disabled={saving}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
                    <Text style={styles.editAddressText}>EDIT</Text>
                  </TouchableOpacity>
                ) : null}
                {fullAddress && !editingAddress ? (
                  <TouchableOpacity
                    style={styles.copyAddressBtn}
                    onPress={() => copyToClipboard(fullAddress, 'Full address')}
                    activeOpacity={0.7}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
                    <Text style={styles.copyAddressIcon}>📋</Text>
                    <Text style={styles.copyAddressText}>Copy</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
            {editingAddress ? null : (
              <>
                <DetailRow
                  label="Full name"
                  value={delivery.fullName || order.customer}
                />
                <MobileDetailRow
                  label="Mobile"
                  value={delivery.mobile}
                />
                {delivery.alternateMobile ? (
                  <MobileDetailRow
                    label="Alternative mobile"
                    value={delivery.alternateMobile}
                  />
                ) : null}
                <EmailDetailRow label="Email" value={delivery.email} />
              </>
            )}
            {editingAddress ? (
              <View style={styles.editAddressBox}>
                <Text style={styles.editFieldLabel}>Full name</Text>
                <TextInput
                  style={styles.editInput}
                  value={editFullName}
                  onChangeText={setEditFullName}
                  placeholder="Full name"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>Mobile</Text>
                <TextInput
                  style={styles.editInput}
                  value={editMobile}
                  onChangeText={setEditMobile}
                  keyboardType="phone-pad"
                  placeholder="Mobile"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>Alternative mobile</Text>
                <TextInput
                  style={styles.editInput}
                  value={editAltMobile}
                  onChangeText={setEditAltMobile}
                  keyboardType="phone-pad"
                  placeholder="Alternative mobile"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>Email</Text>
                <TextInput
                  style={styles.editInput}
                  value={editEmail}
                  onChangeText={setEditEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="Email"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>Address</Text>
                <TextInput
                  style={[styles.editInput, styles.editInputMultiline]}
                  value={editAddress}
                  onChangeText={setEditAddress}
                  multiline
                  textAlignVertical="top"
                  placeholder="Street / landmark only"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>City</Text>
                <TextInput
                  style={styles.editInput}
                  value={editCity}
                  onChangeText={setEditCity}
                  placeholder="City"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>State</Text>
                <TextInput
                  style={styles.editInput}
                  value={editState}
                  onChangeText={setEditState}
                  placeholder="State"
                  placeholderTextColor={Colors.placeholder}
                />
                <Text style={styles.editFieldLabel}>PIN code</Text>
                <TextInput
                  style={styles.editInput}
                  value={editPin}
                  onChangeText={setEditPin}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="6-digit PIN"
                  placeholderTextColor={Colors.placeholder}
                />
                <View style={styles.editActionsRow}>
                  <TouchableOpacity
                    style={styles.cancelEditBtn}
                    onPress={cancelEditAddress}
                    disabled={saving}>
                    <Text style={styles.cancelEditText}>CANCEL</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.saveEditBtn}
                    onPress={() => void saveDeliveryAddress()}
                    disabled={saving}>
                    <Text style={styles.saveEditText}>
                      {saving ? 'SAVING...' : 'SAVE'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
                <DetailRow label="Address" value={delivery.address} />
                <DetailRow label="City" value={delivery.city} />
                <DetailRow label="State" value={delivery.state} />
                <DetailRow label="PIN code" value={delivery.pinCode} />
                {fullAddress ? (
                  <DetailRow label="Full address" value={fullAddress} />
                ) : null}
              </>
            )}
            {delivery.gothram ? (
              <DetailRow label="Gothram" value={delivery.gothram} />
            ) : null}
            {delivery.nakshatram ? (
              <DetailRow label="Nakshatram" value={delivery.nakshatram} />
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>Saved addresses</Text>
            <Text style={styles.historyHint}>
              From this devotee’s saved / profile addresses. Copy if the order
              form address is wrong — then use EDIT on the order form address
              above to paste and save.
            </Text>
            {(order.savedAddresses || []).length === 0 ? (
              <Text style={styles.savedEmpty}>No saved addresses for this user.</Text>
            ) : (
              (order.savedAddresses || []).map((item, index) => (
                <View key={item.id || `saved-${index}`} style={styles.savedRow}>
                  <View style={styles.savedCopy}>
                    <Text style={styles.savedHead}>
                      {item.source === 'profile' ? 'Profile' : 'Saved'}
                      {item.createdAt
                        ? ` · ${formatWhen(item.createdAt)}`
                        : ''}
                    </Text>
                    <Text selectable={true} style={styles.savedAddress}>
                      {item.address}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.copyAddressBtn}
                    onPress={() =>
                      copyToClipboard(item.address, 'Saved address')
                    }
                    activeOpacity={0.7}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
                    <Text style={styles.copyAddressIcon}>📋</Text>
                    <Text style={styles.copyAddressText}>Copy</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>

          {(order.merge?.candidates || []).length > 1 ||
          order.merge?.isMerged ? (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>Merge orders (same devotee)</Text>
              <Text style={styles.historyHint}>
                Check the orders to pack together. PIN codes must match. After
                merge, verify the DTDC address, then mark Shipped (one AWB for
                all). Status updates apply to every merged order on the user
                app.
              </Text>

              {(order.merge?.candidates || []).map(item => {
                const checked = selectedMergeIds.includes(item.id);
                const isCurrent = item.id === order.id;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.mergeRow,
                      checked ? styles.mergeRowChecked : null,
                    ]}
                    activeOpacity={0.85}
                    disabled={saving || isCurrent || Boolean(order.merge?.isMerged)}
                    onPress={() => toggleMergeId(item.id)}>
                    <View
                      style={[
                        styles.checkbox,
                        checked ? styles.checkboxOn : null,
                      ]}>
                      <Text style={styles.checkboxMark}>
                        {checked ? '✓' : ''}
                      </Text>
                    </View>
                    <View style={styles.mergeCopy}>
                      <Text style={styles.mergeHead}>
                        {item.orderNo}
                        {isCurrent ? ' · this order' : ''}
                        {item.pinCode ? ` · PIN ${item.pinCode}` : ' · PIN ?'}
                      </Text>
                      <Text style={styles.mergeProduct} numberOfLines={2}>
                        {item.product}
                        {item.quantity && item.quantity > 1
                          ? ` ×${item.quantity}`
                          : ''}
                      </Text>
                      {item.address ? (
                        <Text style={styles.mergeAddr} numberOfLines={2}>
                          {item.address}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}

              {order.merge?.isMerged ? (
                <>
                  <Text style={styles.mergeSummaryLabel}>Merged items</Text>
                  <Text style={styles.mergeSummary}>
                    {order.merge.itemsSummary ||
                      (order.merge.members || [])
                        .map(m => m.product)
                        .join(' + ')}
                  </Text>
                  {order.merge.dtdcAddress ? (
                    <View style={styles.dtdcPreviewBox}>
                      <Text style={styles.mergeSummaryLabel}>
                        Address sent to DTDC (verify)
                      </Text>
                      <Text style={styles.dtdcPreviewName}>
                        {order.merge.dtdcAddress.fullName || '—'}
                      </Text>
                      <Text selectable={true} style={styles.dtdcPreviewAddr}>
                        {order.merge.dtdcAddress.address || '—'}
                      </Text>
                      {order.merge.dtdcAddress.pinCode ? (
                        <Text style={styles.dtdcPreviewPin}>
                          PIN {order.merge.dtdcAddress.pinCode}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                  {order.merge.canUndo ? (
                    <TouchableOpacity
                      style={[styles.undoBtn, saving && styles.btnDisabled]}
                      disabled={saving}
                      activeOpacity={0.8}
                      onPress={() => void undoMergeOrders()}>
                      <Text style={styles.undoBtnText}>UNDO MERGE</Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.historyHint}>
                      Undo merge is locked after Shipped / DTDC booking.
                    </Text>
                  )}
                </>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.mergeBtn,
                    (saving || selectedMergeIds.length < 2) &&
                      styles.btnDisabled,
                  ]}
                  disabled={saving || selectedMergeIds.length < 2}
                  activeOpacity={0.85}
                  onPress={() => void mergeSelectedOrders()}>
                  <Text style={styles.mergeBtnText}>
                    {saving ? 'MERGING...' : 'MERGE SELECTED ORDERS'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          {order.status === 'Shipped' &&
          !order.shippingChannel &&
          !order.courierAwb ? (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>Shipping channel</Text>
              <Text style={styles.historyHint}>
                Order is Shipped for the devotee. Choose how it goes out — no
                popup, use the buttons below.
              </Text>
              <TouchableOpacity
                style={[
                  styles.shipChannelBtn,
                  styles.shipChannelDtdc,
                  saving && styles.btnDisabled,
                ]}
                disabled={saving}
                activeOpacity={0.85}
                onPress={() => void retryDtdcBook()}>
                <Text style={styles.shipChannelBtnText}>
                  {saving ? 'SENDING...' : 'SENT TO DTDC'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.shipChannelBtn,
                  styles.shipChannelOut,
                  saving && styles.btnDisabled,
                ]}
                disabled={saving}
                activeOpacity={0.85}
                onPress={() => void markOutOfDtdc()}>
                <Text style={styles.shipChannelBtnText}>
                  {saving ? 'SAVING...' : 'SENT TO OUT OF DTDC'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {(order.shippingChannel === 'OUT_OF_DTDC' ||
            order.shippingChannel === 'DTDC' ||
            order.courierAwb ||
            order.courierError ||
            (order.status === 'Delivered' &&
              (order.courierAwb || order.shippingChannel))) ? (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>
                {order.shippingChannel === 'OUT_OF_DTDC'
                  ? 'Out of DTDC'
                  : 'DTDC consignment'}
              </Text>
              <DetailRow
                label="Channel"
                value={
                  order.shippingChannel === 'OUT_OF_DTDC'
                    ? 'Out of DTDC'
                    : order.shippingChannel === 'DTDC' || order.courierAwb
                      ? 'DTDC'
                      : '—'
                }
              />
              {order.shippingChannel !== 'OUT_OF_DTDC' ? (
                <>
                  <DetailRow
                    label="Courier"
                    value={
                      order.courierName || (order.courierAwb ? 'DTDC' : '—')
                    }
                  />
                  <DetailRow
                    label="AWB number"
                    value={order.courierAwb || '—'}
                  />
                  <DetailRow
                    label="Courier status"
                    value={
                      order.courierRawStatus || order.courierStatus || '—'
                    }
                  />
                  <DetailRow
                    label="Booked at"
                    value={formatWhen(order.courierBookedAt)}
                  />
                  <DetailRow
                    label="Last synced"
                    value={formatWhen(order.courierLastSyncedAt)}
                  />
                  {order.courierError ? (
                    <DetailRow label="DTDC error" value={order.courierError} />
                  ) : null}
                  {order.courierAwb || order.courierTrackingUrl ? (
                    <TouchableOpacity
                      style={styles.trackLinkBtn}
                      activeOpacity={0.8}
                      onPress={() => {
                        const awb = String(order.courierAwb || '').trim();
                        const url = awb
                          ? `https://www.dtdc.com/track-your-shipment/?awb=${encodeURIComponent(awb)}`
                          : String(order.courierTrackingUrl || '').trim();
                        if (!url) {
                          Alert.alert(
                            'Link error',
                            'Unable to open DTDC tracking.',
                          );
                          return;
                        }
                        Linking.openURL(url).catch(() => {
                          Alert.alert(
                            'Link error',
                            'Unable to open DTDC tracking.',
                          );
                        });
                      }}>
                      <Text style={styles.trackLinkText}>
                        Open DTDC tracking link
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {(order.status === 'Shipped' ||
                    order.status === 'Delivered') &&
                  !order.courierAwb &&
                  String(order.shippingChannel || '') !== 'OUT_OF_DTDC' ? (
                    <TouchableOpacity
                      style={[
                        styles.undoBtn,
                        styles.shopifyResendBtn,
                        saving && styles.btnDisabled,
                      ]}
                      disabled={saving}
                      activeOpacity={0.8}
                      onPress={retryDtdcBook}>
                      <Text style={styles.undoBtnText}>Retry DTDC book</Text>
                    </TouchableOpacity>
                  ) : null}
                  {order.courierAwb ? (
                    <TouchableOpacity
                      style={[
                        styles.undoBtn,
                        styles.shopifyResendBtn,
                        saving && styles.btnDisabled,
                      ]}
                      disabled={saving}
                      activeOpacity={0.8}
                      onPress={syncDtdcTracking}>
                      <Text style={styles.undoBtnText}>
                        Refresh DTDC tracking
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : (
                <>
                  <Text style={styles.historyHint}>
                    Select the platform and enter the track ID. The devotee
                    then sees that ID and the matching tracking link.
                  </Text>
                  <Text style={styles.cardLabel}>Delivery platform</Text>
                  <View style={styles.outTrackChips}>
                    {platforms.map(platform => {
                      const selected = trackPlatformId === String(platform.id);
                      return (
                        <TouchableOpacity
                          key={platform.id}
                          style={[
                            styles.outTrackChip,
                            selected && styles.outTrackChipOn,
                          ]}
                          disabled={saving}
                          onPress={() =>
                            setTrackPlatformId(String(platform.id))
                          }>
                          <Text
                            style={[
                              styles.outTrackChipText,
                              selected && styles.outTrackChipTextOn,
                            ]}>
                            {platform.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {!platforms.length ? (
                    <Text style={styles.historyHint}>
                      Add a platform under Delivery Platforms first.
                    </Text>
                  ) : null}
                  <Text style={styles.cardLabel}>Track ID</Text>
                  <TextInput
                    style={styles.outTrackInput}
                    value={trackIdDraft}
                    onChangeText={setTrackIdDraft}
                    placeholder="Enter track ID"
                    placeholderTextColor={Colors.textSecondary}
                    autoCapitalize="characters"
                    editable={!saving}
                  />
                  <PreviousOutOfDtdcTrackHint
                    trackId={suggestPreviousOutOfDtdcTrackId(
                      pickPreviousOutOfDtdcTrackId(
                        previousTrackIds,
                        order.id,
                        trackPlatformId,
                      ),
                      trackIdDraft,
                    )}
                    disabled={saving}
                    onUse={setTrackIdDraft}
                  />
                  {order.outDtdcTrackId ? (
                    <DetailRow
                      label="Saved track ID"
                      value={`${order.outDtdcPlatformName || 'Platform'} · ${order.outDtdcTrackId}`}
                    />
                  ) : null}
                  {order.courierTrackingUrl ? (
                    <TouchableOpacity
                      style={styles.trackLinkBtn}
                      activeOpacity={0.8}
                      onPress={() => {
                        const url = String(order.courierTrackingUrl || '').trim();
                        if (!url) {
                          return;
                        }
                        Linking.openURL(url).catch(() => {
                          Alert.alert(
                            'Link error',
                            'Unable to open tracking link.',
                          );
                        });
                      }}>
                      <Text style={styles.trackLinkText}>
                        Open saved tracking link
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={[
                      styles.undoBtn,
                      styles.shopifyResendBtn,
                      saving && styles.btnDisabled,
                    ]}
                    disabled={saving}
                    activeOpacity={0.8}
                    onPress={() => void saveOutOfDtdcTracking()}>
                    <Text style={styles.undoBtnText}>
                      {saving ? 'Saving...' : 'Save track ID'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          ) : null}

          {order.shopify?.enabled ? (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>Shopify</Text>
              <DetailRow
                label="Status"
                value={
                  order.shopify.status === 'SENT'
                    ? 'Sent'
                    : order.shopify.status === 'FAILED'
                      ? 'Failed (will retry)'
                      : order.shopify.status === 'UNKNOWN'
                        ? 'Unclear - check Shopify'
                        : order.shopify.status === 'SKIPPED'
                          ? 'Not sent (not an order)'
                          : 'Waiting to send'
                }
              />
              {order.shopify.shopifyOrderName ? (
                <DetailRow
                  label="Shopify order"
                  value={order.shopify.shopifyOrderName}
                />
              ) : null}
              {order.shopify.error && order.shopify.status !== 'SENT' ? (
                <DetailRow label="Reason" value={order.shopify.error} />
              ) : null}
              {order.shopify.status !== 'SENT' &&
              order.shopify.status !== 'SKIPPED' ? (
                <TouchableOpacity
                  style={[
                    styles.undoBtn,
                    styles.shopifyResendBtn,
                    saving && styles.btnDisabled,
                  ]}
                  disabled={saving}
                  activeOpacity={0.8}
                  onPress={resendToShopify}>
                  <Text style={styles.undoBtnText}>Re-send to Shopify</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {nextAction ? (
            <PrimaryButton
              rawTitle
              title={nextAction.title}
              onPress={nextAction.onPress}
              disabled={saving}
            />
          ) : null}

          {previousAction ? (
            <TouchableOpacity
              style={[styles.undoBtn, saving && styles.btnDisabled]}
              disabled={saving}
              activeOpacity={0.8}
              onPress={previousAction.onPress}>
              <Text style={styles.undoBtnText}>{previousAction.title}</Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : null}
    </AdminScreenLayout>
  );
};

export default AdminOrderDetailsScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  sub: {
    marginTop: 6,
    marginBottom: 16,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  centerBox: {paddingVertical: 20, alignItems: 'center'},
  prevOrderRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
  },
  prevOrderTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  prevOrderNo: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  prevOrderStatus: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Colors.templeGold,
  },
  prevOrderMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  prevOrderDate: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  prevOrderReceived: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  errorText: {color: Colors.error, marginBottom: 12, fontWeight: '600'},
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
    marginBottom: 14,
  },
  cardLabel: {
    color: Colors.leafGreen,
    fontWeight: '800',
    marginBottom: 10,
  },
  historyHint: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
    lineHeight: 17,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardLabelInline: {
    marginBottom: 0,
    flex: 1,
    marginRight: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editAddressBtn: {
    borderWidth: 1,
    borderColor: Colors.leafGreen,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  editAddressText: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  editAddressBox: {
    marginTop: 4,
    marginBottom: 8,
  },
  editFieldLabel: {
    marginTop: 10,
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  editInput: {
    marginTop: 6,
    backgroundColor: Colors.cream,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  editInputMultiline: {
    minHeight: 88,
  },
  editActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  cancelEditBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  cancelEditText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textSecondary,
  },
  saveEditBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: Colors.leafGreen,
  },
  saveEditText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.white,
  },
  savedEmpty: {
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
    paddingTop: 10,
    marginTop: 10,
    gap: 8,
  },
  savedCopy: {
    flex: 1,
  },
  savedHead: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 4,
  },
  savedAddress: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.textPrimary,
  },
  mergeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    padding: 10,
    marginTop: 8,
    backgroundColor: Colors.cream,
  },
  mergeRowChecked: {
    borderColor: Colors.leafGreen,
    backgroundColor: '#F3F8F0',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    backgroundColor: Colors.white,
  },
  checkboxOn: {
    backgroundColor: Colors.leafGreen,
    borderColor: Colors.leafGreen,
  },
  checkboxMark: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '800',
  },
  mergeCopy: {flex: 1, marginLeft: 10},
  mergeHead: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  mergeProduct: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  mergeAddr: {
    marginTop: 2,
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  mergeSummaryLabel: {
    marginTop: 14,
    fontSize: 12.5,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  mergeSummary: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
    lineHeight: 20,
  },
  dtdcPreviewBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    backgroundColor: '#FEF3C7',
  },
  dtdcPreviewName: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  dtdcPreviewAddr: {
    marginTop: 4,
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.textPrimary,
  },
  dtdcPreviewPin: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  mergeBtn: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.sacredBrown,
  },
  mergeBtnText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13.5,
  },
  copyAddressBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    borderColor: Colors.templeGold,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  copyAddressIcon: {
    fontSize: 12,
  },
  copyAddressText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  customer: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  pill: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.sacredBrown,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillReview: {
    backgroundColor: '#FEF3C7',
    borderColor: '#D97706',
  },
  pillConfirmed: {
    backgroundColor: '#E0F2FE',
    borderColor: '#0284C7',
  },
  pillPacking: {
    backgroundColor: '#FFEDD5',
    borderColor: '#EA580C',
  },
  pillShipped: {
    backgroundColor: '#F3E8FF',
    borderColor: '#9333EA',
  },
  pillDelivered: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  pillText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 12,
  },
  pillTextReview: {
    color: '#B45309',
  },
  pillTextConfirmed: {
    color: '#0369A1',
  },
  pillTextPacking: {
    color: '#C2410C',
  },
  pillTextShipped: {
    color: '#7E22CE',
  },
  pillTextDelivered: {
    color: '#15803D',
  },
  detailRow: {
    marginBottom: 10,
  },
  detailLabel: {
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 13,
    marginBottom: 2,
  },
  detailValue: {
    color: Colors.sacredBrown,
    fontWeight: '600',
    fontSize: 15,
    lineHeight: 21,
  },
  mobileValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  contactActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  contactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    gap: 4,
  },
  copyBtn: {
    backgroundColor: '#F3F4F6',
    borderColor: '#D1D5DB',
  },
  phoneBtn: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  whatsappBtn: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  contactBtnIcon: {
    fontSize: 13,
  },
  contactBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  trackLinkBtn: {
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: '#FEF3C7',
    borderColor: Colors.templeGold,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  trackLinkText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 13,
  },
  undoBtn: {
    marginTop: 12,
    marginBottom: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#DC2626',
    backgroundColor: '#FEF2F2',
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoBtnText: {
    color: '#DC2626',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  shopifyResendBtn: {
    marginBottom: 0,
  },
  outTrackChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  outTrackChip: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  outTrackChipOn: {
    backgroundColor: Colors.templeGold,
    borderColor: Colors.templeGold,
  },
  outTrackChipText: {
    fontWeight: '800',
    color: Colors.sacredBrown,
    fontSize: 12,
  },
  outTrackChipTextOn: {
    color: Colors.white,
  },
  outTrackInput: {
    borderWidth: 1,
    borderColor: Colors.cardBorder || '#E8D9B8',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.textPrimary,
    backgroundColor: '#FFFDF8',
    marginBottom: 10,
  },
  shipChannelBtn: {
    marginTop: 10,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shipChannelDtdc: {
    backgroundColor: Colors.sacredBrown,
  },
  shipChannelOut: {
    backgroundColor: Colors.leafGreen,
  },
  shipChannelBtnText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
