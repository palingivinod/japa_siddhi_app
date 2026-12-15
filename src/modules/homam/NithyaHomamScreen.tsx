import React, {useCallback, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {TranslationKey} from '../../i18n';
import apiService from '../../services/apiService';
import {getReadCache, READ_TTL_MS, setReadCache} from '../../services/readCache';
import Colors from '../../theme/colors';
import InlineVideoPlayer from '../common/InlineVideoPlayer';
import MenuCard from '../common/MenuCard';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import {fetchHomamUpdates} from './homamUpdates';

/** Bundled at android/app/src/main/res/raw/homam_video.mp4 */
const HOMAM_VIDEO_URI =
  Platform.OS === 'android'
    ? 'android.resource://com.japasiddhi/raw/homam_video'
    : '';

const BENEFITS: {emoji: string; key: TranslationKey}[] = [
  {emoji: '📜', key: 'benefitDailySankalpam'},
  {emoji: '🙏', key: 'benefitSpiritualParticipation'},
  {emoji: '🔔', key: 'benefitPersonalizedReminders'},
];

type EnrollmentState = {
  code: string;
  status: 'Pending' | 'Active' | 'Inactive';
  stage: string;
};

const NithyaHomamScreen = () => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [loading, setLoading] = useState(true);
  const [enrollment, setEnrollment] = useState<EnrollmentState | null>(null);
  const hasEnrollmentRef = useRef(false);
  // Admin messages for this devotee. Both stay 0 for everyone never messaged.
  const [updatesTotal, setUpdatesTotal] = useState(0);
  const [updatesUnread, setUpdatesUnread] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const cached = getReadCache<{enrollment: EnrollmentState | null}>(
        'homam:status',
      );
      if (cached && !hasEnrollmentRef.current) {
        setEnrollment(cached.enrollment);
        hasEnrollmentRef.current = true;
        setLoading(false);
      } else if (hasEnrollmentRef.current) {
        setLoading(false);
      } else {
        setLoading(true);
      }

      const load = async () => {
        let nextEnrollment: EnrollmentState | null = cached?.enrollment ?? null;
        let nextUpdatesTotal = 0;

        try {
          const rows = await fetchHomamUpdates();
          if (active) {
            nextUpdatesTotal = rows.length;
            setUpdatesTotal(rows.length);
            setUpdatesUnread(rows.filter(row => !row.isRead).length);
          }
        } catch {
          // Keep prior counts when offline.
        }

        try {
          const response = await apiService.get('/donations/homam-status');
          if (active) {
            const statusRow = response.data?.data || null;
            let next: EnrollmentState | null = null;
            if (!statusRow?.id) {
              next = null;
            } else {
              const payment = String(
                statusRow.paymentStatus || '',
              ).toUpperCase();
              const orderStatus = String(
                statusRow.orderStatus || '',
              ).toUpperCase();
              if (orderStatus === 'INACTIVE' || orderStatus === 'CANCELLED') {
                next = {
                  code: statusRow.code || `NH${statusRow.id}`,
                  status: 'Inactive',
                  stage: 'Inactive',
                };
              } else if (payment === 'SUCCESS' || orderStatus === 'ACTIVE') {
                next = {
                  code: statusRow.code || `NH${statusRow.id}`,
                  status: 'Active',
                  stage: 'Verified',
                };
              } else {
                next = {
                  code: statusRow.code || `NH${statusRow.id}`,
                  status: 'Pending',
                  stage: 'Pending verification',
                };
              }
            }
            nextEnrollment = next;
            setEnrollment(next);
            hasEnrollmentRef.current = true;
            setReadCache('homam:status', {enrollment: next}, READ_TTL_MS);
          }
        } catch {
          if (active && !hasEnrollmentRef.current) {
            setEnrollment(null);
            nextEnrollment = null;
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }

        // Enrolled + Homam updates → open updates only (never the enroll UI).
        if (
          active &&
          nextEnrollment?.status === 'Active' &&
          nextUpdatesTotal > 0
        ) {
          navigation.replace('HomamUpdates', {source: 'services'});
        }
      };

      void load();
      return () => {
        active = false;
      };
    }, [navigation]),
  );

  return (
    <ScreenLayout title={t('nithyaHomam')} showBack tab="SevaHub">
      <MenuCard
        emoji="🔥"
        title={t('dailySacredHomam')}
        subtitle={t('enrollNithyaHomam')}
      />

      {updatesTotal > 0 ? (
        <>
          <TouchableOpacity
            style={[
              styles.updatesStrip,
              updatesUnread > 0 && styles.updatesStripNew,
            ]}
            activeOpacity={0.85}
            onPress={() =>
              navigation.navigate('HomamUpdates', {source: 'services'})
            }>
            <Text style={styles.updatesStripText}>
              🔔{' '}
              {updatesUnread > 0
                ? t('homamUpdatesStripNew', {count: updatesUnread})
                : t('homamUpdatesStrip')}
            </Text>
            <Text style={styles.updatesStripArrow}>›</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() =>
              navigation.navigate('HomamUpdates', {source: 'services'})
            }>
            <Text style={styles.updatesHint}>
              {t('homamUpdatesHint') ||
                'Please click to see Homam videos and pictures.'}
            </Text>
          </TouchableOpacity>
        </>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && enrollment ? (
        <View style={styles.statusCard}>
          <Text style={styles.statusLabel}>{t('yourEnrollment')}</Text>
          <Text style={styles.statusCode}>{enrollment.code}</Text>
          <Text style={styles.statusMeta}>
            {t(
              enrollment.stage === 'Verified'
                ? 'stageVerified'
                : enrollment.stage === 'Inactive'
                  ? 'stageInactive'
                  : 'stagePendingVerification',
            )}{' '}
            •{' '}
            {t(
              enrollment.status === 'Active'
                ? 'statusActive'
                : enrollment.status === 'Inactive'
                  ? 'statusInactive'
                  : 'statusPending',
            )}
          </Text>
          {enrollment.status === 'Pending' ? (
            <Text style={styles.hint}>{t('homamPendingHint')}</Text>
          ) : null}
          {enrollment.status === 'Inactive' ? (
            <Text style={styles.hint}>{t('homamInactiveHint')}</Text>
          ) : null}
          {enrollment.status === 'Active' ? (
            <Text style={styles.hint}>{t('homamActiveHint')}</Text>
          ) : null}
        </View>
      ) : null}

      {!loading ? (
        <>
          {!enrollment ? (
            <>
              <Text style={styles.section}>{t('benefitsLabel')}</Text>
              {BENEFITS.map(item => (
                <View key={item.key} style={styles.row}>
                  <Text style={styles.benefitEmoji}>{item.emoji}</Text>
                  <Text style={styles.item}>{t(item.key)}</Text>
                </View>
              ))}
            </>
          ) : null}

          <Text style={styles.howTitle}>
            {t('howWeDoHomam') || 'How we do homam'}
          </Text>
          {HOMAM_VIDEO_URI ? (
            <InlineVideoPlayer uri={HOMAM_VIDEO_URI} height={220} />
          ) : (
            <Text style={styles.videoUnavailable}>
              {t('introVideoPlayError') || 'Could not play this video.'}
            </Text>
          )}
        </>
      ) : null}

      {!loading && (!enrollment || enrollment.status === 'Inactive') ? (
        <>
          <View style={styles.gap} />
          <PrimaryButton
            title={enrollment ? 'ENROLL AGAIN' : 'ENROLL NOW'}
            onPress={() => navigation.navigate('HomamEnroll')}
          />
        </>
      ) : null}
    </ScreenLayout>
  );
};

