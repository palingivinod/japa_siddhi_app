import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService from '../../services/apiService';
import Colors from '../../theme/colors';
import ScreenLayout from '../common/ScreenLayout';
import {openWebLink} from '../../utils/openWebLink';

type Localized = {title: string; message: string};

type SharedNotification = {
  title: string;
  message: string;
  imageUrl: string | null;
  videoUrl: string | null;
  linkUrl: string | null;
  translations?: Record<string, Localized>;
};

type LoadState = 'loading' | 'ready' | 'missing' | 'error';

/** One admin notification opened from a share link. */
const SharedNotificationScreen = () => {
  const route = useRoute<any>();
  const slug = String(route.params?.slug || '');
  const {t, language} = useLanguage();
  const [state, setState] = useState<LoadState>('loading');
  const [item, setItem] = useState<SharedNotification | null>(null);

  const load = useCallback(() => {
    if (!slug) {
      setState('missing');
      return;
    }
    setState('loading');
    apiService
      .get(`/notifications/shared/${encodeURIComponent(slug)}`)
      .then(response => {
        const data = response.data?.data;
        if (!data) {
          setState('missing');
          return;
        }
        setItem(data as SharedNotification);
        setState('ready');
      })
      .catch(err => {
        setState(err?.response?.status === 404 ? 'missing' : 'error');
      });
  }, [slug]);

  useEffect(() => {
    load();
  }, [load]);

  const localized = item?.translations?.[language];
  const title = localized?.title || item?.title || '';
  const message = localized?.message || item?.message || '';

  return (
    <ScreenLayout title={t('sharedNotifTitle')}>
      {state === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : null}

      {state === 'missing' ? (
        <View style={styles.center}>
          <Text style={styles.body}>{t('sharedNotifUnavailable')}</Text>
        </View>
      ) : null}

      {state === 'error' ? (
        <View style={styles.center}>
          <Text style={styles.body}>{t('sharedNotifLoadFailed')}</Text>
          <TouchableOpacity style={styles.button} onPress={load}>
            <Text style={styles.buttonText}>{t('sharedNotifRetry')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {state === 'ready' && item ? (
        <View style={styles.card}>
          {item.imageUrl ? (
            <Image
              source={{uri: item.imageUrl}}
              style={styles.image}
              resizeMode="cover"
            />
          ) : null}
          {title ? <Text style={styles.title}>{title}</Text> : null}
          {message ? <Text style={styles.body}>{message}</Text> : null}

          {item.linkUrl ? (
            <TouchableOpacity
              style={styles.button}
              onPress={() => openWebLink(item.linkUrl as string)}>
              <Text style={styles.buttonText}>{t('sharedNotifOpenLink')}</Text>
            </TouchableOpacity>
          ) : null}

          {item.videoUrl ? (
            <TouchableOpacity
              style={[styles.button, styles.buttonSecondary]}
              onPress={() => openWebLink(item.videoUrl as string)}>
              <Text style={[styles.buttonText, styles.buttonTextSecondary]}>
                {t('sharedNotifWatchVideo')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </ScreenLayout>
  );
};

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 20,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
    margin: 16,
  },
  image: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    marginBottom: 14,
    backgroundColor: Colors.cream,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    color: Colors.textSecondary,
    textAlign: 'left',
    marginBottom: 14,
  },
  button: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonSecondary: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.templeGold,
  },
  buttonText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  buttonTextSecondary: {
    color: Colors.sacredBrown,
  },
});

export default SharedNotificationScreen;
