import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {useFocusEffect, useNavigation} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService, {getApiError} from '../../services/apiService';
import {getStoredUser} from '../../services/session';
import {
  formatSavedAt,
  readOfflineJapaCards,
  saveOfflineJapaCards,
} from '../../services/offlineJapaCards';
import Colors from '../../theme/colors';
import {calcDaysRemaining} from '../../utils/dailyGoal';
import {istIsoDate} from '../../utils/dateUtils';
import {
  dismissLingamAdviceBanner,
  isLingamAdviceBannerDismissed,
  isLingamAdviceNotification,
  lingamAdviceMilestone,
} from '../../utils/lingamAdviceBanner';
import {
  readDailyPlanSnaps,
  resolveMantraDailyTarget,
  writeDailyPlanSnap,
} from '../../utils/mantraDailyPlan';
import PrimaryButton from '../common/PrimaryButton';
import OutlineButton from '../common/OutlineButton';
import ScreenLayout from '../common/ScreenLayout';

type JapaSourceType = 'PERSONAL' | 'COMMUNITY' | 'CHALLENGE' | 'CATALOG';

/** YYYY-MM-DD minus `days` days (calendar math, no time-zone drift). */
const isoDaysBefore = (iso: string, days: number) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
};

export type ActiveJapaItem = {
  id: string;
  /** Shown from the offline copy (no internet). Read-only: no chant, deadline or delete. */
  fromSaved?: boolean;
  goalId?: number;
  challengeId?: number;
  mantraId?: number;
  personalMantraId?: number;
  mantraName: string;
  sourceType: JapaSourceType;
  sourceLabel: string;
  sourceIcon: string;
  targetCount: number;
  completedCount: number;
  remainingCount: number;
  dailyTarget: number;
  /** Saved japas for this goal today (IST) — passed into Chant for fast unlock. */
  todayCompletedCount?: number;
  startDate?: string;
  endDate?: string;
  remainingDays: number;
  progressPercent: number;
  isChallenge?: boolean;
  isCompleted?: boolean;
  /** New Samuhika campaign (admin start/deadline) — no daily-goal flow. */
  isSamuhikaCampaign?: boolean;
  /** Deadline ended with japas left — shown at the bottom, extend/change only. */
  isExpired?: boolean;
  deadlineAt?: string | null;
};

const formatDate = (raw?: string | null) => {
  if (!raw) return '';
  const match = String(raw).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return String(raw);
  return `${match[3]}/${match[2]}/${match[1]}`;
};

