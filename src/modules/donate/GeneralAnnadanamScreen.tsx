import {shareWithLogo} from '../../services/shareWithLogo';
import React, {useCallback, useEffect, useState} from 'react';
import {
  Alert,
  Clipboard,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService from '../../services/apiService';
import ProfileApi from '../auth/services/profileApi';
import {getStoredUser} from '../../services/session';
import Colors from '../../theme/colors';
import FormField from '../common/FormField';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import SelectField from '../common/SelectField';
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
import {MOBILE_DIGITS, digitsOnly, isMobile} from '../../utils/validators';

const GeneralAnnadanamScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [occasion, setOccasion] = useState('');
  const [forWhom, setForWhom] = useState('');
  const [personName, setPersonName] = useState('');
  const [gender, setGender] = useState('');
  const [spouseName, setSpouseName] = useState('');
  const [profileHasSpouse, setProfileHasSpouse] = useState(false);
  const [preferDates, setPreferDates] = useState<string[]>([]);
  const [comments, setComments] = useState('');
  const [gothram, setGothram] = useState('');
  const [persons, setPersons] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const daysCount = preferDates.length;
  const totalAmount = persons * RATE_PER_PERSON * Math.max(daysCount, 0);
  const cleanMobileReady = mobile.replace(/\D/g, '');
  const genderKey = gender.trim().toLowerCase();
  const anniversaryRelation =
    genderKey === 'female' ? 'Husband' : genderKey === 'male' ? 'Wife' : '';
  const anniversaryForWhom =
    anniversaryRelation ||
    (forWhom === 'Husband' || forWhom === 'Wife' ? forWhom : '');
  // Puja related / Others: no "For whom" question (and no person name).
  const noForWhom = occasion === 'Puja related' || occasion === 'Others';
  const needsPersonName =
    !noForWhom &&
    forWhom.length > 0 &&
    forWhom !== 'Self' &&
    occasion !== 'Anniversary';
  const personReady =
    occasion === 'Anniversary'
      ? anniversaryForWhom.length > 0 && spouseName.trim().length >= 2
      : noForWhom ||
        forWhom === 'Self' ||
        (needsPersonName && personName.trim().length >= 2);
  const detailsReady =
    fullName.trim().length >= 2 &&
    isMobile(cleanMobileReady) &&
    !/^0+$/.test(cleanMobileReady) &&
    occasion.length > 0 &&
    (noForWhom || forWhom.length > 0) &&
    personReady &&
    preferDates.length > 0 &&
    persons > 0 &&
    comments.trim().length > 0;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const loadProfile = async () => {
        try {
          const [stored, profile, savedComments] = await Promise.all([
            getStoredUser(),
            ProfileApi.getProfile().catch(() => null),
            getSavedFormComments('general_annadanam'),
          ]);
          if (!active) return;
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

          setFullName(current => current || String(name));
          // Prefill from profile when empty; user can still edit.
          if (phone.length === MOBILE_DIGITS) {
            setMobile(current =>
              digitsOnly(String(current || '')).length === MOBILE_DIGITS
                ? current
                : phone,
            );
          }
          if (savedComments) {
            setComments(current => current || savedComments);
          }
          setGothram(
            current =>
              current || String(profile?.gothram || stored?.gothram || ''),
          );
          setGender(String(profile?.gender || stored?.gender || ''));
          const profileSpouse = String(
            profile?.spouseName ||
              stored?.spouseName ||
              stored?.spouse_name ||
              '',
          ).trim();
          if (profileSpouse.length >= 2) {
            setSpouseName(profileSpouse);
            setProfileHasSpouse(true);
          } else {
            setProfileHasSpouse(false);
          }
        } catch {
          // ignore profile load error
        }
      };

      loadProfile();
      return () => {
        active = false;
      };
    }, []),
  );

  useEffect(() => {
    if (occasion !== 'Anniversary') {
      return;
    }
    if (anniversaryRelation) {
      setForWhom(anniversaryRelation);
    }
    setPersonName(spouseName.trim());
  }, [occasion, anniversaryRelation, spouseName]);

  useEffect(() => {
    apiService
      .get('/annadanam/visibility')
      .then(response => setEnabled(response.data?.data?.general !== false))
      .catch(() => setEnabled(true));
  }, []);

  const continuePay = async () => {
    if (fullName.trim().length < 2) {
      Alert.alert(t('alertNameRequired'), t('enterDevoteeName'));
      return;
    }
    const cleanMobile = mobile.replace(/\D/g, '');
    if (!isMobile(cleanMobile) || /^0+$/.test(cleanMobile)) {
      Alert.alert(
        t('alertInvalidMobile'),
        t('enterValidMobileDigits', {digits: String(MOBILE_DIGITS)}),
      );
      return;
    }
    if (!occasion) {
      Alert.alert(t('alertOccasionRequired'), t('selectOccasion'));
      return;
    }
    if (occasion === 'Anniversary') {
      if (spouseName.trim().length < 2) {
        Alert.alert(
          t('alertSpouseNameRequired'),
          t('spouseNameRequired') ||
            t('enterSpouseNameMarried') ||
            'Spouse name is required.',
        );
        return;
      }
      if (!anniversaryForWhom) {
        Alert.alert(t('alertForWhomRequired'), t('selectForWhom'));
        return;
      }
    } else if (noForWhom) {
      // Puja related / Others: nothing to ask about "for whom".
    } else if (!forWhom) {
      Alert.alert(t('alertForWhomRequired'), t('selectForWhom'));
      return;
    } else if (forWhom !== 'Self' && personName.trim().length < 2) {
      Alert.alert(t('alertPersonNameRequired'), t('enterPersonName'));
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

  const effectiveForWhom = noForWhom
    ? ''
    : occasion === 'Anniversary'
      ? anniversaryForWhom
      : forWhom;
  const effectivePersonName = noForWhom
    ? ''
    : (occasion === 'Anniversary'
        ? spouseName
        : forWhom === 'Self'
          ? fullName
          : personName
      ).trim();

  const proceedPay = async () => {
    setConfirmVisible(false);
    const cleanMobile = mobile.replace(/\D/g, '');
    const trimmedComments = comments.trim();
    void saveFormComments('general_annadanam', trimmedComments);

    await startAppPayment({
      amount: totalAmount,
      purpose: occasion,
      occasion,
      preferDate: serializePreferDates(preferDates),
      forWhom: effectiveForWhom,
      personName: effectivePersonName,
      seva: 'Annadanam',
      name: fullName.trim(),
      phone: cleanMobile,
      gothram: gothram.trim(),
      comments: trimmedComments,
      persons,
    });
  };

  const onShareForm = async () => {
    const appUrl = 'https://japasiddhi.onrender.com/annasantharpana';
    const deepLink = 'japasiddhi://annasantharpana';
    const message = `${t('generalAnnadanam')} - Japa Siddhi\n\nOffer Anna Santharpana for your special occasions & receive divine blessings.\n\nOpen Form in App:\n${appUrl}\n\nDirect App Link: ${deepLink}`;
    try {
      await shareWithLogo(message, {
        url: appUrl,
        title: t('generalAnnadanam') || 'General Anna Santharpana',
      });
    } catch {
      Clipboard.setString(appUrl);
      Alert.alert(
        t('alertFormLinkCopied'),
        t('formLinkCopied') || 'Form link copied to clipboard!',
      );
    }
  };

  const onCopyLink = () => {
    const appUrl = 'https://japasiddhi.onrender.com/annasantharpana';
    Clipboard.setString(appUrl);
    Alert.alert(
      t('alertFormLinkCopied'),
      t('formLinkCopied') || 'Form link copied to clipboard!',
    );
  };

  const occasions = [
    {label: t('occasionBirthday'), value: 'Birthday'},
    {label: t('occasionAnniversary'), value: 'Anniversary'},
    {label: t('occasionJayanthi'), value: 'Jayanthi'},
    {label: t('occasionVardhanti'), value: 'Vardhanti'},
    {label: t('occasionPuja'), value: 'Puja related'},
    {label: t('occasionOthers'), value: 'Others'},
  ];

  const forWhomLabels: Record<string, string> = {
    Self: t('forWhomSelf'),
    Father: t('forWhomFather'),
    Mother: t('forWhomMother'),
    Children: t('forWhomChildren'),
    Husband: t('forWhomHusband'),
    Wife: t('forWhomWife'),
    Other: t('forWhomOther'),
  };

  const confirmRows = [
    {label: t('nameLabel'), value: fullName.trim()},
    {label: t('mobileNumber'), value: cleanMobileReady},
    {label: t('gothram'), value: gothram.trim()},
    {
      label: t('occasionLabel'),
      value: occasions.find(o => o.value === occasion)?.label || occasion,
    },
    {
      label: t('forWhom'),
      value: forWhomLabels[effectiveForWhom] || effectiveForWhom,
    },
    {
      label: t('personNameLabel'),
      value: forWhom === 'Self' ? '' : effectivePersonName,
    },
    {label: t('noOfPersonsLabel'), value: persons > 0 ? String(persons) : ''},
    {
      label: `${t('preferDates')} (${daysCount})`,
      value: preferDates.map(formatConfirmDate).join(', '),
    },
    {label: t('comments'), value: comments.trim()},
  ];

  return (
    <ScreenLayout title={t('generalAnnadanam')} showBack tab="SevaHub">
      {!enabled ? (
        <Text style={styles.disabled}>
          General Anna Santharpana is currently unavailable.
        </Text>
      ) : (
        <>
          {/* Shareable Form Link Banner */}
          <View style={styles.shareBannerCard}>
            <View style={styles.shareBannerLeft}>
              <Text style={styles.shareBannerTitle}>
                🔗 {t('shareFormLink') || 'Share Form Link'}
              </Text>
              <Text style={styles.shareBannerUrl} numberOfLines={1}>
                https://japasiddhi.onrender.com/annasantharpana
              </Text>
            </View>
            <View style={styles.shareBannerActions}>
              <TouchableOpacity
                style={styles.shareBannerCopyBtn}
                onPress={onCopyLink}
                activeOpacity={0.7}>
                <Text style={styles.shareBannerCopyText}>📋</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.shareBannerShareBtn}
                onPress={onShareForm}
                activeOpacity={0.8}>
                <Text style={styles.shareBannerShareText}>
                  📤 {t('shareFormLink') ? 'Share' : 'Share'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <FormField
            label={t('nameLabel')}
            placeholder={t('fullName')}
            value={fullName}
            onChangeText={setFullName}
          />
          <FormField
            label={t('mobileNumber')}
            placeholder={t('enterMobileNumber')}
            value={mobile}
            onChangeText={text =>
              setMobile(digitsOnly(text).slice(0, MOBILE_DIGITS))
            }
            keyboardType="phone-pad"
            maxLength={MOBILE_DIGITS}
          />
          <Text style={styles.label}>{t('occasionLabel')} *</Text>
          <SelectField
            value={occasion}
            onChange={value => {
              setOccasion(value);
              if (value !== 'Anniversary') {
                setForWhom('');
                setPersonName('');
              }
            }}
            placeholder={t('selectShort')}
            title={t('occasionLabel')}
            options={occasions}
          />
          {occasion === 'Anniversary' ? (
            <>
              {profileHasSpouse && spouseName.trim().length >= 2 ? (
                <Text style={styles.picked}>
                  {anniversaryForWhom
                    ? `${t('forWhom')}: ${t(
                        anniversaryForWhom === 'Wife'
                          ? 'forWhomWife'
                          : 'forWhomHusband',
                      )}\n`
                    : ''}
                  {t('personNameLabel')}: {spouseName.trim()}
                </Text>
              ) : (
                <FormField
                  label={`${t('spouseName')} *`}
                  placeholder={t('spouseName')}
                  value={spouseName}
                  onChangeText={setSpouseName}
                />
              )}
              {!anniversaryRelation ? (
                <>
                  <Text style={styles.label}>{t('forWhom')} *</Text>
                  <SelectField
                    value={forWhom}
                    onChange={setForWhom}
                    placeholder={t('selectShort')}
                    title={t('forWhom')}
                    options={[
                      {label: t('forWhomHusband'), value: 'Husband'},
                      {label: t('forWhomWife'), value: 'Wife'},
                    ]}
                  />
                </>
              ) : null}
            </>
          ) : occasion && !noForWhom ? (
            <>
              <Text style={styles.label}>{t('forWhom')} *</Text>
              <SelectField
                value={forWhom}
                onChange={value => {
                  setForWhom(value);
                  if (value === 'Self') {
                    setPersonName('');
                  }
                }}
                placeholder={t('selectShort')}
                title={t('forWhom')}
                options={[
                  {label: t('forWhomSelf'), value: 'Self'},
                  {label: t('forWhomFather'), value: 'Father'},
                  {label: t('forWhomMother'), value: 'Mother'},
                  {label: t('forWhomChildren'), value: 'Children'},
                  {label: t('forWhomHusband'), value: 'Husband'},
                  {label: t('forWhomWife'), value: 'Wife'},
                  {label: t('forWhomOther'), value: 'Other'},
                ]}
              />
              {needsPersonName ? (
                <FormField
                  label={t('personNameLabel')}
                  placeholder={t('personNameLabel')}
                  value={personName}
                  onChangeText={setPersonName}
                />
              ) : null}
            </>
          ) : null}
          <FormField
            label={t('gothramOptional') || 'Gothram (Optional)'}
            placeholder={t('gothram') || 'Enter Gothram'}
            value={gothram}
            onChangeText={setGothram}
            maxLength={80}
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
                ? `${t('continueToPayment')} (₹${totalAmount.toLocaleString('en-IN')})`
                : t('enterRequiredDetails') || 'ENTER REQUIRED DETAILS'
            }
            disabled={!detailsReady}
            onPress={continuePay}
          />
          <AnnadanamConfirmModal
            visible={confirmVisible}
            title={t('annaConfirmTitle')}
            hint={t('annaConfirmHint')}
            rows={confirmRows}
            totalLabel={t('totalAmount')}
            totalAmount={totalAmount}
            editLabel={t('editDetails')}
            confirmLabel={t('proceedToPay')}
            onEdit={() => setConfirmVisible(false)}
            onConfirm={() => {
              void proceedPay();
            }}
          />
        </>
      )}
    </ScreenLayout>
  );
};

