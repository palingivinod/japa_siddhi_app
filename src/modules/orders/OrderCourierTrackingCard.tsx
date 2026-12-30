import React from 'react';
import {
  Clipboard,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';

import {useLanguage} from '../../i18n/LanguageContext';
import Colors from '../../theme/colors';
import {formatCourierStatusLabel} from '../../utils/courierStatusLabel';
import {openWebLink} from '../../utils/openWebLink';

const resolveAwb = (order: any): string =>
  String(
    order?.awbNumber ||
      order?.trackingNumber ||
      order?.courierAwb ||
      order?.courier_awb ||
      '',
  ).trim();

const buildDtdcTrackUrl = (awb: string): string => {
  const cn = String(awb || '').trim();
  if (!cn) {
    return '';
  }
  return `https://www.dtdc.com/track-your-shipment/?awb=${encodeURIComponent(cn)}`;
};

/** Prefer AWB deep-link so Track always opens with the number filled in. */
const resolveTrackingUrl = (_order: any, awb: string): string =>
  buildDtdcTrackUrl(awb);

const field = (order: any, ...keys: string[]): string => {
  for (const key of keys) {
    const value = String(order?.[key] ?? '').trim();
    if (value) {
      return value;
    }
  }
  return '';
};

const channelOf = (order: any): string =>
  field(order, 'shippingChannel', 'shipping_channel', 'shippingchannel')
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

const isOutOfDtdcOrder = (order: any): boolean => {
  const channel = channelOf(order);
  return (
    channel === 'OUT_OF_DTDC' ||
    channel === 'OUTSIDE_DTDC' ||
    channel === 'NON_DTDC'
  );
};

const resolveOutTrackId = (order: any): string =>
  field(order, 'outDtdcTrackId', 'out_dtdc_track_id', 'outdtdctrackid');

const cleanPlatformName = (raw: string): string => {
  const name = String(raw || '').trim();
  if (!name) {
    return '';
  }
  const key = name.toUpperCase().replace(/[\s-]+/g, '_');
  if (
    key === 'OUT_OF_DTDC' ||
    key === 'OUTSIDE_DTDC' ||
    key === 'NON_DTDC'
  ) {
    return '';
  }
  return name;
};

const savedTrackingUrl = (order: any): string =>
  field(
    order,
    'trackingUrl',
    'courierTrackingUrl',
    'courier_tracking_url',
    'trackingurl',
    'couriertrackingurl',
  );

/** Button label follows the platform admin saved for this order. */
const resolveTrackButtonPlatform = (order: any, outOfDtdc: boolean): string => {
  const savedName = cleanPlatformName(
    field(
      order,
      'outDtdcPlatformName',
      'out_dtdc_platform_name',
      'outdtdcplatformname',
    ),
  );
  if (savedName) {
    return savedName;
  }
  if (outOfDtdc) {
    return (
      cleanPlatformName(field(order, 'courierName', 'courier_name', 'couriername')) ||
      'Post'
    );
  }
  const courier = cleanPlatformName(
    field(order, 'courierName', 'courier_name', 'couriername'),
  );
  if (courier && courier.toUpperCase() !== 'DTDC') {
    return courier;
  }
  const savedUrl = savedTrackingUrl(order).toLowerCase();
  if (savedUrl.includes('indiapost') || savedUrl.includes('cept.gov')) {
    return 'Post';
  }
  return 'DTDC';
};

const urlHasTrackId = (url: string, trackId: string): boolean => {
  if (!url || !trackId) {
    return false;
  }
  return url.includes(trackId) || url.includes(encodeURIComponent(trackId));
};

type Props = {
  order: any;
  compact?: boolean;
};

/**
 * Per-order tracking card.
 * DTDC orders keep the AWB + DTDC link. Out of DTDC orders show the saved
 * platform track ID and that platform's tracking link.
 */
const OrderCourierTrackingCard = ({order, compact}: Props) => {
  const {t} = useLanguage();
  const outOfDtdc = isOutOfDtdcOrder(order);
  const outTrackId = outOfDtdc ? resolveOutTrackId(order) : '';
  const awb = outOfDtdc ? '' : resolveAwb(order);
  const trackValue = outOfDtdc ? outTrackId : awb;
  if (!trackValue) {
    return null;
  }
  const courierName = outOfDtdc
    ? String(
        order?.outDtdcPlatformName ||
          order?.out_dtdc_platform_name ||
          order?.courierName ||
          'Post',
      ).trim() || 'Post'
    : String(order?.courierName || order?.courier_name || 'DTDC').trim() ||
      'DTDC';
  const trackingUrl = outOfDtdc
    ? String(
        order?.trackingUrl ||
          order?.courierTrackingUrl ||
          order?.courier_tracking_url ||
          '',
      ).trim()
    : resolveTrackingUrl(order, awb);

  const statusLabel =
    formatCourierStatusLabel(order, t) ||
    String(order?.currentStatus || order?.courierStatus || '').trim();

  const copyText = (value: string) => {
    Clipboard.setString(value);
    if (Platform.OS === 'android') {
      ToastAndroid.show(
        outOfDtdc
          ? t('copiedToClipboard') || `${t('copyAwb')} ${t('trackIdLabel')}`
          : t('copiedToClipboard') || `${t('copyAwb')} ${t('awbNumberLabel')}`,
        ToastAndroid.SHORT,
      );
    }
  };

  const openTrack = () => {
    const fallback = outOfDtdc
      ? trackingUrl ||
        (courierName.toLowerCase() === 'dtdc'
          ? 'https://www.dtdc.com/track-your-shipment/'
          : 'https://www.indiapost.gov.in/')
      : 'https://www.dtdc.com/track-your-shipment/';
    const target = trackingUrl || fallback;
    if (!target) {
      return;
    }
    openWebLink(target).catch(() => {
      openWebLink(fallback).catch(() => {});
    });
  };

  const title = t('dtdcTrackingTitle', {courier: courierName});
  const titleWithStatus = statusLabel ? `${title} · ${statusLabel}` : title;
  const idLabel = outOfDtdc ? t('trackIdLabel') : t('awbNumberLabel');
  const buttonPlatform = resolveTrackButtonPlatform(order, outOfDtdc);
  const trackButton =
    buttonPlatform.toUpperCase() === 'DTDC'
      ? t('trackOnDtdc')
      : t('trackOnPlatform', {courier: buttonPlatform});
  const hint = outOfDtdc
    ? urlHasTrackId(trackingUrl, trackValue)
      ? t('platformTrackHintFilled', {courier: courierName})
      : t('platformTrackHint', {courier: courierName})
    : t('awbTrackHint');

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <Text style={styles.title}>{titleWithStatus}</Text>
      <View style={styles.row}>
        <View style={styles.copyCol}>
          <Text style={styles.label}>{idLabel}</Text>
          <Text selectable style={styles.awb}>
            {trackValue}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.copyBtn}
          onPress={() => copyText(trackValue)}
          activeOpacity={0.75}
          hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
          <Text style={styles.copyBtnText}>{t('copyAwb')}</Text>
        </TouchableOpacity>
      </View>
      {trackingUrl || outOfDtdc ? (
        <TouchableOpacity
          style={styles.trackBtn}
          onPress={openTrack}
          activeOpacity={0.8}>
          <Text style={styles.trackBtnText}>{trackButton}</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={styles.hint}>{hint}</Text>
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
