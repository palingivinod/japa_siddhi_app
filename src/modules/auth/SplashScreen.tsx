import React, {useCallback, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {CommonActions} from '@react-navigation/native';

import {RootStackParamList} from '../../navigation/AppNavigator';
import Colors from '../../theme/colors';
import {getLanguage} from '../../services/language';
import {getValidSession, saveSession} from '../../services/session';
import apiService from '../../services/apiService';
import {useBottomNavPad} from '../../utils/safeArea';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

/** Refresh stored profile without blocking Get Started → Home. */
const refreshProfileInBackground = (token: string, user: any) => {
  apiService
    .get('/auth/profile')
    .then(async profileResponse => {
      const profile = profileResponse.data?.data;
      if (!profile) {
        return;
      }
      const next = {
        ...(user || {}),
        ...profile,
        authProvider:
          profile.authProvider ||
          profile.auth_provider ||
          user?.authProvider ||
          user?.provider,
      };
      await saveSession(token, next);
    })
    .catch(() => {
      // Keep the stored profile; Home also refreshes on focus.
    });
};

const SplashScreen = ({navigation}: Props) => {
  const [busy, setBusy] = useState(false);
  const {width, height} = useWindowDimensions();
  // Keep welcome art above the system nav bar on gesture/3-button phones.
  const bottomPad = useBottomNavPad();
  const stageHeight = Math.max(1, height - bottomPad);

  // GET STARTED sits in the lower band of the artwork (above footer).
  const hitStyle = useMemo(
    () => ({
      left: Math.max(16, width * 0.08),
      right: Math.max(16, width * 0.08),
      top: stageHeight * 0.66,
      bottom: Math.max(48, stageHeight * 0.08),
    }),
    [width, stageHeight],
  );

  const getStarted = useCallback(async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const savedLanguage = await getLanguage();
      if (savedLanguage) {
        const session = await getValidSession();
        if (session.token) {
          // Open Home from the saved session immediately. Profile refresh
          // runs in the background so Get Started is not blocked on network.
          // Home still refreshes profile on focus (DOB/phone/region prompts).
          refreshProfileInBackground(session.token, session.user);
          navigation.dispatch(
            CommonActions.reset({
              index: 0,
              routes: [{name: 'Home'}],
            }),
          );
          return;
        }
        navigation.replace('Login');
        return;
      }
      navigation.replace('LanguageSelect');
    } catch {
      navigation.replace('LanguageSelect');
    } finally {
      setBusy(false);
    }
  }, [busy, navigation]);

  return (
    <View style={styles.container}>
      <StatusBar
        translucent
        backgroundColor="transparent"
        barStyle="dark-content"
      />
      <View style={[styles.stage, {bottom: bottomPad}]}>
        <Image
          source={require('../../assets/images/splash_welcome.png')}
          style={styles.hero}
          resizeMode="cover"
        />
        <TouchableOpacity
          style={[styles.hit, hitStyle]}
          onPress={getStarted}
          activeOpacity={0.85}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Get started"
        />
        {busy ? (
          <View style={styles.busyOverlay}>
            <ActivityIndicator color={Colors.templeGold} />
          </View>
        ) : null}
      </View>
      <View style={[styles.navSpacer, {height: bottomPad}]} />
    </View>
  );
};

export default SplashScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F0E4',
  },
  stage: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  navSpacer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#F7F0E4',
  },
  hero: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  hit: {
    position: 'absolute',
    zIndex: 2,
  },
  busyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,248,234,0.35)',
  },
});
