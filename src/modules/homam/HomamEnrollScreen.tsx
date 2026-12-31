import React, {useCallback, useMemo, useState} from 'react';
import {Alert, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import ProfileApi from '../auth/services/profileApi';
import {getStoredUser} from '../../services/session';
import Colors from '../../theme/colors';
import FormField from '../common/FormField';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import {startAppPayment} from '../payments/startAppPayment';
import {
  getSavedFormComments,
  saveFormComments,
} from '../../utils/savedFormComments';
import {
  getNithyaHomamDakshina,
  getNithyaHomamIstDay,
  getNithyaHomamNextPaymentMonthIndex,
  NITHYA_HOMAM_MONTH_KEYS,
} from '../../utils/nithyaHomamDakshina';
import {MOBILE_DIGITS, digitsOnly, isMobile} from '../../utils/validators';

const HomamEnrollScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [gothram, setGothram] = useState('');
  const [nakshatram, setNakshatram] = useState('');
  const [purpose, setPurpose] = useState('');
  const [comments, setComments] = useState('');
  const [paidAt, setPaidAt] = useState(() => new Date());
  const dakshina = getNithyaHomamDakshina(paidAt);
  const bookingDay = getNithyaHomamIstDay(paidAt);
  const nextPaymentDate = `1 ${t(
    NITHYA_HOMAM_MONTH_KEYS[getNithyaHomamNextPaymentMonthIndex(paidAt)],
  )}`;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setPaidAt(new Date());
      const load = async () => {
        try {
          const [stored, profile, savedComments] = await Promise.all([
            getStoredUser(),
            ProfileApi.getProfile().catch(() => null),
            getSavedFormComments('nithya_homam'),
          ]);
          if (!active) {
            return;
          }
          const name = profile?.fullName || stored?.fullName || stored?.full_name || '';
          const phone =
            profile?.mobileNumber ||
            stored?.mobileNumber ||
            stored?.mobile_number ||
            stored?.phone ||
            '';
          if (name) {
            setFullName(prev => prev || String(name));
          }
          if (phone) {
            setMobile(prev => prev || digitsOnly(String(phone)).slice(0, MOBILE_DIGITS));
          }
          if (savedComments) {
            setComments(prev => prev || savedComments);
          }
        } catch {
          // ignore profile load error
        }
      };

      load();
      return () => {
        active = false;
      };
    }, []),
  );

  const amountLabel = useMemo(
    () => `₹${dakshina.toLocaleString('en-IN')}`,
    [dakshina],
  );

  // Same slabs every month, by the day of the month the devotee pays (IST).
  // Days 1-10 and 26+ are both ₹500, so highlight by the booking day.
  const slabLines = [
    {
      key: '1to10',
      active: bookingDay <= 10,
      text:
        t('homamDakshina1to10') || '₹500 if you enroll from the 1st to the 10th',
    },
    {
      key: '11to20',
      active: bookingDay >= 11 && bookingDay <= 20,
      text:
        t('homamDakshina11to20') ||
        '₹300 if you enroll from the 11th to the 20th',
    },
    {
      key: '21to25',
      active: bookingDay >= 21 && bookingDay <= 25,
      text:
        t('homamDakshina21to25') ||
        '₹200 if you enroll from the 21st to the 25th',
    },
    {
      key: '26plus',
      active: bookingDay >= 26,
      text:
        t('homamDakshina26plus', {date: nextPaymentDate}) ||
        `₹500 if you enroll from the 26th onwards. This payment is consider for next month, Your next payment date is ${nextPaymentDate}.`,
    },
  ];

  const continuePay = async () => {
    const cleanName = fullName.trim();
    const cleanMobile = digitsOnly(mobile);
    const cleanGothram = gothram.trim();
    const cleanNakshatram = nakshatram.trim();
    const cleanPurpose = purpose.trim();

    if (!cleanName) {
      Alert.alert(t('alertNameRequired'), t('nameRequired'));
      return;
    }
    if (!cleanMobile || !isMobile(cleanMobile)) {
      Alert.alert(t('alertInvalidMobile'), t('validMobile'));
      return;
    }
    if (!cleanGothram) {
      Alert.alert(t('alertGothramRequired'), t('gothramRequired'));
      return;
    }
    if (!cleanNakshatram) {
      Alert.alert(t('alertNakshatramRequired'), t('nakshatramRequired'));
      return;
    }
    if (!cleanPurpose) {
      Alert.alert(t('alertPurposeRequired'), t('purposeRequired'));
      return;
    }
    if (!comments.trim()) {
      Alert.alert(t('alertCommentsRequired'), t('commentsRequired'));
      return;
    }

    const trimmedComments = comments.trim();
    void saveFormComments('nithya_homam', trimmedComments);

    // Recompute at pay time so IST day/month cannot go stale on an open screen.
    const payAt = new Date();
    const payAmount = getNithyaHomamDakshina(payAt);
    setPaidAt(payAt);

    await startAppPayment({
      amount: payAmount,
      purpose: `Nithya Homam: ${cleanPurpose}`.slice(0, 80),
      seva: 'Nithya Homam',
      name: cleanName,
      phone: cleanMobile,
      gothram: cleanGothram,
      nakshatram: cleanNakshatram,
      comments: trimmedComments,
    });
  };

  const detailsReady =
    fullName.trim().length > 0 &&
    isMobile(digitsOnly(mobile)) &&
    gothram.trim().length > 0 &&
    nakshatram.trim().length > 0 &&
    purpose.trim().length > 0 &&
    comments.trim().length > 0;

  return (
    <ScreenLayout title="Homam Enrollment" showBack tab="SevaHub">
      <FormField
        label="Name"
        placeholder="Full name"
        value={fullName}
        onChangeText={setFullName}
      />
      <FormField
        label="Mobile"
        placeholder="Mobile number"
        keyboardType="phone-pad"
        maxLength={MOBILE_DIGITS}
        value={mobile}
        onChangeText={text =>
          setMobile(digitsOnly(text).slice(0, MOBILE_DIGITS))
        }
      />
      <FormField
        label={`${t('gothram') || 'Gothram'} *`}
        placeholder={t('enterGothram') || 'Enter Gothram'}
        value={gothram}
        onChangeText={setGothram}
      />
      <FormField
        label={`${t('nakshatram') || 'Nakshatram'} *`}
        placeholder={t('enterNakshatram') || 'Enter Nakshatram'}
        value={nakshatram}
        onChangeText={setNakshatram}
      />
      <FormField
        label={`${t('purpose') || 'Purpose'} *`}
        placeholder="Health, peace, thanksgiving"
        value={purpose}
        onChangeText={setPurpose}
      />
      <FormField
        label={`${t('comments')} *`}
        placeholder={t('homamCommentsPlaceholder')}
        value={comments}
        onChangeText={setComments}
        maxLength={1000}
        multiline
        numberOfLines={3}
        style={styles.commentsInput}
      />
      <View style={styles.amountCard}>
        <Text style={styles.amountLabel}>{t('nithyaHomam') || 'Nithya Homam'}</Text>
        <Text style={styles.amountValue}>{amountLabel}</Text>
      </View>
      <View style={styles.dakshinaCard}>
        <Text style={styles.dakshinaTitle}>
          {t('homamDakshinaThisMonthTitle') || 'Nithya Homam dakshina'}
        </Text>
        {slabLines.map(line => (
          <Text
            key={line.key}
            style={[
              styles.dakshinaLine,
              line.active && styles.dakshinaLineActive,
            ]}>
            {line.text}
          </Text>
        ))}
        <Text style={styles.dakshinaToday}>
          {t('homamDakshinaToday', {
            amount: dakshina.toLocaleString('en-IN'),
          })}
        </Text>
      </View>
      <PrimaryButton
        title={
          detailsReady
            ? `${t('continueToPayment')} (${amountLabel})`
            : t('enterRequiredDetails') || 'ENTER REQUIRED DETAILS'
        }
        onPress={continuePay}
        disabled={!detailsReady}
      />
    </ScreenLayout>
  );
};

export default HomamEnrollScreen;

const styles = StyleSheet.create({
  commentsInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  amountCard: {
    marginTop: 8,
    marginBottom: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    backgroundColor: '#FFF4E0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountLabel: {
    color: Colors.sacredBrown,
    fontSize: 15,
    fontWeight: '700',
  },
  amountValue: {
    color: Colors.sacredBrown,
    fontSize: 22,
    fontWeight: '800',
  },
  dakshinaCard: {
    marginBottom: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
  },
  dakshinaTitle: {
    color: Colors.leafGreen,
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 8,
  },
  dakshinaLine: {
    color: Colors.sacredBrown,
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 20,
    marginBottom: 2,
  },
  dakshinaLineActive: {
    color: Colors.leafGreen,
    fontWeight: '800',
  },
  dakshinaToday: {
    marginTop: 10,
    color: Colors.sacredBrown,
    fontSize: 15,
    fontWeight: '800',
  },
});
