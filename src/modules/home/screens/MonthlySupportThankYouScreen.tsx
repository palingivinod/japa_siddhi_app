import React, {useCallback, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  NativeModules,
  Platform,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';
import ViewShot from 'react-native-view-shot';

import {useLanguage} from '../../../i18n/LanguageContext';
import ProfileApi from '../../auth/services/profileApi';
import {getStoredUser} from '../../../services/session';
import {resolveMediaUrl} from '../../../services/profilePhoto';
import Colors from '../../../theme/colors';
import {formatPreferDateLabel, parsePreferDates} from '../../../utils/preferDates';
import PrimaryButton from '../../common/PrimaryButton';
import ScreenLayout from '../../common/ScreenLayout';
import {
  alertReceiptError,
  downloadPaymentReceipt,
} from '../../payments/downloadPaymentReceipt';

const APP_LOGO = require('../../../assets/images/logo.png');

const MonthlySupportThankYouScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const shotRef = useRef<any>(null);
  const [sharing, setSharing] = useState(false);

  // Always from this payment's route params — never a hardcoded amount.
  const paidAmount = useMemo(() => {
    const raw = Number(
      route.params?.amount ??
        route.params?.amountRupees ??
        route.params?.paidAmount ??
        0,
    );
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }, [
    route.params?.amount,
    route.params?.amountRupees,
    route.params?.paidAmount,
  ]);
  const amountLabel =
    paidAmount > 0 ? `₹${paidAmount.toLocaleString('en-IN')}` : '₹—';
  // Same greeting card, reused for Anna Santharpana (General / Japa) payments.
  const isAnna = route.params?.variant === 'annadanam';
  const persons = Math.max(0, Math.floor(Number(route.params?.persons) || 0));
  const personsText =
    persons > 0 ? `${persons} ${persons === 1 ? 'person' : 'persons'}` : '';
  // Non-breaking spaces keep each date together when the list wraps.
  const preferDatesText = isAnna
    ? parsePreferDates(route.params?.preferDate)
        .map(iso => formatPreferDateLabel(iso).replace(/ /g, '\u00A0'))
        .join(', ')
    : '';
  const onDatesText = preferDatesText ? ` on ${preferDatesText}` : '';

  const paymentId = String(
    route.params?.confirmationId ||
      route.params?.paymentId ||
      route.params?.orderNumber ||
      '',
  ).trim();
  const seva = String(
    route.params?.seva || t('sevaMonthlySupportLabel') || t('monthlyTempleSupport'),
  ).trim();
  const purpose = String(route.params?.purpose || '').trim();
  const phone = String(route.params?.phone || '').trim();

  const [name, setName] = useState(String(route.params?.name || '').trim());
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const load = async () => {
        try {
          const [stored, profile] = await Promise.all([
            getStoredUser(),
            ProfileApi.getProfile().catch(() => null),
          ]);
          if (!active) {
            return;
          }
          const fullName =
            profile?.fullName ||
            stored?.fullName ||
            stored?.full_name ||
            route.params?.name ||
            '';
          if (String(fullName).trim()) {
            setName(String(fullName).trim());
          }
          const rawPhoto =
            profile?.profilePhoto ||
            stored?.profilePhoto ||
            stored?.profile_photo ||
            '';
          setPhotoUri(resolveMediaUrl(String(rawPhoto || '').trim()));
        } catch {
          // Keep route params if profile load fails.
        }
      };
      load();
      return () => {
        active = false;
      };
    }, [route.params?.name]),
  );

  const displayName = name || 'Devotee';
  const shareCaption = [
    '🙏 Japa Siddhi – Bilva Patra Trust 🙏',
    isAnna
      ? `I, ${displayName}, have offered Anna Santharpana Seva${
          personsText ? ` for ${personsText}` : ''
        } (${amountLabel})${onDatesText} 🙏 Let’s all join together!`
      : `I, ${displayName}, have contributed ${amountLabel} per month towards our temple Seva 🙏`,
  ].join('\n');

  /** Capture thank-you card image (no Close / receipt buttons) and share it. */
  const shareCardImage = async () => {
    if (sharing) {
      return;
    }
    setSharing(true);
    try {
      const capture = shotRef.current?.capture;
      if (!capture) {
        throw new Error('Capture unavailable');
      }
      const uri = await capture();
      if (Platform.OS === 'android' && NativeModules.AppShare?.shareImage) {
        await NativeModules.AppShare.shareImage(String(uri), shareCaption);
        return;
      }
      await Share.share(
        Platform.OS === 'ios'
          ? {url: String(uri), message: shareCaption}
          : {title: 'Japa Siddhi – Bilva Patra Trust', message: shareCaption, url: String(uri)},
      );
    } catch {
      // Fallback: logo + caption if capture/share image fails.
      try {
        if (Platform.OS === 'android' && NativeModules.AppShare?.shareLogo) {
          await NativeModules.AppShare.shareLogo(shareCaption);
        } else {
          await Share.share({
            title: 'Japa Siddhi – Bilva Patra Trust',
            message: shareCaption,
          });
        }
      } catch {
        // User dismissed share sheet.
      }
    } finally {
      setSharing(false);
    }
  };

  const shareWhatsApp = () => {
    void shareCardImage();
  };

  const shareFacebook = () => {
    void shareCardImage();
  };

  const shareInstagram = () => {
    Alert.alert(
      t('shareYourSeva') || 'Share Your Seva',
      t('instagramShareHint') ||
        'Share the thank-you image, then post it on Instagram.',
      [
        {text: t('cancel') || 'Cancel', style: 'cancel'},
        {
          text: t('share') || 'Share',
          onPress: () => {
            void shareCardImage();
          },
        },
      ],
    );
  };

  const onDownloadReceipt = async () => {
    if (!paymentId) {
      Alert.alert(
        t('validationTitle') || 'Receipt',
        'Payment id is missing. Receipt can be downloaded from payment history.',
      );
      return;
    }
    if (downloading) {
      return;
    }
    setDownloading(true);
    try {
      await downloadPaymentReceipt({
        paymentId,
        amount: paidAmount > 0 ? paidAmount : undefined,
        seva,
        purpose: purpose || seva,
        name: displayName,
        phone: phone || undefined,
      });
    } catch (err) {
      alertReceiptError(err);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <ScreenLayout title={t('paymentSuccessful')} showBack tab="Home">
      <ViewShot
        ref={shotRef}
        options={{format: 'png', quality: 1, result: 'tmpfile'}}
        style={styles.shotWrap}>
        <View style={styles.brandRow}>
          <Image source={APP_LOGO} style={styles.logo} resizeMode="contain" />
          <View style={styles.brandCopy}>
            <Text style={styles.brandTitle}>Japa Siddhi</Text>
            <Text style={styles.brandSub}>Bilva Patra Trust</Text>
          </View>
        </View>

        <View style={styles.hero}>
          <View style={styles.checkCircle}>
            <Text style={styles.checkMark}>✓</Text>
          </View>
          <Text style={styles.heroTitle}>
            {isAnna
              ? 'Thank You! Your Anna Santharpana Seva is Confirmed'
              : t('monthlySupportThankYouTitle') ||
                'Thank You! Your Monthly Support is Confirmed'}
          </Text>
          <Text style={styles.heroSub}>
            {isAnna
              ? 'Your sacred offering helps serve Anna Prasadam to devotees.'
              : t('monthlySupportThankYouSub') ||
                'Your devotion helps our temple Seva continue every month.'}
          </Text>
        </View>

        <View style={styles.amountCard}>
          <Text style={styles.amountLabel}>
            {t('yourContribution') || 'Your Contribution'}
          </Text>
          <View style={styles.amountRow}>
            <Text style={styles.amountValue}>
              {amountLabel}
              {isAnna ? null : (
                <Text style={styles.amountSuffix}> / Month</Text>
              )}
            </Text>
            {isAnna && persons > 0 ? (
              <Text style={styles.personsLine}>
                {t('noOfPersonsLabel')}: {persons}
              </Text>
            ) : null}
          </View>
          {preferDatesText ? (
            <Text style={styles.preferDateLine}>On: {preferDatesText}</Text>
          ) : null}
          <Text style={styles.amountFoot}>
            {t('togetherDivine') || 'Together for a cause divine'} 🙏
          </Text>
          <Text style={styles.devoteeLine}>
            {t('devoteeLabel') || 'Devotee'}: {displayName}
          </Text>
        </View>

        <View style={styles.previewCard}>
          {photoUri ? (
            <Image source={{uri: photoUri}} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitial}>
                {displayName.charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.previewCopy}>
            <Text style={styles.previewName}>{displayName}</Text>
            <Text style={styles.previewText}>
              {isAnna
                ? `I have offered Anna Santharpana Seva${
                    personsText ? ` for ${personsText}` : ''
                  } (${amountLabel})${onDatesText} 🙏 Let’s all join together!`
                : `I have contributed ${amountLabel} per month towards our temple Seva 🙏 Let’s all join together!`}
            </Text>
            <Text style={styles.previewBrand}>
              Japa Siddhi · Bilva Patra Trust
            </Text>
          </View>
        </View>

        <View style={styles.shareBanner}>
          <Text style={styles.shareBannerTitle}>
            {t('shareYourSeva') || 'Share Your Seva'}
          </Text>
          <Text style={styles.shareBannerSub}>
            {t('shareYourSevaSub') ||
              'Inspire your family & friends to be a part of this divine journey'}
          </Text>
        </View>

        <Text style={styles.blessingInShot}>
          {t('mayLordsBlessings') ||
            "May Lord's Blessings be with you always!"}
        </Text>
      </ViewShot>

      <View style={styles.shareRow}>
        <TouchableOpacity
          style={[styles.shareBtn, styles.waBtn, sharing && styles.btnBusy]}
          onPress={shareWhatsApp}
          activeOpacity={0.85}
          disabled={sharing}>
          <Text style={styles.shareBtnText}>
            {sharing ? '...' : 'WhatsApp'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.shareBtn, styles.fbBtn, sharing && styles.btnBusy]}
          onPress={shareFacebook}
          activeOpacity={0.85}
          disabled={sharing}>
          <Text style={styles.shareBtnText}>
            {sharing ? '...' : 'Facebook'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.shareBtn, styles.igBtn, sharing && styles.btnBusy]}
          onPress={shareInstagram}
          activeOpacity={0.85}
          disabled={sharing}>
          <Text style={styles.shareBtnText}>
            {sharing ? '...' : 'Instagram'}
          </Text>
        </TouchableOpacity>
      </View>

      {paymentId ? (
        <View style={styles.receiptWrap}>
          {downloading ? (
            <ActivityIndicator
              color={Colors.templeGold}
              style={styles.receiptSpinner}
            />
          ) : null}
          <PrimaryButton
            title={
              downloading
                ? t('downloadingReceipt') || 'Downloading receipt...'
                : t('downloadReceipt') || 'Download Receipt'
            }
            onPress={onDownloadReceipt}
            disabled={downloading || sharing}
          />
        </View>
      ) : null}

      <PrimaryButton
        title={t('close') || 'CLOSE'}
        onPress={() => navigation.navigate('Home')}
        disabled={sharing}
      />
    </ScreenLayout>
  );
};

