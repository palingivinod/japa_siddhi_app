import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService from '../../services/apiService';
import Colors from '../../theme/colors';
import {openWebLink} from '../../utils/openWebLink';

const AUTOPAY_URL = 'https://japasiddhi.onrender.com/ms/autopay';

type Props = {
  orderId: number | string;
  userReceived: boolean;
  shippedAt?: string | null;
  confirming?: boolean;
  onConfirm: () => void;
};

const getDaysSinceShipped = (shippedAt?: string | null): number => {
  if (!shippedAt) {
    return 0;
  }
  const ms = Date.parse(String(shippedAt));
  if (!Number.isFinite(ms)) {
    return 0;
  }
  const diffMs = Date.now() - ms;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
};

const isShippedNotification = (item: any, orderId: number) => {
  const action = String(item?.actionType || item?.action_type || '').toUpperCase();
  if (action !== 'ORDER_STATUS') {
    return false;
  }
  const actionId = Number(item?.actionId ?? item?.action_id ?? 0);
  const extra =
    item?.extraData && typeof item.extraData === 'object'
      ? item.extraData
      : typeof item?.extra_data === 'string'
        ? (() => {
            try {
              return JSON.parse(item.extra_data);
            } catch {
              return {};
            }
          })()
        : item?.extra_data && typeof item.extra_data === 'object'
          ? item.extra_data
          : {};
  const extraOrderId = Number(extra?.orderId ?? 0);
  if (actionId !== orderId && extraOrderId !== orderId) {
    return false;
  }
  const status = String(extra?.orderStatus || '').toUpperCase();
  const text = `${item?.title || ''} ${item?.message || item?.body || ''}`.toLowerCase();
  return status === 'SHIPPED' || text.includes('shipped');
};

/** Opens the inbox and highlights the shipped notification for this order. */
export const openShippedOrderNotification = async (
  navigation: any,
  orderId: number | string,
) => {
  const id = Number(orderId);
  let highlightId = String(orderId);
  if (Number.isFinite(id) && id > 0) {
    try {
      const response = await apiService.get('/notifications');
      const list = Array.isArray(response.data?.data) ? response.data.data : [];
      const match = list.find((row: any) => isShippedNotification(row, id));
      if (match?.id != null) {
        highlightId = String(match.id);
      }
    } catch {
      // Fall back to order id — NotificationsScreen also matches actionId.
    }
  }
  navigation.navigate('Notifications', {highlightId});
};