const YourJapasScreen = () => {
  const navigation = useNavigation<any>();
  const {t, tt, language} = useLanguage();
  const [japas, setJapas] = useState<ActiveJapaItem[]>([]);
  const [loading, setLoading] = useState(true);
  /** Time of the saved copy shown because there is no internet (null = live data). */
  const [savedAsOf, setSavedAsOf] = useState<number | null>(null);
  /** No internet and no saved copy yet, so say so instead of "no japas". */
  const [noInternetNoSaved, setNoInternetNoSaved] = useState(false);
  /** Counts every load; only the newest load may update the screen. */
  const loadSeqRef = useRef(0);
  /** True while the list is the saved copy (or empty because offline). */
  const needsReloadRef = useRef(false);
  const reconnectBusyRef = useRef(false);
  /** The phone reported "offline" while this screen was open. */
  const offlineSeenRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [lingamBanner, setLingamBanner] = useState<{
    id: string;
    milestone: number;
  } | null>(null);
  const blinkAnim = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    if (!lingamBanner) {
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blinkAnim, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(blinkAnim, {
          toValue: 0.35,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [lingamBanner, blinkAnim]);

  const getSourceBadge = (type: JapaSourceType) => {
    switch (type) {
      case 'PERSONAL':
        return {
          icon: '🕉️',
          label: t('sourceOwnMantra') || 'Antharanga Japa (Own Mantra)',
        };
      case 'COMMUNITY':
        return {
          icon: '👥',
          label: t('sourceCommunity') || 'Samuhika Japa',
        };
      case 'CHALLENGE':
        return {
          icon: '🏆',
          label: t('sourceChallenge') || 'Sankalpa / Challenge Japa',
        };
      default:
        return {
          icon: '',
          label: t('sourceCatalog') || 'Japa Mantra',
        };
    }
  };

  const loadActiveJapas = useCallback(async () => {
    // A slow, older load must never overwrite a newer one (e.g. an offline
    // attempt finishing after the connection came back).
    const seq = ++loadSeqRef.current;
    try {
      const [goalsRes, challengesRes] = await Promise.allSettled([
        apiService.get('/japa-goals'),
        apiService.get('/challenges'),
      ]);

      const items: ActiveJapaItem[] = [];

      // Live responses win. The saved copy is used only for a request that failed.
      const goalsOnline = goalsRes.status === 'fulfilled';
      const challengesOnline = challengesRes.status === 'fulfilled';
      const saved = !goalsOnline || !challengesOnline ? await readOfflineJapaCards() : null;
      if (seq !== loadSeqRef.current) {
        return;
      }
      if (goalsOnline && Array.isArray(goalsRes.value.data?.data)) {
        void saveOfflineJapaCards({goals: goalsRes.value.data.data});
      }
      if (challengesOnline && Array.isArray(challengesRes.value.data?.data)) {
        void saveOfflineJapaCards({challenges: challengesRes.value.data.data});
      }
      const goalsPayload: any[] | null = goalsOnline
        ? goalsRes.value.data?.data ?? []
        : saved?.goals ?? null;
      const challengesPayload: any[] | null = challengesOnline
        ? challengesRes.value.data?.data ?? []
        : saved?.challenges ?? null;
      const goalsFromSaved = !goalsOnline && goalsPayload !== null;
      const challengesFromSaved = !challengesOnline && challengesPayload !== null;
      const showingSaved = goalsFromSaved || challengesFromSaved;
      const savedTimes = [
        goalsFromSaved ? saved?.goalsSavedAt : undefined,
        challengesFromSaved ? saved?.challengesSavedAt : undefined,
      ].filter((value): value is number => typeof value === 'number');
      setSavedAsOf(showingSaved && savedTimes.length ? Math.min(...savedTimes) : null);
      setNoInternetNoSaved(!goalsOnline && !challengesOnline && !showingSaved);

      // 1. Process Japa Goals (Own / Antharanga & Community Goals)
      if (goalsPayload !== null) {
        const rawGoals = goalsPayload;
        // Saved copy: read only. Do not write plan snapshots from stale numbers.
        const planSnaps = await readDailyPlanSnaps();
        const todayIso = istIsoDate();
        const validGoals = rawGoals.filter((goal: any) => {
          const status = String(goal.status || 'ACTIVE').toUpperCase();
          if (status === 'EXPIRED') {
            // Keep expired goals that still have japas left, so the devotee
            // can change the deadline and continue them.
            const expiredNotes = String(goal.notes || '').toLowerCase();
            const isSamuhikaGoal =
              expiredNotes.includes('samuhika') ||
              String(goal.goalName || '').toLowerCase().includes('samuhika');
            // Samuhika deadlines are set by admin, so never revive those here.
            return (
              Boolean(goal.id) &&
              !isSamuhikaGoal &&
              Number(goal.targetCount) > Number(goal.completedCount || 0)
            );
          }
          if (status !== 'ACTIVE') return false;
          // Hide unused signup auto-seed ("Daily Japa" / 10800 / 108) until user sets a real goal
          if (
            Number(goal.targetCount) === 10800 &&
            Number(goal.completedCount || 0) === 0 &&
            Number(goal.dailyTarget || 0) === 108 &&
            String(goal.goalName || '').trim() === 'Daily Japa'
          ) {
            return false;
          }
          // Filter out dummy 10800 auto-goal with 0 chants if user has another active goal for the same mantra
          if (
            Number(goal.targetCount) === 10800 &&
            Number(goal.completedCount || 0) === 0
          ) {
            const hasOtherGoal = rawGoals.some((other: any) => {
              if (other.id === goal.id) return false;
              if (String(other.status || 'ACTIVE').toUpperCase() !== 'ACTIVE')
                return false;
              if (goal.mantraId && other.mantraId === goal.mantraId) return true;
              if (
                goal.personalMantraId &&
                other.personalMantraId === goal.personalMantraId
              )
                return true;
              return false;
            });
            if (hasOtherGoal) return false;
          }
          return true;
        });

        validGoals.forEach((goal: any) => {
          const targetCount = Number(goal.targetCount) || 0;
          const completedCount = Number(goal.completedCount) || 0;
          const remainingDays = calcDaysRemaining(goal.endDate);
          const remainingCount = Math.max(0, targetCount - completedCount);
          const progressPercent =
            targetCount > 0
              ? Math.min(100, Math.round((completedCount / targetCount) * 100))
              : 0;

          const isPersonal =
            goal.mantraType === 'PERSONAL' ||
            Boolean(goal.personalMantraId) ||
            String(goal.goalName || '').toLowerCase().includes('private') ||
            String(goal.goalName || '').toLowerCase().includes('personal') ||
            String(goal.goalName || '').toLowerCase().includes('my japa');

          const notesLower = String(goal.notes || '').toLowerCase();
          const isCommunity =
            !isPersonal &&
            (String(goal.goalName || '').toLowerCase().includes('samuhika') ||
              String(goal.goalName || '').toLowerCase().includes('community') ||
              notesLower.includes('samuhika'));
          // Campaign = notes flag, or mantra has start/deadline, or dailyTarget 0.
          const isSamuhikaCampaign =
            isCommunity &&
            (notesLower.includes('samuhika campaign') ||
              Boolean(String(goal.mantraStartsAt || '').trim()) ||
              Boolean(String(goal.mantraDeadlineAt || '').trim()) ||
              Number(goal.dailyTarget || 0) <= 0);

          let dailyTarget = 0;
          const todayCompletedCount = Number(goal.todayCompletedCount || 0) || 0;
          if (!isSamuhikaCampaign) {
            const plan = resolveMantraDailyTarget({
              today: todayIso,
              endDate: goal.endDate,
              remainingNow: remainingCount,
              doneToday: todayCompletedCount,
              serverTarget: Number(goal.dailyTarget || 0),
              serverPlanDate: goal.dailyPlanDate || goal.daily_plan_date,
              saved: planSnaps[String(goal.id)] || null,
            });
            dailyTarget = plan.target;
            if (!goalsFromSaved) {
              void writeDailyPlanSnap(Number(goal.id), plan.snap);
            }
          }

          let sourceType: JapaSourceType = 'CATALOG';
          let sourceLabel = t('sourceCatalog') || 'Japa Mantra';
          let sourceIcon = '📿';

          if (isPersonal) {
            sourceType = 'PERSONAL';
            sourceLabel = t('sourceOwnMantra') || 'Antharanga Japa (Own Mantra)';
            sourceIcon = '🕉️';
          } else if (isCommunity) {
            sourceType = 'COMMUNITY';
            sourceLabel = t('sourceCommunity') || 'Samuhika Japa';
            sourceIcon = '👥';
          }

          let cleanMantraName = String(goal.mantraName || '').trim();
          if (!cleanMantraName) {
            cleanMantraName = String(goal.goalName || 'My Japa')
              .replace(
                /^(Samuhika Japa|Daily Japa|Private Japa|Personal Japa)\s*·\s*/i,
                '',
              )
              .trim();
          }

          items.push({
            id: `goal-${goal.id}`,
            fromSaved: goalsFromSaved,
            goalId: Number(goal.id),
            mantraId: goal.mantraId ? Number(goal.mantraId) : undefined,
            personalMantraId: goal.personalMantraId
              ? Number(goal.personalMantraId)
              : undefined,
            mantraName: cleanMantraName || 'Personal Mantra',
            sourceType,
            sourceLabel,
            sourceIcon,
            targetCount,
            completedCount,
            remainingCount,
            dailyTarget,
            todayCompletedCount: isSamuhikaCampaign ? 0 : todayCompletedCount,
            startDate: goal.startDate,
            endDate: goal.endDate,
            remainingDays,
            progressPercent,
            isChallenge: false,
            // Expired = status EXPIRED, or deadline is more than 2 days back
            // with japas left (deadline D → expired from D+2). Display only.
            isExpired:
              String(goal.status || '').toUpperCase() === 'EXPIRED' ||
              (!isSamuhikaCampaign &&
                remainingCount > 0 &&
                String(goal.endDate || '').slice(0, 10) !== '' &&
                String(goal.endDate || '').slice(0, 10) <
                  isoDaysBefore(todayIso, 1)),
            isSamuhikaCampaign,
            deadlineAt: isSamuhikaCampaign
              ? goal.endDate || null
              : null,
          });
        });
      }

      // 2. Process Joined Challenges
      if (challengesPayload !== null) {
        const rawChallenges = challengesPayload;
        rawChallenges.forEach((ch: any) => {
          if (!ch.joined) return;

          const targetCount =
            Number(ch.targetValue ?? ch.targetCount ?? ch.target) || 0;
          const completedCount = Number(ch.currentValue ?? 0) || 0;
          const durationDays = Number(ch.durationDays) || 30;
          const remainingDays = ch.endDate
            ? calcDaysRemaining(ch.endDate)
            : durationDays;
          const remainingCount = Math.max(0, targetCount - completedCount);
          const apiPercent = Number(ch.progressPercent);
          const progressPercent =
            Number.isFinite(apiPercent) && apiPercent >= 0
              ? Math.min(100, Math.round(apiPercent))
              : targetCount > 0
                ? Math.min(100, Math.round((completedCount / targetCount) * 100))
                : 0;
          const isCompleted =
            Boolean(ch.completed) ||
            (targetCount > 0 && completedCount >= targetCount);
          const dailyTarget =
            remainingCount <= 0
              ? 0
              : remainingDays <= 1
                ? remainingCount
                : Math.max(1, Math.ceil(remainingCount / remainingDays));

          items.push({
            id: `challenge-${ch.id}`,
            fromSaved: challengesFromSaved,
            challengeId: Number(ch.id),
            mantraName: String(ch.title || ch.mantra || 'Challenge Mantra').trim(),
            sourceType: 'CHALLENGE',
            sourceLabel: t('sourceChallenge') || 'Sankalpa / Challenge Japa',
            sourceIcon: '🏆',
            targetCount,
            completedCount,
            remainingCount,
            dailyTarget,
            startDate: ch.startDate,
            endDate: ch.endDate,
            remainingDays,
            progressPercent: isCompleted ? 100 : progressPercent,
            isChallenge: true,
            isCompleted,
          });
        });
      }

      // Sort by earliest deadline (cards expiring soonest e.g. 2, 3, 4 days left come first)
      items.sort((a, b) => {
        // Expired goals always go to the bottom.
        if (Boolean(a.isExpired) !== Boolean(b.isExpired)) {
          return a.isExpired ? 1 : -1;
        }
        if (a.remainingDays !== b.remainingDays) {
          return a.remainingDays - b.remainingDays;
        }
        if (a.progressPercent !== b.progressPercent) {
          return a.progressPercent - b.progressPercent;
        }
        return a.mantraName.localeCompare(b.mantraName);
      });

      if (seq !== loadSeqRef.current) {
        return;
      }
      setJapas(items);
      // Show the list as soon as goals/challenges are ready — do not wait on
      // the lingam-advice inbox fetch (that was keeping the spinner up).
      setLoading(false);

      // Blinking banner for unread lingam-advice notification (5k / 8k).
      if (!goalsOnline || !challengesOnline) {
        // Offline: skip the inbox check and keep the banner off.
        setLingamBanner(null);
        return;
      }
      try {
        const stored = await getStoredUser();
        const userId = stored?.id || stored?.userId || 'anon';
        const notesRes = await apiService
          .get('/notifications', {params: {limit: 15}})
          .catch(() => null);
        const notes = Array.isArray(notesRes?.data?.data)
          ? notesRes.data.data
          : [];
        if (seq !== loadSeqRef.current) {
          return;
        }
        const advice = notes.find((row: any) => isLingamAdviceNotification(row));
        if (advice) {
          const milestone = lingamAdviceMilestone(advice) || 5000;
          const dismissed = await isLingamAdviceBannerDismissed(
            userId,
            milestone,
          );
          setLingamBanner(
            dismissed
              ? null
              : {id: String(advice.id), milestone},
          );
        } else {
          setLingamBanner(null);
        }
      } catch {
        setLingamBanner(null);
      }
    } catch (error) {
      console.log('Error loading active japas', error);
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [t, language]);

  useFocusEffect(
    useCallback(() => {
      loadActiveJapas();
    }, [loadActiveJapas]),
  );

  needsReloadRef.current = savedAsOf !== null || noInternetNoSaved;

  // When the connection returns while this screen is open, reload the live list
  // (only if we are currently showing the saved copy / "no internet"). This is a
  // read-only reload: the same GETs as pull-to-refresh.
  useFocusEffect(
    useCallback(() => {
      let unsubscribe: (() => void) | undefined;
      try {
        unsubscribe = NetInfo.addEventListener(state => {
          const online =
            state.isConnected === true && state.isInternetReachable !== false;
          if (!online) {
            offlineSeenRef.current = true;
            return;
          }
          // Reload when we are showing the saved copy, or when the phone was
          // offline while a load was still waiting (it may end on the saved copy).
          if (
            !(needsReloadRef.current || offlineSeenRef.current) ||
            reconnectBusyRef.current
          ) {
            return;
          }
          offlineSeenRef.current = false;
          reconnectBusyRef.current = true;
          loadActiveJapas().finally(() => {
            reconnectBusyRef.current = false;
          });
        });
      } catch {
        // No network listener available: pull-to-refresh and re-opening still work.
      }
      return () => {
        unsubscribe?.();
      };
    }, [loadActiveJapas]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadActiveJapas();
    setRefreshing(false);
  };

  const handleChantPress = (item: ActiveJapaItem) => {
    // Saved (offline) cards must never open chant: their counts may be old.
    if (item.fromSaved) {
      return;
    }
    if (item.isChallenge && item.challengeId) {
      if (item.isCompleted) {
        navigation.navigate('ChallengeProgress', {id: item.challengeId});
        return;
      }
      navigation.navigate('Chant', {
        mode: 'community',
        challengeId: item.challengeId,
        goal: item.targetCount,
        initialCount: item.completedCount,
        challengeMantra: item.mantraName,
        resume: true,
        fromHome: false,
      });
      return;
    }

    const isPersonalResume =
      item.sourceType === 'PERSONAL' || Boolean(item.personalMantraId);
    navigation.navigate('Chant', {
      mode: isPersonalResume ? 'private' : 'community',
      // Never pass catalog mantraId for Antharanga — avoids Om Namah Shivaya label.
      mantraId: isPersonalResume ? undefined : item.mantraId,
      personalMantraId: item.personalMantraId,
      privateMantra: isPersonalResume ? item.mantraName : undefined,
      mantraName: item.mantraName,
      goal: item.targetCount,
      initialCount: item.completedCount,
      todayCompletedCount: item.isSamuhikaCampaign
        ? 0
        : Number(item.todayCompletedCount || 0) || 0,
      dailyTarget: item.isSamuhikaCampaign ? 0 : item.dailyTarget,
      japaGoalId: item.goalId,
      resume: true,
      fromHome: false,
      ...(item.isSamuhikaCampaign
        ? {
            samuhika: true,
            samuhikaCampaign: true,
            skipGoalSelect: true,
            deadlineAt: item.deadlineAt || item.endDate || undefined,
          }
        : {}),
    });
  };

  const [deadlineEditId, setDeadlineEditId] = useState<string | null>(null);
  const [deadlineDraft, setDeadlineDraft] = useState('');
  const [savingDeadlineId, setSavingDeadlineId] = useState<string | null>(null);

  /**
   * Goal still ACTIVE, with japas left, and its deadline day has arrived (today)
   * or just passed (inside the 2-day window). Expired goals are handled by
   * `isExpired` and never get the extend control.
   */
  const isDeadlinePassed = (item: ActiveJapaItem) =>
    !item.isChallenge &&
    !item.isSamuhikaCampaign &&
    Boolean(item.goalId) &&
    item.remainingCount > 0 &&
    String(item.endDate || '').slice(0, 10) !== '' &&
    String(item.endDate || '').slice(0, 10) <= istIsoDate();

  const showDeadlineBox = (item: ActiveJapaItem) =>
    Boolean(item.isExpired) || isDeadlinePassed(item);

  const saveDeadline = async (item: ActiveJapaItem) => {
    if (item.fromSaved) {
      return;
    }
    const day = deadlineDraft.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < istIsoDate()) {
      Alert.alert(
        t('alertInvalidDeadline'),
        'Enter a date today or later (YYYY-MM-DD).',
      );
      return;
    }
    setSavingDeadlineId(item.id);
    try {
      await apiService.put(`/japa-goals/${item.goalId}/deadline`, {
        endDate: day,
      });
      setDeadlineEditId(null);
      setDeadlineDraft('');
      await loadActiveJapas();
    } catch (error) {
      Alert.alert(
        t('alertCouldNotChangeDeadline'),
        getApiError(error, 'Could not change the deadline.'),
      );
    } finally {
      setSavingDeadlineId(null);
    }
  };

  const deleteJapa = async (item: ActiveJapaItem) => {
    if (deletingId) {
      return;
    }
    setDeletingId(item.id);
    try {
      if (item.isChallenge && item.challengeId) {
        await apiService.delete(`/challenges/${item.challengeId}/join`);
      } else if (item.goalId) {
        await apiService.delete(`/japa-goals/${item.goalId}`);
      } else {
        return;
      }
      setJapas(current => current.filter(row => row.id !== item.id));
    } catch (error) {
      Alert.alert(t('alertCouldNotDeleteJapa'), getApiError(error, t('deleteJapaFailed')));
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = (item: ActiveJapaItem) => {
    if (item.fromSaved) {
      return;
    }
    if (!item.goalId && !item.challengeId) {
      return;
    }
    Alert.alert(t('deleteJapaTitle'), t('deleteJapaMessage'), [
      {text: t('cancel'), style: 'cancel'},
      {
        text: t('delete'),
        style: 'destructive',
        onPress: () => {
          void deleteJapa(item);
        },
      },
    ]);
  };

  return (
    <ScreenLayout
      title={t('yourJapas') || 'Your Japas'}
      showBack
      tab="JapaHub"
      scroll={false}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[Colors.templeGold]}
          />
        }>
        {lingamBanner ? (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={async () => {
              const stored = await getStoredUser();
              const userId = stored?.id || stored?.userId || 'anon';
              await dismissLingamAdviceBanner(userId, lingamBanner.milestone);
              setLingamBanner(null);
              navigation.navigate('Notifications', {
                highlightId: lingamBanner.id,
              });
            }}>
            <Animated.View
              style={[styles.lingamAdviceBanner, {opacity: blinkAnim}]}>
              <Text style={styles.lingamAdviceBannerText}>
                {lingamBanner.milestone >= 8000
                  ? t('lingamAdviceBanner8k') ||
                    'You have a notification for your 8,000 Japa completion — tap to open'
                  : t('lingamAdviceBanner5k') ||
                    'You have a notification for your 5,000 Japa completion — tap to open'}
              </Text>
            </Animated.View>
          </TouchableOpacity>
        ) : null}

        {/* Top Header Card with Quick Add */}
        <View style={styles.topBanner}>
          <View style={styles.topCopy}>
            <Text style={styles.topTitle}>
              {t('ongoingJapas') || 'Ongoing Japas'}
            </Text>
            <Text style={styles.topSubtitle}>
              {japas.length > 0
                ? (t('japasInProgressCount', {count: japas.length}) ||
                  `${japas.length} ${japas.length === 1 ? 'Japa' : 'Japas'} currently in progress. Select a mantra to continue chanting.`)
                : (t('manageAndChantActive') || 'Manage and chant your active personal and community mantras.')}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.addBtn}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('PrivateJapa')}>
            <Text style={styles.addBtnText}>+ {t('addNewJapa') || 'Add Japa'}</Text>
          </TouchableOpacity>
        </View>

        {savedAsOf ? (
          <View style={styles.offlineBanner}>
            <Text style={styles.offlineBannerText}>
              {t('japaOfflineSavedBanner', {time: formatSavedAt(savedAsOf)})}
            </Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={Colors.templeGold} />
          </View>
        ) : japas.length === 0 && noInternetNoSaved ? (
          /* No internet and nothing saved on this phone yet */
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>
              {t('japaNoInternetTitle')}
            </Text>
            <Text style={styles.emptyDesc}>{t('japaNoInternetDesc')}</Text>
          </View>
        ) : japas.length === 0 ? (
          /* Empty State */
          <View style={styles.emptyCard}>
            <Text style={styles.emptyIcon}>🕉️</Text>
            <Text style={styles.emptyTitle}>
              {t('noActiveJapasTitle') || 'No Ongoing Japas Yet'}
            </Text>
            <Text style={styles.emptyDesc}>
              {t('noActiveJapasDesc') ||
                'You do not have any active japa in progress. Start an Antharanga Japa with your own mantra or join a Samuhika Japa to begin!'}
            </Text>

            <View style={styles.emptyActions}>
              <PrimaryButton
                title={t('startPrivateJapa') || '🕉️ START ANTHARANGA JAPA'}
                onPress={() => navigation.navigate('PrivateJapa')}
              />
              <View style={{height: 10}} />
              <OutlineButton
                title={t('communityJapa') || '👥 JOIN SAMUHIKA JAPA'}
                onPress={() => navigation.navigate('CommunityJapa')}
              />
              <View style={{height: 10}} />
              <OutlineButton
                title={t('joinChallenge') || '🏆 JOIN SPIRITUAL CHALLENGE'}
                onPress={() => navigation.navigate('Challenges')}
              />
            </View>
          </View>
        ) : (
          /* Active Japas List */
          japas.map(item => {
            const isPersonal = item.sourceType === 'PERSONAL';
            const isCommunity = item.sourceType === 'COMMUNITY';
            const isChallenge = item.sourceType === 'CHALLENGE';
            const badge = getSourceBadge(item.sourceType);

            return (
              <View key={item.id} style={styles.japaCard}>
                {/* Header: Source Badge & Remaining Days Badge */}
                <View style={styles.cardHeaderRow}>
                  <View
                    style={[
                      styles.sourceBadge,
                      isPersonal
                        ? styles.sourceBadgePersonal
                        : isCommunity
                          ? styles.sourceBadgeCommunity
                          : isChallenge
                            ? styles.sourceBadgeChallenge
                            : styles.sourceBadgeDefault,
                    ]}>
                    <Text
                      style={[
                        styles.sourceBadgeText,
                        isPersonal
                          ? styles.sourceBadgeTextPersonal
                          : isCommunity
                            ? styles.sourceBadgeTextCommunity
                            : isChallenge
                              ? styles.sourceBadgeTextChallenge
                              : styles.sourceBadgeTextDefault,
                      ]}>
                      {badge.icon ? `${badge.icon} ` : ''}{badge.label}
                    </Text>
                  </View>

                  <View style={styles.daysLeftBadge}>
                    <Text style={styles.daysLeftText}>
                      ⏳ {item.isExpired ? 'Expired' : item.remainingDays === 1
                        ? (t('oneDayLeft') || '1 Day Left')
                        : item.remainingDays >= 900
                          ? (tt('Ongoing') || 'Ongoing')
                          : (t('daysLeftCount', {count: item.remainingDays}) || `${item.remainingDays} Days Left`)}
                    </Text>
                  </View>
                </View>

                {/* Antharanga/own: show stored script as-is (do not re-localize on UI language / update). */}
                <Text style={styles.mantraTitle} numberOfLines={2}>
                  {item.sourceType === 'PERSONAL'
                    ? item.mantraName
                    : tt(item.mantraName)}
                </Text>

                {item.isChallenge || item.isSamuhikaCampaign ? (
                  item.endDate || item.deadlineAt ? (
                    <View style={styles.dailyGoalBox}>
                      <View style={styles.deadlineRight}>
                        <Text style={styles.deadlineTitle}>
                          📅 {t('deadlineLabel') || 'DEADLINE'}
                        </Text>
                        <Text style={styles.deadlineValue}>
                          {formatDate(item.deadlineAt || item.endDate)}
                        </Text>
                      </View>
                    </View>
                  ) : null
                ) : (
                  <View style={styles.dailyGoalBox}>
                    <View style={styles.dailyGoalLeft}>
                      <Text style={styles.dailyGoalTitle}>
                        🎯 {t('dailyGoalLabel') || 'DAILY GOAL'}
                      </Text>
                      <Text style={styles.dailyGoalValue}>
                        {item.dailyTarget.toLocaleString('en-IN')}{' '}
                        <Text style={styles.dailyGoalUnit}>
                          {t('japasPerDay') || 'Japas / day'}
                        </Text>
                      </Text>
                    </View>
                    {item.endDate ? (
                      <View style={styles.deadlineRight}>
                        <Text style={styles.deadlineTitle}>
                          📅 {t('deadlineLabel') || 'DEADLINE'}
                        </Text>
                        <Text style={styles.deadlineValue}>
                          {formatDate(item.endDate)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                )}

                {showDeadlineBox(item) ? (
                  <View style={styles.deadlinePassedBox}>
                    {item.isExpired ? (
                      <View style={styles.expiredInfo}>
                        <Text style={styles.expiredInfoText}>
                          Expired on: {formatDate(item.endDate) || '—'}
                        </Text>
                        <Text style={styles.expiredInfoText}>
                          Chanted before deadline:{' '}
                          {item.completedCount.toLocaleString('en-IN')} of{' '}
                          {item.targetCount.toLocaleString('en-IN')} japas
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.deadlinePassedText}>
                      {item.isExpired
                        ? 'This goal has expired. Your japas are saved.'
                        : String(item.endDate || '').slice(0, 10) === istIsoDate()
                          ? 'Today is the deadline. Extend it or choose a new date, otherwise this goal expires.'
                          : 'The deadline has passed. Extend it or choose a new date, otherwise this goal expires.'}
                    </Text>
                    {item.isExpired || item.fromSaved ? null : deadlineEditId === item.id ? (
                      <>
                        <TextInput
                          style={styles.deadlineInput}
                          value={deadlineDraft}
                          onChangeText={setDeadlineDraft}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={Colors.leafGreen}
                          autoCapitalize="none"
                          keyboardType="numbers-and-punctuation"
                        />
                        <TouchableOpacity
                          style={styles.deadlineSaveBtn}
                          disabled={savingDeadlineId === item.id}
                          onPress={() => saveDeadline(item)}>
                          <Text style={styles.deadlineSaveText}>
                            {savingDeadlineId === item.id
                              ? t('loading')
                              : 'Save deadline'}
                          </Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <TouchableOpacity
                        style={styles.deadlineSaveBtn}
                        onPress={() => {
                          setDeadlineEditId(item.id);
                          setDeadlineDraft('');
                        }}>
                        <Text style={styles.deadlineSaveText}>
                          Change deadline
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}

                {/* Total Progress */}
                <View style={styles.progressSection}>
                  <View style={styles.progressLabelRow}>
                    <Text style={styles.progressText}>
                      {item.targetCount > 0
                        ? t('overallProgressJapas', {
                            completed: item.completedCount.toLocaleString('en-IN'),
                            target: item.targetCount.toLocaleString('en-IN'),
                          }) ||
                          `Overall: ${item.completedCount.toLocaleString('en-IN')} / ${item.targetCount.toLocaleString('en-IN')} Japas`
                        : t('japasCountLabel', {
                            count: item.completedCount.toLocaleString('en-IN'),
                          })}
                    </Text>
                    {item.targetCount > 0 ? (
                      <Text style={styles.progressPercentText}>
                        {item.progressPercent}%
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.progressBarTrack}>
                    <View
                      style={[
                        styles.progressBarFill,
                        {width: `${item.progressPercent}%`},
                      ]}
                    />
                  </View>
                </View>

                {item.fromSaved ? (
                  <Text style={styles.offlineNote}>
                    {t('japaOfflineActionsDisabled')}
                  </Text>
                ) : item.isExpired ? null : item.isCompleted ? (
                  <TouchableOpacity
                    style={[styles.chantBtn, styles.completedBtn]}
                    activeOpacity={0.85}
                    onPress={() => handleChantPress(item)}>
                    <Text style={styles.chantBtnText}>
                      {t('successfullyCompleted') || 'SUCCESSFULLY COMPLETED'}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={styles.chantBtn}
                    activeOpacity={0.85}
                    onPress={() => handleChantPress(item)}>
                    <Text style={styles.chantBtnText}>
                      {t('chantNow') || 'CHANT NOW'}
                    </Text>
                  </TouchableOpacity>
                )}
                {item.fromSaved ? null : (
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    activeOpacity={0.85}
                    disabled={deletingId === item.id}
                    onPress={() => confirmDelete(item)}>
                    <Text style={styles.deleteBtnText}>
                      {deletingId === item.id ? t('loading') : t('delete')}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}

        {/* Bottom Helper Links */}
        {japas.length > 0 ? (
          <View style={styles.bottomSection}>
            <Text style={styles.bottomHint}>
              {t('wantDifferentMantra') || 'Want to chant a different mantra or start a new challenge?'}
            </Text>
            <View style={styles.bottomLinksRow}>
              <TouchableOpacity
                style={styles.bottomLinkChip}
                onPress={() => navigation.navigate('PrivateJapa')}>
                <Text style={styles.bottomLinkText}>🕉️ {t('ownMantra') || 'Own Mantra'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.bottomLinkChip}
                onPress={() => navigation.navigate('CommunityJapa')}>
                <Text style={styles.bottomLinkText}>👥 {t('samuhika') || 'Samuhika'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.bottomLinkChip}
                onPress={() => navigation.navigate('Challenges')}>
                <Text style={styles.bottomLinkText}>🏆 {t('challengesTab') || 'Challenges'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </ScreenLayout>
  );
};

export default YourJapasScreen;

const styles = StyleSheet.create({
  deadlinePassedBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  deadlinePassedText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    marginBottom: 8,
  },
  offlineBanner: {
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E0C58A',
    backgroundColor: '#FFF4DC',
  },
  offlineBannerText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  offlineNote: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    textAlign: 'center',
    marginVertical: 12,
  },
  expiredInfo: {
    marginBottom: 8,
    gap: 2,
  },
  expiredInfoText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
  },
  deadlineInput: {
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: Colors.white,
    color: Colors.sacredBrown,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  deadlineSaveBtn: {
    borderRadius: 10,
    backgroundColor: Colors.templeGold,
    paddingVertical: 10,
    alignItems: 'center',
  },
  deadlineSaveText: {
    color: Colors.white,
    fontWeight: '800',
  },
  flex: {flex: 1},
  scrollContent: {paddingBottom: 36},
  lingamAdviceBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#F59E0B',
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 12,
    marginTop: 2,
  },
  lingamAdviceBannerText: {
    color: '#92400E',
    fontWeight: '800',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  topBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFDF9',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    padding: 14,
    marginBottom: 16,
    marginTop: 4,
    gap: 12,
  },
  topCopy: {
    flex: 1,
  },
  topTitle: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  topSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
    lineHeight: 18,
    includeFontPadding: true,
  },
  addBtn: {
    backgroundColor: Colors.templeGold,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  addBtnText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13,
    lineHeight: 18,
    includeFontPadding: true,
  },
  loadingBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyCard: {
    backgroundColor: Colors.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 24,
    alignItems: 'center',
    marginVertical: 10,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 8,
    textAlign: 'center',
    includeFontPadding: true,
  },
  emptyDesc: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 20,
    includeFontPadding: true,
  },
  emptyActions: {
    width: '100%',
  },
  japaCard: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: {width: 0, height: 3},
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    flexWrap: 'wrap',
    gap: 6,
  },
  sourceBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  sourceBadgePersonal: {
    backgroundColor: '#FEF3C7',
    borderColor: '#D97706',
  },
  sourceBadgeCommunity: {
    backgroundColor: '#E0F2FE',
    borderColor: '#0284C7',
  },
  sourceBadgeChallenge: {
    backgroundColor: '#F3E8FF',
    borderColor: '#9333EA',
  },
  sourceBadgeDefault: {
    backgroundColor: '#F3EEE2',
    borderColor: Colors.templeGold,
  },
  sourceBadgeText: {
    fontSize: 11.5,
    lineHeight: 17,
    fontWeight: '800',
    includeFontPadding: true,
  },
  sourceBadgeTextPersonal: {
    color: '#B45309',
  },
  sourceBadgeTextCommunity: {
    color: '#0369A1',
  },
  sourceBadgeTextChallenge: {
    color: '#7E22CE',
  },
  sourceBadgeTextDefault: {
    color: Colors.sacredBrown,
  },
  daysLeftBadge: {
    backgroundColor: '#F9F6F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  daysLeftText: {
    fontSize: 11.5,
    lineHeight: 17,
    fontWeight: '700',
    color: Colors.textSecondary,
    includeFontPadding: true,
  },
  mantraTitle: {
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 12,
    includeFontPadding: true,
    paddingVertical: 2,
  },
  dailyGoalBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFDF9',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F0E6D2',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  dailyGoalLeft: {
    flex: 1,
  },
  dailyGoalTitle: {
    fontSize: 11,
    lineHeight: 17,
    fontWeight: '800',
    color: Colors.leafGreen,
    letterSpacing: 0.3,
    includeFontPadding: true,
  },
  dailyGoalValue: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginTop: 2,
    includeFontPadding: true,
  },
  dailyGoalUnit: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.textSecondary,
    includeFontPadding: true,
  },
  deadlineRight: {
    alignItems: 'flex-end',
  },
  deadlineTitle: {
    fontSize: 11,
    lineHeight: 17,
    fontWeight: '800',
    color: Colors.textSecondary,
    letterSpacing: 0.3,
    includeFontPadding: true,
  },
  deadlineValue: {
    fontSize: 13.5,
    lineHeight: 22,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginTop: 2,
    includeFontPadding: true,
  },
  progressSection: {
    marginBottom: 14,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressText: {
    fontSize: 12.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  progressPercentText: {
    fontSize: 12.5,
    lineHeight: 20,
    fontWeight: '800',
    color: Colors.leafGreen,
    includeFontPadding: true,
  },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#F0EAE1',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: Colors.templeGold,
    borderRadius: 4,
  },
  deleteBtn: {
    marginTop: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.error,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.white,
  },
  deleteBtnText: {
    color: Colors.error,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    includeFontPadding: true,
  },
  chantBtn: {
    backgroundColor: Colors.templeGold,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedBtn: {
    backgroundColor: Colors.leafGreen,
  },
  chantBtnText: {
    color: Colors.white,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
    includeFontPadding: true,
  },
  bottomSection: {
    marginTop: 10,
    marginBottom: 30,
    alignItems: 'center',
  },
  bottomHint: {
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 10,
    textAlign: 'center',
    includeFontPadding: true,
  },
  bottomLinksRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  bottomLinkChip: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bottomLinkText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '700',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
});
