import React from 'react';
import {
  Clipboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';

import {useLanguage} from '../../i18n/LanguageContext';
import Colors from '../../theme/colors';

const resolveAwb = (order: any): string =>
  String(
    order?.awbNumber ||
      order?.trackingNumber ||
      order?.courierAwb ||
      order?.courier_awb ||
      '',
  ).trim();

const resolveTrackingUrl = (order: any, awb: string): string => {
  const fromOrder = String(
    order?.trackingUrl ||
      order?.courierTrackingUrl ||
      order?.courier_tracking_url ||
      '',
  ).trim();
  if (fromOrder) {
    return fromOrder;
  }
  if (!awb) {
    return '';
  }
  return (
    'https://www.dtdc.in/tracking/tracking_results.asp' +
    `?Ttype=awb_no&strCnno=${encodeURIComponent(awb)}`
  );
};

type Props = {
  order: any;
  compact?: boolean;
};

/**
 * Per-order DTDC AWB + public track link (one unique link per consignment).
 */
const OrderCourierTrackingCard = ({order, compact}: Props) => {
  const {t} = useLanguage();
  const awb = resolveAwb(order);
  if (!awb) {
    return null;
  }
  const trackingUrl = resolveTrackingUrl(order, awb);
  const courierName =
    String(order?.courierName || order?.courier_name || 'DTDC').trim() ||
    'DTDC';

  const raw = String(
    order?.currentStatus ||
      order?.courierStatus ||
      order?.courier_status ||
      order?.orderStatus ||
      '',
  )
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  let statusLabel = '';
  if (raw.includes('DELIVER') && !raw.includes('OUT_FOR')) {
    statusLabel = t('orderTabDelivered');
  } else if (raw.includes('OUT_FOR_DELIVERY')) {
    statusLabel = t('courierStatusOutForDelivery');
  } else if (
    raw.includes('DISPATCH') ||
    raw.includes('IN_TRANSIT') ||
    raw.includes('TRANSIT')
  ) {
    statusLabel = t('courierStatusDispatched');
  } else if (raw.includes('SHIP') || raw.includes('BOOK')) {
    statusLabel = t('orderTabShipped');
  } else {
    statusLabel = String(
      order?.currentStatus || order?.courierStatus || '',
    ).trim();
  }

  const copyText = (value: string) => {
    Clipboard.setString(value);
    if (Platform.OS === 'android') {
      ToastAndroid.show(
        t('copiedToClipboard') || `${t('copyAwb')} ${t('awbNumberLabel')}`,
        ToastAndroid.SHORT,
      );
    }
  };

  const openTrack = () => {
    if (!trackingUrl) {
      return;
    }
    Linking.openURL(trackingUrl).catch(() => {
      Linking.openURL('https://www.dtdc.in/trace.asp').catch(() => {});
    });
  };

  const title = t('dtdcTrackingTitle', {courier: courierName});
  const titleWithStatus = statusLabel ? `${title} · ${statusLabel}` : title;

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <Text style={styles.title}>{titleWithStatus}</Text>
      <View style={styles.row}>
        <View style={styles.copyCol}>
          <Text style={styles.label}>{t('awbNumberLabel')}</Text>
          <Text selectable style={styles.awb}>
            {awb}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.copyBtn}
          onPress={() => copyText(awb)}
          activeOpacity={0.75}
          hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
          <Text style={styles.copyBtnText}>{t('copyAwb')}</Text>
        </TouchableOpacity>
      </View>
      {trackingUrl ? (
        <TouchableOpacity
          style={styles.trackBtn}
          onPress={openTrack}
          activeOpacity={0.8}>
          <Text style={styles.trackBtnText}>{t('trackOnDtdc')}</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={styles.hint}>{t('awbTrackHint')}</Text>
    </View>
  );
};

export default OrderCourierTrackingCard;

export const orderHasCourierAwb = (order: any) => Boolean(resolveAwb(order));

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFF7E8',
    borderWidth: 1,
    borderColor: Colors.templeGold || '#B87316',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  cardCompact: {
    marginTop: 10,
    marginBottom: 4,
    padding: 12,
  },
  title: {
    color: Colors.leafGreen || '#4E6B21',
    fontWeight: '800',
    fontSize: 13,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  copyCol: {flex: 1},
  label: {
    color: Colors.textSecondary,
    fontWeight: '600',
    fontSize: 12,
    marginBottom: 2,
  },
  awb: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 17,
    letterSpacing: 0.4,
  },
  copyBtn: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.templeGold || '#B87316',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  copyBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 12,
  },
  trackBtn: {
    marginTop: 12,
    backgroundColor: Colors.templeGold || '#B87316',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  trackBtnText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 14,
    letterSpacing: 0.3,
  },
  hint: {
    marginTop: 8,
    color: Colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 16,
  },
});
