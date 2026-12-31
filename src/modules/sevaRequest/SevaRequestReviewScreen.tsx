import React, {useState} from 'react';
import {Alert, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';

import {shortMonthDayYear} from '../../i18n/calendar';
import {useLanguage} from '../../i18n/LanguageContext';
import apiService, {getApiError} from '../../services/apiService';
import {saveDeliveryAddress} from '../../services/savedAddresses';
import Colors from '../../theme/colors';
import MenuCard from '../common/MenuCard';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import {promptRewardAddressDisclaimer} from '../../utils/rewardAddressDisclaimer';
import {
  describeOpenProductOrder,
  openOrderBlockFallbackMessage,
} from '../../utils/openProductOrderGate';
import {sevaRequestFromRoute} from './sevaRequestConfig';

const SevaRequestReviewScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const request = sevaRequestFromRoute(String(route.name || ''));
  const [saving, setSaving] = useState(false);
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(false);
  const params = route.params || {};
  const address = String(params.address || '').trim();
  const hasAddress = address.length > 0;
  const yantraId = String(params.yantraId || '').trim();
  const yantraTitle = String(params.yantraTitle || '').trim();
  const sevaCategoryId = String(params.sevaCategoryId || '').trim();
  const sevaCategoryName = String(params.sevaCategoryName || '').trim();
  const sevaProductId = String(params.sevaProductId || '').trim();
  const sevaProductTitle = String(params.sevaProductTitle || '').trim();
  const selectedTitle =
    request.kind === 'YANTRAS' || request.kind === 'TEMPLE_PRATHISTA_YANTRA'
      ? yantraTitle
      : request.kind === 'SEVA_HUB'
        ? sevaProductTitle || sevaCategoryName
        : '';
  const reviewTitle = selectedTitle || t(request.titleKey);

  const blockOpenOrder = (msg?: string) => {
    Alert.alert(
      t('openOrderBlockTitle') ||
        t('banaLingamPendingOrderTitle') ||
        'Order In Review',
      msg ||
        t('openOrderBlockMessage') ||
        'Already one order is in review. You can order another once your previous order is delivered.',
      [
        {
          text: t('myOrders') || 'My Orders',
          onPress: () => navigation.navigate('Orders'),
        },
        {
          text: t('ok') || 'OK',
          style: 'cancel',
        },
      ],
    );
  };

  const messageForOpenOrder = (open: any) => {
    const desc = describeOpenProductOrder(open);
    if (!desc.orderNumber) {
      return (
        t('openOrderBlockMessage') || openOrderBlockFallbackMessage(open)
      );
    }
    return (
      t('openOrderBlockMessageNamed', {
        product: desc.product,
        orderNumber: desc.orderNumber,
      }) || openOrderBlockFallbackMessage(open)
    );
  };

  const blockCooldown = (message: string) => {
    Alert.alert(
      t('bhasmamReorderCooldownTitle') || 'Please wait 30 days',
      message,
      [{text: t('ok') || 'OK'}],
    );
  };

  const preflightGates = async (): Promise<boolean> => {
    try {
      const {guardAdminOrderBlock} = await import('../../utils/adminOrderBlock');
      if (await guardAdminOrderBlock(t)) {
        return false;
      }
      const ordersRes = await apiService.get('/orders');
      const {ordersFromApiResponse, findOpenProductOrder} = await import(
        '../../utils/openProductOrderGate'
      );
      const allOrders = ordersFromApiResponse(ordersRes);
      const open = findOpenProductOrder(allOrders);
      if (open) {
        blockOpenOrder(messageForOpenOrder(open));
        return false;
      }
      const {findBhasmamReorderCooldown, isBhasmamCooldownKind} = await import(
        '../../utils/bhasmamReorderCooldown'
      );
      if (isBhasmamCooldownKind(request.kind)) {
        const cooldown = findBhasmamReorderCooldown(
          allOrders,
          request.matchOrder,
          new Date(),
          iso => shortMonthDayYear(t, iso),
        );
        if (cooldown) {
          const label = t(request.titleKey) || 'this item';
          blockCooldown(
            t('bhasmamReorderCooldownMessage', {
              item: label,
              orderedOn: cooldown.orderedOnLabel,
              availableOn: cooldown.availableOnLabel,
            }) ||
              `You ordered ${label} on ${cooldown.orderedOnLabel}. You can order again after 30 days, on ${cooldown.availableOnLabel}.`,
          );
          return false;
        }
      }
      return true;
    } catch {
      Alert.alert(
        t('alertCouldNotLoadOrders'),
        t('couldNotLoadOrders') ||
          'Could not verify your existing orders. Please try again.',
        [{text: t('ok') || 'OK'}],
      );
      return false;
    }
  };

  const submitOrder = async () => {
    if (!hasAddress) {
      Alert.alert(t('alertAddressRequired'), t('addAddressBeforeApplication'));
      return;
    }
    setDisclaimerAccepted(true);
    setSaving(true);
    try {
      const allowed = await preflightGates();
      if (!allowed) {
        return;
      }
      await saveDeliveryAddress(address);
      const response = await apiService.post('/donations/checkout', {
        kind: request.kind,
        fullName: params.fullName,
        mobile: params.mobile,
        alternateMobile: params.alternateMobile || undefined,
        alternateMobileCountryCode: params.alternateMobileCountryCode || undefined,
        address,
        city: params.city || undefined,
        state: params.state || undefined,
        pinCode: params.pinCode || undefined,
        comments: params.comments?.trim() || undefined,
        remarks:
          params.comments?.trim() ||
          `${selectedTitle || t(request.titleKey)} request`,
        yantraId: yantraId || undefined,
        yantraTitle: yantraTitle || undefined,
        sevaCategoryId: sevaCategoryId || undefined,
        sevaProductId: sevaProductId || undefined,
        sevaProductTitle: sevaProductTitle || undefined,
      });
      const orderNumber = String(response.data?.data?.orderNumber || '');
      Alert.alert(
        t('requestSubmittedTitle'),
        orderNumber
          ? `${t('weWillContactSoon')}\n${t('orderNumberPlain', {number: orderNumber})}`
          : t('weWillContactSoon'),
        [{text: t('ok'), onPress: () => navigation.navigate('Orders')}],
        {cancelable: false},
      );
    } catch (error) {
      const msg = getApiError(error, t('couldNotSubmitApplication'));
      const lower = msg.toLowerCase();
      if (
        lower.includes('returned to trust') ||
        lower.includes('connect with admin')
      ) {
        const {fetchAdminOrderBlock, showAdminOrderBlockAlert} = await import(
          '../../utils/adminOrderBlock'
        );
        const block = await fetchAdminOrderBlock();
        if (block?.blocked) {
          showAdminOrderBlockAlert(t, block);
        } else {
          Alert.alert(t('alertCouldNotSubmitApplication'), msg, [
            {text: t('ok') || 'OK'},
          ]);
        }
      } else if (
        lower.includes('already one') ||
        lower.includes('in progress') ||
        lower.includes('in review')
      ) {
        blockOpenOrder(msg);
      } else if (
        lower.includes('30 days') ||
        lower.includes('order again after')
      ) {
        let cooldownMessage = msg;
        try {
          const {
            findBhasmamReorderCooldown,
            isBhasmamCooldownKind,
          } = await import('../../utils/bhasmamReorderCooldown');
          if (isBhasmamCooldownKind(request.kind)) {
            const ordersRes = await apiService.get('/orders').catch(() => null);
            const {ordersFromApiResponse} = await import(
              '../../utils/openProductOrderGate'
            );
            const allOrders = ordersFromApiResponse(ordersRes);
            const cooldown = findBhasmamReorderCooldown(
              allOrders,
              request.matchOrder,
              new Date(),
              iso => shortMonthDayYear(t, iso),
            );
            if (cooldown) {
              const label = t(request.titleKey) || 'this item';
              cooldownMessage =
                t('bhasmamReorderCooldownMessage', {
                  item: label,
                  orderedOn: cooldown.orderedOnLabel,
                  availableOn: cooldown.availableOnLabel,
                }) ||
                `You ordered ${label} on ${cooldown.orderedOnLabel}. You can order again after 30 days, on ${cooldown.availableOnLabel}.`;
            }
          }
        } catch {
          // Keep API message if local rebuild fails.
        }
        blockCooldown(cooldownMessage);
      } else {
        Alert.alert(t('alertCouldNotSubmitApplication'), msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const placeOrder = () => {
    if (disclaimerAccepted) {
      submitOrder();
      return;
    }
    promptRewardAddressDisclaimer(t, submitOrder, () => navigation.goBack());
  };

  return (
    <ScreenLayout title={t('applicationOverview')} showBack tab="SevaHub">
      <MenuCard
        icon={request.icon}
        title={reviewTitle}
        subtitle={t('reviewBeforeSubmit')}
      />
      <View style={styles.overviewCard}>
        <Text style={styles.cardHeader}>{t('devoteeDeliveryDetails')}</Text>
        <View style={styles.row}>
          <Text style={styles.label}>{t('nameLabel')}</Text>
          <Text style={styles.value}>{params.fullName || '—'}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <Text style={styles.label}>{t('mobileLabel')}</Text>
          <Text style={styles.value}>{params.mobile || '—'}</Text>
        </View>
        {params.alternateMobile ? (
          <>
            <View style={styles.divider} />
            <View style={styles.row}>
              <Text style={styles.label}>{t('alternatePhoneRowLabel')}</Text>
              <Text style={styles.value}>
                {`+${params.alternateMobileCountryCode || '91'} ${params.alternateMobile}`}
              </Text>
            </View>
          </>
        ) : null}
        <View style={styles.divider} />
        <View style={styles.row}>
          <Text style={styles.label}>{t('address')}</Text>
          <Text style={styles.valueAddress}>{hasAddress ? address : '—'}</Text>
        </View>
        {params.comments ? (
          <>
            <View style={styles.divider} />
            <View style={styles.row}>
              <Text style={styles.label}>{t('comments')}</Text>
              <Text style={styles.value}>{params.comments}</Text>
            </View>
          </>
        ) : null}
      </View>
      {hasAddress ? (
        <>
          <PrimaryButton
            title={saving ? t('submitting') : t('submit')}
            onPress={placeOrder}
            disabled={saving}
          />
          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => navigation.goBack()}
            activeOpacity={0.8}>
            <Text style={styles.editBtnText}>{t('editDetailsLink')}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.hint}>{t('pleaseAddDeliveryAddress')}</Text>
          <PrimaryButton
            title={t('addAddress')}
            onPress={() => navigation.navigate(request.formRoute)}
          />
        </>
      )}
    </ScreenLayout>
  );
};

export default SevaRequestReviewScreen;

const styles = StyleSheet.create({
  overviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E8D9B8',
    padding: 18,
    marginBottom: 20,
  },
  cardHeader: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 14,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
    width: '32%',
  },
  value: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'right',
    flex: 1,
  },
  valueAddress: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    textAlign: 'right',
    flex: 1,
    lineHeight: 20,
  },
  divider: {
    height: 1,
    backgroundColor: '#F3EBD9',
    marginVertical: 4,
  },
  editBtn: {
    marginTop: 12,
    alignItems: 'center',
    paddingVertical: 12,
  },
  editBtnText: {
    color: Colors.templeGold,
    fontSize: 15,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  hint: {
    color: Colors.textSecondary,
    fontWeight: '600',
    lineHeight: 22,
    marginBottom: 16,
    textAlign: 'center',
  },
});
