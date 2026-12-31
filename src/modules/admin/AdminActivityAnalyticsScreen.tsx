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
import {formatAdminDateTime} from './adminDateDisplay';
import {
  Counts,
  EngagementNote,
  emptyPeriods,
  n,
  PeriodBoxes,
  PeriodCounts,
} from './EngagementUi';

type ActivityKey = 'annasantharpana' | 'homam' | 'other';

type PostRow = {
  id: string;
  title: string;
  today: Counts;
  week: Counts;
  all: Counts;
};

type MessageReader = {
  userId: number;
  userCode?: string;
  name: string;
};

type MessageRow = {
  id: number;
  title: string;
  message: string;
  sentAt: string;
  opened: number;
  openedRate: number;
  readers?: MessageReader[];
  readerTotal?: number;
  readersTruncated?: boolean;
};

type TabData = PeriodCounts & {
  posts: PostRow[];
  messages?: MessageRow[];
  devoteesOpened?: number;
};

type Data = Record<ActivityKey, TabData>;

const TABS: Array<{key: ActivityKey; label: string}> = [
  {key: 'annasantharpana', label: 'Anna Santharpana'},
  {key: 'homam', label: 'Homam'},
  {key: 'other', label: 'Other Spiritual'},
];

const emptyTab = (): TabData => ({
  ...emptyPeriods(),
  posts: [],
  messages: [],
  devoteesOpened: 0,
});

const parseCounts = (raw: any): Counts => ({
  opens: Number(raw?.opens || 0),
  members: Number(raw?.members || 0),
});

const parseTab = (raw: any): TabData => {
  const base = emptyTab();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const posts = Array.isArray(raw.posts)
    ? raw.posts.map((row: any) => ({
        id: String(row.id || ''),
        title: String(row.title || 'Post'),
        today: parseCounts(row.today),
        week: parseCounts(row.week),
        all: parseCounts(row.all),
      }))
    : [];
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map((row: any) => ({
        id: Number(row.id || 0),
        title: String(row.title || ''),
        message: String(row.message || ''),
        sentAt: String(row.sentAt || ''),
        opened: Number(row.opened || 0),
        openedRate: Number(row.openedRate || 0),
        readers: Array.isArray(row.readers) ? row.readers : [],
        readerTotal: Number(row.readerTotal || 0),
        readersTruncated: Boolean(row.readersTruncated),
      }))
    : [];
  return {
    today: parseCounts(raw.today),
    week: parseCounts(raw.week),
    all: parseCounts(raw.all),
    posts,
    messages,
    devoteesOpened: Number(raw.devoteesOpened || 0),
  };
};

