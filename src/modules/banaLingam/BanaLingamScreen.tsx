import React, {useCallback, useState} from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import ProfileApi from '../auth/services/profileApi';
import apiService from '../../services/apiService';
import AlternatePhoneField from '../common/AlternatePhoneField';
import {
  alternatePhonePayload,
  emptyAlternatePhone,
  isAlternatePhoneValid,
  isAlternateSameAsPrimary,
  saveAlternatePhoneForAddress,
  useAlternatePhonePrefill,
} from '../../utils/alternatePhone';
import {
  getLatestSelectedAddress,
  loadSavedAddresses,
  saveDeliveryAddress,
  setLatestSelectedAddress,
} from '../../services/savedAddresses';
import {getStoredUser} from '../../services/session';
import Colors from '../../theme/colors';
import FormField from '../common/FormField';
import MenuCard from '../common/MenuCard';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import SelectField from '../common/SelectField';
import SavedAddressSelectorModal from '../../components/SavedAddressSelectorModal';
import {MOBILE_DIGITS, digitsOnly, isMobile} from '../../utils/validators';
import {
  addressHasValidPin,
  parseDeliveryAddress,
} from '../../utils/deliveryAddress';
import {ensureAddressHasPinOrEdit} from '../../utils/promptAddressPin';
import {ensureEnglishAddress} from '../../utils/englishAddress';
import {
  describeOpenProductOrder,
  openOrderBlockFallbackMessage,
} from '../../utils/openProductOrderGate';

const BanaLingamScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [alternate, setAlternate] = useState(emptyAlternatePhone);
  const [address, setAddress] = useState('');
  useAlternatePhonePrefill(address, setAlternate);
  const [savedAddresses, setSavedAddresses] = useState<string[]>([]);
  const [savedModalVisible, setSavedModalVisible] = useState(false);
  const [purpose, setPurpose] = useState('For Home pooja');
  const [comments, setComments] = useState('');
  const [hasActiveOrder, setHasActiveOrder] = useState(false);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [adminBlock, setAdminBlock] = useState<{
    orderName: string;
    orderId: string;
  } | null>(null);
  const [sankalpChecks, setSankalpChecks] = useState([
    false,
    false,
    false,
    false,
    false,
  ]);

  const sankalpItems = [
    t('banaSankalp1'),
    t('banaSankalp2'),
    t('banaSankalp3'),
    t('banaSankalp4'),
    t('banaSankalp5'),
  ];
  const allSankalpAccepted = sankalpChecks.every(Boolean);

  const toggleSankalp = (index: number) => {
    setSankalpChecks(prev =>
      prev.map((value, i) => (i === index ? !value : value)),
    );
  };

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const load = async () => {
        const [stored, profile, addresses, ordersRes] = await Promise.all([
          getStoredUser(),
          ProfileApi.getProfile().catch(() => null),
          loadSavedAddresses(),
          apiService.get('/orders').catch(() => null),
        ]);
        if (!active) {
          return;
        }

        const allOrders = ordersRes?.data?.data || [];
        const isBanaOrder = (ord: any) => {
          const type = String(ord.orderType || '').toUpperCase();
          const name = String(
            ord.itemName || ord.product || ord.rewardName || '',
          ).toLowerCase();
          const num = String(
            ord.orderNumber || ord.orderNo || '',
          ).toUpperCase();
          return (
            type === 'BANA_LINGAM' ||
            name.includes('baanalingam') ||
            name.includes('banalingam') ||
            num.startsWith('BL-') ||
            num.startsWith('#BL-')
          );
        };
        const isMarakataOrder = (ord: any) => {
          const name = String(
            ord.itemName || ord.product || ord.rewardName || '',
          ).toLowerCase();
          return (
            (name.includes('marakata') || name.includes('marakatha')) &&
            (name.includes('shiv') || name.includes('ling'))
          );
        };
        const statusOf = (ord: any) =>
          String(ord.orderStatus || ord.status || '')
            .toUpperCase()
            .replace(/[-\s]/g, '_');

        const {fetchAdminOrderBlock, showAdminOrderBlockAlert} = await import(
          '../../utils/adminOrderBlock'
        );
        const blocked = await fetchAdminOrderBlock();
        if (blocked?.blocked) {
          setAdminBlock({
            orderName: blocked.orderName,
            orderId: blocked.orderId,
          });
          setHasActiveOrder(true);
          setActiveOrder(null);
          showAdminOrderBlockAlert(t, blocked);
          return;
        }
        setAdminBlock(null);

        const {findOpenProductOrder} = await import(
          '../../utils/openProductOrderGate'
        );
        // Any undelivered product order blocks new orders globally.
        const undeliveredOrder = findOpenProductOrder(allOrders);
        // Lifetime lock: any non-cancelled Baanalingam / Marakata (Ghar Ghar Mahadev).
        const lifetimeBana = allOrders.find(
          (ord: any) =>
            isBanaOrder(ord) &&
            statusOf(ord) !== 'CANCELLED' &&
            statusOf(ord) !== 'CANCELED',
        );
        const lifetimeMarakata = allOrders.find(
          (ord: any) =>
            isMarakataOrder(ord) &&
            statusOf(ord) !== 'CANCELLED' &&
            statusOf(ord) !== 'CANCELED',
        );

        if (undeliveredOrder) {
          setHasActiveOrder(true);
          setActiveOrder(undeliveredOrder);
          const desc = describeOpenProductOrder(undeliveredOrder);
          const blockMsg = desc.orderNumber
            ? t('openOrderBlockMessageNamed', {
                product: desc.product,
                orderNumber: desc.orderNumber,
              }) || openOrderBlockFallbackMessage(undeliveredOrder)
            : t('openOrderBlockMessage') || t('banaLingamPendingOrderMessage');
          Alert.alert(
            t('openOrderBlockTitle') || t('banaLingamPendingOrderTitle'),
            blockMsg,
            [
              {
                text: t('myOrders'),
                onPress: () => navigation.navigate('Orders'),
              },
              {
                text: t('ok'),
                style: 'cancel',
              },
            ],
          );
        } else if (
          (lifetimeBana || lifetimeMarakata) &&
          !Boolean(
            (profile as any)?.allowShivaLingaReorder ||
              (profile as any)?.allow_shiva_linga_reorder,
          )
        ) {
          setHasActiveOrder(true);
          setActiveOrder(lifetimeBana || lifetimeMarakata);
          const item = lifetimeBana
            ? t('baanalingamItemName') || 'Baanalingam'
            : t('marakataShivlingItemName') || 'Marakata Shivling';
          Alert.alert(
            t('shivaLingaNotEligibleTitle') || 'Not eligible',
            t('shivaLingaAlreadyOrderedMessage', {item}) ||
              `You have already ordered/received ${item}. The concept of Ghar Ghar Mahadev is only one Shiva Linga for each home, so you are not eligible to order this.`,
            [
              {
                text: t('ok'),
                onPress: () => navigation.navigate('SevaHub'),
              },
            ],
          );
        } else {
          setHasActiveOrder(false);
          setActiveOrder(null);
        }
        const name =
          profile?.fullName ||
          stored?.fullName ||
          stored?.full_name ||
          '';
        const phoneRaw =
          profile?.mobileNumber ||
          (profile as any)?.phoneNumber ||
          stored?.mobileNumber ||
          stored?.mobile_number ||
          stored?.phoneNumber ||
          stored?.phone_number ||
          stored?.phone ||
          '';
        const phone = digitsOnly(String(phoneRaw || '')).slice(-MOBILE_DIGITS);
        if (name) {
          setFullName(current => current || String(name));
        }
        // Prefill from profile when empty; user can still edit manually.
        if (phone.length === MOBILE_DIGITS) {
          setMobile(current =>
            digitsOnly(String(current || '')).length === MOBILE_DIGITS
              ? current
              : phone,
          );
        }
        setSavedAddresses(addresses);
        const latestChosen = await getLatestSelectedAddress();
        const {pickPrefillAddress} = await import('../../utils/deliveryAddress');
        const prefill = pickPrefillAddress({
          selectedAddress: route.params?.selectedAddress,
          profile,
          latestChosen,
          savedAddresses: addresses,
        });
        if (route.params?.selectedAddress) {
          await setLatestSelectedAddress(route.params.selectedAddress);
        }
        if (prefill) {
          setAddress(current =>
            current && addressHasValidPin(current) ? current : prefill,
          );
        }
      };
      load();
      return () => {
        active = false;
      };
    }, [route.params?.selectedAddress]),
  );

  const submit = async () => {
    const {guardAdminOrderBlock} = await import('../../utils/adminOrderBlock');
    if (await guardAdminOrderBlock(t)) {
      return;
    }
    if (hasActiveOrder) {
      Alert.alert(
        t('openOrderBlockTitle') || t('banaLingamPendingOrderTitle'),
        t('openOrderBlockMessage') || t('banaLingamPendingOrderMessage'),
        [
          {
            text: t('myOrders'),
            onPress: () => navigation.navigate('Orders'),
          },
          {
            text: t('ok'),
            style: 'cancel',
          },
        ],
      );
      return;
    }
    if (!fullName.trim() || !mobile.trim() || !address.trim()) {
      Alert.alert(t('alertRequiredDetails'), t('baanalingamFieldsRequired'));
      return;
    }
    if (!isMobile(mobile)) {
      Alert.alert(
        t('alertInvalidMobile'),
        t('enterValidMobileDigits', {digits: String(MOBILE_DIGITS)}),
      );
      return;
    }
    if (!isAlternatePhoneValid(alternate)) {
      Alert.alert(t('alertInvalidAlternatePhone'), t('alternatePhoneInvalid'));
      return;
    }
    if (isAlternateSameAsPrimary(mobile, alternate)) {
      Alert.alert(t('alertAlternatePhoneSame'), t('alternatePhoneSameAsPrimary'));
      return;
    }
    if (!purpose) {
      Alert.alert(t('alertPurposeRequired'), t('purposeRequiredBaanalingam'));
      return;
    }
    if (!allSankalpAccepted) {
      Alert.alert(t('alertSankalpRequired'), t('banaSankalpRequired'));
      return;
    }
    if (!ensureEnglishAddress(t, address)) {
      return;
    }
    if (
      !ensureAddressHasPinOrEdit(address, {
        t,
        navigate: navigation.navigate,
        returnTo: 'BanaLingam',
      })
    ) {
      return;
    }
    const parsed = parseDeliveryAddress(address.trim());
    const nextAddresses = await saveDeliveryAddress(address);
    await setLatestSelectedAddress(address.trim());
    await saveAlternatePhoneForAddress(address.trim(), alternate);
    setSavedAddresses(nextAddresses);
    navigation.navigate('BanaLingamReview', {
      fullName,
      mobile,
      ...alternatePhonePayload(alternate),
      address: address.trim(),
      city: parsed.city,
      state: parsed.state,
      pinCode: parsed.pinCode,
      purpose,
      comments: comments.trim(),
    });
  };

  const purposeOptions = [
    {label: t('purposeHomePooja'), value: 'For Home pooja'},
    {label: t('purposeArchakaPooja'), value: 'For Archaka Sanchara pooja'},
    {label: t('purposeTemplePratistha'), value: 'For Temple Pratistha'},
  ];

  return (
    <ScreenLayout title={t('baanalingamSeva')} showBack tab="SevaHub">
      <Text style={styles.heading}>{t('baanalingamDistribution')}</Text>
      <MenuCard
        icon="banalingam"
        title={t('sacredService')}
        subtitle={t('applyBaanalingamDelivery')}
      />
      {hasActiveOrder ? (
        <View style={styles.pendingOrderBanner}>
          <Text style={styles.pendingOrderIcon}>⏳</Text>
          <View style={styles.pendingOrderTextCol}>
            <Text style={styles.pendingOrderTitle}>
              {adminBlock
                ? t('adminOrderBlockTitle') || 'Unable to place order'
                : t('openOrderBlockTitle') || t('banaLingamPendingOrderTitle')}
            </Text>
            <Text style={styles.pendingOrderDesc}>
              {adminBlock
                ? t('adminOrderBlockMessage', {
                    orderName: adminBlock.orderName,
                    orderId: adminBlock.orderId,
                  }) ||
                  `You haven't received the order ${adminBlock.orderName} (${adminBlock.orderId}) from delivery. It returned to Trust, so you won't be able to order again. For further access, connect with admin.`
                : activeOrder
                  ? (() => {
                      const desc = describeOpenProductOrder(activeOrder);
                      return desc.orderNumber
                        ? t('openOrderBlockMessageNamed', {
                            product: desc.product,
                            orderNumber: desc.orderNumber,
                          }) || openOrderBlockFallbackMessage(activeOrder)
                        : t('openOrderBlockMessage') ||
                          t('banaLingamPendingOrderMessage');
                    })()
                  : t('openOrderBlockMessage') ||
                    t('banaLingamPendingOrderMessage')}
            </Text>
            {activeOrder?.orderNumber ? (
              <Text style={styles.pendingOrderNum}>
                {t('orderDetails')}: {activeOrder.orderNumber}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      <FormField
        label={t('nameLabel')}
        placeholder={t('fullName')}
        value={fullName}
        onChangeText={setFullName}
      />
      <FormField
        label={t('mobile')}
        required
        placeholder={t('placeholderMobile')}
        keyboardType="phone-pad"
        maxLength={MOBILE_DIGITS}
        value={mobile}
        onChangeText={text => setMobile(digitsOnly(text).slice(0, MOBILE_DIGITS))}
      />
      <AlternatePhoneField value={alternate} onChange={setAlternate} />
      <View style={styles.deliverySection}>
        <Text style={styles.deliveryLabel}>{t('deliveryAddress')}</Text>

        <View style={styles.addressBtnRow}>
          <TouchableOpacity
            style={styles.savedAddressesBtn}
            activeOpacity={0.8}
            onPress={() => setSavedModalVisible(true)}>
            <Text
              style={styles.savedAddressesBtnText}
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.8}>
              {t('savedAddresses') || 'Saved Addresses'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.addNewAddrBtn}
            activeOpacity={0.8}
            onPress={() =>
              navigation.navigate('AddAddress', {returnTo: 'BanaLingam'})
            }>
            <Text
              style={styles.addNewAddrBtnText}
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.8}>
              ＋ {t('addNewAddress') || 'Add New Address'}
            </Text>
          </TouchableOpacity>
        </View>

        <TextInput
          placeholder={t('deliveryAddress')}
          placeholderTextColor={Colors.placeholder}
          style={styles.deliveryInput}
          value={address}
          multiline
          textAlignVertical="top"
          onChangeText={text => {
            setAddress(text);
            setLatestSelectedAddress(text);
          }}
        />
        <Text style={styles.addressRedNote}>
          {t('flatDoorStreetAreaNote')}
          {'\n'}
          {t('addressEnglishOnlyNote')}
        </Text>
      </View>

      <View style={styles.sankalpSection}>
        <Text style={styles.sankalpHeading}>{t('banaSankalpHeading')}</Text>
        {sankalpItems.map((label, index) => {
          const checked = sankalpChecks[index];
          return (
            <TouchableOpacity
              key={`sankalp-${index}`}
              style={styles.sankalpRow}
              activeOpacity={0.85}
              onPress={() => toggleSankalp(index)}>
              <View
                style={[
                  styles.sankalpCheckbox,
                  checked && styles.sankalpCheckboxOn,
                ]}>
                {checked ? <Text style={styles.sankalpCheckMark}>✓</Text> : null}
              </View>
              <Text style={styles.sankalpText}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.label}>{t('purpose')} *</Text>
      <SelectField
        value={purpose}
        onChange={setPurpose}
        placeholder={t('selectPurpose')}
        title={t('purpose')}
        options={purposeOptions}
      />
      <FormField
        label={t('comments')}
        placeholder={t('generalCommentsPlaceholder')}
        value={comments}
        onChangeText={setComments}
        maxLength={1000}
        multiline
        numberOfLines={3}
        style={styles.commentsInput}
      />
      <PrimaryButton
        title={
          hasActiveOrder
            ? t('openOrderBlockTitle') || t('banaLingamPendingOrderTitle')
            : fullName.trim() &&
                isMobile(mobile) &&
                address.trim() &&
                purpose &&
                allSankalpAccepted
              ? t('overviewBtn') || 'OVERVIEW'
              : t('enterRequiredDetails') || 'ENTER REQUIRED DETAILS'
        }
        onPress={submit}
        disabled={
          hasActiveOrder ||
          !fullName.trim() ||
          !isMobile(mobile) ||
          !address.trim() ||
          !purpose ||
          !allSankalpAccepted
        }
      />
      {hasActiveOrder ? (
        <TouchableOpacity
          style={styles.viewOrdersBtn}
          onPress={() => navigation.navigate('Orders')}
          activeOpacity={0.85}>
          <Text style={styles.viewOrdersBtnText}>{t('myOrders')}</Text>
        </TouchableOpacity>
      ) : null}

      <SavedAddressSelectorModal
        visible={savedModalVisible}
        addresses={savedAddresses}
        selectedAddress={address}
        onSelect={async addr => {
          if (
            !ensureAddressHasPinOrEdit(addr, {
              t,
              navigate: navigation.navigate,
              returnTo: 'BanaLingam',
            })
          ) {
            return;
          }
          setAddress(addr);
          await setLatestSelectedAddress(addr);
        }}
        onEdit={addr => {
          navigation.navigate('AddAddress', {
            returnTo: 'BanaLingam',
            editAddress: addr,
          });
        }}
        onAddNew={() => {
          navigation.navigate('AddAddress', {returnTo: 'BanaLingam'});
        }}
        onClose={() => setSavedModalVisible(false)}
      />
    </ScreenLayout>
  );
};

export default BanaLingamScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 14,
  },
  label: {
    color: Colors.leafGreen,
    fontWeight: '800',
    marginBottom: 8,
  },
  chips: {
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  chipOn: {
    borderColor: Colors.templeGold,
    borderWidth: 2,
    backgroundColor: '#F3E2C6',
  },
  chipText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
  },
  pendingOrderBanner: {
    backgroundColor: '#FFF4E5',
    borderWidth: 1.5,
    borderColor: '#E8730C',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  pendingOrderIcon: {
    fontSize: 22,
    marginTop: 2,
  },
  pendingOrderTextCol: {
    flex: 1,
  },
  pendingOrderTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#8A4104',
    marginBottom: 4,
  },
  pendingOrderDesc: {
    fontSize: 13.5,
    lineHeight: 20,
    color: '#6E3403',
  },
  pendingOrderNum: {
    fontSize: 12,
    fontWeight: '700',
    color: '#8A4104',
    marginTop: 6,
  },
  viewOrdersBtn: {
    marginTop: 12,
    backgroundColor: Colors.leafGreen,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewOrdersBtnText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '800',
  },
  deliverySection: {
    marginBottom: 14,
  },
  deliveryLabel: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 6,
    paddingBottom: 2,
  },
  deliveryInput: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    lineHeight: 22,
    minHeight: 110,
    color: Colors.sacredBrown,
    marginBottom: 6,
  },
  addressBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  savedAddressesBtn: {
    flex: 1.5,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF8EE',
    borderWidth: 1.2,
    borderColor: Colors.templeGold,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  savedAddressesBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  addNewAddrBtn: {
    flex: 1,
    minHeight: 42,
    backgroundColor: Colors.leafGreen,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addNewAddrBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.white,
    textAlign: 'center',
  },
  addressRedNote: {
    color: '#D32F2F',
    fontSize: 15,
    fontWeight: '700',
    marginTop: -8,
    marginBottom: 14,
    lineHeight: 21,
  },
  sankalpSection: {
    marginBottom: 16,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 6,
  },
  sankalpHeading: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 10,
  },
  sankalpRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 10,
  },
  sankalpCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    backgroundColor: '#FFF8EE',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  sankalpCheckboxOn: {
    backgroundColor: Colors.leafGreen,
    borderColor: Colors.leafGreen,
  },
  sankalpCheckMark: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 16,
  },
  sankalpText: {
    flex: 1,
    color: Colors.sacredBrown,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
  },
  addressNote: {
    color: '#D32F2F',
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: -6,
    marginBottom: 12,
    lineHeight: 18,
    includeFontPadding: true,
  },
  commentsInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
});