export default MonthlySupportThankYouScreen;

const styles = StyleSheet.create({
  shotWrap: {
    backgroundColor: Colors.background,
    paddingBottom: 8,
    marginBottom: 6,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  logo: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  brandCopy: {
    marginLeft: 12,
    flex: 1,
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  brandSub: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  hero: {
    alignItems: 'center',
    marginBottom: 16,
    paddingHorizontal: 8,
  },
  checkCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#22C55E',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  checkMark: {
    color: Colors.white,
    fontSize: 28,
    fontWeight: '800',
  },
  heroTitle: {
    textAlign: 'center',
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  heroSub: {
    marginTop: 8,
    textAlign: 'center',
    color: Colors.textSecondary,
    fontWeight: '600',
    lineHeight: 20,
  },
  amountCard: {
    backgroundColor: '#FFF8EA',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    marginBottom: 14,
  },
  amountLabel: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 12,
  },
  amountRow: {
    marginTop: 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'center',
    columnGap: 12,
    rowGap: 2,
  },
  amountValue: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  amountSuffix: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  personsLine: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  preferDateLine: {
    marginTop: 3,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  amountFoot: {
    marginTop: 4,
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
  },
  devoteeLine: {
    marginTop: 4,
    fontSize: 13,
    color: Colors.sacredBrown,
    fontWeight: '700',
    textAlign: 'center',
  },
  shareBanner: {
    backgroundColor: '#B91C1C',
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  shareBannerTitle: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 15,
    textAlign: 'center',
  },
  shareBannerSub: {
    marginTop: 2,
    color: '#FEE2E2',
    fontWeight: '600',
    fontSize: 11,
    textAlign: 'center',
  },
  previewCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: Colors.templeGold,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 14,
    alignItems: 'center',
  },
  avatar: {
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 2.5,
    borderColor: Colors.templeGold,
    marginBottom: 8,
  },
  avatarFallback: {
    backgroundColor: Colors.lightGold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 40,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  previewCopy: {
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  previewName: {
    fontWeight: '800',
    color: Colors.sacredBrown,
    fontSize: 18,
    marginBottom: 4,
    textAlign: 'center',
  },
  previewText: {
    color: Colors.textPrimary,
    fontWeight: '600',
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  previewBrand: {
    marginTop: 8,
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
  },
  blessingInShot: {
    textAlign: 'center',
    color: Colors.sacredBrown,
    fontWeight: '700',
    marginBottom: 8,
    fontSize: 14,
  },
  shareRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
    marginTop: 8,
  },
  shareBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnBusy: {opacity: 0.6},
  waBtn: {backgroundColor: '#16A34A'},
  fbBtn: {backgroundColor: '#2563EB'},
  igBtn: {backgroundColor: '#DB2777'},
  shareBtnText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 12,
  },
  receiptWrap: {
    marginBottom: 12,
  },
  receiptSpinner: {
    marginBottom: 8,
  },
});
