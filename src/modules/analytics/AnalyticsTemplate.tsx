import React, {useCallback, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import ViewShot from 'react-native-view-shot';

import apiService, {getApiError} from '../../services/apiService';
import {useLanguage} from '../../i18n/LanguageContext';
import {TranslationKey} from '../../i18n';
import Colors from '../../theme/colors';
import ApiErrorPanel from '../common/ApiErrorPanel';
import MilestoneProgressCard from '../common/MilestoneProgressCard';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import StatCards from '../common/StatCards';
import TrendChart from '../common/TrendChart';

type Period =
  | 'overview'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'lifetime'
  | 'goals'
  | 'streak';

const CHART_CAPTION: Record<Period, TranslationKey> = {
  overview: 'chartLast12Months',
  daily: 'chartLast7Days',
  weekly: 'chartLast5Weeks',
  monthly: 'chartThisMonthWeeks',
  lifetime: 'chartLast12Months',
  goals: 'chartLast7Days',
  streak: 'chartStreakDays',
};

const BY_MANTRA_CAPTION: Record<Period, TranslationKey> = {
  overview: 'byMantraLifetime',
  daily: 'byMantraToday',
  weekly: 'byMantraWeek',
  monthly: 'byMantraMonth',
  lifetime: 'byMantraLifetime',
  goals: 'byMantraWeek',
  streak: 'byMantraYear',
};

const NEXT: Record<Period, {titleKey: TranslationKey; route: string}> = {
  overview: {titleKey: 'dailyAnalyticsCta', route: 'DailyAnalytics'},
  daily: {titleKey: 'weeklyAnalyticsCta', route: 'WeeklyAnalytics'},
  weekly: {titleKey: 'monthlyAnalyticsCta', route: 'MonthlyAnalytics'},
  monthly: {titleKey: 'lifetimeAnalyticsCta', route: 'LifetimeAnalytics'},
  lifetime: {titleKey: 'goalAnalyticsCta', route: 'GoalAnalytics'},
  goals: {titleKey: 'streakAnalyticsCta', route: 'StreakAnalytics'},
  streak: {titleKey: 'backToJapa', route: 'JapaHub'},
};

/** Shared across Daily/Weekly/Monthly so tabbing screens does not refetch. */
let analyticsCache: {year: number; data: any; at: number} | null = null;
const ANALYTICS_CACHE_MS = 60_000;

const applyAnalyticsPayload = (
  all: any,
  period: Period,
  setters: {
    setData: (value: any) => void;
    setAvailableYears: (years: number[]) => void;
    setSelectedYear: (year: number) => void;
  },
) => {
  const periodData = all[period] || all.overview || {};
  setters.setData({
    ...periodData,
    byMantra: periodData.byMantra || all.byMantra || [],
    milestone: all.milestone || periodData.milestone || null,
  });
  const years =
    periodData.availableYears || all.overview?.availableYears || [];
  if (years && years.length > 0) {
    setters.setAvailableYears(years);
  } else {
    const cur = new Date().getFullYear();
    setters.setAvailableYears([cur, cur - 1, cur - 2]);
  }
  if (periodData.selectedYear) {
    setters.setSelectedYear(periodData.selectedYear);
  }
};

const AnalyticsTemplate = ({
  title,
  period,
}: {
  title: string;
  period: Period;
}) => {
  const navigation = useNavigation<any>();
  const {t} = useLanguage();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedYear, setSelectedYear] = useState<number>(
    new Date().getFullYear(),
  );
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [yearModalVisible, setYearModalVisible] = useState(false);
  const shotRef = useRef<any>(null);
  const [sharing, setSharing] = useState(false);

  const showYearSelector = period === 'overview' || period === 'lifetime';

  const load = useCallback(
    (yearToFetch?: number, force = false) => {
      setError('');
      setRawError(null);
      const targetYear = yearToFetch || selectedYear;
      const cached =
        analyticsCache &&
        analyticsCache.year === targetYear &&
        Date.now() - analyticsCache.at < ANALYTICS_CACHE_MS
          ? analyticsCache.data
          : null;

      if (cached && !force) {
        applyAnalyticsPayload(cached, period, {
          setData,
          setAvailableYears,
          setSelectedYear,
        });
        setLoading(false);
        return;
      }

      setLoading(true);
      apiService
        .get('/japa/analytics', {
          params: targetYear ? {year: targetYear} : undefined,
        })
        .then(response => {
          const all = response.data.data || {};
          analyticsCache = {year: targetYear, data: all, at: Date.now()};
          applyAnalyticsPayload(all, period, {
            setData,
            setAvailableYears,
            setSelectedYear,
          });
        })
        .catch(err => {
          setRawError(err);
          setError(getApiError(err, t('couldNotLoadAnalytics')));
        })
        .finally(() => setLoading(false));
    },
    [period, selectedYear, t],
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleSelectYear = (year: number) => {
    setSelectedYear(year);
    setYearModalVisible(false);
    load(year);
  };

  /** Capture this analytics page (no header, tabs, or Share button) and share it. */
  const shareScreen = async () => {
    if (sharing) {
      return;
    }
    setSharing(true);
    try {
      // Let the Share button leave the layout before the snapshot is taken.
      await new Promise<void>(resolve => setTimeout(() => resolve(), 80));
      const capture = shotRef.current?.capture;
      if (!capture) {
        throw new Error('Capture unavailable');
      }
      const uri = String(await capture());
      const caption = `${title} · Japa Siddhi`;
      if (Platform.OS === 'android' && NativeModules.AppShare?.shareImage) {
        await NativeModules.AppShare.shareImage(uri, caption);
        return;
      }
      await Share.share(
        Platform.OS === 'ios'
          ? {url: uri, message: caption}
          : {title: caption, message: caption, url: uri},
      );
    } catch {
      Alert.alert(t('alertCouldNotShare'), 'Could not share this screen. Please try again.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <ScreenLayout title={title} showBack tab="JapaHub">
      {loading ? <ActivityIndicator color={Colors.templeGold} /> : null}
      {error ? (
        <ApiErrorPanel
          error={error}
          rawError={rawError}
          onRetry={() => load(undefined, true)}
        />
      ) : null}
      {data ? (
        <ViewShot ref={shotRef} options={{format: 'png', quality: 1}}>
        <View>
          <View style={styles.sourceRow}>
            <Text style={styles.source}>{t('updatedFromSavedJapa')}</Text>
            {sharing ? null : (
              <TouchableOpacity
                style={styles.shareButton}
                activeOpacity={0.7}
                onPress={shareScreen}
                accessibilityRole="button"
                accessibilityLabel={t('share')}>
                <Text style={styles.shareButtonText} numberOfLines={1}>
                  {t('share')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
          <MilestoneProgressCard
            milestone={data.milestone}
            onPress={() => navigation.navigate('MilestoneNotifications')}
          />
          <StatCards items={data.stats || []} />

          <View style={styles.trendHeaderRow}>
            <View style={styles.trendHeaderTitles}>
              <Text style={styles.section}>{t('progressTrend')}</Text>
              <Text style={styles.caption}>
                {showYearSelector && selectedYear
                  ? t('chartYearMonths', {year: selectedYear})
                  : t(CHART_CAPTION[period])}
              </Text>
            </View>
            {showYearSelector ? (
              <TouchableOpacity
                style={styles.yearDropdownButton}
                activeOpacity={0.7}
                onPress={() => setYearModalVisible(true)}>
                <Text style={styles.yearDropdownText}>{selectedYear}</Text>
                <Text style={styles.yearDropdownChevron}>▾</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <TrendChart values={data.trend || []} />

          <Text style={styles.section}>{t('byMantra')}</Text>
          <Text style={styles.caption}>{t(BY_MANTRA_CAPTION[period])}</Text>
          {(data.byMantra || []).length ? (
            (data.byMantra as Array<{
              mantraId: number;
              mantraName: string;
              total: number;
            }>).map(item => (
              <View
                key={`${item.mantraId}-${item.mantraName}`}
                style={styles.mantraRow}>
                <Text style={styles.mantraName}>{item.mantraName}</Text>
                <Text style={styles.mantraTotal}>
                  {Number(item.total || 0).toLocaleString()}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.caption}>{t('noSavedJapaByMantra')}</Text>
          )}
          <PrimaryButton
            title={t(NEXT[period].titleKey)}
            onPress={() => navigation.navigate(NEXT[period].route)}
          />

          {showYearSelector ? (
            <Modal
              transparent
              animationType="fade"
              visible={yearModalVisible}
              onRequestClose={() => setYearModalVisible(false)}>
              <TouchableOpacity
                style={styles.modalBackdrop}
                activeOpacity={1}
                onPress={() => setYearModalVisible(false)}>
                <View style={styles.modalSheet}>
                  <Text style={styles.modalTitle}>{t('selectYear')}</Text>
                  <ScrollView bounces={false} style={styles.modalScroll}>
                    {(availableYears.length
                      ? availableYears
                      : [selectedYear, selectedYear - 1, selectedYear - 2]
                    ).map(year => {
                      const active = year === selectedYear;
                      return (
                        <TouchableOpacity
                          key={year}
                          style={[
                            styles.yearOption,
                            active && styles.yearOptionActive,
                          ]}
                          activeOpacity={0.7}
                          onPress={() => handleSelectYear(year)}>
                          <Text
                            style={[
                              styles.yearOptionText,
                              active && styles.yearOptionTextActive,
                            ]}>
                            {year}
                          </Text>
                          {active ? (
                            <Text style={styles.yearTick}>✓</Text>
                          ) : null}
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              </TouchableOpacity>
            </Modal>
          ) : null}
        </View>
        </ViewShot>
      ) : null}
    </ScreenLayout>
  );
};

export default AnalyticsTemplate;

const styles = StyleSheet.create({
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  source: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  shareButton: {
    borderWidth: 1,
    borderColor: Colors.templeGold,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: Colors.white,
  },
  shareButtonText: {
    color: Colors.templeGold,
    fontSize: 12,
    fontWeight: '800',
  },
  trendHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  trendHeaderTitles: {
    flex: 1,
    marginRight: 10,
  },
  yearDropdownButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFDF9',
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 1},
    elevation: 2,
  },
  yearDropdownText: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginRight: 5,
    includeFontPadding: true,
  },
  yearDropdownChevron: {
    fontSize: 15,
    color: Colors.templeGold,
    fontWeight: '900',
  },
  section: {
    color: Colors.leafGreen,
    fontWeight: '800',
    marginBottom: 6,
  },
  caption: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
  },
  mantraRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  mantraName: {
    flex: 1,
    marginRight: 12,
    color: Colors.sacredBrown,
    fontWeight: '700',
  },
  mantraTotal: {
    color: Colors.leafGreen,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  modalSheet: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    paddingVertical: 8,
    maxHeight: '60%',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 4},
    elevation: 5,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  modalScroll: {
    maxHeight: 260,
  },
  yearOption: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#F3EEE2',
  },
  yearOptionActive: {
    backgroundColor: '#FFF8EC',
  },
  yearOptionText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.sacredBrown,
  },
  yearOptionTextActive: {
    color: Colors.templeGold,
    fontWeight: '800',
  },
  yearTick: {
    fontSize: 16,
    color: Colors.templeGold,
    fontWeight: '800',
  },
});