export default GeneralAnnadanamScreen;

const styles = StyleSheet.create({
  label: {
    marginTop: 12,
    marginBottom: 6,
    color: Colors.sacredBrown,
    fontWeight: '700',
  },
  dateField: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 8,
  },
  dateValue: {
    color: Colors.textPrimary,
    fontSize: 16,
  },
  datePlaceholder: {
    color: Colors.placeholder,
    fontSize: 16,
  },
  picked: {
    marginTop: 8,
    marginBottom: 8,
    color: Colors.sacredBrown,
    fontWeight: '700',
    lineHeight: 22,
  },
  pickedWarn: {
    marginTop: 8,
    marginBottom: 8,
    color: Colors.error,
    fontWeight: '700',
    lineHeight: 22,
  },
  disabled: {
    marginTop: 20,
    color: Colors.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
  },
  commentsInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  shareBannerCard: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1.5,
    borderColor: '#E8D2A6',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#56350F',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  shareBannerLeft: {
    flex: 1,
    paddingRight: 8,
  },
  shareBannerTitle: {
    color: Colors.sacredBrown,
    fontSize: 13,
    fontWeight: '800',
  },
  shareBannerUrl: {
    color: '#8C6C42',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  shareBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shareBannerCopyBtn: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  shareBannerCopyText: {
    fontSize: 14,
  },
  shareBannerShareBtn: {
    backgroundColor: Colors.templeGold,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  shareBannerShareText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 12,
  },
});
