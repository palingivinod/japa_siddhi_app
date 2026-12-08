import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {AppleButton} from '@invertase/react-native-apple-authentication';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import Colors from '../../theme/colors';
import {useLanguage} from '../../i18n/LanguageContext';
import {useBottomNavPad} from '../../utils/safeArea';
import AppHeader from '../common/AppHeader';
import apiService from '../../services/apiService';
import {
  clearSession,
  getValidSession,
  hasDeviceSignedInBefore,
  saveSession,
} from '../../services/session';
import {resetAuthGate} from '../common/AuthGate';
import PrimaryButton from '../common/PrimaryButton';
import {BODY_PAD} from '../../utils/layoutSpacing';
import {resetToHomeAfterAuth} from '../../navigation/goHomeAfterAuth';
import {
  signInWithGoogle,
  explainGoogleSignInError,
} from './services/googleAuthService';
import {
  explainAppleSignInError,
  signInWithApple,
} from './services/appleAuthService';
import ProfileApi from './services/profileApi';
import {
  consumePendingQuickLoginEnable,
  enableQuickLogin,
  getBiometryType,
  hasQuickLogin,
  loginWithQuickLogin,
  markQuickLoginEnablePending,
} from '../../services/biometricLogin';
import AuthLoadingOverlay, {
  waitForLoadingPaint,
} from './components/AuthLoadingOverlay';
import GoogleCompleteDetailsModal, {
  googleAccountNeedsDetails,
  GoogleDetailsPayload,
} from './components/GoogleCompleteDetailsModal';

/**
 * Main login: method buttons only.
 * Fingerprint shows for returning users on this device.
 * Email / Phone open LoginCredential screens.
 */
const LoginScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();
  const bottomPad = useBottomNavPad();
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [appleBusy, setAppleBusy] = useState(false);
  const [showGoogleDetailsModal, setShowGoogleDetailsModal] = useState(false);
  const [googleUser, setGoogleUser] = useState<any>(null);
  const [googleSaving, setGoogleSaving] = useState(false);
  const [hasValidSession, setHasValidSession] = useState(false);
  const [showFingerprint, setShowFingerprint] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const forceForm = Boolean(route.params?.forceLoginForm);

      setCheckingSession(true);
      Promise.all([
        getValidSession(),
        hasDeviceSignedInBefore(),
        hasQuickLogin(),
      ]).then(([session, signedBefore, quickReady]) => {
        if (!alive) {
          return;
        }
        const valid = Boolean(session.token) && !forceForm;
        setHasValidSession(valid);
        setShowFingerprint(signedBefore || quickReady);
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

  const finishPendingFingerprint = async () => {
    try {
      const result = await consumePendingQuickLoginEnable();
      if (result === 'ok') {
        Alert.alert(t('quickLoginTitle'), t('quickLoginOn'));
      } else if (result === 'unavailable') {
        Alert.alert(t('quickLoginTitle'), t('quickLoginNotAvailable'));
      } else if (result === 'failed') {
        Alert.alert(t('quickLoginTitle'), t('quickLoginFailed'));
      }
    } catch {
      // Non-blocking.
    }
  };

  const handleQuickLogin = async () => {
    if (submitting || googleBusy || appleBusy) {
      return;
    }
    if (await hasQuickLogin()) {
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
          Alert.alert(t('quickLoginTitle'), t('quickLoginExpired'));
        } else if (result.status === 'retry') {
          Alert.alert(t('quickLoginTitle'), t('quickLoginRetry'));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const biometry = await getBiometryType();
    if (!biometry) {
      Alert.alert(t('quickLoginTitle'), t('quickLoginNotAvailable'));
      return;
    }

    Alert.alert(t('quickLoginTitle'), t('quickLoginEnableAsk'), [
      {text: t('cancel') || 'Cancel', style: 'cancel'},
      {
        text: t('quickLoginEnableConfirm') || 'Turn on',
        onPress: async () => {
          await markQuickLoginEnablePending();
          const session = await getValidSession();
          if (session.token) {
            setSubmitting(true);
            try {
              const result = await enableQuickLogin();
              if (result === 'ok') {
                Alert.alert(t('quickLoginTitle'), t('quickLoginOn'));
              } else if (result === 'unavailable') {
                Alert.alert(t('quickLoginTitle'), t('quickLoginNotAvailable'));
              } else if (result === 'failed') {
                Alert.alert(t('quickLoginTitle'), t('quickLoginFailed'));
              }
            } finally {
              setSubmitting(false);
            }
            return;
          }
          Alert.alert(
            t('quickLoginEnableNowTitle'),
            t('quickLoginEnableAfterLogin'),
          );
        },
      },
    ]);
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
      await finishPendingFingerprint();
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
        await finishPendingFingerprint();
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
      await finishPendingFingerprint();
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
        await finishPendingFingerprint();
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
      Alert.alert(t('signInWithApple'), message);
    } finally {
      setAppleBusy(false);
    }
  };

  const busy = submitting || googleBusy || appleBusy;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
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
            <Text style={styles.subhead}>
              {t('chooseHowToSignIn') || 'Choose how to sign in'}
            </Text>

            <View style={styles.btnStack}>
              {showFingerprint ? (
                <TouchableOpacity
                  style={[styles.methodBtn, styles.methodOutline]}
                  disabled={busy}
                  onPress={handleQuickLogin}
                  activeOpacity={0.85}>
                  <Text style={styles.methodOutlineText}>
                    {t('quickLoginButton')}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {Platform.OS === 'ios' ? (
                <AppleButton
                  buttonStyle={AppleButton.Style.BLACK}
                  buttonType={AppleButton.Type.SIGN_IN}
                  style={styles.appleButton}
                  onPress={handleAppleLogin}
                />
              ) : null}

              <TouchableOpacity
                style={[styles.methodBtn, styles.methodSolid]}
                onPress={handleGoogleLogin}
                disabled={busy}
                activeOpacity={0.85}>
                {googleBusy ? (
                  <ActivityIndicator color={Colors.white} size="small" />
                ) : (
                  <Text style={styles.methodSolidText}>
                    {t('signInWithGoogle') ||
                      t('socialGoogle') ||
                      'Sign in with Google'}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.methodBtn, styles.methodSolid]}
                disabled={busy}
                onPress={() =>
                  navigation.navigate('LoginCredential', {channel: 'email'})
                }
                activeOpacity={0.85}>
                <Text style={styles.methodSolidText}>
                  {t('loginWithEmail') || 'Login with Email'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.methodBtn, styles.methodSolid]}
                disabled={busy}
                onPress={() =>
                  navigation.navigate('LoginCredential', {channel: 'phone'})
                }
                activeOpacity={0.85}>
                <Text style={styles.methodSolidText}>
                  {t('loginWithPhoneNumber') || 'Login with Phone number'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.methodBtn, styles.methodSolid]}
                disabled={busy}
                onPress={() =>
                  navigation.navigate('SocialAuth', {provider: 'Facebook'})
                }
                activeOpacity={0.85}>
                <Text style={styles.methodSolidText}>
                  {t('loginWithFacebook') ||
                    t('socialFacebook') ||
                    'Login with Facebook'}
                </Text>
              </TouchableOpacity>
            </View>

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

            <View style={styles.footer}>
              <Text style={styles.footerText}>{t('newToJapaSiddhi')}</Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('CreateAccount')}
                disabled={busy}>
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
        title={t('loggingIn') || 'Signing in...'}
        subtitle={
          appleBusy
            ? t('connectingAppleId')
            : googleBusy
              ? t('connectingGoogleAccount')
              : t('pleaseWaitShort')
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
    marginBottom: 6,
  },
  subhead: {
    textAlign: 'center',
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 18,
  },
  helper: {
    color: Colors.textSecondary,
    marginBottom: 16,
    fontSize: 13,
    lineHeight: 18,
  },
  btnStack: {
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  methodBtn: {
    width: '78%',
    maxWidth: 280,
    minHeight: 46,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodOutline: {
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
  },
  methodOutlineText: {
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 14,
  },
  methodSolid: {
    backgroundColor: Colors.templeGold,
    borderWidth: 1,
    borderColor: Colors.templeGold,
  },
  methodSolidText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 14,
  },
  appleButton: {
    width: '78%',
    maxWidth: 280,
    height: 46,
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
    marginTop: 22,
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
