import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import {useRoute} from '@react-navigation/native';

import {useLanguage} from '../../../i18n/LanguageContext';
import apiService, {getApiError} from '../../../services/apiService';
import {logEngagement} from '../../../services/engagement';
import Colors from '../../../theme/colors';
import {formatIsoDateLabel, topChantersReportIso} from '../../../utils/istDate';
import ScreenLayout from '../../common/ScreenLayout';

type Chanter = {
  rank: number;
  userId: number;
  name: string;
  city: string;
  total: number;
};

const MEDALS: Record<number, string> = {1: '🥇', 2: '🥈', 3: '🥉'};

/** Card colours by rank: gold, silver, bronze, then India-flag and festive tones. */
const CARD_COLORS = [
  '#E3A410',
  '#A9B2BD',
  '#C27A3A',
  '#C9852E',
  '#4E6B21',
  '#1F4E9C',
  '#8B2635',
  '#0F766E',
  '#6B3FA0',
  '#B83280',
];

/** Gold and silver cards use dark text; the rest use white. */
const DARK_TEXT_RANKS = new Set([1, 2]);

/** The report always has 10 places; cards are sized so all 10 fit one screen. */
const SLOTS = 10;
const CARD_GAP = 5;
/** Smallest card that still fits name + city; below this the list scrolls. */
const MIN_CARD_HEIGHT = 44;
const MAX_CARD_HEIGHT = 64;
/** Card height used until the screen has been measured. */
const DEFAULT_CARD_HEIGHT = 52;

/**
 * Top 10 chanters report. Backend picks at 9 PM IST for admin review; users
 * see the list only after admin Publishes. Otherwise: “Not yet updated”.
 */
const TopChantersScreen = () => {
  const {t} = useLanguage();
  const route = useRoute<any>();
  const openLogged = useRef(false);
  const [date, setDate] = useState(topChantersReportIso());
  const [chanters, setChanters] = useState<Chanter[]>([]);
  const [published, setPublished] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [listHeight, setListHeight] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/japa/top-chanters');
      const data = response.data?.data || {};
      const rows: any[] = Array.isArray(data.chanters) ? data.chanters : [];
      const isPublished = Boolean(data.published);
      if (data.date) {
        setDate(String(data.date));
      }
      setPublished(isPublished);
      // Counted once per visit, after the list actually loaded (admin analytics).
      if (!openLogged.current) {
        openLogged.current = true;
        logEngagement(
          'TOP10_OPEN',
          data.date || topChantersReportIso(),
          route.params?.source === 'notification' ? 'notification' : 'home',
        );
      }
      setChanters(
        isPublished
          ? rows.map(row => ({
              rank: Number(row.rank) || 0,
              userId: Number(row.userId) || 0,
              name: String(row.name || '').trim() || '—',
              city: String(row.city || '').trim(),
              total: Number(row.total) || 0,
            }))
          : [],
      );
    } catch (err) {
      setChanters([]);
      setPublished(false);
      setError(getApiError(err, t('topChantersLoadError')));
    } finally {
      setLoading(false);
    }
  }, [t, route.params?.source]);

  useEffect(() => {
    void load();
  }, [load]);

  const onListLayout = (event: LayoutChangeEvent) => {
    const next = Math.floor(event.nativeEvent.layout.height);
    if (next > 0 && next !== listHeight) {
      setListHeight(next);
    }
  };

  // Share the space left under the heading between the 10 cards.
  const cardHeight =
    listHeight > 0
      ? Math.max(
          MIN_CARD_HEIGHT,
          Math.min(
            MAX_CARD_HEIGHT,
            Math.floor((listHeight - CARD_GAP * SLOTS) / SLOTS),
          ),
        )
      : DEFAULT_CARD_HEIGHT;

  return (
    <ScreenLayout title={t('topChantersTitle')} showBack scroll={false}>
      <View style={styles.head}>
        <Text style={styles.headTitle}>🏆 {t('topChantersTitle')}</Text>
        {published ? (
          <Text style={styles.headDate}>{formatIsoDateLabel(date)}</Text>
        ) : null}
        <Text style={styles.headNote}>{t('topChantersNote')}</Text>
      </View>

      <View style={styles.list} onLayout={onListLayout}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.templeGold} />
          </View>
        ) : null}

        {!loading && error ? (
          <View style={styles.center}>
            <Text style={styles.messageText}>{error}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => void load()}
              accessibilityRole="button">
              <Text style={styles.retryText}>↻</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {!loading && !error && !published ? (
          <View style={styles.center}>
            <Text style={styles.messageText}>
              {t('topChantersNotYetUpdated') || 'Not yet updated'}
            </Text>
          </View>
        ) : null}

        {!loading && !error && published && chanters.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.messageText}>{t('topChantersEmpty')}</Text>
          </View>
        ) : null}

        {!loading && !error && published && chanters.length > 0 ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            overScrollMode="never"
            contentContainerStyle={styles.listContent}>
            {chanters.map(item => {
              const dark = DARK_TEXT_RANKS.has(item.rank);
              const textColor = dark ? '#3B2506' : '#FFFFFF';
              const medal = MEDALS[item.rank];
              return (
                <View
                  key={`${item.rank}-${item.userId}`}
                  style={[
                    styles.card,
                    {
                      height: cardHeight,
                      backgroundColor:
                        CARD_COLORS[(item.rank - 1) % CARD_COLORS.length],
                    },
                  ]}>
                  <View
                    style={[styles.rankBox, medal ? styles.rankMedal : null]}>
                    <Text
                      style={[
                        styles.rankText,
                        medal ? styles.rankTextMedal : {color: textColor},
                      ]}>
                      {medal || String(item.rank)}
                    </Text>
                  </View>
                  <View style={styles.who}>
                    <Text
                      style={[styles.nameText, {color: textColor}]}
                      numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.city ? (
                      <Text
                        style={[styles.cityText, {color: textColor}]}
                        numberOfLines={1}>
                        📍 {item.city}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.countBox}>
                    <Text style={[styles.countText, {color: textColor}]}>
                      {item.total.toLocaleString('en-IN')}
                    </Text>
                    <Text style={[styles.countLabel, {color: textColor}]}>
                      {t('topChantersChantsLabel')}
                    </Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
    </ScreenLayout>
  );
};

export default TopChantersScreen;

const styles = StyleSheet.create({
  head: {alignItems: 'center', marginBottom: 6},
  headTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  headDate: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  headNote: {
    marginTop: 1,
    fontSize: 11,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  list: {flex: 1},
  listContent: {paddingBottom: 4, paddingHorizontal: 2},
  center: {paddingVertical: 36, alignItems: 'center'},
  messageText: {
    color: Colors.textSecondary,
    fontSize: 15,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  retryText: {color: Colors.sacredBrown, fontWeight: '800', fontSize: 18},
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: CARD_GAP,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.16,
    shadowRadius: 2,
  },
  rankBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.7)',
    backgroundColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankMedal: {backgroundColor: 'rgba(255,255,255,0.45)'},
  rankText: {fontSize: 14, fontWeight: '800'},
  rankTextMedal: {fontSize: 16},
  who: {flex: 1, marginHorizontal: 10},
  nameText: {fontSize: 14, fontWeight: '800'},
  cityText: {fontSize: 11, marginTop: 0, opacity: 0.92},
  countBox: {alignItems: 'flex-end'},
  countText: {fontSize: 15, fontWeight: '800'},
  countLabel: {fontSize: 10, opacity: 0.92},
});