export default NithyaHomamScreen;

const styles = StyleSheet.create({
  center: {paddingVertical: 16, alignItems: 'center'},
  section: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 16,
    lineHeight: 24,
    marginBottom: 10,
    marginTop: 8,
    includeFontPadding: true,
    paddingVertical: 2,
  },
  row: {flexDirection: 'row', alignItems: 'center', marginBottom: 10},
  benefitEmoji: {
    width: 28,
    fontSize: 18,
    lineHeight: 24,
    textAlign: 'center',
    marginRight: 8,
  },
  item: {
    color: Colors.sacredBrown,
    fontWeight: '600',
    fontSize: 15,
    lineHeight: 22,
    includeFontPadding: true,
    paddingVertical: 2,
    flex: 1,
  },
  gap: {height: 20},
  howTitle: {
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 16,
    lineHeight: 24,
    marginTop: 18,
    marginBottom: 10,
    includeFontPadding: true,
  },
  videoUnavailable: {
    color: Colors.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },
  updatesStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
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
  updatesHint: {
    marginTop: 6,
    marginLeft: 4,
    color: Colors.leafGreen,
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 19,
  },
  statusCard: {
    marginTop: 12,
    marginBottom: 8,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
  },
  statusLabel: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 12,
    lineHeight: 18,
    letterSpacing: 0.6,
    includeFontPadding: true,
  },
  statusCode: {
    marginTop: 6,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 20,
    lineHeight: 26,
    includeFontPadding: true,
  },
  statusMeta: {
    marginTop: 4,
    color: Colors.textSecondary,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 20,
    includeFontPadding: true,
  },
  hint: {
    marginTop: 10,
    color: Colors.sacredBrown,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 22,
    includeFontPadding: true,
    paddingVertical: 2,
  },
});
