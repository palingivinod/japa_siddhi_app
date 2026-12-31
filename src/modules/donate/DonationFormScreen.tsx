import React, {useCallback, useState} from 'react';
import {Alert, StyleSheet} from 'react-native';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import ProfileApi from '../auth/services/profileApi';
import {getStoredUser} from '../../services/session';
import Colors from '../../theme/colors';
import FormField from '../common/FormField';
import MenuCard from '../common/MenuCard';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import AnnadanamMembersSelector, {RATE_PER_PERSON} from './components/AnnadanamMembersSelector';
import AnnadanamConfirmModal, {
  formatConfirmDate,
} from './components/AnnadanamConfirmModal';
import PreferDatesSelector from './components/PreferDatesSelector';
import {startAppPayment} from '../payments/startAppPayment';
import {
  getSavedFormComments,
  saveFormComments,
} from '../../utils/savedFormComments';
import {
  parsePreferDates,
  serializePreferDates,
} from '../../utils/preferDates';
import {MOBILE_DIGITS} from '../../utils/validators';
import {
  isValidProfileMobile,
  resolveCallingCountry,
  resolveProfilePhone,
} from '../../utils/profilePhone';
import MobileWithCountryField from '../auth/components/MobileWithCountryField';
import {CountryItem} from '../../constants/countries';

const DonationFormScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const route = useRoute<any>();
  const params = route.params || {};
  const commentSaveKey =
    String(params.kind || '').toUpperCase() === 'JAPA_ANNADANAM'
      ? 'japa_annadanam'
      : 'general_annadanam';
  const [fullName, setFullName] = useState(params.fullName || '');
  const [mobileCountry, setMobileCountry] = useState<CountryItem>(
    resolveCallingCountry('91'),
  );
  const [mobile, setMobile] = useState('');
  const [occasion, setOccasion] = useState(params.occasion || 'Anna Santharpana');
  const [preferDates, setPreferDates] = useState<string[]>(
    parsePreferDates(params.preferDate || ''),
  );
  const [gothram, setGothram] = useState(String(params.gothram || '').trim());
  const [nakshatram, setNakshatram] = useState(
    String(params.nakshatram || '').trim(),
  );
  const [comments, setComments] = useState(
    String(params.comments || '').trim(),
  );
  const [confirmVisible, setConfirmVisible] = useState(false);
  const daysCount = preferDates.length;
  const [persons, setPersons] = useState(() => {
    const fromParam = Number(params.persons);
    if (Number.isFinite(fromParam) && fromParam > 0) {
      return Math.floor(fromParam);
    }
    const amount = Number(params.amount || 0);
    const days = Math.max(1, parsePreferDates(params.preferDate || '').length || 1);
    if (amount > 0) {
      return Math.max(1, Math.round(amount / (RATE_PER_PERSON * days)));
    }
    return 0;
  });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const loadProfile = async () => {
        try {
          const [stored, profile, savedComments] = await Promise.all([
            getStoredUser(),
            ProfileApi.getProfile().catch(() => null),
            getSavedFormComments(commentSaveKey),
          ]);
          if (!active) return;
          const name =
            profile?.fullName ||
            stored?.fullName ||
            stored?.full_name ||
            '';
          const phone = resolveProfilePhone(profile, stored);

          if (name) {
            setFullName((current: string) => current || String(name));
          }
          // Prefill from profile when empty; user can still edit.
          if (isValidProfileMobile(phone.countryCode, phone.mobile)) {
            setMobile(current => {
              if (!current) {
                setMobileCountry(phone.country);
              }
              return current || phone.mobile;
            });
          }
          setGothram(current => current || String(profile?.gothram || stored?.gothram || ''));
          setNakshatram(
            current =>
              current || String(profile?.nakshatram || stored?.nakshatram || ''),
          );
          if (savedComments) {
            setComments(current => current || savedComments);
          }
        } catch {
          // ignore profile load error
        }
      };

      loadProfile();
      return () => {
        active = false;
      };
    }, [commentSaveKey]),
  );

  const totalAmount = persons * RATE_PER_PERSON * Math.max(daysCount, 0);
  const countryCode =
    mobileCountry.callingCode.replace(/\D/g, '') || '91';
  const cleanMobile = mobile.replace(/\D/g, '');
  const detailsReady =
    fullName.trim().length >= 2 &&
    isValidProfileMobile(countryCode, cleanMobile) &&
    preferDates.length > 0 &&
    persons > 0 &&
    comments.trim().length > 0;

  const pay = async () => {
    if (fullName.trim().length < 2) {
      Alert.alert(t('alertNameRequired'), t('enterDevoteeName'));
      return;
    }
    const cleanMobile = mobile.replace(/\D/g, '');
    const code = mobileCountry.callingCode.replace(/\D/g, '') || '91';
    if (!isValidProfileMobile(code, cleanMobile)) {
      Alert.alert(
        t('alertInvalidMobile'),
        code === '91'
          ? t('enterValidMobileDigits', {digits: String(MOBILE_DIGITS)})
          : t('enterValidMobileNumber'),
      );
      return;
    }
    if (!preferDates.length) {
      Alert.alert(
        t('alertPreferDatesRequired'),
        t('selectPreferDates') || t('selectPreferDate'),
      );
      return;
    }
    if (persons <= 0) {
      Alert.alert(t('alertPersonsRequired'), t('enterPersonsCount'));
      return;
    }
    if (!comments.trim()) {
      Alert.alert(t('alertCommentsRequired'), t('commentsRequired'));
      return;
    }

    setConfirmVisible(true);
  };

  const proceedPay = async () => {
    setConfirmVisible(false);
    const cleanMobile = mobile.replace(/\D/g, '');
    const code = mobileCountry.callingCode.replace(/\D/g, '') || '91';
    const trimmedComments = comments.trim();
    void saveFormComments(commentSaveKey, trimmedComments);

    await startAppPayment({
      amount: totalAmount,
      purpose: occasion.trim() || params.itemName || 'Anna Santharpana',
      occasion: occasion.trim(),
      preferDate: serializePreferDates(preferDates),
      seva: 'Annadanam',
      name: fullName.trim(),
      phone: cleanMobile,
      mobileCountryCode: code,
      gothram: gothram.trim(),
      nakshatram: nakshatram.trim(),
      comments: trimmedComments,
      persons,
    });
  };

  return (
    <ScreenLayout title={t('donationForm')} showBack tab="SevaHub">
      <MenuCard
        emoji="🍲"
        title={t('donationDetails')}
        subtitle={params.itemName || t('generalAnnadanam')}
      />
      <FormField
        label={t('nameLabel')}
        placeholder={t('fullName')}
        value={fullName}
        onChangeText={setFullName}
      />
      <MobileWithCountryField
        label={t('mobileNumber')}
        country={mobileCountry}
        mobile={mobile}
        onCountryChange={item => {
          setMobileCountry(item);
          const code = item.callingCode.replace(/\D/g, '') || '91';
          if (code === '91') {
            setMobile(prev => prev.replace(/\D/g, '').slice(-MOBILE_DIGITS));
          }
        }}
        onMobileChange={setMobile}
      />
      <FormField
        label={t('occasionLabel')}
        placeholder={t('occasionPlaceholder')}
        value={occasion}
        onChangeText={setOccasion}
      />
      <AnnadanamMembersSelector
        persons={persons}
        onChangePersons={setPersons}
        days={daysCount}
        title={t('selectNoOfPersons')}
      />
      <PreferDatesSelector
        dates={preferDates}
        onChangeDates={next =>
          setPreferDates(parsePreferDates(next.join(',')))
        }
        persons={persons}
      />
      <FormField
        label={t('gothramOptional') || 'Gothram (Optional)'}
        placeholder={t('gothram') || 'Enter Gothram'}
        value={gothram}
        onChangeText={setGothram}
      />
      <FormField
        label={t('nakshatramOptional') || 'Nakshatram / Star (Optional)'}
        placeholder={t('nakshatram') || 'Enter Nakshatram / Star'}
        value={nakshatram}
        onChangeText={setNakshatram}
      />
      <FormField
        label={`${t('comments')} *`}
        placeholder={t('annadanamCommentsPlaceholder')}
        value={comments}
        onChangeText={setComments}
        maxLength={1000}
        multiline
        numberOfLines={3}
        style={styles.commentsInput}
      />
      <PrimaryButton
        title={
          detailsReady
            ? `${t('proceedToPay')} (₹${totalAmount.toLocaleString('en-IN')})`
            : t('enterRequiredDetails') || 'ENTER REQUIRED DETAILS'
        }
        disabled={!detailsReady}
        onPress={pay}
      />
      <AnnadanamConfirmModal
        visible={confirmVisible}
        title={t('annaConfirmTitle')}
        hint={t('annaConfirmHint')}
        rows={[
          {label: t('nameLabel'), value: fullName.trim()},
          {
            label: t('mobileNumber'),
            value: cleanMobile ? `+${countryCode} ${cleanMobile}` : '',
          },
          {label: t('gothram'), value: gothram.trim()},
          {label: t('nakshatram'), value: nakshatram.trim()},
          {label: t('occasionLabel'), value: occasion.trim()},
          {
            label: t('noOfPersonsLabel'),
            value: persons > 0 ? String(persons) : '',
          },
          {
            label: `${t('preferDates')} (${daysCount})`,
            value: preferDates.map(formatConfirmDate).join(', '),
          },
          {label: t('comments'), value: comments.trim()},
        ]}
        totalLabel={t('totalAmount')}
        totalAmount={totalAmount}
        editLabel={t('editDetails')}
        confirmLabel={t('proceedToPay')}
        onEdit={() => setConfirmVisible(false)}
        onConfirm={() => {
          void proceedPay();
        }}
      />
    </ScreenLayout>
  );
};

export default DonationFormScreen;

const styles = StyleSheet.create({
  commentsInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
});
