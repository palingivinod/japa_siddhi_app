import React, {useState} from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';
import {useBottomNavPad} from '../../utils/safeArea';
import ContinueButton from './components/ContinueButton';
import PasswordField from '../common/PasswordField';
import AppHeader from '../common/AppHeader';
import apiService from '../../services/apiService';
import {saveSession} from '../../services/session';
import {resetAuthGate} from '../common/AuthGate';
import {saveAdminSession} from '../admin/adminSession';
import {resetAdminAuthGate} from '../admin/AdminAuthGate';
import {verifyAdminCredentials} from '../admin/adminCredentials';
import {BODY_PAD} from '../../utils/layoutSpacing';
import {resetToHomeAfterAuth} from '../../navigation/goHomeAfterAuth';
import {ensureQuickLoginAfterSignIn} from '../../services/biometricLogin';
import {getAppVersionName} from '../../utils/appVersion';
import AuthLoadingOverlay, {
  waitForLoadingPaint,
} from './components/AuthLoadingOverlay';
import CountrySelector from './components/CountrySelector';
import countries, {CountryItem} from '../../constants/countries';
import {dismissKeyboardThen} from '../../utils/keyboard';
import {
  isValidProfileMobile,
  nationalMobileMaxLength,
} from '../../utils/profilePhone';
import {isEmail} from '../../utils/validators';

const defaultIndia: CountryItem =
  countries.find(c => c.code === 'IN') || {
    name: 'India',
    code: 'IN',
    callingCode: '+91',
    flag: '🇮🇳',
  };

type AuthChannel = 'email' | 'phone';
type LoginMethod = 'password' | 'otp';

/**
 * Second-step login: Email or Phone number, with Password | OTP.
 * Opened from the main Login method buttons.
 */
const LoginCredentialScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const bottomPad = useBottomNavPad();
  const channel: AuthChannel =
    route.params?.channel === 'phone' ? 'phone' : 'email';

  const [submitting, setSubmitting] = useState(false);
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [selectedCountry, setSelectedCountry] =
    useState<CountryItem>(defaultIndia);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [password, setPassword] = useState('');
  const callingCode = selectedCountry.callingCode.replace(/\D/g, '') || '91';
  const mobileMaxLength = nationalMobileMaxLength(callingCode);

  const title =
    channel === 'phone'
      ? t('loginWithPhoneNumber') || 'Login with Phone number'
      : t('loginWithEmail') || 'Login with Email';

  const finishFingerprintSetup = async () => {
    try {
      const result = await ensureQuickLoginAfterSignIn();
      if (result === 'ok') {
        Alert.alert(t('quickLoginTitle'), t('quickLoginOn'));
      }
    } catch {
      // Do not block home.
    }
  };

  const identifierForLogin = () => {
    if (channel === 'email') {
      const value = email.trim().toLowerCase();
      if (!isEmail(value)) {
        Alert.alert(t('alertInvalidEmail'), t('enterValidEmail'));
        return null;
      }
      return {isEmail: true as const, value};
    }
    const digits = mobile.replace(/\D/g, '').slice(0, mobileMaxLength);
    if (!isValidProfileMobile(callingCode, digits)) {
      Alert.alert(t('alertInvalidMobile'), t('enterValidMobileNumber'));
      return null;
    }
    return {
      isEmail: false as const,
      value: digits,
      mobileCountryCode: callingCode,
    };
  };

  const handlePasswordLogin = async () => {
    const id = identifierForLogin();
    if (!id) {
      return;
    }
    if (!password.trim()) {
      Alert.alert(t('passwordRequiredTitle'), t('enterYourPassword'));
      return;
    }

    setSubmitting(true);
    await waitForLoadingPaint();
    try {
      try {
        const admin = await verifyAdminCredentials(id.value, password);
        resetAdminAuthGate();
        await saveAdminSession(admin.email || id.value.toLowerCase());
        navigation.reset({
          index: 0,
          routes: [{name: 'AdminDashboard'}],
        });
        return;
      } catch {
        // Not admin — devotee login.
      }

      const payload = {
        identifier: id.value,
        email: id.isEmail ? id.value : undefined,
        mobileNumber: id.isEmail ? undefined : id.value,
        mobileCountryCode: id.isEmail ? undefined : id.mobileCountryCode,
        password: password.trim(),
        appVersion: getAppVersionName(),
      };

      let response;
      try {
        response = await apiService.post('/auth/password-login', payload);
      } catch (firstError: any) {
        const status = firstError?.response?.status;
        const msg = String(firstError?.response?.data?.message || '');
        const routeMissing =
          status === 404 && !/account|password|email|mobile|otp/i.test(msg);
        if (routeMissing) {
          response = await apiService.post('/auth/login', payload);
        } else {
          throw firstError;
        }
      }
      const data = response.data?.data;
      if (!data?.token || !data?.user) {
        throw new Error('Login did not return a session');
      }
      await saveSession(data.token, data.user);
      try {
        const profileResponse = await apiService.get('/auth/profile');
        const profile = profileResponse.data?.data;
        if (profile) {
          await saveSession(data.token, {...data.user, ...profile});
        }
      } catch {
        // Session from login is enough.
      }
      resetAuthGate();
      await finishFingerprintSetup();
      await resetToHomeAfterAuth(navigation);
    } catch (error: any) {
      const status = error?.response?.status;
      const rawMessage = error?.response?.data?.message;
      let serverMessage = Array.isArray(rawMessage)
        ? rawMessage
            .map((item: any) => item?.msg || item)
            .filter(Boolean)
            .join('\n')
        : typeof rawMessage === 'string'
          ? rawMessage
          : '';
      if (/no admin account/i.test(serverMessage)) {
        serverMessage = t('noAccountFound');
      }
      Alert.alert(
        t('loginFailed'),
        serverMessage ||
          (status === 404
            ? t('noAccountFound')
            : error?.message || t('unableToLogin')),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendLoginOtp = async () => {
    if (submitting) {
      return;
    }
    const id = identifierForLogin();
    if (!id) {
      return;
    }

    setSubmitting(true);
    await waitForLoadingPaint();
    try {
      if (id.isEmail) {
        const response = await apiService.post('/auth/otp/send', {
          mode: 'login',
          channel: 'email',
          email: id.value,
        });
        const data = response.data?.data || {};
        navigation.navigate('OtpScreen', {
          mode: 'login',
          channel: 'email',
          email: id.value,
          sentTo: data.sentTo || id.value,
        });
      } else {
        const response = await apiService.post('/auth/otp/send', {
          mode: 'login',
          channel: 'phone',
          mobileCountryCode: id.mobileCountryCode,
          mobileNumber: id.value,
        });
        const data = response.data?.data || {};
        if (data.phoneOtpAvailable === false) {
          Alert.alert(
            t('phoneOtpComingSoonTitle'),
            data.message || t('phoneOtpComingSoon'),
            [{text: t('ok') || 'OK'}],
          );
          return;
        }
        const {default: firebaseAuthService} = await import(
          './services/firebaseAuthService'
        );
        const e164 = `+${id.mobileCountryCode}${id.value}`;
        const fb = await firebaseAuthService.sendOTP(e164);
        if (!fb.success || !fb.verificationId) {
          throw new Error(fb.message || t('unableSendOtpRetry'));
        }
        navigation.navigate('OtpScreen', {
          mode: 'login',
          channel: 'phone',
          mobileCountryCode: id.mobileCountryCode,
          mobileNumber: id.value,
          phoneNumber: e164,
          sentTo: data.sentTo || e164,
          verificationId: fb.verificationId,
        });
      }
    } catch (error: any) {
      const serverMessage =
        error?.response?.data?.message ||
        error?.message ||
        t('unableSendOtpRetry');
      if (id.isEmail) {
        const addressMissing = /address not found/i.test(String(serverMessage));
        Alert.alert(
          addressMissing ? t('alertAddressNotFound') : t('otpFailed'),
          addressMissing
            ? String(serverMessage).replace(/^Address not found\.\s*/i, '')
            : serverMessage,
        );
      } else {
        Alert.alert(t('otpFailed'), serverMessage, [{text: t('ok')}]);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.content,
          {paddingHorizontal: BODY_PAD, paddingBottom: 30 + bottomPad},
        ]}>
        <AppHeader title={t('welcomeToJapaSiddhi')} showBack />
        <Text style={styles.heading}>{title}</Text>

        <Text style={styles.label}>{t('loginWith')}</Text>
        <View style={styles.segmentRow}>
          {(
            [
              {id: 'password', label: t('loginMethodPassword')},
              {id: 'otp', label: t('loginMethodOtp')},
            ] as const
          ).map(option => {
            const active = option.id === loginMethod;
            return (
              <TouchableOpacity
                key={option.id}
                style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                onPress={() => setLoginMethod(option.id)}
                activeOpacity={0.85}>
                <Text
                  style={[
                    styles.segmentText,
                    active && styles.segmentTextActive,
                  ]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {channel === 'email' ? (
          <>
            <Text style={styles.label}>{t('email')}</Text>
            <TextInput
              style={styles.emailInput}
              value={email}
              maxLength={254}
              onChangeText={setEmail}
              placeholder={t('enterEmailAddress')}
              placeholderTextColor={Colors.placeholder}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              underlineColorAndroid="transparent"
            />
          </>
        ) : (
          <>
            <Text style={styles.label}>{t('mobileNumber')}</Text>
            <View style={styles.phoneRow}>
              <TouchableOpacity
                style={styles.countryBox}
                activeOpacity={0.7}
                onPress={() =>
                  dismissKeyboardThen(() => setShowCountryPicker(true))
                }>
                <Text style={styles.countryText}>
                  {selectedCountry.flag} {selectedCountry.callingCode}
                </Text>
              </TouchableOpacity>
              <TextInput
                style={[styles.emailInput, styles.phoneInput]}
                value={mobile}
                onChangeText={text =>
                  setMobile(text.replace(/\D/g, '').slice(0, mobileMaxLength))
                }
                placeholder={
                  callingCode === '91' || callingCode === '1'
                    ? t('tenDigitMobile')
                    : t('enterMobileNumber') || 'Mobile number'
                }
                placeholderTextColor={Colors.placeholder}
                keyboardType="phone-pad"
                maxLength={mobileMaxLength}
                underlineColorAndroid="transparent"
              />
            </View>
          </>
        )}

        {loginMethod === 'password' ? (
          <>
            <Text style={styles.label}>{t('password')}</Text>
            <PasswordField
              style={styles.emailInput}
              value={password}
              maxLength={128}
              onChangeText={setPassword}
              placeholder={t('enterPassword')}
              placeholderTextColor={Colors.placeholder}
            />
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('ForgotPassword', {
                  identifier:
                    channel === 'email' ? email.trim() : mobile.trim(),
                  mobileCountryCode:
                    channel === 'phone' ? callingCode : undefined,
                })
              }>
              <Text style={styles.forgotPassword}>{t('forgotPassword')}</Text>
            </TouchableOpacity>
            <ContinueButton
              title={submitting ? t('loggingIn') : t('loginBtn')}
              onPress={handlePasswordLogin}
              loading={submitting}
              disabled={submitting}
            />
          </>
        ) : (
          <ContinueButton
            title={
              submitting
                ? t('sendingOtp') || 'SENDING OTP...'
                : t('sendOtp') || 'SEND OTP'
            }
            onPress={handleSendLoginOtp}
            loading={submitting}
            disabled={submitting}
          />
        )}
      </ScrollView>

      <CountrySelector
        visible={showCountryPicker}
        onClose={() => setShowCountryPicker(false)}
        onSelect={item => {
          setSelectedCountry(item);
          const nextCode = item.callingCode.replace(/\D/g, '') || '91';
          setMobile(prev =>
            prev.replace(/\D/g, '').slice(0, nationalMobileMaxLength(nextCode)),
          );
          setShowCountryPicker(false);
        }}
      />

      <AuthLoadingOverlay
        visible={submitting}
        title={
          loginMethod === 'otp'
            ? t('sendingOtp') || 'Sending OTP...'
            : t('loggingIn') || 'Signing in...'
        }
        subtitle={
          loginMethod === 'otp'
            ? channel === 'phone'
              ? 'Sending SMS code to your phone'
              : 'Sending code to your email'
            : 'Please wait'
        }
      />
    </SafeAreaView>
  );
};

export default LoginCredentialScreen;

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Colors.background},
  content: {flexGrow: 1},
  heading: {
    textAlign: 'center',
    color: Colors.leafGreen,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 18,
  },
  label: {
    color: Colors.leafGreen,
    fontWeight: '700',
    marginBottom: 8,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segmentBtnActive: {
    borderColor: Colors.templeGold,
    backgroundColor: '#FFF8EC',
  },
  segmentText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14,
  },
  segmentTextActive: {
    color: Colors.templeGold,
    fontWeight: '800',
  },
  emailInput: {
    height: 55,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    backgroundColor: Colors.white,
    paddingHorizontal: 14,
    fontSize: 16,
    color: Colors.textPrimary,
    marginBottom: 12,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    marginBottom: 12,
  },
  countryBox: {
    height: 55,
    minWidth: 96,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  countryText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14,
  },
  phoneInput: {flex: 1, marginBottom: 0},
  forgotPassword: {
    alignSelf: 'flex-end',
    marginTop: -4,
    marginBottom: 14,
    color: Colors.leafGreen,
    fontWeight: '700',
  },
});