const ShippedOrderConfirmPanel = ({
  orderId,
  userReceived,
  shippedAt,
  confirming = false,
  onConfirm,
}: Props) => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [opening, setOpening] = useState(false);
  const daysSinceShipped = getDaysSinceShipped(shippedAt);
  const showOverdueWarning = !userReceived && daysSinceShipped > 2;
  // Soft amber/gold pulse (not green) so the shipped notify card is easy to spot.
  const blink = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(blink, {
          toValue: 0,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      blink.setValue(0);
    };
  }, [blink]);

  const panelBg = blink.interpolate({
    inputRange: [0, 1],
    outputRange: ['#FFF4E5', '#FFD89A'],
  });
  const panelBorder = blink.interpolate({
    inputRange: [0, 1],
    outputRange: ['#F0C98A', '#E0A84A'],
  });

  const openNotification = async () => {
    if (opening) {
      return;
    }
    setOpening(true);
    try {
      await openShippedOrderNotification(navigation, orderId);
    } finally {
      setOpening(false);
    }
  };

  return (
    <Animated.View
      style={[
        styles.panel,
        {
          backgroundColor: panelBg,
          borderColor: panelBorder,
        },
      ]}>
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={openNotification}
        disabled={opening}
        style={styles.notifyLinkWrap}>
        {opening ? (
          <ActivityIndicator color={Colors.templeGold} size="small" />
        ) : (
          <View style={styles.notifyLines}>
            <Text
              style={[styles.notifyLink, styles.notifyLinkLine1]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}>
              {t('shippedOrderNotifyLine1') ||
                'You have a new notification about your order'}
            </Text>
            <Text style={[styles.notifyLink, styles.notifyLinkLine2]}>
              {t('shippedOrderNotifyLine2') || 'please click here to view'}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      {showOverdueWarning ? (
        <Text style={styles.overdueCopy}>
          {`You haven't confirmed delivery for this order yet. It has been ${daysSinceShipped} days since shipment.`}
        </Text>
      ) : null}

      <Text style={styles.confirmCopy}>
        {t('shippedOrderConfirmCopy') ||
          'Please confirm that you have received your order. Until you confirm, you will not be able to place a new order.'}
      </Text>

      {userReceived ? (
        <View style={styles.receivedNotice}>
          <Text style={styles.receivedNoticeText}>
            {t('youConfirmedReceivingOrder') ||
              '✓ You confirmed receiving this order'}
          </Text>
        </View>
      ) : (
        <TouchableOpacity
          style={styles.receivedBtn}
          onPress={onConfirm}
          disabled={confirming}
          activeOpacity={0.85}>
          <Text style={styles.receivedBtnText}>
            {confirming
              ? t('confirmingSelection') || 'CONFIRMING...'
              : t('yesIReceivedMyOrder') || 'YES, I RECEIVED MY ORDER'}
          </Text>
        </TouchableOpacity>
      )}

      <Text style={styles.sevaLead}>
        {t('orderSevaLead') ||
          'If you like our service please be a part of seva by small contributions Rs 58/- or 116/- or 200/- or 216/- per month'}
      </Text>
      <TouchableOpacity
        style={styles.donateNowBtn}
        onPress={() => {
          openWebLink(AUTOPAY_URL).catch(() => undefined);
        }}
        activeOpacity={0.85}>
        <Text style={styles.donateNowBtnText}>
          {t('orderDonateNow') || 'Donate Now'}
        </Text>
      </TouchableOpacity>
      <Text style={styles.suggestion}>
        <Text style={styles.suggestionLabel}>
          {t('orderSuggestionLabel') || 'Suggestion:'}
        </Text>
        {' '}
        {t('orderSuggestionBody') ||
          'Many devotees requested an auto-debit / autopay facility each month so that their monthly seva support continues seamlessly without forgetting or skipping. You can set autopay in Donate Now screen.'}
      </Text>
      <Text style={styles.cancelNote}>
        {t('orderContributionCancel') ||
          'You can cancel at any point of time if not interested'}
      </Text>
      <Text style={styles.blessing}>
        {t('orderContributionBlessing') ||
          'Your contribution will be in each and every Shivling we distribute and in the Anna Santharpana we do. You will be receiving the punya of Shiva Linga Pratishtha and your family will be guarded by Maa Kali and Bhairava throughout your life 🙌'}
      </Text>
    </Animated.View>
  );
};

export default ShippedOrderConfirmPanel;

const styles = StyleSheet.create({
  panel: {
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 14,
  },
  notifyLinkWrap: {
    marginTop: 6,
    marginBottom: 14,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  notifyLines: {
    alignItems: 'center',
    width: '100%',
  },
  notifyLink: {
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 13.5,
    lineHeight: 19,
    textAlign: 'center',
    textDecorationLine: 'underline',
    width: '100%',
  },
  notifyLinkLine1: {
    paddingHorizontal: 2,
  },
  notifyLinkLine2: {
    marginTop: 4,
  },
  overdueCopy: {
    color: '#B42318',
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '800',
    marginBottom: 8,
  },
  confirmCopy: {
    color: Colors.sacredBrown,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    marginBottom: 12,
  },
  receivedBtn: {
    backgroundColor: '#DCFCE7',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#16A34A',
  },
  receivedBtnText: {
    color: '#15803D',
    fontWeight: '800',
    fontSize: 14.5,
  },
  receivedNotice: {
    backgroundColor: '#F0FDF4',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  receivedNoticeText: {
    color: '#15803D',
    fontWeight: '700',
    fontSize: 13,
  },
  sevaLead: {
    marginTop: 16,
    marginBottom: 12,
    paddingHorizontal: 4,
    textAlign: 'left',
    fontSize: 12,
    lineHeight: 18,
    color: '#5A3B16',
    fontWeight: '700',
  },
  donateNowBtn: {
    alignSelf: 'center',
    width: '70%',
    maxWidth: 240,
    borderWidth: 1.5,
    borderColor: '#C4841D',
    backgroundColor: '#FFF1D6',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  donateNowBtnText: {
    color: '#8A4B0F',
    fontWeight: '700',
    fontSize: 13,
    textAlign: 'center',
  },
  suggestion: {
    marginTop: 12,
    paddingHorizontal: 4,
    textAlign: 'left',
    fontSize: 13,
    lineHeight: 20,
    color: '#4A3420',
    fontWeight: '400',
  },
  suggestionLabel: {
    fontWeight: '800',
    color: '#4A3420',
  },
  cancelNote: {
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 4,
    textAlign: 'left',
    fontSize: 13,
    lineHeight: 19,
    color: '#7A5A32',
  },
  blessing: {
    paddingHorizontal: 4,
    textAlign: 'left',
    fontSize: 13,
    lineHeight: 20,
    color: '#4A3420',
  },
});
