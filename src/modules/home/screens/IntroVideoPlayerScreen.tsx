import React, {useCallback, useEffect, useMemo} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../../i18n/LanguageContext';
import {
  INTRO_VIDEOS,
  markFirstIntroVideoSeen,
} from '../../../services/introVideos';
import Colors from '../../../theme/colors';
import InlineVideoPlayer from '../../common/InlineVideoPlayer';
import ScreenLayout from '../../common/ScreenLayout';

const IntroVideoPlayerScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t} = useLanguage();

  const videoId = String(route.params?.videoId || '');
  const fromAuth = Boolean(route.params?.fromAuth);
  const video = useMemo(
    () => INTRO_VIDEOS.find(item => item.id === videoId) || INTRO_VIDEOS[0],
    [videoId],
  );

  const goHome = useCallback(async () => {
    if (fromAuth) {
      await markFirstIntroVideoSeen();
      navigation.reset({
        index: 0,
        routes: [{name: 'Home'}],
      });
      return;
    }
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Home');
  }, [fromAuth, navigation]);

  useEffect(() => {
    if (fromAuth) {
      void markFirstIntroVideoSeen();
    }
  }, [fromAuth]);

  return (
    <ScreenLayout title={t(video.titleKey)} showBack={!fromAuth} scroll={false}>
      <View style={styles.body}>
        <Text style={styles.sub}>{t(video.subtitleKey)}</Text>
        <InlineVideoPlayer uri={video.url} height={240} />

        <TouchableOpacity
          style={styles.secondary}
          activeOpacity={0.85}
          onPress={() => void goHome()}>
          <Text style={styles.secondaryText}>
            {fromAuth ? t('continueToHome') : t('back')}
          </Text>
        </TouchableOpacity>
      </View>
    </ScreenLayout>
  );
};

export default IntroVideoPlayerScreen;

const styles = StyleSheet.create({
  body: {
    flex: 1,
    paddingTop: 12,
  },
  sub: {
    fontSize: 15,
    lineHeight: 22,
    color: '#5A4A3A',
    marginBottom: 8,
  },
  secondary: {
    marginTop: 16,
    backgroundColor: Colors.cream,
    borderRadius: 24,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
  },
  secondaryText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
});