/** How many members tapped each Home "Our Activities" card — plus per-post split. */
const AdminActivityAnalyticsScreen = () => {
  const [tab, setTab] = useState<ActivityKey>('annasantharpana');
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/analytics/activities');
      const d = response.data?.data || {};
      setData({
        annasantharpana: parseTab(d.annasantharpana),
        homam: parseTab(d.homam),
        other: parseTab(d.other),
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

  const toggleReaders = (id: number) => {
    setExpandedIds(prev => ({...prev, [id]: !prev[id]}));
  };

  const tabData = data?.[tab] || emptyTab();
  const posts = tabData.posts || [];
  const messages = tab === 'annasantharpana' ? tabData.messages || [] : [];

  return (
    <AdminScreenLayout
      title="Daily Activities Analytics"
      tab="AdminDashboard"
      showBack>
      <Text style={styles.heading}>Daily Activities Analytics</Text>
      <Text style={styles.sub}>
        Members who tapped the Anna Santharpana, Homam and Other Spiritual
        Activities cards on Home (each member counted once per period). Under
        each tab: per-post / per-version opens. Anna also lists notification
        message opens.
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
          <PeriodBoxes totals={tabData} />
          <EngagementNote>
            Card totals count Home card taps. Per-post rows count opens of each
            content version (Anna) or feed post (Homam / Other) after the app
            update that records them. Earlier taps stay in totals only. Anna
            notification opens are listed separately below.
          </EngagementNote>

          <Text style={styles.section}>Each post</Text>
          {posts.length === 0 ? (
            <Text style={styles.empty}>
              No posts yet for this tab. Homam / Other list live feed posts
              here; Anna lists the current Home content version. Tap counts
              rise after members open them on an updated app.
            </Text>
          ) : null}
          {posts.map(post => (
            <View key={post.id} style={styles.card}>
              <Text style={styles.cardTitle} numberOfLines={2}>
                {post.title || 'Post'}
              </Text>
              <View style={styles.postPeriods}>
                {(
                  [
                    ['Today', post.today],
                    ['7 days', post.week],
                    ['All', post.all],
                  ] as const
                ).map(([label, counts]) => (
                  <View key={label} style={styles.postCol}>
                    <Text style={styles.postColLabel}>{label}</Text>
                    <Text style={styles.postColValue}>{n(counts.members)}</Text>
                    <Text style={styles.postColSub}>members</Text>
                    <Text style={styles.postColOpens}>
                      {n(counts.opens)} taps
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ))}

          {tab === 'annasantharpana' ? (
            <>
              <Text style={styles.section}>Notification messages</Text>
              {typeof tabData.devoteesOpened === 'number' ? (
                <Text style={styles.msgSummary}>
                  {n(tabData.devoteesOpened)} devotees opened at least one
                  message
                </Text>
              ) : null}
              {messages.length === 0 ? (
                <Text style={styles.empty}>
                  No Anna Santharpana messages sent yet.
                </Text>
              ) : null}
              {messages.map(item => {
                const readers = Array.isArray(item.readers)
                  ? [...item.readers]
                  : [];
                readers.sort((a, b) =>
                  String(a.name || '')
                    .trim()
                    .localeCompare(String(b.name || '').trim(), undefined, {
                      sensitivity: 'base',
                    }),
                );
                const readerTotal = Math.max(
                  Number(item.readerTotal || 0),
                  readers.length,
                  Number(item.opened || 0),
                );
                const showReaders = Boolean(expandedIds[item.id]);
                return (
                  <View key={item.id} style={styles.card}>
                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {item.title || 'Anna Santharpana'}
                    </Text>
                    {item.sentAt ? (
                      <Text style={styles.cardDate}>{formatAdminDateTime(item.sentAt, item.sentAt)} (IST)</Text>
                    ) : null}
                    <Text style={styles.cardMsg} numberOfLines={2}>
                      {item.message}
                    </Text>
                    <View style={styles.msgCols}>
                      <View style={styles.msgCol}>
                        <Text style={styles.postColValue}>{n(item.opened)}</Text>
                        <Text style={styles.postColSub}>Opened</Text>
                      </View>
                      <View style={styles.msgCol}>
                        <Text style={styles.postColValue}>
                          {item.openedRate}%
                        </Text>
                        <Text style={styles.postColSub}>Opened rate</Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      style={styles.readersToggle}
                      activeOpacity={0.75}
                      onPress={() => toggleReaders(item.id)}>
                      <Text style={styles.readersToggleText}>
                        {showReaders
                          ? 'Hide readers ▲'
                          : `Show readers (${n(readerTotal)}) ▼`}
                      </Text>
                    </TouchableOpacity>
                    {showReaders ? (
                      <View style={styles.readersBox}>
                        {readers.length === 0 ? (
                          <Text style={styles.readerEmpty}>
                            No readers yet for this message.
                          </Text>
                        ) : (
                          readers.map(person => {
                            const code = String(person.userCode || '').trim();
                            return (
                              <View
                                key={`${item.id}-${person.userId}`}
                                style={styles.readerRow}>
                                <Text style={styles.readerName}>
                                  {person.name || 'Devotee'}
                                </Text>
                                <Text style={styles.readerMeta}>
                                  {code || `UID ${person.userId}`}
                                </Text>
                              </View>
                            );
                          })
                        )}
                        {item.readersTruncated ? (
                          <Text style={styles.readerMore}>
                            Showing first {n(readers.length)} of{' '}
                            {n(readerTotal)} readers.
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </>
          ) : null}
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
  section: {
    marginTop: 18,
    marginBottom: 8,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  empty: {color: Colors.textSecondary, marginBottom: 8, lineHeight: 20},
  msgSummary: {
    marginBottom: 8,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  cardDate: {
    marginTop: 2,
    fontSize: 12,
    color: Colors.textSecondary,
  },
  cardMsg: {
    marginTop: 4,
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  postPeriods: {flexDirection: 'row', gap: 8, marginTop: 10},
  postCol: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#FBF6EE',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  postColLabel: {fontSize: 11, fontWeight: '700', color: Colors.textSecondary},
  postColValue: {
    marginTop: 2,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  postColSub: {fontSize: 11, color: Colors.textSecondary},
  postColOpens: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  msgCols: {flexDirection: 'row', gap: 12, marginTop: 10},
  msgCol: {flex: 1, alignItems: 'flex-start'},
  readersToggle: {marginTop: 10, paddingVertical: 4},
  readersToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  readersBox: {
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
    paddingTop: 8,
  },
  readerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 4,
  },
  readerName: {flex: 1, fontWeight: '700', color: Colors.sacredBrown},
  readerMeta: {fontSize: 12, color: Colors.textSecondary},
  readerEmpty: {color: Colors.textSecondary, fontSize: 13},
  readerMore: {
    marginTop: 6,
    fontSize: 12,
    color: Colors.textSecondary,
  },
});
