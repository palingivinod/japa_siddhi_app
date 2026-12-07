import React, {useEffect, useRef, useState} from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../../i18n/LanguageContext';
import Colors from '../../../theme/colors';
import PrimaryButton from '../../common/PrimaryButton';
import ScreenLayout from '../../common/ScreenLayout';
import MobileWithCountryField from '../../auth/components/MobileWithCountryField';
import ProfileApi from '../../auth/services/profileApi';
import {getStoredUser} from '../../../services/session';
import apiService, {getApiError} from '../../../services/apiService';
import {CountryItem} from '../../../constants/countries';
import {
  isValidProfileMobile,
  resolveCallingCountry,
  resolveProfilePhone,
} from '../../../utils/profilePhone';
import {
  emptyAlternatePhone,
  isAlternatePhoneValid,
} from '../../../utils/alternatePhone';
import {digitsOnly} from '../../../utils/validators';

const PRESET_AMOUNTS = [58, 116, 200, 216];
const DAYS = Array.from({length: 30}, (_, i) => i + 1);

/**
 * Autopay request form: amount, mobile (with country code) and preferred day.
 * Opened by the "Set Autopay" button and by the shared /ms/autopay link.
 */
const AutopayRequestScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();

  const [fullName, setFullName] = useState('');
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [isCustom, setIsCustom] = useState(false);
  const [customText, setCustomText] = useState('');
  const [country, setCountry] = useState<CountryItem>(
    resolveCallingCountry('91'),
  );
  const [mobile, setMobile] = useState('');
  const [profileHasPhone, setProfileHasPhone] = useState(false);
  const [upiPhone, setUpiPhone] = useState(emptyAlternatePhone);
  const [preferredDay, setPreferredDay] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      let profileDigits = '';
      try {
        const [stored, profile] = await Promise.all([
          getStoredUser(),
          ProfileApi.getProfile().catch(() => null),
        ]);
        if (!active) {
          return;
        }
        const name =
          profile?.fullName || stored?.fullName || stored?.full_name || '';
        if (name) {
          setFullName(String(name).trim());
        }
        // Use the profile number when it is valid; otherwise ask for it.
        const phone = resolveProfilePhone(profile, stored);
        if (isValidProfileMobile(phone.countryCode, phone.mobile)) {
          setCountry(phone.country);
          setMobile(phone.mobile);
          setProfileHasPhone(true);
          profileDigits = phone.mobile;
        }
      } catch {
        // Profile load is best-effort; the form still works.
      }
      try {
        const res = await apiService.get('/donations/autopay/status', {
          params: profileDigits ? {mobile: profileDigits} : undefined,
        });
        if (active && res.data?.data?.submitted) {
          setAlreadySubmitted(true);
        }
      } catch {
        // Status check is best-effort; the submit path also guards duplicates.
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const resolveAmount = (): number | null => {
    if (isCustom) {
      const custom = Number(customText);
      return Number.isFinite(custom) && custom >= 1 ? custom : null;
    }
    return selectedAmount && selectedAmount >= 1 ? selectedAmount : null;
  };

  const showAlreadySent = () => {
    Alert.alert(
      t('autopayAlreadySubmittedTitle'),
      t('autopayAlreadySubmittedMessage'),
      [{text: t('ok') || 'OK', style: 'default'}],
      {cancelable: false},
    );
  };

  const handleSubmit = async () => {
    if (alreadySubmitted) {
      showAlreadySent();
      return;
    }
    if (inFlightRef.current || submitting) {
      return;
    }
    const amount = resolveAmount();
    if (!amount) {
      Alert.alert(
        t('validationTitle') || 'Required',
        t('selectAutopayAmountFirst') ||
          'Please select an amount, or tap Custom to enter your own amount.',
      );
      return;
    }
    const code = country.callingCode.replace(/\D/g, '') || '91';
    const digits = digitsOnly(mobile);
    if (!isValidProfileMobile(code, digits)) {
      Alert.alert(
        t('validationTitle') || 'Required',
        t('autopayPhoneInvalid') || 'Please enter a valid mobile number.',
      );
      return;
    }
    if (!preferredDay) {
      Alert.alert(
        t('validationTitle') || 'Required',
        t('selectAutopayPreferDate') ||
          'Please select your preferred day (1–30).',
      );
      return;
    }
    if (!isAlternatePhoneValid(upiPhone)) {
      Alert.alert(
        t('validationTitle') || 'Required',
        t('autopayUpiPhoneInvalid') ||
          'Enter a valid UPI-linked phone number, or leave it empty.',
      );
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      // The profile had no mobile number: save the one entered here.
      if (!profileHasPhone) {
        try {
          await ProfileApi.updateProfile({
            mobileNumber: digits,
            mobileCountryCode: code,
          });
          setProfileHasPhone(true);
        } catch (phoneErr: any) {
          Alert.alert(
            t('validationTitle') || 'Unable to save',
            getApiError(
              phoneErr,
              'Could not save your mobile number. Please try again.',
            ),
            [{text: t('ok') || 'OK', style: 'default'}],
          );
          return;
        }
      }

      const upiDigits = digitsOnly(upiPhone.mobile);
      const upiCode =
        upiPhone.country.callingCode.replace(/\D/g, '') || '91';
      const response = await apiService.post('/donations/autopay/request', {
        fullName: fullName || 'Devotee',
        mobile: code === '91' ? digits : `+${code}${digits}`,
        amount,
        preferredDate: preferredDay,
        notes: `Selected plan: ₹${amount} / month`,
        ...(upiDigits
          ? {
              upiMobile:
                upiCode === '91' ? upiDigits : `+${upiCode}${upiDigits}`,
            }
          : {}),
      });
      setAlreadySubmitted(true);
      if (response.data?.data?.alreadySubmitted) {
        showAlreadySent();
      } else {
        Alert.alert(
          t('autopaySuccessTitle'),
          t('autopaySuccessMessage'),
          [
            {
              text: t('ok') || 'OK',
              style: 'default',
              onPress: () => navigation.goBack(),
            },
          ],
          {cancelable: false},
        );
      }
    } catch (err: any) {
      const msg = String(err?.response?.data?.message || '');
      if (/already/i.test(msg)) {
        setAlreadySubmitted(true);
        showAlreadySent();
      } else {
        Alert.alert(
          t('validationTitle') || 'Unable to submit',
          getApiError(err, 'Could not submit Autopay request. Please try again.'),
          [{text: t('ok') || 'OK', style: 'default'}],
        );
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <ScreenLayout
      title={t('autopayScreenTitle') || 'Autopay request'}
      showBack
      tab="Home">
      <Text style={styles.sectionTitle}>{t('chooseMonthlyContribution')}</Text>

      <View style={styles.grid}>
        {PRESET_AMOUNTS.map(amt => {
          const active = selectedAmount === amt && !isCustom;
          return (
            <TouchableOpacity
              key={amt}
              style={[styles.amountBtn, active && styles.amountBtnActive]}
              activeOpacity={0.85}
              disabled={submitting}
              onPress={() => {
                setSelectedAmount(amt);
                setIsCustom(false);
              }}>
              <Text style={[styles.amountText, active && styles.amountTextActive]}>
                ₹{amt}
              </Text>
              <Text style={[styles.perMonthText, active && styles.amountTextActive]}>
                {t('perMonth')}
              </Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          style={[styles.amountBtn, styles.othersBtn, isCustom && styles.amountBtnActive]}
          activeOpacity={0.85}
          disabled={submitting}
          onPress={() => {
            setIsCustom(true);
            setSelectedAmount(null);
          }}>
          <Text style={[styles.othersText, isCustom && styles.amountTextActive]}>
            {t('customAmount')}
          </Text>
        </TouchableOpacity>
      </View>

      {isCustom ? (
        <View style={styles.customBox}>
          <Text style={styles.label}>{t('enterAmountLabel')}</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            placeholder="500"
            placeholderTextColor={Colors.placeholder}
            editable={!submitting}
            value={customText}
            onChangeText={text => setCustomText(text.replace(/\D/g, ''))}
          />
        </View>
      ) : null}

      <View style={styles.block}>
        <MobileWithCountryField
          label={t('autopayPhoneLabel') || 'Your mobile number'}
          country={country}
          mobile={mobile}
          onCountryChange={setCountry}
          onMobileChange={setMobile}
          editable={!profileHasPhone && !submitting}
        />
        {profileHasPhone ? (
          <Text style={styles.hint}>
            {t('autopayPhoneLocked') ||
              'Using the mobile number from your profile.'}
          </Text>
        ) : null}
      </View>

      <View style={styles.block}>
        <MobileWithCountryField
          label={
            t('autopayUpiPhoneLabel') || 'UPI-linked phone (optional)'
          }
          country={upiPhone.country}
          mobile={upiPhone.mobile}
          onCountryChange={next =>
            setUpiPhone(prev => ({...prev, country: next}))
          }
          onMobileChange={next =>
            setUpiPhone(prev => ({...prev, mobile: next}))
          }
          editable={!submitting}
        />
        <Text style={styles.hint}>
          {t('autopayUpiPhoneHint') ||
            'Enter the phone number linked to your bank / PhonePe / GPay / Paytm / UPI, if different from above.'}
        </Text>
      </View>

      <View style={styles.block}>
        <Text style={styles.label}>
          {t('autopayPreferDateTitle') || 'Preferred date for monthly support'}
        </Text>
        <Text style={styles.hint}>
          {t('autopayPreferDateHint') ||
            'Please select your preferred date to support every month (day 1–30).'}
        </Text>
        <View style={styles.dayGrid}>
          {DAYS.map(day => {
            const active = preferredDay === day;
            return (
              <TouchableOpacity
                key={day}
                style={[styles.dayChip, active && styles.dayChipActive]}
                activeOpacity={0.85}
                disabled={submitting}
                onPress={() => setPreferredDay(day)}>
                <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                  {day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {preferredDay ? (
          <Text style={styles.selectedDayLine}>
            {t('autopayDayEveryMonth', {day: preferredDay}) ||
              `Day ${preferredDay} every month`}
          </Text>
        ) : null}
      </View>

      <PrimaryButton
        title={
          submitting
            ? t('submittingAutopayRequest')
            : alreadySubmitted
              ? t('autopayAlreadySubmittedBtn')
              : t('autopaySendRequest') || 'SEND REQUEST'
        }
        onPress={handleSubmit}
        disabled={submitting}
      />
    </ScreenLayout>
  );
};

export default AutopayRequestScreen;

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginTop: 6,
    marginBottom: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 14,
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
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 14,
  },
  block: {
    marginBottom: 14,
  },
  label: {
    color: Colors.leafGreen,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: 4,
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  input: {
    height: 52,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    backgroundColor: '#FAF8F5',
    paddingHorizontal: 14,
    fontSize: 18,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  dayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  dayChip: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChipActive: {
    borderColor: Colors.leafGreen,
    backgroundColor: '#F1F8E9',
  },
  dayChipText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  dayChipTextActive: {
    color: Colors.leafGreen,
  },
  selectedDayLine: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
});
