import React, {useState} from 'react';
import {Alert, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService, {getApiError} from '../../services/apiService';
import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import {promptRewardAddressDisclaimer} from '../../utils/rewardAddressDisclaimer';
import ScreenLayout from '../common/ScreenLayout';

const Row = ({label, value}: {label: string; value: string}) => (
  <>
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value || '—'}</Text>
    </View>
    <View style={styles.divider} />
  </>
);

const MilestoneRewardOverviewScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const [saving, setSaving] = useState(false);
  const params = route.params || {};
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(
    Boolean(params.rewardAddressDisclaimerAccepted),
  );
  const target = Number(params.target || 0);
  const rewardId = Number(params.rewardId || 0);
  const rewardName = String(params.rewardName || 'Reward');
  const claimKind = String(params.claimKind || '');
  const isMarakataClaim =
    claimKind === 'marakata_shivling' || target === 900003;
  const isRelativeClaim = claimKind === 'relative' || isMarakataClaim;

  const submit = async () => {
    if ((!target && !isRelativeClaim) || !rewardId) {
      Alert.alert(t('alertMissingRewardDetails'), t('missingRewardDetails'));
      return;
    }
    const placeOrder = async () => {
      setDisclaimerAccepted(true);
      setSaving(true);
      try {
        const payload = {
          rewardId,
          fullName: params.fullName,
          mobile: params.mobile,
          mobileCountryCode: params.mobileCountryCode || '91',
          alternateMobile: params.alternateMobile || undefined,
          alternateMobileCountryCode: params.alternateMobileCountryCode || undefined,
          address: params.address,
          city: params.city,
          state: params.state,
          pinCode: params.pinCode,
        };
        const response = isMarakataClaim
          ? await apiService.post(
              '/japa/relative-rewards/marakata-shivling',
              payload,
            )
          : claimKind === 'relative'
            ? await apiService.post(
                `/japa/relative-rewards/id/${rewardId}`,
                payload,
              )
            : await apiService.post(`/japa/milestones/${target}/reward`, payload);
        const data = response.data?.data || {};
        const orderNumber = String(data.orderNumber || '');
        Alert.alert(
          t('rewardSubmittedTitle'),
          orderNumber
            ? t('rewardOrderSentNumber', {order: orderNumber})
            : t('rewardOrderSent'),
          [
            {
              text: t('ok'),
              onPress: () =>
                navigation.navigate(
                  isRelativeClaim
                    ? 'AvailableRewards'
                    : 'MilestoneNotifications',
                ),
            },
          ],
          {cancelable: false},
        );
      } catch (error) {
        const msg = getApiError(error, t('couldNotSubmitReward'));
        const lower = msg.toLowerCase();
        if (
          lower.includes('ghar ghar mahadev') ||
          lower.includes('only one shiva linga') ||
          lower.includes('not eligible to order')
        ) {
          const item = lower.includes('baanalingam') || lower.includes('banalingam')
            ? t('baanalingamItemName') || 'Baanalingam'
            : t('marakataShivlingItemName') || 'Marakata Shivling';
          Alert.alert(
            t('shivaLingaNotEligibleTitle') || 'Not eligible',
            t('shivaLingaAlreadyOrderedMessage', {item}) || msg,
          );
        } else {
          Alert.alert(t('alertCouldNotSubmitApplication'), msg);
        }
      } finally {
        setSaving(false);
      }
    };
    // Address screen already showed this once for this order flow.
    if (disclaimerAccepted) {
      placeOrder();
      return;
    }
    promptRewardAddressDisclaimer(t, placeOrder, () => navigation.goBack());
  };

  return (
    <ScreenLayout title="Reward overview" showBack tab="SevaHub">
      <View style={styles.card}>
        <Text style={styles.cardHeader}>Reward and delivery</Text>
        <Row label="Reward" value={rewardName} />
        <Row label={t('fullName')} value={String(params.fullName || '')} />
        <Row
          label={t('mobile')}
          value={`${params.mobileCountryCode ? `+${String(params.mobileCountryCode).replace(/\D/g, '')} ` : '+91 '}${params.mobile || ''}`.trim()}
        />
        {params.alternateMobile ? (
          <Row
            label={t('alternatePhoneRowLabel')}
            value={`+${params.alternateMobileCountryCode || '91'} ${params.alternateMobile}`}
          />
        ) : null}
        <Row label={t('address')} value={String(params.address || '')} />
        <Row label={t('city')} value={String(params.city || '')} />
        <Row label={t('state')} value={String(params.state || '')} />
        <Row label={t('pinCode')} value={String(params.pinCode || '')} />
      </View>
      <PrimaryButton
        title={saving ? 'SUBMITTING...' : 'SUBMIT'}
        onPress={submit}
        disabled={saving}
      />
      <TouchableOpacity
        style={styles.editBtn}
        onPress={() => navigation.goBack()}
        disabled={saving}>
        <Text style={styles.editBtnText}>{t('editDetails')}</Text>
      </TouchableOpacity>
    </ScreenLayout>
  );
};

export default MilestoneRewardOverviewScreen;

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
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
  divider: {
    height: 1,
    backgroundColor: Colors.divider,
  },
  editBtn: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 10,
  },
  editBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
});
