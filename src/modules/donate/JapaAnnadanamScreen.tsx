import React, {useEffect, useState} from 'react';
import {Alert, StyleSheet, Text, View} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService from '../../services/apiService';
import {getStoredUser} from '../../services/session';
import Colors from '../../theme/colors';
import {
  getSavedFormComments,
  saveFormComments,
} from '../../utils/savedFormComments';
import {
  parsePreferDates,
  serializePreferDates,
} from '../../utils/preferDates';
import {MOBILE_DIGITS, digitsOnly} from '../../utils/validators';
import ProfileApi from '../auth/services/profileApi';
import FormField from '../common/FormField';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';

import AnnadanamMembersSelector, {RATE_PER_PERSON} from './components/AnnadanamMembersSelector';
import PreferDatesSelector from './components/PreferDatesSelector';

/** Suggested default when opened from 5k milestone popup/card (editable, not mandatory). */
export const JAPA_ANNADANAM_SUGGESTED_PERSONS = 2;

const JapaAnnadanamScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const paramPersons = Number(route.params?.persons);
  const initialPersons =
    Number.isFinite(paramPersons) && paramPersons > 0
      ? Math.floor(paramPersons)
      : 0;
  const fromMilestoneSuggest = Boolean(route.params?.suggestPersons);
  const [persons, setPersons] = useState(initialPersons);
  const [preferDates, setPreferDates] = useState<string[]>([]);
  const [comments, setComments] = useState('');
  const [completed, setCompleted] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [profileName, setProfileName] = useState('');
  const [profileMobile, setProfileMobile] = useState('');
  const daysCount = preferDates.length;
  const datesReady = daysCount > 0;

  const totalAmount = persons * RATE_PER_PERSON * Math.max(daysCount, 0);

  useEffect(() => {
    apiService
      .get('/japa/milestones')
      .then(response => setCompleted(Number(response.data.data?.total || 0)))
      .catch(() => undefined);
    apiService
      .get('/annadanam/visibility')
      .then(response => setEnabled(response.data?.data?.japa !== false))
      .catch(() => setEnabled(true));
    getSavedFormComments('japa_annadanam').then(saved => {
      if (saved) {
        setComments(prev => prev || saved);
      }
    });
    (async () => {
      try {
        const [stored, profile] = await Promise.all([
          getStoredUser(),
          ProfileApi.getProfile().catch(() => null),
        ]);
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
          setProfileName(String(name));
        }
        if (phone.length === MOBILE_DIGITS) {
          setProfileMobile(phone);
        }
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    const next = Number(route.params?.persons);
    if (Number.isFinite(next) && next > 0) {
      setPersons(Math.floor(next));
    }
  }, [route.params?.persons]);

  return (
    <ScreenLayout title={t('japaAnnadanam')} showBack tab="SevaHub">
      {!enabled ? (
        <Text style={styles.disabled}>
          Japa Anna Santharpana is currently unavailable.
        </Text>
      ) : (
        <>
          <Text style={styles.section}>{t('yourJapaMilestone')}</Text>
          <View style={styles.milestoneWrap}>
            <View style={styles.milestoneCard}>
              <Text style={styles.milestoneLabel} numberOfLines={2}>
                {t('completedJapaCount')}
              </Text>
              <Text style={styles.milestoneValue}>
                {completed.toLocaleString()}
              </Text>
            </View>
          </View>
          {fromMilestoneSuggest ||
          initialPersons >= JAPA_ANNADANAM_SUGGESTED_PERSONS ? (
            <Text style={styles.suggestHint}>
              {t('annadanamSuggestedPersonsHint') ||
                'Suggested: at least 2 persons. You can edit this number.'}
            </Text>
          ) : null}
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
              persons > 0 && datesReady && comments.trim().length > 0
                ? t('donateAmountWithCount', {
                    amount: totalAmount.toLocaleString('en-IN'),
                    count: persons,
                    unit: persons === 1 ? t('personOne') : t('personMany'),
                  })
                : persons > 0
                  ? t('enterRequiredDetails') || 'ENTER REQUIRED DETAILS'
                  : t('selectOrEnterNoOfPersons') ||
                    'SELECT OR ENTER NO OF PERSONS'
            }
            disabled={persons <= 0 || !datesReady || !comments.trim()}
            onPress={() => {
              if (!datesReady) {
                Alert.alert(
                  t('alertPreferDatesRequired'),
                  t('selectPreferDates') || t('selectPreferDate'),
                );
                return;
              }
              if (!comments.trim()) {
                Alert.alert(t('alertCommentsRequired'), t('commentsRequired'));
                return;
              }
              const trimmedComments = comments.trim();
              void saveFormComments('japa_annadanam', trimmedComments);
              navigation.navigate('DonationForm', {
                kind: 'JAPA_ANNADANAM',
                persons,
                amount: totalAmount,
                itemName: t('japaAnnadanam'),
                preferDate: serializePreferDates(preferDates),
                comments: trimmedComments,
                fullName: profileName,
                mobile: profileMobile,
              });
            }}
          />
        </>
      )}
    </ScreenLayout>
  );
};

export default JapaAnnadanamScreen;

const styles = StyleSheet.create({
  section: {
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 15.5,
    lineHeight: 26,
    marginBottom: 10,
    marginTop: 8,
    paddingBottom: 4,
    includeFontPadding: false,
  },
  milestoneWrap: {marginBottom: 14},
  milestoneCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  milestoneLabel: {
    color: Colors.textSecondary,
    fontWeight: '700',
    fontSize: 13,
  },
  milestoneValue: {
    marginTop: 6,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 22,
  },
  suggestHint: {
    marginBottom: 8,
    color: Colors.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  commentsInput: {
    minHeight: 80,
    marginTop: 8,
  },
  disabled: {
    marginTop: 20,
    color: Colors.textSecondary,
    fontWeight: '700',
    textAlign: 'center',
  },
});
