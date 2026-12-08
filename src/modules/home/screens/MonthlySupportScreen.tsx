import {shareWithLogo} from '../../../services/shareWithLogo';
import React, {useCallback, useRef, useState} from 'react';
import {
  Alert,
  NativeModules,
  Platform,
  Share,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';
import Clipboard from 'react-native/Libraries/Components/Clipboard/Clipboard';

import {useLanguage} from '../../../i18n/LanguageContext';
import Colors from '../../../theme/colors';
import PrimaryButton from '../../common/PrimaryButton';
import ScreenLayout from '../../common/ScreenLayout';
import ProfileApi from '../../auth/services/profileApi';
import {getStoredUser} from '../../../services/session';
import {startAppPayment} from '../../payments/startAppPayment';
import {digitsOnly} from '../../../utils/validators';

const PRESET_AMOUNTS = [58, 116, 200, 216];
const PLAYSTORE_URL = 'https://play.google.com/store/apps/details?id=com.japasiddhi';
const MS_BASE = 'https://japasiddhi.onrender.com/ms';

const buildMonthlySupportShareText = (t: (k: any) => string) => {
  return [
    `🙏 Japa Siddhi – Bilva Patra Trust — ${t('monthlyTempleSupport')} 🙏`,
    '',
    t('monthlySupportShareIntro'),
    t('monthlySupportShareChoose'),
    '',
    `₹58 ${t('perMonth')}`,
    `${MS_BASE}/58`,
    '',
    `₹116 ${t('perMonth')}`,
    `${MS_BASE}/116`,
    '',
    `₹200 ${t('perMonth')}`,
    `${MS_BASE}/200`,
    '',
    `₹216 ${t('perMonth')}`,
    `${MS_BASE}/216`,
    '',
    t('monthlySupportShareCustom'),
    `${MS_BASE}/custom`,
    '',
    t('monthlySupportShareSetAutopay'),
    `${MS_BASE}/autopay`,
    '',
    t('monthlySupportShareTap'),
    '',
    `📲 ${t('monthlySupportShareIfNotInstalled')}`,
    PLAYSTORE_URL,
  ].join('\n');
};

/** Short caption for Android logo share — long multi-link text makes WhatsApp drop the image. */
const buildMonthlySupportShareCaption = (t: (k: any) => string) =>
  [
    `🙏 Japa Siddhi – Bilva Patra Trust — ${t('monthlyTempleSupport')} 🙏`,
    '',
    t('monthlySupportShareIntro'),
    t('monthlySupportShareCaptionPaste'),
    '',
    `📲 ${PLAYSTORE_URL}`,
  ].join('\n');

type RouteParams = {
  amount?: number;
  openCustom?: boolean;
  openAutopay?: boolean;
};

const MonthlySupportScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();

  const [devoteeName, setDevoteeName] = useState('');
  const [devoteeMobile, setDevoteeMobile] = useState('');
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [isCustom, setIsCustom] = useState(false);
  const [customAmountText, setCustomAmountText] = useState('');
  const [comments, setComments] = useState('');
  const [showPayStep, setShowPayStep] = useState(false);
  const profileReadyRef = useRef(false);
  const pendingDeepLinkRef = useRef<RouteParams | null>(null);

  const clearDeepLinkParams = useCallback(() => {
    try {
      navigation.setParams({
        amount: undefined,
        openCustom: undefined,
        openAutopay: undefined,
      });
    } catch {
      // ignore
    }
  }, [navigation]);

  const resolvePayAmount = useCallback((): number | null => {
    if (isCustom) {
      const amt = Number(customAmountText);
      return Number.isFinite(amt) && amt >= 1 ? Math.round(amt) : null;
    }
    if (selectedAmount && selectedAmount >= 1) {
      return selectedAmount;
    }
    return null;
  }, [customAmountText, isCustom, selectedAmount]);

  const selectPresetAmount = useCallback((amt: number) => {
    setSelectedAmount(amt);
    setIsCustom(false);
    setCustomAmountText('');
    setShowPayStep(true);
  }, []);

  const selectCustomAmount = useCallback(() => {
    setIsCustom(true);
    setSelectedAmount(null);
    setShowPayStep(true);
  }, []);

  const handlePayAmount = useCallback(
    async (amount: number) => {
      if (!Number.isFinite(amount) || amount < 1) {
        Alert.alert(t('validationTitle'), t('validContributionAmount'));
        return;
      }
      const note = String(comments || '').trim();
      await startAppPayment({
        amount,
        purpose: `Monthly Support: ₹${amount}`,
        seva: t('sevaMonthlySupportLabel') || t('monthlyTempleSupport'),
        name: devoteeName,
        phone: devoteeMobile,
        comments: note,
      });
    },
    [comments, devoteeMobile, devoteeName, t],
  );

  const applyDeepLink = useCallback(
    (params: RouteParams) => {
      if (params.openAutopay) {
        navigation.navigate('AutopayRequest');
        return;
      }
      if (params.openCustom) {
        selectCustomAmount();
        return;
      }
      if (params.amount && Number.isFinite(params.amount) && params.amount > 0) {
        const amt = Math.round(params.amount);
        if (PRESET_AMOUNTS.includes(amt)) {
          selectPresetAmount(amt);
        } else {
          setIsCustom(true);
          setSelectedAmount(null);
          setCustomAmountText(String(amt));
          setShowPayStep(true);
        }
      }
    },
    [navigation, selectCustomAmount, selectPresetAmount],
  );

  const consumeDeepLinkIfReady = useCallback(() => {
    const pending = pendingDeepLinkRef.current;
    if (!pending || !profileReadyRef.current) {
      return;
    }
    pendingDeepLinkRef.current = null;
    applyDeepLink(pending);
  }, [applyDeepLink]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const params = (route.params || {}) as RouteParams;
      if (params.amount || params.openCustom || params.openAutopay) {
        pendingDeepLinkRef.current = {
          amount: params.amount,
          openCustom: params.openCustom,
          openAutopay: params.openAutopay,
        };
        clearDeepLinkParams();
      }

      const loadProfile = async () => {
        let phoneDigits = '';
        try {
          const [stored, profile] = await Promise.all([
            getStoredUser(),
            ProfileApi.getProfile().catch(() => null),
          ]);
          if (!active) return;
          const name = profile?.fullName || stored?.fullName || stored?.full_name || '';
          const phone =
            profile?.mobileNumber ||
            stored?.mobileNumber ||
            stored?.mobile_number ||
            stored?.phone ||
            '';
          if (name) setDevoteeName(String(name).trim());
          phoneDigits = digitsOnly(String(phone)).slice(-10);
          if (phoneDigits) setDevoteeMobile(phoneDigits);
        } catch {
          // ignore profile load error
        }

        if (active) {
          profileReadyRef.current = true;
          consumeDeepLinkIfReady();
        }
      };
      loadProfile();
      return () => {
        active = false;
      };
    }, [
      clearDeepLinkParams,
      consumeDeepLinkIfReady,
      route.params,
    ]),
  );

  const handleShareDetails = async () => {
    const message = buildMonthlySupportShareText(t);
    const caption = buildMonthlySupportShareCaption(t);
    const shareTitle = t('monthlySupportShareTitle');
    try {
      (Clipboard as {setString?: (value: string) => void}).setString?.(message);
      if (Platform.OS === 'android') {
        ToastAndroid.show(
          t('copiedToClipboard') || 'Details copied to clipboard!',
          ToastAndroid.SHORT,
        );
      }
    } catch {
      // ignore clipboard error
    }

    try {
      // Android: share logo + short caption. Full amount links stay on clipboard
      // (WhatsApp drops the logo when EXTRA_TEXT is a long multi-link flyer).
      if (Platform.OS === 'android' && NativeModules.AppShare?.shareLogo) {
        try {
          await NativeModules.AppShare.shareLogo(caption);
          return;
        } catch {
          await NativeModules.AppShare.shareLogo(
            `🙏 Japa Siddhi – ${t('monthlyTempleSupport')} 🙏`,
          );
          return;
        }
      }
      await Share.share(
        Platform.OS === 'ios'
          ? {url: PLAYSTORE_URL, message}
          : {title: shareTitle, message},
      );
    } catch (err: any) {
      try {
        await Share.share({
          title: shareTitle,
          message,
        });
      } catch (fallbackErr: any) {
        if (
          fallbackErr?.message &&
          !/dismiss|cancel/i.test(String(fallbackErr.message))
        ) {
          Alert.alert(
            t('shareDetailsTitle'),
            t('shareDetailsClipboardHint'),
          );
        }
      }
    }
  };

  // Shares only the autopay link (not the full amount flyer).
  const handleShareAutopay = async () => {
    const message = [
      '🙏 Japa Siddhi – Bilva Patra Trust 🙏',
      '',
      t('monthlySupportAutopayShareBody'),
      t('monthlySupportAutopayShareTap'),
      `${MS_BASE}/autopay`,
      '',
      `📲 ${t('monthlySupportShareIfNotInstalled')} ${PLAYSTORE_URL}`,
    ].join('\n');
    try {
      await shareWithLogo(message, {
        title: t('monthlySupportAutopayShareTitle'),
      });
    } catch {
      // Share cancelled or failed; nothing to do.
    }
  };

  return (
    <ScreenLayout title={t('monthlyTempleSupport')} showBack tab="Home">
      <View style={styles.headerRow}>
        <Text style={styles.heading} numberOfLines={3}>
          {t('tileMonthlySupport')}
        </Text>
        <TouchableOpacity
          style={styles.headerShareBtn}
          onPress={handleShareDetails}
          activeOpacity={0.8}>
          <Text style={styles.headerShareIcon}>📤</Text>
          <Text style={styles.headerShareText} numberOfLines={1}>
            {t('share') || 'Share'}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={styles.sectionBox}>
        <Text style={styles.boxHeading}>
          {t('normalMonthlySupportHeading') || 'Normal monthly support'}
        </Text>
        <Text style={styles.sectionTitle}>
          {t('chooseMonthlyContribution')}
        </Text>

        <View style={styles.grid}>
          {PRESET_AMOUNTS.map(amt => (
            <TouchableOpacity
              key={amt}
              style={[
                styles.amountBtn,
                selectedAmount === amt && !isCustom && styles.amountBtnActive,
              ]}
              activeOpacity={0.85}
              onPress={() => selectPresetAmount(amt)}>
              <Text
                style={[
                  styles.amountText,
                  selectedAmount === amt &&
                    !isCustom &&
                    styles.amountTextActive,
                ]}>
                ₹{amt}
              </Text>
              <Text
                style={[
                  styles.perMonthText,
                  selectedAmount === amt &&
                    !isCustom &&
                    styles.perMonthTextActive,
                ]}>
                {t('perMonth')}
              </Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            style={[
              styles.amountBtn,
              styles.othersBtn,
              isCustom && styles.amountBtnActive,
            ]}
            activeOpacity={0.85}
            onPress={selectCustomAmount}>
            <Text
              style={[styles.othersText, isCustom && styles.amountTextActive]}>
              {t('customAmount')}
            </Text>
          </TouchableOpacity>
        </View>

        {isCustom ? (
          <View style={styles.customBox}>
            <Text style={styles.customLabel}>{t('enterAmountLabel')}</Text>
            <TextInput
              style={styles.customInput}
              keyboardType="numeric"
              placeholder={t('amountExamplePlaceholder')}
              placeholderTextColor={Colors.placeholder}
              value={customAmountText}
              onChangeText={text => {
                setCustomAmountText(text.replace(/\D/g, ''));
                setShowPayStep(true);
              }}
            />
          </View>
        ) : null}

        {showPayStep ? (
          <View style={styles.commentsBox}>
            <Text style={styles.customLabel}>
              {t('monthlySupportCommentsLabel') || 'Comments (optional)'}
            </Text>
            <TextInput
              style={styles.commentsInput}
              multiline
              textAlignVertical="top"
              placeholder={
                t('monthlySupportCommentsPlaceholder') ||
                'monthly support / normal donation'
              }
              placeholderTextColor={Colors.placeholder}
              value={comments}
              onChangeText={setComments}
            />
            <TouchableOpacity
              style={[
                styles.customPayBtn,
                styles.payFullBtn,
                !resolvePayAmount() && styles.customPayBtnDisabled,
              ]}
              disabled={!resolvePayAmount()}
              onPress={() => {
                const amt = resolvePayAmount();
                if (amt) {
                  void handlePayAmount(amt);
                }
              }}>
              <Text style={styles.customPayBtnText}>{t('payNow')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View style={styles.sectionBox}>
        <Text style={styles.boxHeading}>
          {t('monthlyAutoPayRequestHeading') || 'Monthly auto pay request'}
        </Text>
        <View style={styles.noteCard}>
          <Text style={styles.noteIcon}>ℹ️</Text>
          <View style={styles.noteTextCol}>
            <Text style={styles.noteText}>{t('monthlySupportNote')}</Text>
            <Text style={[styles.noteText, styles.noteFormLine]}>
              {t('autopayFormNotice') ||
                'Please fill the below form, we will get back to you.'}
            </Text>
          </View>
        </View>

        <PrimaryButton
          title={t('setAutopay')}
          onPress={() => navigation.navigate('AutopayRequest')}
        />

        <TouchableOpacity
          style={styles.shareCard}
          onPress={handleShareAutopay}
          activeOpacity={0.85}>
          <View style={styles.shareIconWrap}>
            <Text style={styles.shareBigIcon}>🔁</Text>
          </View>
          <View style={styles.shareTextCol}>
            <Text style={styles.shareCardTitle}>
              {t('shareAutopayTitle') || 'Share Autopay link'}
            </Text>
            <Text style={styles.shareCardSubtitle}>
              {t('shareAutopaySub') ||
                'Send only the auto-pay link to devotees.'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.shareCard}
        onPress={handleShareDetails}
        activeOpacity={0.85}>
        <View style={styles.shareIconWrap}>
          <Text style={styles.shareBigIcon}>📤</Text>
        </View>
        <View style={styles.shareTextCol}>
          <Text style={styles.shareCardTitle}>
            {t('shareMonthlySupportTitle')}
          </Text>
          <Text style={styles.shareCardSubtitle}>
            {t('shareMonthlySupportSub')}
          </Text>
        </View>
      </TouchableOpacity>
    </ScreenLayout>
  );
};

export default MonthlySupportScreen;

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  heading: {
    flex: 1,
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
    paddingRight: 4,
  },
  headerShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    backgroundColor: '#FFF0D4',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 4,
  },
  headerShareIcon: {
    fontSize: 14,
  },
  headerShareText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  sectionBox: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 14,
  },
  boxHeading: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.leafGreen,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 10,
  },
  amountBtn: {
    width: '48%',
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  amountBtnActive: {
    borderColor: Colors.leafGreen,
    backgroundColor: '#F1F8E9',
  },
  amountText: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  amountTextActive: {
    color: Colors.leafGreen,
  },
  perMonthText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginTop: 4,
  },
  perMonthTextActive: {
    color: Colors.leafGreen,
  },
  othersBtn: {
    width: '100%',
    paddingVertical: 14,
    marginTop: 2,
  },
  othersText: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  customBox: {
    marginTop: 6,
    marginBottom: 8,
  },
  customLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
  customInput: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 18,
    fontWeight: '700',
    color: Colors.sacredBrown,
    backgroundColor: '#FAF8F5',
  },
  commentsBox: {
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F2EBE0',
  },
  commentsInput: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.sacredBrown,
    backgroundColor: '#FAF8F5',
    marginBottom: 12,
  },
  customPayBtn: {
    backgroundColor: Colors.leafGreen,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payFullBtn: {
    width: '100%',
  },
  customPayBtnDisabled: {
    opacity: 0.5,
  },
  customPayBtnText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
  noteCard: {
    flexDirection: 'row',
    backgroundColor: '#FFF8E1',
    borderLeftWidth: 4,
    borderLeftColor: Colors.templeGold,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    alignItems: 'flex-start',
  },
  noteIcon: {
    fontSize: 18,
    marginRight: 10,
    marginTop: 2,
  },
  noteTextCol: {
    flex: 1,
  },
  noteFormLine: {
    marginTop: 8,
    fontWeight: '800',
  },
  noteText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 20,
    color: '#6D4C41',
    fontWeight: '600',
  },
  shareCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 16,
    padding: 16,
    marginTop: 10,
    marginBottom: 4,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  shareIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF0D4',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  shareBigIcon: {
    fontSize: 20,
  },
  shareTextCol: {
    flex: 1,
  },
  shareCardTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 3,
  },
  shareCardSubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
});
