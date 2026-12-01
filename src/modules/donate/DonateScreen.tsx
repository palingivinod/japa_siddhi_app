import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { useLanguage } from '../../i18n/LanguageContext';
import apiService from '../../services/apiService';
import Colors from '../../theme/colors';
import MenuCard from '../common/MenuCard';
import ScreenLayout from '../common/ScreenLayout';
import { fetchAnnaUpdates } from './annaUpdates';

type Visibility = {
  japa: boolean;
  general: boolean;
  campaigns: boolean;
};

const DonateScreen = () => {
  const navigation = useNavigation<any>();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  // Admin messages for this devotee. Both stay 0 for everyone never messaged.
  const [updatesTotal, setUpdatesTotal] = useState(0);
  const [updatesUnread, setUpdatesUnread] = useState(0);
  const [visibility, setVisibility] = useState<Visibility>({
    japa: true,
    general: true,
    campaigns: true,
  });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      apiService
        .get('/annadanam/visibility')
        .then(response => {
          if (!active) {
            return;
          }
          const data = response.data?.data || {};
          setVisibility({
            japa: data.japa !== false,
            general: data.general !== false,
            campaigns: data.campaigns !== false,
          });
        })
        .catch(() => {
          if (active) {
            setVisibility({ japa: true, general: true, campaigns: true });
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
      fetchAnnaUpdates()
        .then(rows => {
          if (active) {
            setUpdatesTotal(rows.length);
            setUpdatesUnread(rows.filter(row => !row.isRead).length);
          }
        })
        .catch(() => {
          // No banner if the messages could not be loaded.
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const hasAny = visibility.japa || visibility.general;

  return (
    <ScreenLayout title={t('tileAnnadanam')} showBack tab="SevaHub">
      {updatesTotal > 0 ? (
        <TouchableOpacity
          style={[
            styles.updatesStrip,
            updatesUnread > 0 && styles.updatesStripNew,
          ]}
          activeOpacity={0.85}
          onPress={() =>
            navigation.navigate('AnnaUpdates', { source: 'services' })
          }>
          <Text style={styles.updatesStripText}>
            🔔{' '}
            {updatesUnread > 0
              ? t('annaUpdatesStripNew', { count: updatesUnread })
              : t('annaUpdatesStrip')}
          </Text>
          <Text style={styles.updatesStripArrow}>›</Text>
        </TouchableOpacity>
      ) : null}

      <Text style={styles.heading}>{t('offerAnnadanam')}</Text>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && !hasAny ? (
        <Text style={styles.empty}>
          {t('annadanamUnavailable')}
        </Text>
      ) : null}

      {visibility.japa ? (
        <MenuCard
          icon="japaAnnadanam"
          title={t('japaAnnadanam')}
          subtitle={t('japaAnnadanamSub')}
          tone="gold"
          onPress={() => navigation.navigate('JapaAnnadanam')}
        />
      ) : null}

      {visibility.general ? (
        <MenuCard
          icon="generalAnnadanam"
          title={t('generalAnnadanam')}
          subtitle={t('generalAnnadanamSub')}
          tone="green"
          onPress={() => navigation.navigate('GeneralAnnadanam')}
        />
      ) : null}
    </ScreenLayout>
  );
};

export default DonateScreen;

const styles = StyleSheet.create({
  updatesStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  updatesStripNew: {
    borderColor: '#D32F2F',
    borderWidth: 1.5,
    backgroundColor: '#FDECEA',
  },
  updatesStripText: {
    flex: 1,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 22,
  },
  updatesStripArrow: {
    color: Colors.sacredBrown,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 26,
  },
  heading: {
    fontSize: 24,
    lineHeight: 36,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 16,
    includeFontPadding: true,
    paddingVertical: 4,
  },
  center: { paddingVertical: 16, alignItems: 'center' },
  empty: {
    marginBottom: 14,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
});
