import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {AppleButton} from '@invertase/react-native-apple-authentication';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';
import {useBottomNavPad} from '../../utils/safeArea';
import ContinueButton from './components/ContinueButton';
import PasswordField from '../common/PasswordField';
import AppHeader from '../common/AppHeader';
import apiService from '../../services/apiService';
import {
  clearSession,
  getValidSession,
  saveSession,
} from '../../services/session';
import {resetAuthGate} from '../common/AuthGate';
import PrimaryButton from '../common/PrimaryButton';
import {saveAdminSession} from '../admin/adminSession';
import {resetAdminAuthGate} from '../admin/AdminAuthGate';
import {verifyAdminCredentials} from '../admin/adminCredentials';
import {BODY_PAD} from '../../utils/layoutSpacing';
import {resetToHomeAfterAuth} from '../../navigation/goHomeAfterAuth';
import {signInWithGoogle, explainGoogleSignInError} from './services/googleAuthService';
import {explainAppleSignInError, signInWithApple} from './services/appleAuthService';
import ProfileApi from './services/profileApi';
import {hasQuickLogin, loginWithQuickLogin} from '../../services/biometricLogin';
import {getAppVersionName} from '../../utils/appVersion';
import AuthLoadingOverlay, {
  waitForLoadingPaint,
} from './components/AuthLoadingOverlay';
import GoogleCompleteDetailsModal, {
  googleAccountNeedsDetails,
  GoogleDetailsPayload,
} from './components/GoogleCompleteDetailsModal';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginMethod = 'password' | 'otp';
type OtpChannel = 'email' | 'phone';

const LoginScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const bottomPad = useBottomNavPad();
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  const [otpChannel, setOtpChannel] = useState<OtpChannel>('email');

  // Google sign in post-step (phone + DOB + Mr/Mrs)
  const [googleBusy, setGoogleBusy] = useState(false);
  const [appleBusy, setAppleBusy] = useState(false);
  const [showGoogleDetailsModal, setShowGoogleDetailsModal] = useState(false);
  const [googleUser, setGoogleUser] = useState<any>(null);
  const [googleSaving, setGoogleSaving] = useState(false);
  const [otpEmail, setOtpEmail] = useState('');
  const [otpMobile, setOtpMobile] = useState('');
  const [hasValidSession, setHasValidSession] = useState(false);
  const [quickLoginReady, setQuickLoginReady] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const forceForm = Boolean(route.params?.forceLoginForm);

      setCheckingSession(true);
      hasQuickLogin().then(ready => {
        if (alive) {
          setQuickLoginReady(ready);
        }
      });
      getValidSession().then(session => {
        if (!alive) {
          return;
        }
        const valid = Boolean(session.token) && !forceForm;
        setHasValidSession(valid);
        setCheckingSession(false);
      });

      return () => {
        alive = false;
      };
    }, [route.params?.forceLoginForm]),
  );

  const goHome = async () => {
    const session = await getValidSession();
    if (!session.token) {
      setHasValidSession(false);
      Alert.alert(t('sessionExpired'), t('pleaseLoginAgainShort'));
      return;
    }
    resetAuthGate();
    await resetToHomeAfterAuth(navigation);
  };

  const handlePasswordLogin = async () => {
    const value = identifier.trim();
    if (!value) {
      Alert.alert(t('required'), t('enterEmailOrMobile'));
      return;
    }
    if (!password.trim()) {
      Alert.alert(t('required'), t('enterYourPassword'));
      return;
    }

    const isEmail = value.includes('@');
    if (isEmail && !EMAIL_REGEX.test(value.toLowerCase())) {
      Alert.alert(t('required'), t('enterValidEmail'));
      return;
    }
    if (!isEmail) {
      const digits = value.replace(/\D/g, '');
      if (digits.length < 8) {
        Alert.alert(t('required'), t('enterValidMobileNumber'));
        return;
      }
    }

    setSubmitting(true);
    await waitForLoadingPaint();
    try {
      try {
        const admin = await verifyAdminCredentials(value, password);
        resetAdminAuthGate();
        await saveAdminSession(admin.email || value.toLowerCase());
        navigation.reset({
          index: 0,
          routes: [{name: 'AdminDashboard'}],
        });
        return;
      } catch {
        // Not an admin account — continue with devotee password login.
      }

      const payload = {
        identifier: value,
        email: isEmail ? value.toLowerCase() : undefined,
        password: password.trim(),
        appVersion: getAppVersionName(),
      };

      let response;
      try {
        response = await apiService.post('/auth/password-login', payload);
      } catch (firstError: any) {
        const status = firstError?.response?.status;
        const msg = String(firstError?.response?.data?.message || '');
        // Only fall back when the password-login route itself is missing on older APIs.
        const routeMissing =
          status === 404 &&
          !/account|password|email|mobile|otp/i.test(msg);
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
      // Re-hydrate profile from server after logout/uninstall so local session matches DB.
      try {
        const profileResponse = await apiService.get('/auth/profile');
        const profile = profileResponse.data?.data;
        if (profile) {
          await saveSession(data.token, {...data.user, ...profile});
        }
      } catch {
        // Token + user from login is enough if profile refresh fails.
      }
      resetAuthGate();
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

  // Fingerprint: no OTP. The phone proves the user, the server issues a session.
  const handleQuickLogin = async () => {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    await waitForLoadingPaint();
    try {
      const result = await loginWithQuickLogin();
      if (result.status === 'ok') {
        await saveSession(result.token, result.user);
        resetAuthGate();
        await resetToHomeAfterAuth(navigation);
        return;
      }
      if (result.status === 'expired') {
        setQuickLoginReady(false);
        Alert.alert(t('quickLoginTitle'), t('quickLoginExpired'));
      } else if (result.status === 'retry') {
        Alert.alert(t('quickLoginTitle'), t('quickLoginRetry'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestLogin = async () => {
    setSubmitting(true);
    try {
      const response = await apiService.post('/auth/dev-login', {
        email: 'test@japasiddhi.local',
        password: 'test1234',
      });
      const data = response.data?.data;
      if (!data?.token || !data?.user) {
        throw new Error('Test login did not return a session');
      }
      await saveSession(data.token, data.user);
      resetAuthGate();
      await resetToHomeAfterAuth(navigation);
    } catch (error: any) {
      const message =
        error?.response?.data?.message ||
        error?.message ||
        'Unable to sign in.';
      const isNetwork =
        !error?.response &&
        /network|timeout|econnrefused|failed to connect/i.test(String(message));
      Alert.alert(
        'Test login failed',
        isNetwork
          ? 'Cannot reach local API at 127.0.0.1:5000. Keep USB connected and run:\nadb reverse tcp:5000 tcp:5000\nadb reverse tcp:8081 tcp:8081\nAlso keep the backend running.'
          : message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const loginAgain = async () => {
    await clearSession();
    resetAuthGate();
    setHasValidSession(false);
    navigation.setParams({forceLoginForm: true});
  };


  const handleGoogleLogin = async () => {
    if (googleBusy || appleBusy || submitting) {
      return;
    }
    setGoogleBusy(true);
    await waitForLoadingPaint();
    try {
      const signedIn = await signInWithGoogle();
      const user = signedIn.user || {};

      if (!googleAccountNeedsDetails(user)) {
        resetAuthGate();
        await resetToHomeAfterAuth(navigation);
        return;
      }

      setGoogleUser(user);
      setShowGoogleDetailsModal(true);
    } catch (error: any) {
      const message = explainGoogleSignInError(error);
      if (String(error?.message || '').includes('CANCELLED')) {
        return;
      }
      Alert.alert((t as any)('googleSignInTitle') || 'Google Sign-In', message);
    } finally {
      setGoogleBusy(false);
    }
  };

  const submitGoogleDetails = async (payload: GoogleDetailsPayload) => {
    setGoogleSaving(true);
    try {
      const updated = await ProfileApi.updateProfile({
        dateOfBirth: payload.dateOfBirth,
        gender: payload.gender,
        ...(payload.mobileNumber
          ? {
              mobileCountryCode: payload.mobileCountryCode,
              mobileNumber: payload.mobileNumber,
            }
          : {}),
      });
      const session = await getValidSession();
      if (session.token) {
        await saveSession(session.token, {
          ...(session.user || {}),
          ...(updated || {}),
          dateOfBirth: payload.dateOfBirth,
          gender: payload.gender,
          mobileCountryCode: payload.mobileCountryCode,
          mobileNumber: payload.mobileNumber,
        });
      }
      setShowGoogleDetailsModal(false);
      resetAuthGate();
      await resetToHomeAfterAuth(navigation);
    } catch (error: any) {
      Alert.alert(
        (t as any)('updateFailedTitle') || 'Error',
        error?.response?.data?.message || 'Could not save details',
      );
    } finally {
      setGoogleSaving(false);
    }
  };

  const handleAppleLogin = async () => {
    if (appleBusy || googleBusy || submitting) {
      return;
    }
    setAppleBusy(true);
    await waitForLoadingPaint();
    try {
      const signedIn = await signInWithApple();
      const user = signedIn.user || {};

      if (!googleAccountNeedsDetails(user)) {
        resetAuthGate();
        await resetToHomeAfterAuth(navigation);
        return;
      }

      setGoogleUser(user);
      setShowGoogleDetailsModal(true);
    } catch (error: any) {
      const message = explainAppleSignInError(error);
      if (String(error?.message || message).includes('CANCELLED')) {
        return;
      }
      Alert.alert('Sign in with Apple', message);
    } finally {
      setAppleBusy(false);
    }
  };

  const socialContinue = (name: string) => {
    navigation.navigate('SocialAuth', {provider: name});
  };

  const handleSendLoginOtp = async () => {
    if (submitting || googleBusy) {
      return;
    }
    if (otpChannel === 'email') {
      const email = otpEmail.trim().toLowerCase();
      if (!EMAIL_REGEX.test(email)) {
        Alert.alert(t('required'), t('enterValidEmail'));
        return;
      }
    } else {
      const mobile = otpMobile.replace(/\D/g, '');
      if (mobile.length !== 10 || /^0+$/.test(mobile)) {
        Alert.alert(t('required'), t('enterValidMobileNumber'));
        return;
      }
    }

    setSubmitting(true);
    await waitForLoadingPaint();
    try {
      if (otpChannel === 'email') {
        const email = otpEmail.trim().toLowerCase();
        const response = await apiService.post('/auth/otp/send', {
          mode: 'login',
          channel: 'email',
          email,
        });
        const data = response.data?.data || {};
        navigation.navigate('OtpScreen', {
          mode: 'login',
          channel: 'email',
          email,
          sentTo: data.sentTo || email,
        });
      } else {
        const mobile = otpMobile.replace(/\D/g, '');
        // 1) Backend: account must exist for this number
        const response = await apiService.post('/auth/otp/send', {
          mode: 'login',
          channel: 'phone',
          mobileCountryCode: '91',
          mobileNumber: mobile,
        });
        const data = response.data?.data || {};
        if (data.phoneOtpAvailable === false) {
          setOtpChannel('email');
          Alert.alert(
            t('phoneOtpComingSoonTitle'),
            data.message || t('phoneOtpComingSoon'),
            [{text: t('useEmailOtp'), onPress: () => setOtpChannel('email')}],
          );
          return;
        }
        // 2) Firebase Auth SMS → goes to +91{mobile}
        const {default: firebaseAuthService} = await import(
          './services/firebaseAuthService'
        );
        const e164 = `+91${mobile}`;
        const fb = await firebaseAuthService.sendOTP(e164);
        if (!fb.success || !fb.verificationId) {
          throw new Error(fb.message || t('unableSendOtpRetry'));
        }
        navigation.navigate('OtpScreen', {
          mode: 'login',
          channel: 'phone',
          mobileCountryCode: '91',
          mobileNumber: mobile,
          phoneNumber: e164,
          sentTo: data.sentTo || e164,
          verificationId: fb.verificationId,
        });
      }
    } catch (error: any) {
      if (otpChannel === 'phone') {
        const phoneMessage =
          error?.response?.data?.message ||
          error?.message ||
          t('unableSendOtpRetry');
        const alreadyInUse =
          /already (registered|exists|in use)|belongs to another|please sign in|is already/i.test(
            String(phoneMessage),
          );
        Alert.alert(
          t('otpFailed'),
          phoneMessage,
          alreadyInUse
            ? [{text: t('ok')}]
            : [
                {text: t('ok')},
                {
                  text: t('useEmailOtp'),
                  onPress: () => setOtpChannel('email'),
                },
              ],
        );
      } else {
        const serverMessage =
          error?.response?.data?.message ||
          error?.message ||
          t('unableSendOtpRetry');
        const addressMissing = /address not found/i.test(String(serverMessage));
        Alert.alert(
          addressMissing ? 'Address not found' : t('otpFailed'),
          addressMissing
            ? String(serverMessage).replace(/^Address not found\.\s*/i, '')
            : serverMessage,
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const Segment = ({
    options,
    value,
    onChange,
  }: {
    options: {id: string; label: string}[];
    value: string;
    onChange: (id: any) => void;
  }) => (
    <View style={styles.segmentRow}>
      {options.map(option => {
        const active = option.id === value;
        return (
          <TouchableOpacity
            key={option.id}
            style={[styles.segmentBtn, active && styles.segmentBtnActive]}
            onPress={() => onChange(option.id)}
            activeOpacity={0.85}>
            <Text
              style={[styles.segmentText, active && styles.segmentTextActive]}
              numberOfLines={1}>
              {option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        removeClippedSubviews={false}
        overScrollMode="never"
        contentContainerStyle={[
          styles.content,
          {paddingHorizontal: BODY_PAD, paddingBottom: 30 + bottomPad},
          hasValidSession && styles.contentSession,
        ]}>
        <AppHeader title={t('welcomeToJapaSiddhi')} showBack={false} />
        <Text style={styles.heading}>{t('beginSpiritualJourney')}</Text>

        {checkingSession ? (
          <Text style={styles.helper}>{t('checkingSession')}</Text>
        ) : hasValidSession ? (
          <View style={styles.sessionCenter}>
            <PrimaryButton title={t('continueToHome')} onPress={goHome} />
            <TouchableOpacity style={styles.againBtn} onPress={loginAgain}>
              <Text style={styles.againText}>{t('orLoginAgain')}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {quickLoginReady ? (
              <TouchableOpacity
                style={styles.quickBtn}
                disabled={submitting}
                onPress={handleQuickLogin}>
                <Text style={styles.quickBtnText}>
                  {t('quickLoginButton')}
                </Text>
              </TouchableOpacity>
            ) : null}
            <Text style={styles.quickLogin}>{t('forQuickLogin')}</Text>
            {Platform.OS === 'ios' ? (
              <AppleButton
                buttonStyle={AppleButton.Style.BLACK}
                buttonType={AppleButton.Type.SIGN_IN}
                style={styles.appleButton}
                onPress={handleAppleLogin}
              />
            ) : null}
            <TouchableOpacity
              style={styles.social}
              onPress={handleGoogleLogin}
              disabled={googleBusy || appleBusy}>
              {googleBusy ? (
                <ActivityIndicator color={Colors.templeGold} size="small" />
              ) : (
                <Text style={styles.socialText}>{t('socialGoogle')}</Text>
              )}
            </TouchableOpacity>

            <Text style={styles.label}>{t('loginWith')}</Text>
            <Segment
              value={loginMethod}
              onChange={setLoginMethod}
              options={[
                {id: 'password', label: t('loginMethodPassword')},
                {id: 'otp', label: t('loginMethodOtp')},
              ]}
            />

            {loginMethod === 'password' ? (
              <>
                <Text style={styles.label}>{t('emailOrMobile')}</Text>
                <TextInput
                  style={styles.emailInput}
                  value={identifier}
                  onChangeText={setIdentifier}
                  placeholder={t('emailOrMobilePlaceholder')}
                  placeholderTextColor={Colors.placeholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  underlineColorAndroid="transparent"
                />

                <Text style={styles.label}>{t('password')}</Text>
                <PasswordField
                  style={styles.emailInput}
                  value={password}
                  onChangeText={setPassword}
                  placeholder={t('enterPassword')}
                  placeholderTextColor={Colors.placeholder}
                />

                <TouchableOpacity
                  onPress={() =>
                    navigation.navigate('ForgotPassword', {
                      identifier: identifier.trim(),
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
              <>
                <Text style={styles.label}>{t('sendOtpTo')}</Text>
                <Segment
                  value={otpChannel}
                  onChange={setOtpChannel}
                  options={[
                    {id: 'email', label: t('email')},
                    {id: 'phone', label: t('channelPhone')},
                  ]}
                />

                {otpChannel === 'email' ? (
                  <>
                    <Text style={styles.label}>{t('email')}</Text>
                    <TextInput
                      style={styles.emailInput}
                      value={otpEmail}
                      onChangeText={setOtpEmail}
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
                      <View style={styles.countryBox}>
                        <Text style={styles.countryText}>🇮🇳 +91</Text>
                      </View>
                      <TextInput
                        style={[styles.emailInput, styles.phoneInput]}
                        value={otpMobile}
                        onChangeText={text =>
                          setOtpMobile(text.replace(/\D/g, '').slice(0, 10))
                        }
                        placeholder={t('tenDigitMobile')}
                        placeholderTextColor={Colors.placeholder}
                        keyboardType="phone-pad"
                        maxLength={10}
                        underlineColorAndroid="transparent"
                      />
                    </View>
                  </>
                )}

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
              </>
            )}

            {__DEV__ ? (
              <View style={styles.testBox}>
                <Text style={styles.testTitle}>Test login (SMTP off)</Text>
                <Text style={styles.testHint}>
                  test@japasiddhi.local / test1234
                </Text>
                <TouchableOpacity
                  style={styles.testButton}
                  onPress={handleTestLogin}
                  disabled={submitting}>
                  <Text style={styles.testButtonText}>
                    {submitting ? 'SIGNING IN...' : 'ENTER AS TEST USER'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <Text style={styles.or}>{t('orContinueWith')}</Text>
            {Platform.OS === 'ios' ? (
              <AppleButton
                buttonStyle={AppleButton.Style.BLACK}
                buttonType={AppleButton.Type.CONTINUE}
                style={styles.appleButton}
                onPress={handleAppleLogin}
              />
            ) : null}
            <TouchableOpacity
              style={styles.social}
              onPress={() => socialContinue('Facebook')}>
              <Text style={styles.socialText}>{t('socialFacebook')}</Text>
            </TouchableOpacity>

            <View style={styles.footer}>
              <Text style={styles.footerText}>{t('newToJapaSiddhi')}</Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('CreateAccount')}
                disabled={submitting}>
                <Text style={styles.linkText}>{t('createAnAccount')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('PrivacyPolicy')}>
                <Text style={styles.privacy}>{t('termsPrivacy')}</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
      <AuthLoadingOverlay
        visible={googleBusy || appleBusy || submitting}
        title={
          googleBusy || appleBusy
            ? t('loggingIn') || 'Signing in...'
            : loginMethod === 'otp'
              ? t('sendingOtp') || 'Sending OTP...'
              : t('loggingIn') || 'Signing in...'
        }
        subtitle={
          appleBusy
            ? 'Connecting your Apple ID'
            : googleBusy
            ? 'Connecting your Google account'
            : loginMethod === 'otp'
              ? otpChannel === 'phone'
                ? 'Sending SMS code to your phone'
                : 'Sending code to your email'
              : 'Please wait'
        }
      />
      <GoogleCompleteDetailsModal
        visible={showGoogleDetailsModal}
        saving={googleSaving}
        initialUser={googleUser}
        onSubmit={submitGoogleDetails}
      />
    </SafeAreaView>
  );
};

export default LoginScreen;

const styles = StyleSheet.create({
  quickBtn: {
    marginTop: 8,
    marginBottom: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    backgroundColor: Colors.white,
    paddingVertical: 14,
    alignItems: 'center',
  },
  quickBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flexGrow: 1,
  },
  contentSession: {
    flexGrow: 1,
  },
  sessionCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    minHeight: 280,
    paddingBottom: 48,
  },
  againBtn: {
    marginTop: 18,
    alignItems: 'center',
    paddingVertical: 8,
  },
  againText: {
    color: Colors.leafGreen,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  heading: {
    textAlign: 'center',
    color: Colors.leafGreen,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 20,
  },
  label: {
    color: Colors.leafGreen,
    fontWeight: '700',
    marginBottom: 8,
  },
  helper: {
    color: Colors.textSecondary,
    marginBottom: 16,
    fontSize: 13,
    lineHeight: 18,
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
    minWidth: 88,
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
  phoneInput: {
    flex: 1,
    marginBottom: 0,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginTop: -4,
    marginBottom: 14,
    color: Colors.leafGreen,
    fontWeight: '700',
  },
  quickLogin: {
    marginTop: 4,
    marginBottom: 8,
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 18,
    textAlign: 'center',
  },
  or: {
    textAlign: 'center',
    marginVertical: 18,
    color: Colors.leafGreen,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  appleButton: {
    width: '100%',
    height: 56,
    marginBottom: 10,
  },
  social: {
    backgroundColor: Colors.templeGold,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    borderRadius: 16,
    minHeight: 56,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  socialText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 16,
    lineHeight: 24,
    paddingVertical: 2,
  },
  testBox: {
    marginTop: 18,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
  },
  testTitle: {
    color: Colors.leafGreen,
    fontWeight: '800',
    textAlign: 'center',
  },
  testHint: {
    marginTop: 6,
    marginBottom: 12,
    textAlign: 'center',
    color: Colors.textSecondary,
    fontSize: 13,
  },
  testButton: {
    backgroundColor: Colors.templeGold,
    borderRadius: 14,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  testButtonText: {
    color: Colors.white,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  footer: {
    marginTop: 20,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 14,
    color: Colors.sacredBrown,
  },
  linkText: {
    marginTop: 6,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.templeGold,
  },
  privacy: {
    marginTop: 16,
    color: Colors.primary,
    fontWeight: '600',
  },
});
