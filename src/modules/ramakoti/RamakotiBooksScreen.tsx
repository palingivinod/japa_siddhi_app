import React, {useCallback, useState} from 'react';
import {
  Alert,
  Image,
  Modal,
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
import AlternatePhoneField from '../common/AlternatePhoneField';
import {
  alternatePhonePayload,
  emptyAlternatePhone,
  isAlternatePhoneValid,
  isAlternateSameAsPrimary,
  saveAlternatePhoneForAddress,
  useAlternatePhonePrefill,
} from '../../utils/alternatePhone';

const RAMAKOTI_POSTER = require('../../assets/images/ramakoti_poster.jpg');

const RamakotiBooksScreen = () => {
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
  const [comments, setComments] = useState('');
  const [photoOpen, setPhotoOpen] = useState(false);
  const [hasActiveOrder, setHasActiveOrder] = useState(false);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [adminBlock, setAdminBlock] = useState<{
    orderName: string;
    orderId: string;
  } | null>(null);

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

        const allOrders = ordersRes?.data?.data || [];
        const {findOpenProductOrder} = await import(
          '../../utils/openProductOrderGate'
        );
        const undeliveredOrder = findOpenProductOrder(allOrders);

        if (undeliveredOrder) {
          setHasActiveOrder(true);
          setActiveOrder(undeliveredOrder);
          const desc = describeOpenProductOrder(undeliveredOrder);
          const blockMsg = desc.orderNumber
            ? t('openOrderBlockMessageNamed', {
                product: desc.product,
                orderNumber: desc.orderNumber,
              }) || openOrderBlockFallbackMessage(undeliveredOrder)
            : t('openOrderBlockMessage') ||
              t('ramakotiPendingOrderMessage') ||
              'Already one order is in review. You can order another once your previous order is delivered.';
          Alert.alert(
            t('openOrderBlockTitle') ||
              t('ramakotiPendingOrderTitle') ||
              t('banaLingamPendingOrderTitle') ||
              'Order In Review',
            blockMsg,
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
        } else {
          setHasActiveOrder(false);
          setActiveOrder(null);
        }

        setSavedAddresses(addresses);
        const name = profile?.fullName || stored?.fullName || stored?.full_name || '';
        const phone =
          profile?.mobileNumber ||
          stored?.mobileNumber ||
          stored?.mobile_number ||
          stored?.phone ||
          '';
        if (name) {
          setFullName(String(name));
        }
        if (phone) {
          setMobile(digitsOnly(String(phone)).slice(-MOBILE_DIGITS));
        }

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

  const openOrderBannerMessage = () => {
    if (adminBlock) {
      return (
        t('adminOrderBlockMessage', {
          orderName: adminBlock.orderName,
          orderId: adminBlock.orderId,
        }) ||
        `You haven't received the order ${adminBlock.orderName} (${adminBlock.orderId}) from delivery. It returned to Trust, so you won't be able to order again. For further access, connect with admin.`
      );
    }
    if (!activeOrder) {
      return (
        t('openOrderBlockMessage') ||
        t('ramakotiPendingOrderMessage') ||
        'Already one order is in review. You can order another once your previous order is delivered.'
      );
    }
    const desc = describeOpenProductOrder(activeOrder);
    if (!desc.orderNumber) {
      return (
        t('openOrderBlockMessage') ||
        t('ramakotiPendingOrderMessage') ||
        openOrderBlockFallbackMessage(activeOrder)
      );
    }
    return (
      t('openOrderBlockMessageNamed', {
        product: desc.product,
        orderNumber: desc.orderNumber,
      }) || openOrderBlockFallbackMessage(activeOrder)
    );
  };

  const submit = async () => {
    const {guardAdminOrderBlock} = await import('../../utils/adminOrderBlock');
    if (await guardAdminOrderBlock(t)) {
      return;
    }
    if (hasActiveOrder) {
      Alert.alert(
        t('openOrderBlockTitle') ||
          t('ramakotiPendingOrderTitle') ||
          t('banaLingamPendingOrderTitle') ||
          'Order In Review',
        openOrderBannerMessage(),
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
      return;
    }
    if (!fullName.trim()) {
      Alert.alert(t('alertNameRequired'), t('nameRequired'));
      return;
    }
    if (!isMobile(mobile)) {
      Alert.alert(t('alertInvalidMobile'), t('enterValidMobileNumber'));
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
    if (!address.trim()) {
      Alert.alert(
        t('alertAddressRequired'),
        t('flatDoorStreetAreaNote') ||
          '* Please enter flat no, door no, street and area name',
      );
      return;
    }
    if (!ensureEnglishAddress(t, address)) {
      return;
    }
    if (
      !ensureAddressHasPinOrEdit(address, {
        t,
        navigate: navigation.navigate,
        returnTo: 'RamakotiBooks',
      })
    ) {
      return;
    }
    const parsed = parseDeliveryAddress(address.trim());
    await saveDeliveryAddress(address.trim());
    await setLatestSelectedAddress(address.trim());
    await saveAlternatePhoneForAddress(address.trim(), alternate);
    navigation.navigate('RamakotiBooksReview', {
      fullName: fullName.trim(),
      mobile,
      ...alternatePhonePayload(alternate),
      address: address.trim(),
      city: parsed.city,
      state: parsed.state,
      pinCode: parsed.pinCode,
      comments: comments.trim(),
    });
  };

  return (
    <ScreenLayout title={t('ramakotiSeva')} showBack tab="SevaHub">
      <Text style={styles.heading}>{t('ramakotiSeva')}</Text>
      <MenuCard icon="ramakoti" title={t('ramakotiSeva')} subtitle={t('ramakotiIntro')} />
      {hasActiveOrder ? (
        <View style={styles.pendingOrderBanner}>
          <Text style={styles.pendingOrderIcon}>⏳</Text>
          <View style={styles.pendingOrderTextCol}>
            <Text style={styles.pendingOrderTitle}>
              {adminBlock
                ? t('adminOrderBlockTitle') || 'Unable to place order'
                : t('ramakotiPendingOrderTitle') ||
                  t('banaLingamPendingOrderTitle') ||
                  'Order In Review'}
            </Text>
            <Text style={styles.pendingOrderDesc}>
              {openOrderBannerMessage()}
            </Text>
            {activeOrder?.orderNumber ? (
              <Text style={styles.pendingOrderNum}>
                {t('orderDetails') || 'Order Details'}: {activeOrder.orderNumber}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      <TouchableOpacity
        style={styles.thumbWrap}
        activeOpacity={0.85}
        onPress={() => setPhotoOpen(true)}>
        <Image source={RAMAKOTI_POSTER} style={styles.thumb} resizeMode="contain" />
      </TouchableOpacity>
      <Modal
        visible={photoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoOpen(false)}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={() => setPhotoOpen(false)}>
          <Image source={RAMAKOTI_POSTER} style={styles.large} resizeMode="contain" />
        </TouchableOpacity>
      </Modal>
      <Text style={styles.registerNote}>
        {t('ramakotiRegisterNote') ||
          'Note: Every month, 2–3 books will be sent as you near completion of the book, or at the end of every month you can register again for Ramakoti books.'}
      </Text>
      <FormField
        label={t('nameLabel')}
        placeholder={t('fullName')}
        value={fullName}
        onChangeText={setFullName}
      />
      <FormField
        label={t('mobile')}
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
              navigation.navigate('AddAddress', {returnTo: 'RamakotiBooks'})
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
      {hasActiveOrder ? (
        <TouchableOpacity
          style={styles.viewOrdersBtn}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('Orders')}>
          <Text style={styles.viewOrdersBtnText}>📦 {t('myOrders') || 'My Orders'}</Text>
        </TouchableOpacity>
      ) : (
        <PrimaryButton
          title={
            fullName.trim() && isMobile(mobile) && address.trim()
              ? t('overviewBtn') || 'OVERVIEW'
              : t('enterRequiredDetails') || 'ENTER REQUIRED DETAILS'
          }
          onPress={submit}
          disabled={!fullName.trim() || !isMobile(mobile) || !address.trim()}
        />
      )}
      <SavedAddressSelectorModal
        visible={savedModalVisible}
        addresses={savedAddresses}
        selectedAddress={address}
        onSelect={async addr => {
          if (
            !ensureAddressHasPinOrEdit(addr, {
              t,
              navigate: navigation.navigate,
              returnTo: 'RamakotiBooks',
            })
          ) {
            return;
          }
          setAddress(addr);
          await setLatestSelectedAddress(addr);
        }}
        onEdit={addr => {
          navigation.navigate('AddAddress', {
            returnTo: 'RamakotiBooks',
            editAddress: addr,
          });
        }}
        onAddNew={() => {
          navigation.navigate('AddAddress', {returnTo: 'RamakotiBooks'});
        }}
        onClose={() => setSavedModalVisible(false)}
      />
    </ScreenLayout>
  );
};

export default RamakotiBooksScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 14,
  },
  thumbWrap: {
    height: 110,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
    overflow: 'hidden',
    marginBottom: 16,
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  large: {
    width: '100%',
    height: '78%',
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
  registerNote: {
    color: '#8A4104',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
    marginBottom: 12,
    backgroundColor: '#FFF4E5',
    borderWidth: 1,
    borderColor: '#E8C48A',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  addressRedNote: {
    color: '#D32F2F',
    fontSize: 15,
    fontWeight: '700',
    marginTop: -8,
    marginBottom: 14,
    lineHeight: 21,
  },
  addressNote: {
    color: '#D32F2F',
    fontSize: 15,
    fontWeight: '700',
    marginTop: -6,
    marginBottom: 14,
    lineHeight: 21,
    includeFontPadding: true,
  },
  commentsInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  pendingOrderBanner: {
    backgroundColor: '#FFF4E5',
    borderWidth: 1.5,
    borderColor: '#E8730C',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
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
    color: '#9A3412',
    marginBottom: 4,
  },
  pendingOrderDesc: {
    fontSize: 13.5,
    lineHeight: 20,
    color: '#7C2D12',
  },
  pendingOrderNum: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C2410C',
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
    letterSpacing: 0.5,
  },
});
