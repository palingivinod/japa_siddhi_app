import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import {
  EngagementNote,
  emptyPeriods,
  PeriodBoxes,
  PeriodCounts,
} from './EngagementUi';

type ActivityKey = 'annasantharpana' | 'homam' | 'other';
type Data = Record<ActivityKey, PeriodCounts>;

const TABS: Array<{key: ActivityKey; label: string}> = [
  {key: 'annasantharpana', label: 'Anna Santharpana'},
  {key: 'homam', label: 'Homam'},
  {key: 'other', label: 'Other Spiritual'},
];

/** How many members tapped each Home "Our Activities" card. */
const AdminActivityAnalyticsScreen = () => {
  const [tab, setTab] = useState<ActivityKey>('annasantharpana');
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/analytics/activities');
      const d = response.data?.data || {};
      setData({
        annasantharpana: d.annasantharpana || emptyPeriods(),
        homam: d.homam || emptyPeriods(),
        other: d.other || emptyPeriods(),
      });
    } catch (err) {
      setError(getApiError(err, 'Could not load Daily Activities analytics.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <AdminScreenLayout
      title="Daily Activities Analytics"
      tab="AdminDashboard"
      showBack>
      <Text style={styles.heading}>Daily Activities Analytics</Text>
      <Text style={styles.sub}>
        Members who tapped the Anna Santharpana, Homam and Other Spiritual
        Activities cards on Home (each member counted once per period).
      </Text>

      <View style={styles.tabs}>
        {TABS.map(item => (
          <TouchableOpacity
            key={item.key}
            style={[styles.tab, tab === item.key && styles.tabActive]}
            onPress={() => setTab(item.key)}
            activeOpacity={0.85}>
            <Text
              style={[styles.tabText, tab === item.key && styles.tabTextActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && error ? (
        <TouchableOpacity onPress={() => void load()}>
          <Text style={styles.error}>{error} Tap to retry.</Text>
        </TouchableOpacity>
      ) : null}

      {!loading && data ? (
        <>
          <PeriodBoxes totals={data[tab]} />
          <EngagementNote>
            Counting starts from the app update that records these taps, so
            earlier taps are not included. A tap on a card that has no content
            yet is counted too.
          </EngagementNote>
        </>
      ) : null}
    </AdminScreenLayout>
  );
};

export default AdminActivityAnalyticsScreen;

const styles = StyleSheet.create({
  heading: {fontSize: 26, fontWeight: '800', color: Colors.sacredBrown},
  sub: {marginTop: 6, color: Colors.textSecondary, lineHeight: 20},
  center: {paddingVertical: 30, alignItems: 'center'},
  error: {color: '#B3261E', fontWeight: '700', marginTop: 16},
  tabs: {flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 4},
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
  },
  tabActive: {
    borderColor: Colors.sacredBrown,
    backgroundColor: '#F3E2C6',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  tabTextActive: {color: Colors.sacredBrown, fontWeight: '800'},
});
