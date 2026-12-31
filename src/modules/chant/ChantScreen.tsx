import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';

import {useLanguage} from '../../i18n/LanguageContext';
import apiService, {getApiError} from '../../services/apiService';
import {saveLastChantedJapa} from '../../services/session';
import {
  clearJapaDraft,
  getJapaDraft,
  saveJapaDraft,
} from '../../services/japaDraft';
import {
  playChantBeep,
  preloadChantBeep,
  releaseChantBeep,
} from '../../services/chantBeep';
import Colors from '../../theme/colors';
import {formMessageColor} from '../../theme/formMessage';
import {
  pickMantraGoal,
  readDailyPlanSnaps,
  resolveMantraDailyTarget,
  writeDailyPlanSnap,
} from '../../utils/mantraDailyPlan';
import {istIsoDate} from '../../utils/dateUtils';
import {formatIstDateTime12h} from '../../utils/istTime';
import ApiErrorPanel from '../common/ApiErrorPanel';
import ScreenLayout from '../common/ScreenLayout';

interface Mantra {
  id: number;
  mantraName: string;
  deityName: string;
  transliteration: string;
  defaultJapaCount: number;
}

/** A chip in the count screen: either a listed mantra or the user's own. */
interface ChantMantra {
  key: string;
  id: number;
  name: string;
  own: boolean;
}

const presetChip = (item: Mantra): ChantMantra => ({
  key: `preset:${item.id}`,
  id: item.id,
  name: item.mantraName || item.transliteration,
  own: false,
});

const ownChip = (id: number, name: string): ChantMantra => ({
  key: `own:${id}`,
  id,
  name,
  own: true,
});

const ChantScreen = () => {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const {t, tt} = useLanguage();
  const mode = route.params?.mode === 'private' ? 'private' : 'community';
  /** New Samuhika campaigns only — never Antharanga or legacy Samuhika. */
  const isSamuhikaCampaign = Boolean(
    route.params?.samuhikaCampaign ||
      (route.params?.samuhika &&
        route.params?.skipGoalSelect &&
        (route.params?.deadlineAt || route.params?.startsAt)),
  );
  const [mantras, setMantras] = useState<ChantMantra[]>([]);
  const [selected, setSelected] = useState<ChantMantra | null>(null);
  const [editingMantra, setEditingMantra] = useState(false);
  const [mantraDraft, setMantraDraft] = useState('');
  const [savedTotal, setSavedTotal] = useState(0);
  const [mantraTotals, setMantraTotals] = useState<Record<number, number>>({});
  const [personalTotals, setPersonalTotals] = useState<Record<number, number>>(
    {},
  );
  // Seed from Resume / Continue params so the circle never flashes 0 while draft loads.
  const seededBootCount = Math.max(
    0,
    Number(route.params?.initialCount || route.params?.count || 0),
  );
  const seededPostedCount = Math.max(
    0,
    Number(
      route.params?.postedCount ??
        (route.params?.resume || route.params?.fromHome
          ? seededBootCount
          : 0),
    ),
  );
  const seededTodayCount = Math.max(
    0,
    Number(route.params?.todayCompletedCount || 0),
  );
  const [count, setCount] = useState(seededBootCount);
  const [goal, setGoal] = useState(() => {
    if (isSamuhikaCampaign || route.params?.skipGoalSelect) {
      return Math.max(0, Number(route.params?.goal || 0));
    }
    return Number(route.params?.goal ?? 2000) || 2000;
  });
  const challengeId = Number(route.params?.challengeId || 0);
  const [dailyTarget, setDailyTarget] = useState(
    challengeId || isSamuhikaCampaign
      ? 0
      : Number(route.params?.dailyTarget || 0) || 0,
  );
  /** Japas saved for this goal today, including taps saved during this visit. */
  const [todaySaved, setTodaySaved] = useState(seededTodayCount);
  const [extraBase, setExtraBase] = useState(0);
  const [dailyGoalCompletedShown, setDailyGoalCompletedShown] = useState(false);
  const [showDailyGoalModal, setShowDailyGoalModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [challengeMantra, setChallengeMantra] = useState(
    String(route.params?.challengeMantra || '').trim(),
  );
  const [showMantraPicker, setShowMantraPicker] = useState(false);
  const [hasPracticedMantras, setHasPracticedMantras] = useState(false);
  const ownMantra = String(route.params?.privateMantra || '').trim();
  const personalMantraId =
    Number(route.params?.personalMantraId || 0) || undefined;
  const lastTap = useRef(0);
  const intervals = useRef<number[]>([]);
  const countRef = useRef(seededBootCount);
  const goalRef = useRef(goal);
  const postedCountRef = useRef(
    Math.min(seededPostedCount, seededBootCount),
  );
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  /** Reuse the same clientSaveId until this delta is acknowledged (blocks double credit). */
  const pendingSaveRef = useRef<{key: string; id: string} | null>(null);
  /** Blocks taps/autosave until draft/resume baseline is applied (stops 1.3.0 inflate race). */
  const chantReadyRef = useRef(false);
  const [chantReady, setChantReady] = useState(false);
  const shownMilestonesRef = useRef<Record<number, boolean>>({});
  const selectedRef = useRef<ChantMantra | null>(null);
  const completingRef = useRef(false);
  /** Max japas in one POST — larger deltas are treated as corrupt baseline, not uploaded. */
  const MAX_SESSION_POST = 500;
  const todaySavedRef = useRef(seededTodayCount);
  /** Today's japas already on the account when this visit's extras began. */
  const extraBaseRef = useRef(0);
  const circleReadyRef = useRef(false);
  const leftChantRef = useRef(false);
  const dailyTargetRef = useRef(dailyTarget);
  const matchedGoalIdRef = useRef(0);
  const dailyGoalCompletedShownRef = useRef(false);
  const [annadanamModalTarget, setAnnadanamModalTarget] = useState<number | null>(null);
  const annadanamShownRef = useRef<Record<number, boolean>>({});

  countRef.current = count;
  goalRef.current = goal;
  selectedRef.current = selected;
  dailyTargetRef.current = dailyTarget;
  dailyGoalCompletedShownRef.current = dailyGoalCompletedShown;
  const goalReached = count >= goal && goal > 0;
  const unsavedTaps = Math.max(0, count - postedCountRef.current);
  const todayTotal = todaySaved + unsavedTaps;
  // Extras for the calendar day (resets next day when todayTotal resets).
  const extrasToday =
    dailyTarget > 0 ? Math.max(0, todayTotal - dailyTarget) : 0;
  const pastDailyGoal =
    !challengeId &&
    !isSamuhikaCampaign &&
    dailyTarget > 0 &&
    todayTotal >= dailyTarget;
  // Until daily plan is done: circle = today's japas.
  // After: UI shows "dailyTarget + extrasToday" (not extras alone).
  // Samuhika / challenges: total progress toward the target.
  const circleCount =
    challengeId || isSamuhikaCampaign
      ? count
      : todayTotal;

  const applyMantraTotals = (rows: any[]) => {
    const next: Record<number, number> = {};
    const personal: Record<number, number> = {};
    (rows || []).forEach(item => {
      const ownId = Number(item.personalMantraId || 0);
      if (ownId) {
        personal[ownId] = Number(item.total || 0);
        return;
      }
      next[Number(item.mantraId || 0)] = Number(item.total || 0);
    });
    setMantraTotals(next);
    setPersonalTotals(personal);
    return {presets: next, personal};
  };

  const applyDraftToCount = (draft: {
    count: number;
    postedCount: number;
    goal: number;
  }) => {
    const nextCount = Math.max(0, Number(draft.count) || 0);
    const rawPosted = Math.max(0, Number(draft.postedCount) || 0);
    let nextPosted = Math.min(rawPosted, nextCount);
    // Corrupt / legacy drafts with a huge unposted gap must not re-upload
    // lifetime totals. Treat the gap as already saved.
    if (nextCount - nextPosted > MAX_SESSION_POST) {
      nextPosted = nextCount;
    }
    const watermark = postedCountRef.current;
    // Do not clobber a higher already-posted resume baseline with a smaller draft.
    if (watermark > 0 && nextCount < watermark) {
      setGoal(draft.goal);
      return;
    }
    // Never lower an already-acknowledged posted watermark.
    nextPosted = Math.max(watermark, nextPosted);
    if (nextPosted > nextCount) {
      nextPosted = nextCount;
    }
    setGoal(draft.goal);
    setCount(nextCount);
    countRef.current = nextCount;
    postedCountRef.current = nextPosted;
  };

  const resetSessionCount = () => {
    setCount(0);
    countRef.current = 0;
    postedCountRef.current = 0;
  };

  /** Daily-goal UI from route/server — never touches lifetime postedCount. */
  const applyDailyBaseline = (todayDone: number, target: number) => {
    const done = Math.max(0, Number(todayDone) || 0);
    const plan = Math.max(0, Number(target) || 0);
    todaySavedRef.current = done;
    setTodaySaved(done);
    setDailyTarget(plan);
    dailyTargetRef.current = plan;
    if (plan > 0 && done >= plan) {
      dailyGoalCompletedShownRef.current = true;
      setDailyGoalCompletedShown(true);
    } else {
      dailyGoalCompletedShownRef.current = false;
      setDailyGoalCompletedShown(false);
    }
    const visitToday =
      done + Math.max(0, countRef.current - postedCountRef.current);
    // Extras-circle watermark only. Do NOT raise it to visitToday after the
    // daily goal is met — a late goals/summary refresh was zeroing the extras
    // display mid-sitting even though counts/saves were fine.
    if (plan > 0 && visitToday >= plan) {
      if (extraBaseRef.current < plan) {
        extraBaseRef.current = plan;
        setExtraBase(plan);
      }
    } else {
      extraBaseRef.current = visitToday;
      setExtraBase(visitToday);
    }
    circleReadyRef.current = true;
  };

  /**
   * Raise lifetime watermark from server without re-uploading.
   * Preserves unsaved taps: count = serverCompleted + unsaved.
   */
  const raiseLifetimeFromServer = (
    serverCompleted: number,
    targetGoal: number,
  ) => {
    const server = Math.max(0, Number(serverCompleted) || 0);
    const goalValue = Math.max(0, Number(targetGoal) || 0) || goalRef.current;
    const unsaved = Math.max(0, countRef.current - postedCountRef.current);
    if (server <= postedCountRef.current && countRef.current >= server) {
      if (goalValue > 0) {
        setGoal(goalValue);
      }
      return;
    }
    applyDraftToCount({
      count: Math.max(countRef.current, server + unsaved),
      postedCount: Math.max(postedCountRef.current, server),
      goal: goalValue || goalRef.current,
    });
  };

  const markChantReady = () => {
    // Corrupt lifetime gap must never be treated as unsaved taps.
    const gap = countRef.current - postedCountRef.current;
    if (gap > MAX_SESSION_POST) {
      postedCountRef.current = countRef.current;
    }
    circleReadyRef.current = true;
    chantReadyRef.current = true;
    setChantReady(true);
  };

  const load = async () => {
    setLoading(true);
    chantReadyRef.current = false;
    setChantReady(false);
    setError('');
    setRawError(null);

        const preferredId = Number(route.params?.mantraId || 0);
    const isRecentOnly = Boolean(route.params?.recentOnly);
    const hasTargetedMantra =
      Boolean(ownMantra) ||
      Boolean(personalMantraId) ||
      Boolean(preferredId) ||
      Boolean(challengeId);
    const bootCount = Number(
      route.params?.initialCount || route.params?.count || 0,
    );
    const bootGoal =
      isSamuhikaCampaign || route.params?.skipGoalSelect
        ? Math.max(0, Number(route.params?.goal || 0))
        : Number(route.params?.goal ?? 2000) || 2000;
    const paramGoalId = Number(route.params?.japaGoalId || 0);
    if (paramGoalId) {
      matchedGoalIdRef.current = paramGoalId;
    }

    // Open chant UI immediately when the mantra is already known (Your Japas /
    // challenge / home resume). Supporting APIs refresh in the background.
    // Taps stay blocked until draft/resume baseline is applied (chantReadyRef).
    let preferred: ChantMantra | null = null;
    if (hasTargetedMantra && !isRecentOnly) {
      preferred =
        ownMantra || personalMantraId
          ? ownChip(
              Number(personalMantraId || 0),
              ownMantra ||
                String(route.params?.challengeMantra || '').trim() ||
                'Mantra',
            )
          : preferredId
            ? {
                key: `preset:${preferredId}`,
                id: preferredId,
                name:
                  String(route.params?.mantraName || '').trim() ||
                  String(route.params?.challengeMantra || '').trim() ||
                  'Mantra',
                own: false,
              }
            : {
                key: `challenge:${challengeId}`,
                id: 0,
                name:
                  String(route.params?.challengeMantra || '').trim() ||
                  'Challenge',
                own: false,
              };
      setSelected(preferred);
      setMantras([preferred]);
      setShowMantraPicker(false);

      if (challengeId || isSamuhikaCampaign) {
        applyDraftToCount({
          count: Math.min(bootCount, bootGoal || bootCount),
          postedCount: Math.min(bootCount, bootGoal || bootCount),
          goal: bootGoal,
        });
        applyDailyBaseline(0, 0);
        completingRef.current = false;
      } else {
        // Resume/Continue / GoalSelect: lock lifetime baseline before any tap.
        const resumeBaseline =
          bootCount > 0 &&
          (Boolean(route.params?.resume) || Boolean(route.params?.fromHome));
        if (resumeBaseline) {
          applyDraftToCount({
            count: Math.min(bootCount, bootGoal || bootCount),
            postedCount: Math.min(bootCount, bootGoal || bootCount),
            goal: bootGoal,
          });
        } else if (paramGoalId > 0 || bootCount === 0) {
          // New Antharanga goal (GoalSelect) or zero resume — lock 0/0 watermark.
          applyDraftToCount({
            count: Math.max(0, bootCount),
            postedCount: Math.max(0, bootCount),
            goal: bootGoal,
          });
        } else {
          setGoal(bootGoal);
        }
        applyDailyBaseline(
          Number(route.params?.todayCompletedCount || 0) || 0,
          Number(route.params?.dailyTarget || 0) || 0,
        );
        completingRef.current = false;
      }
      setLoading(false);

      // Local draft only (no network) — then unlock when watermark is safe.
      try {
        const presetDraftId = preferred?.own ? undefined : preferred?.id;
        const ownDraftId = preferred?.own ? preferred.id : undefined;
        const resumeDraft = challengeId
          ? await getJapaDraft(mode, presetDraftId, challengeId, ownDraftId)
          : await getJapaDraft(mode, presetDraftId, undefined, ownDraftId);
        const restore =
          !!resumeDraft &&
          resumeDraft.count > 0 &&
          resumeDraft.count < resumeDraft.goal &&
          (challengeId
            ? Number(resumeDraft.challengeId || 0) === challengeId
            : !resumeDraft.challengeId &&
              (route.params?.resume ||
                route.params?.fromHome ||
                resumeDraft.mode === mode));
        if (restore && resumeDraft) {
          const isSame =
            (preferred.own && resumeDraft.personalMantraId === preferred.id) ||
            (!preferred.own && resumeDraft.mantraId === preferred.id) ||
            Boolean(challengeId);
          if (isSame) {
            applyDraftToCount(resumeDraft);
          }
        }
      } catch {
        // Draft is optional — params baseline is enough.
      }

      const gap = countRef.current - postedCountRef.current;
      const lifetimeLocked =
        challengeId ||
        isSamuhikaCampaign ||
        (Boolean(route.params?.resume) || Boolean(route.params?.fromHome)) ||
        (paramGoalId > 0 && bootCount === 0) ||
        gap <= MAX_SESSION_POST;
      if (lifetimeLocked && preferred) {
        // Seal any remaining unsafe gap before taps.
        if (gap > MAX_SESSION_POST) {
          postedCountRef.current = countRef.current;
        }
        markChantReady();
      }

      // Network refresh in background — never blocks first tap when unlocked.
      void refreshChantSupportApis({
        preferredId,
        personalMantraId,
        preferred,
        hasTargetedMantra,
        isRecentOnly,
        bootCount,
        bootGoal,
        earlyUnlocked: chantReadyRef.current,
      });
      return;
    }

    try {
      await refreshChantSupportApis({
        preferredId,
        personalMantraId,
        preferred: null,
        hasTargetedMantra,
        isRecentOnly,
        bootCount,
        bootGoal,
        earlyUnlocked: false,
      });
    } catch (err: any) {
        setRawError(err);
        setError(getApiError(err, 'Could not load mantras from the API.'));
      const allow = Boolean(selectedRef.current);
      chantReadyRef.current = allow;
      setChantReady(allow);
    } finally {
      setLoading(false);
    }
  };

  const refreshChantSupportApis = async (opts: {
    preferredId: number;
    personalMantraId?: number;
    preferred: ChantMantra | null;
    hasTargetedMantra: boolean;
    isRecentOnly: boolean;
    bootCount: number;
    bootGoal: number;
    earlyUnlocked: boolean;
  }) => {
    let preferred = opts.preferred;
    const preferredId = opts.preferredId;
    const isRecentOnly = opts.isRecentOnly;
    const hasTargetedMantra = opts.hasTargetedMantra;

    const [mantraResponse, summaryResponse, ownResponse, goalsOrChallengeRes] =
      await Promise.all([
        apiService.get('/mantras', {
          params: {
            list: mode === 'private' ? 'antharanga' : 'samuhika',
            ...(preferredId ? {include: preferredId} : {}),
          },
        }),
        apiService.get('/japa/summary'),
        apiService.get('/personal-mantras').catch(() => null),
        challengeId
          ? apiService.get(`/challenges/${challengeId}`).catch(() => null)
          : apiService.get('/japa-goals').catch(() => null),
      ]);
    const presets: Mantra[] = mantraResponse.data.data ?? [];
    const ownRows: any[] = ownResponse?.data?.data ?? [];

    const items: ChantMantra[] = [
      ...presets.map(presetChip),
      ...ownRows
        .filter(row => Number(row?.id || 0) > 0)
        .map(row => ownChip(Number(row.id), String(row.mantraName || ''))),
    ];
    if (ownMantra && !items.some(item => item.own && item.name === ownMantra)) {
      items.push(ownChip(Number(personalMantraId || 0), ownMantra));
    }
    const data = summaryResponse.data.data ?? {};
    const {presets: totals, personal} = applyMantraTotals(data.byMantra || []);

    let listItems = items;
    let hadPrevious = false;
    if (isRecentOnly) {
      const previousDone = items.filter(item => {
        if (item.own) {
          return (
            (personal[item.id] || 0) > 0 ||
            ownRows.some(r => Number(r.id) === item.id)
          );
        }
        return (totals[item.id] || 0) > 0;
      });
      hadPrevious = previousDone.length > 0;
      listItems = hadPrevious ? previousDone : items;
    }
    setHasPracticedMantras(hadPrevious);
    setMantras(listItems);

    const resolvedPreferred =
      (ownMantra &&
        listItems.find(item => item.own && item.name === ownMantra)) ||
      (personalMantraId &&
        listItems.find(item => item.own && item.id === personalMantraId)) ||
      (preferredId &&
        listItems.find(item => !item.own && item.id === preferredId)) ||
      (isRecentOnly
        ? listItems[0] || null
        : mode === 'community' && !hasTargetedMantra
          ? listItems.find(item => !item.own) || listItems[0] || null
          : preferred);

    preferred = resolvedPreferred || preferred;

    if (preferred) {
      setSelected(preferred);
    } else {
      setSelected(current => current ?? null);
    }
    setShowMantraPicker(
      isRecentOnly || (!preferred && mode === 'private' && !hasTargetedMantra),
    );

    let initialCount = Number(
      route.params?.initialCount || route.params?.count || 0,
    );
    let paramGoal = isSamuhikaCampaign
      ? Math.max(0, Number(route.params?.goal || 0))
      : Number(route.params?.goal ?? data.dailyTarget ?? 2000) || 2000;
    let resolvedDailyTarget = 0;
    let resolvedTodayBaseline = 0;

    if (!challengeId && !isSamuhikaCampaign) {
      resolvedDailyTarget = Number(route.params?.dailyTarget || 0);
      resolvedTodayBaseline =
        Number(route.params?.todayCompletedCount || 0) || 0;
      const paramGoalId = Number(route.params?.japaGoalId || 0);
      try {
        const goals: any[] = goalsOrChallengeRes?.data?.data ?? [];
        const match = pickMantraGoal(goals, {
          goalId: paramGoalId,
          personalMantraId,
          mantraId: preferredId,
        });
        if (match) {
          const completed = Number(match.completedCount || 0);
          const target = Number(match.targetCount || 0);
          const remaining = Math.max(0, target - completed);
          resolvedTodayBaseline =
            Number(match.todayCompletedCount || 0) || 0;
          const snaps = await readDailyPlanSnaps();
          const plan = resolveMantraDailyTarget({
            today: istIsoDate(),
            endDate: match.endDate,
            remainingNow: remaining,
            doneToday: resolvedTodayBaseline,
            serverTarget: Number(match.dailyTarget || 0),
            serverPlanDate: match.dailyPlanDate || match.daily_plan_date,
            saved: snaps[String(match.id)] || null,
          });
          resolvedDailyTarget = plan.target;
          matchedGoalIdRef.current = Number(match.id) || 0;
          await writeDailyPlanSnap(Number(match.id), plan.snap);
          paramGoal = target > 0 ? target : paramGoal;
          initialCount = Math.max(initialCount, completed);
        }
      } catch {
        // Keep the daily goal passed in with this mantra.
      }
    } else if (isSamuhikaCampaign) {
      const paramGoalId = Number(route.params?.japaGoalId || 0);
      try {
        const goals: any[] = goalsOrChallengeRes?.data?.data ?? [];
        const match = pickMantraGoal(goals, {
          goalId: paramGoalId,
          personalMantraId,
          mantraId: preferredId,
        });
        if (match) {
          initialCount = Math.max(
            initialCount,
            Number(match.completedCount || 0),
          );
          paramGoal = Math.max(paramGoal, Number(match.targetCount || 0));
          matchedGoalIdRef.current = Number(match.id) || 0;
        }
      } catch {
        // Keep route params.
      }
      resolvedDailyTarget = 0;
      resolvedTodayBaseline = 0;
    } else if (goalsOrChallengeRes?.data?.data) {
      try {
        const challenge = goalsOrChallengeRes.data.data || {};
        paramGoal = Math.max(
          1,
          Number(challenge.targetValue || paramGoal) || paramGoal,
        );
        initialCount = Math.max(
          0,
          Number(challenge.currentValue || initialCount) || 0,
        );
        const mantra =
          String(challenge.mantra || '').trim() ||
          String(challenge.rewardName || '')
            .replace(/\s*Certificate$/i, '')
            .trim();
        if (mantra && mantra.toLowerCase() !== 'certificate') {
          setChallengeMantra(mantra);
          if (preferred && preferred.key.startsWith('challenge:')) {
            const named = {...preferred, name: mantra};
            preferred = named;
            setSelected(named);
          }
        }
      } catch {
        // Fall back to route params.
      }
    }

    // Drain in-flight autosaves before adjusting baselines (anti-bump).
    await saveChainRef.current.catch(() => undefined);

    if (opts.earlyUnlocked) {
      // Already chanting — only raise watermark / refresh daily UI. Never reset.
      raiseLifetimeFromServer(initialCount, paramGoal);
      if (!challengeId && !isSamuhikaCampaign) {
        applyDailyBaseline(
          Math.max(resolvedTodayBaseline, todaySavedRef.current),
          resolvedDailyTarget || dailyTargetRef.current,
        );
      }
    } else {
      applyDailyBaseline(resolvedTodayBaseline, resolvedDailyTarget);

      const presetDraftId = preferred?.own ? undefined : preferred?.id;
      const ownDraftId = preferred?.own ? preferred.id : undefined;
      const resumeDraft = challengeId
        ? await getJapaDraft(mode, presetDraftId, challengeId, ownDraftId)
        : route.params?.fromHome && !preferred
          ? await getJapaDraft()
          : isRecentOnly
            ? null
            : await getJapaDraft(mode, presetDraftId, undefined, ownDraftId);
      const restore =
        !isRecentOnly &&
        !!resumeDraft &&
        resumeDraft.count > 0 &&
        resumeDraft.count < resumeDraft.goal &&
        (challengeId
          ? Number(resumeDraft.challengeId || 0) === challengeId
          : !resumeDraft.challengeId &&
            (route.params?.resume || resumeDraft.mode === mode));
      let active = preferred;
      if (restore && resumeDraft) {
        if (preferred) {
          const isSame =
            (preferred.own && resumeDraft.personalMantraId === preferred.id) ||
            (!preferred.own && resumeDraft.mantraId === preferred.id);
          if (isSame) {
            applyDraftToCount(resumeDraft);
          }
        } else {
          const draftMatch = resumeDraft.personalMantraId
            ? items.find(
                item => item.own && item.id === resumeDraft.personalMantraId,
              )
            : resumeDraft.mantraId
              ? items.find(
                  item => !item.own && item.id === resumeDraft.mantraId,
                )
              : null;
          if (draftMatch) {
            active = draftMatch;
            setSelected(draftMatch);
            setShowMantraPicker(false);
          }
          applyDraftToCount(resumeDraft);
        }
      } else if (challengeId) {
        applyDraftToCount({
          count: Math.min(initialCount, paramGoal),
          postedCount: Math.min(initialCount, paramGoal),
          goal: paramGoal,
        });
        completingRef.current = false;
      } else if (
        initialCount > 0 &&
        (route.params?.resume || route.params?.fromHome)
      ) {
        applyDraftToCount({
          count: initialCount,
          postedCount: initialCount,
          goal: paramGoal,
        });
        completingRef.current = false;
      } else if (!hasTargetedMantra) {
        setGoal(paramGoal);
        completingRef.current = false;
      } else if (!restore) {
        setGoal(paramGoal);
        completingRef.current = false;
      }

      setSavedTotal(
        active?.own
          ? personal[active.id] || 0
          : totals[Number(active?.id || 0)] || 0,
      );
      markChantReady();
    }

    const activeChip = preferred || selectedRef.current;
    if (activeChip) {
      setSavedTotal(
        activeChip.own
          ? personal[activeChip.id] || 0
          : totals[Number(activeChip.id || 0)] || 0,
      );
    }
  };

  useEffect(() => {
    preloadChantBeep();
    load();
    return () => {
      try {
        releaseChantBeep();
      } catch {
        // ignore
      }
    };
  }, [
    route.params?.japaGoalId,
    route.params?.personalMantraId,
    route.params?.mantraId,
    route.params?.privateMantra,
    route.params?.challengeId,
  ]);

  useFocusEffect(
    useCallback(() => {
      setMessage('');
      if (circleReadyRef.current && leftChantRef.current) {
        const visitToday =
          todaySavedRef.current +
          Math.max(0, countRef.current - postedCountRef.current);
        extraBaseRef.current = visitToday;
        setExtraBase(visitToday);
      }
      leftChantRef.current = false;
      return () => {
        leftChantRef.current = true;
      };
    }, []),
  );

  /** Draft ids: presets keyed by mantraId, own mantras by personalMantraId. */
  const draftIds = (chip?: ChantMantra | null) => ({
    mantraId: chip && !chip.own ? chip.id : undefined,
    personalMantraId: chip?.own ? chip.id : undefined,
  });

  const persistDraft = async (nextCount: number, postedCount: number) => {
    const chip = selectedRef.current;
    await saveJapaDraft({
      mode,
      ...draftIds(chip),
      privateMantra: chip?.own ? chip.name : route.params?.privateMantra,
        goal: goalRef.current,
      count: nextCount,
      postedCount,
      japaGoalId: challengeId
        ? undefined
        : matchedGoalIdRef.current ||
          Number(route.params?.japaGoalId || 0) ||
          undefined,
      challengeId: challengeId || undefined,
    });
  };

  const clearDraftFor = async (chip?: ChantMantra | null) => {
    const ids = draftIds(chip);
    await clearJapaDraft(
      mode,
      ids.mantraId,
      challengeId || undefined,
      ids.personalMantraId,
    );
  };

  const beginEditMantra = () => {
    if (!selected?.own) {
      return;
    }
    setMantraDraft(selected.name);
    setEditingMantra(true);
  };

  const saveMantraName = async () => {
    const next = mantraDraft.trim().slice(0, 250);
    const chip = selected;
    if (!chip?.own) {
      setEditingMantra(false);
      return;
    }
    if (next.length < 2) {
      Alert.alert(t('alertMantraNameRequired'), t('enterMantraName') || 'Enter the mantra name.');
      return;
    }
    if (next === chip.name) {
      setEditingMantra(false);
      return;
    }
    try {
      if (chip.id > 0) {
        await apiService.put(`/personal-mantras/${chip.id}`, {mantraName: next});
      }
      const updated = {...chip, name: next};
      setSelected(updated);
      setMantras(list =>
        list.map(item => (item.key === chip.key ? updated : item)),
      );
      navigation.setParams({privateMantra: next});
      setEditingMantra(false);
    } catch (error) {
      Alert.alert(
        t('alertCouldNotUpdateMantra'),
        getApiError(error, 'Could not update the mantra name.'),
      );
    }
  };

  const selectMantra = async (item: ChantMantra) => {
    setShowMantraPicker(false);
    if (countRef.current > 0) {
      await persistDraft(countRef.current, postedCountRef.current);
    }
    navigation.navigate('GoalSelect', {
      mode: item.own ? 'private' : 'community',
      mantraId: item.own ? undefined : item.id,
      personalMantraId: item.own ? item.id : undefined,
      privateMantra: item.name,
    });
  };

  const afterSessionSaved = (
    data: any,
    fallbackCount: number,
    options?: {completed?: boolean; resetCount?: boolean},
  ) => {
    const userTotal = Number(data?.userTotal ?? savedTotal + fallbackCount);
    const savedCount = Number(data?.count ?? fallbackCount);
    if (data?.annadanamMilestone && Number(data.annadanamMilestone) > 0) {
      const aTarget = Number(data.annadanamMilestone);
      if (!annadanamShownRef.current[aTarget]) {
        annadanamShownRef.current[aTarget] = true;
        setAnnadanamModalTarget(aTarget);
      }
    }
    if (data?.annadanamMilestone && Number(data.annadanamMilestone) > 0) {
      const aTarget = Number(data.annadanamMilestone);
      if (!annadanamShownRef.current[aTarget]) {
        annadanamShownRef.current[aTarget] = true;
        setAnnadanamModalTarget(aTarget);
      }
    }
    const reached = (data?.milestonesReached || []).filter(
      (level: unknown) => Number(level) > 0,
    );
    const chip = selectedRef.current;
    const chipId = Number(chip?.id || 0);
    // Only newly posted japas — never the full session watermark (avoids bump).
    const added = Math.max(0, Number(fallbackCount || 0));
    if (added > 0) {
      const bump = (prev: Record<number, number>) => {
        const nextTotal = Number(prev[chipId] || savedTotal || 0) + added;
        setSavedTotal(nextTotal);
        return chipId ? {...prev, [chipId]: nextTotal} : prev;
      };
      if (chip?.own) {
        setPersonalTotals(bump);
      } else {
        setMantraTotals(bump);
      }
      // Keep today baseline in sync for Progress seed (same as autosave path).
      if (!challengeId) {
        const nextSaved = todaySavedRef.current + added;
        todaySavedRef.current = nextSaved;
        setTodaySaved(nextSaved);
        const lockedGoalId =
          matchedGoalIdRef.current || Number(route.params?.japaGoalId || 0);
        if (lockedGoalId && dailyTargetRef.current > 0) {
          void writeDailyPlanSnap(lockedGoalId, {
            date: istIsoDate(),
            target: dailyTargetRef.current,
            counted: nextSaved,
          });
        }
      }
    }
    if (options?.resetCount) {
      setCount(0);
      countRef.current = 0;
    }
    // Today's plan stays as it was at the start of the day. The next
    // calendar day recomputes it from the japas still left.
    setMessage(
      added > 0
        ? `Saved ${savedCount.toLocaleString()} japas to your account.`
        : 'These japas are already saved.',
    );

    const lockedGoalForSave =
      matchedGoalIdRef.current || Number(route.params?.japaGoalId || 0) || undefined;
    // Persist most recently chanted & saved mantra
    void saveLastChantedJapa({
      goalId: challengeId ? undefined : lockedGoalForSave,
      challengeId: challengeId || undefined,
      mantraId: chip?.own ? undefined : chip?.id,
      personalMantraId: chip?.own ? chip.id : undefined,
      mantraName:
        chip?.name || route.params?.privateMantra || route.params?.challengeMantra,
      mantraType: chip?.own ? 'PERSONAL' : 'DEFAULT',
      mode,
      timestamp: Date.now(),
    });
    const progressDaily =
      dailyTargetRef.current > 0 ? dailyTargetRef.current : goal;
    const goProgress = () =>
      navigation.navigate('JapaProgress', {
        count: userTotal,
        goal: progressDaily,
        dailyTarget: progressDaily,
        todayCount: todaySavedRef.current,
        sessionCount: added > 0 ? added : Number(savedCount || 0),
        completed: options?.completed,
        japaGoalId: challengeId ? undefined : lockedGoalForSave,
        mantraName:
          chip?.name ||
          route.params?.privateMantra ||
          route.params?.challengeMantra,
      });
    const goGoalComplete = () =>
      navigation.replace('JapaGoalComplete', {
        count: Math.max(savedCount, countRef.current, goal),
        goal: goalRef.current,
        mode,
        mantraId: chip?.own ? undefined : chip?.id,
        privateMantra: chip?.own ? chip.name : route.params?.privateMantra,
        personalMantraId: chip?.own ? chip.id : undefined,
        japaGoalId:
          matchedGoalIdRef.current ||
          Number(route.params?.japaGoalId || 0) ||
          undefined,
        userTotal,
      });
    if (challengeId) {
      const update = (data?.challengeUpdates || []).find(
        (row: any) => Number(row.challengeId) === challengeId,
      );
      const challengeDone =
        Boolean(update?.completed) ||
        (options?.completed && countRef.current >= goalRef.current);
      if (challengeDone) {
        navigation.replace('ChallengeComplete', {
          id: challengeId,
          count: Number(update?.currentValue || countRef.current || goal),
          goal: goalRef.current,
          mode,
          mantraId: chip?.own ? undefined : chip?.id,
          privateMantra: route.params?.privateMantra,
        });
        return;
      }
      navigation.replace('ChallengeProgress', {id: challengeId});
      return;
    }
    if (options?.completed) {
      if (isSamuhikaCampaign) {
        const mantraLabel =
          chip?.name ||
          route.params?.mantraName ||
          route.params?.challengeMantra ||
          'mantra';
        Alert.alert(
          t('samuhikaCompleteTitle'),
          t('samuhikaCompleteBody', {mantra: mantraLabel}),
          [
            {
              text: t('ok') || 'OK',
              onPress: () =>
                navigation.navigate('CommunityJapa', {
                  categoryCode: route.params?.categoryCode,
                }),
            },
          ],
        );
        return;
      }
      if (reached.length) {
        const highest = Math.max(
          ...reached.map((level: number) => Number(level)),
        );
        Alert.alert(
          t('milestoneReachedTitle'),
          t('milestoneReachedBody', {count: highest.toLocaleString()}),
          [
            {text: t('ok'), style: 'cancel', onPress: goGoalComplete},
            {
              text: t('viewMilestone'),
              onPress: () => navigation.navigate('MilestoneNotifications'),
            },
          ],
        );
        return;
      }
      goGoalComplete();
      return;
    }
    if (reached.length) {
      const highest = Math.max(...reached.map((level: number) => Number(level)));
      Alert.alert(
        t('milestoneReachedTitle'),
        t('milestoneReachedBody', {count: highest.toLocaleString()}),
        [
          {text: t('ok'), style: 'cancel', onPress: goProgress},
          {
            text: t('viewMilestone'),
            onPress: () => navigation.navigate('MilestoneNotifications'),
          },
        ],
      );
      return;
    }
    goProgress();
  };

  const sessionRemarks = () => {
    if (challengeId) {
      return `Challenge:${challengeId}`;
    }
    const chip = selectedRef.current;
    if (chip?.own) {
      return `My Japa · ${chip.name.slice(0, 250)}`;
    }
    return undefined;
  };

  /** Own-mantra japa is stored as PERSONAL; listed mantras stay DEFAULT. */
  const sessionMantraFields = () => {
    const chip = selectedRef.current;
    return chip?.own
      ? {mantraType: 'PERSONAL' as const, personalMantraId: chip.id}
      : {mantraType: 'DEFAULT' as const, mantraId: chip?.id};
  };

  const rememberAutoSave = (data: any, added: number) => {
    const chip = selectedRef.current;
    const chipId = Number(chip?.id || 0);
    setSavedTotal(prev => Number(data?.userTotal ?? prev + added));
    const bump = (prev: Record<number, number>) => {
      if (!chipId) {
        return prev;
      }
      return {...prev, [chipId]: Number(prev[chipId] || 0) + added};
    };
    if (chip?.own) {
      setPersonalTotals(bump);
    } else {
      setMantraTotals(bump);
    }
    if (!challengeId && added > 0) {
      const nextSaved = todaySavedRef.current + added;
      todaySavedRef.current = nextSaved;
      setTodaySaved(nextSaved);
      const lockedGoalId = matchedGoalIdRef.current || Number(route.params?.japaGoalId || 0);
      if (lockedGoalId && dailyTargetRef.current > 0) {
        void writeDailyPlanSnap(lockedGoalId, {
          date: istIsoDate(),
          target: dailyTargetRef.current,
          counted: nextSaved,
        });
      }
      const unsaved = Math.max(0, countRef.current - postedCountRef.current);
      const plan = dailyTargetRef.current;
      if (plan > 0 && nextSaved + unsaved >= plan) {
        dailyGoalCompletedShownRef.current = true;
        setDailyGoalCompletedShown(true);
      }
    }
    void saveLastChantedJapa({
      goalId: challengeId
        ? undefined
        : matchedGoalIdRef.current ||
          Number(route.params?.japaGoalId || 0) ||
          undefined,
      challengeId: challengeId || undefined,
      mantraId: chip?.own ? undefined : chip?.id,
      personalMantraId: chip?.own ? chip.id : undefined,
      mantraName:
        chip?.name || route.params?.privateMantra || route.params?.challengeMantra,
      mantraType: chip?.own ? 'PERSONAL' : 'DEFAULT',
      mode,
      timestamp: Date.now(),
    });
    const reached = (data?.milestonesReached || [])
      .map((level: unknown) => Number(level))
      .filter(
        (level: number) => level > 0 && !shownMilestonesRef.current[level],
      );
    reached.forEach((level: number) => {
      shownMilestonesRef.current[level] = true;
    });
    if (!reached.length) {
      return;
    }
    const highest = Math.max(...reached);
    Alert.alert(
      t('milestoneReachedTitle'),
      t('milestoneReachedBody', {count: highest.toLocaleString()}),
      [
        {text: t('ok'), style: 'cancel'},
        {
          text: t('viewMilestone'),
          onPress: () => navigation.navigate('MilestoneNotifications'),
        },
      ],
    );
  };

  const makeClientSaveId = (posted: number, delta: number) => {
    const key = `${posted}:${delta}`;
    if (pendingSaveRef.current?.key === key) {
      return pendingSaveRef.current.id;
    }
    const id = `cs_${posted}_${delta}_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    pendingSaveRef.current = {key, id};
    return id;
  };

  const flushUnsavedTaps = async () => {
    if (!chantReadyRef.current) {
      return;
    }
    const target = countRef.current;
    const posted = postedCountRef.current;
    const rawDelta = target - posted;
    if (rawDelta < 1 || !selectedRef.current) {
      return;
    }
    if (goalRef.current > 0 && target >= goalRef.current) {
      return;
    }
    // Lifetime-sized gaps are the inflate bug signature — never upload them.
    if (rawDelta > MAX_SESSION_POST) {
      postedCountRef.current = Math.max(postedCountRef.current, target);
      await persistDraft(countRef.current, postedCountRef.current);
      return;
    }
    const delta = rawDelta;
    const clientSaveId = makeClientSaveId(posted, delta);
    try {
      const response = await apiService.post('/japa/session', {
        ...sessionMantraFields(),
        chantMode: 'TAP',
        sessionCount: delta,
        durationSeconds: Math.max(delta * 2, 1),
        japaGoalId: challengeId
          ? undefined
          : matchedGoalIdRef.current ||
            Number(route.params?.japaGoalId || 0) ||
            undefined,
        challengeId: challengeId || undefined,
        remarks: sessionRemarks(),
        clientSaveId,
      });
      // Never move postedCount backwards if resume/draft advanced it during await.
      postedCountRef.current = Math.max(postedCountRef.current, posted + delta);
      if (pendingSaveRef.current?.id === clientSaveId) {
        pendingSaveRef.current = null;
      }
      await persistDraft(countRef.current, postedCountRef.current);
      // Duplicate ACK = already credited — do not bump local today again.
      const credited = response.data?.data?.duplicate ? 0 : delta;
      rememberAutoSave(response.data?.data, credited);
      // Clear rare offline warning once auto-save works again.
      setMessage(current =>
        /auto-save could not save/i.test(current) ? '' : current,
      );
    } catch {
      await persistDraft(countRef.current, postedCountRef.current);
      setMessage(
        t('autoSaveFailedNote') ||
          'Auto-save could not save right now. Press Save Session to save your progress.',
      );
    }
  };

  const enqueueAutoSave = () => {
    if (!chantReadyRef.current) {
      return;
    }
    saveChainRef.current = saveChainRef.current
      .catch(() => undefined)
      .then(() => flushUnsavedTaps());
  };

  const finishGoal = async (sessionCount: number) => {
    await saveChainRef.current.catch(() => undefined);
    if (completingRef.current || sessionCount < 1) {
      return;
    }
    completingRef.current = true;
    setSaving(true);
    setMessage('Goal reached. Saving your session...');
    try {
      if (!selected) {
        setMessage('Select a mantra, then save your completed goal.');
        completingRef.current = false;
        return;
      }
      const remaining = Math.max(sessionCount - postedCountRef.current, 0);
      if (remaining < 1) {
        // Already autosaved — do not re-add sessionCount (that caused local bumps).
        await clearDraftFor(selectedRef.current);
        afterSessionSaved(
          {userTotal: savedTotal, count: 0},
          0,
          {completed: true},
        );
        return;
      }
      if (remaining > MAX_SESSION_POST) {
        // Corrupt baseline — mark posted and finish without a huge INSERT.
        postedCountRef.current = sessionCount;
        await clearDraftFor(selectedRef.current);
        afterSessionSaved(
          {userTotal: savedTotal, count: sessionCount},
          0,
          {completed: true},
        );
        return;
      }
      const postedBefore = Math.max(0, sessionCount - remaining);
      const clientSaveId = makeClientSaveId(postedBefore, remaining);
      const response = await apiService.post('/japa/session', {
        ...sessionMantraFields(),
        chantMode: 'TAP',
        sessionCount: remaining,
        durationSeconds: Math.max(remaining * 2, 1),
        japaGoalId: challengeId
          ? undefined
          : matchedGoalIdRef.current ||
            Number(route.params?.japaGoalId || 0) ||
            undefined,
        challengeId: challengeId || undefined,
        remarks: sessionRemarks(),
        clientSaveId,
      });
      postedCountRef.current = Math.max(postedCountRef.current, sessionCount);
      if (pendingSaveRef.current?.id === clientSaveId) {
        pendingSaveRef.current = null;
      }
      await clearDraftFor(selectedRef.current);
      afterSessionSaved(
        response.data.data,
        response.data?.data?.duplicate ? 0 : remaining,
        {completed: true},
      );
    } catch (err: any) {
      completingRef.current = false;
      await persistDraft(countRef.current, postedCountRef.current);
      setMessage(
        err?.response?.data?.message ??
          'Could not save the completed session. Try Save Session again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const tapChant = () => {
    if (completingRef.current || goalReached) {
      return;
    }
    if (!chantReadyRef.current) {
      setMessage(t('pleaseWait') || 'Please wait…');
      return;
    }
    if (mode === 'private' && !selected) {
      setShowMantraPicker(true);
      setMessage(t('chooseOneMantra'));
      return;
    }
    const now = Date.now();
    if (lastTap.current) {
      const delta = now - lastTap.current;
      // One counted tap every 1 second.
      if (delta < 1000) {
        return;
      }
      const reference = Number(route.params?.durationMs || 0);
      const average =
        intervals.current.length >= 3
          ? intervals.current.reduce((sum, item) => sum + item, 0) /
            intervals.current.length
          : reference;
      // Soft pace hint only after we have a stable average; never hard-block early taps.
      if (
        intervals.current.length >= 5 &&
        average > 0 &&
        delta < average * 0.35
      ) {
        setMessage(
          t('slowDownChantPace') ||
            'Slow down a little to match your chanting pace.',
        );
        lastTap.current = now;
        return;
      }
      if (intervals.current.length < 12 && delta < 10000) {
        intervals.current = [...intervals.current, delta];
      }
    }
    lastTap.current = now;
    const next = countRef.current + 1;
    countRef.current = next;
    setCount(next);
    setMessage('');
    try {
      playChantBeep();
    } catch {
      // Beep must never crash chant counting.
    }
    if (next >= goalRef.current) {
      void finishGoal(next);
      return;
    }
    enqueueAutoSave();
    const effectiveDaily = dailyTargetRef.current;
    const todayTotal =
      todaySavedRef.current + Math.max(0, next - postedCountRef.current);
    if (
      !challengeId &&
      !isSamuhikaCampaign &&
      effectiveDaily > 0 &&
      effectiveDaily < goalRef.current &&
      !dailyGoalCompletedShownRef.current &&
      todayTotal >= effectiveDaily
    ) {
      dailyGoalCompletedShownRef.current = true;
      setDailyGoalCompletedShown(true);
      setShowDailyGoalModal(true);
      // Short pulse so devotee feels daily goal completion while chanting.
      try {
        Vibration.vibrate([0, 220, 120, 220]);
      } catch {
        // Vibration is optional — never block chanting.
      }
    }
  };

  const saveSession = async () => {
    if (!chantReadyRef.current) {
      setMessage(t('pleaseWait') || 'Please wait…');
      return;
    }
    if (count < 1) {
      setMessage('Tap to count chant before saving.');
      return;
    }
    if (count >= goal) {
      await finishGoal(count);
      return;
    }
    if (!selected) {
      setMessage('Select a mantra, then save your session.');
      return;
    }
    setSaving(true);
    setMessage('');
    saveChainRef.current = saveChainRef.current
      .catch(() => undefined)
      .then(async () => {
        try {
          const posted = postedCountRef.current;
          const rawDelta = Math.max(countRef.current - posted, 0);
          if (rawDelta > MAX_SESSION_POST) {
            postedCountRef.current = Math.max(
              postedCountRef.current,
              countRef.current,
            );
            await persistDraft(countRef.current, postedCountRef.current);
            afterSessionSaved(
              {userTotal: savedTotal, count: countRef.current},
              0,
            );
            return;
          }
          const delta = rawDelta;
          if (delta > 0) {
            const clientSaveId = makeClientSaveId(posted, delta);
      const response = await apiService.post('/japa/session', {
              ...sessionMantraFields(),
        chantMode: 'TAP',
              sessionCount: delta,
              durationSeconds: Math.max(delta * 2, 1),
              japaGoalId: challengeId
                ? undefined
                : matchedGoalIdRef.current ||
                  Number(route.params?.japaGoalId || 0) ||
                  undefined,
              challengeId: challengeId || undefined,
              remarks: sessionRemarks(),
              clientSaveId,
            });
            postedCountRef.current = Math.max(
              postedCountRef.current,
              posted + delta,
            );
            if (pendingSaveRef.current?.id === clientSaveId) {
              pendingSaveRef.current = null;
            }
            // todaySaved / totals bump happens inside afterSessionSaved (single place).
            await persistDraft(countRef.current, postedCountRef.current);
            afterSessionSaved(
              response.data.data,
              response.data?.data?.duplicate ? 0 : delta,
            );
          } else {
            await persistDraft(countRef.current, postedCountRef.current);
            afterSessionSaved(
              {userTotal: savedTotal, count: countRef.current},
              0,
            );
          }
    } catch (err: any) {
      setMessage(
        err?.response?.data?.message ??
          'Could not save the session. Check your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
      });
  };

  // Preset mantra names live in the dictionary, so they follow the chosen
  // language. A devotee's own mantra is always shown exactly as they typed it.
  const mantraLabel = (item: ChantMantra) =>
    item.own ? item.name : tt(item.name);

  if (loading) {
    return (
      <ScreenLayout title={t('japaChanting') || 'Japa Chanting'} showBack tab="JapaHub">
        <ActivityIndicator color={Colors.templeGold} />
        <Modal
        visible={Boolean(annadanamModalTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setAnnadanamModalTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, styles.annadanamCelebrationCard]}>
            <View style={styles.annadanamCelebrationIconsCircle}>
              <Text style={styles.annadanamCelebrationIcons}>🎉 🍲 🕉️</Text>
            </View>
            <Text style={styles.annadanamCelebrationTitle}>
              Sacred Milestone Reached! 🙏
            </Text>
            <Text style={styles.annadanamCelebrationMessage}>
              {t('annadanamMilestonePrompt', {
                count: (annadanamModalTarget || 5000).toLocaleString('en-IN'),
              }) ||
                `Congratulations! You have completed ${(annadanamModalTarget || 5000).toLocaleString('en-IN')} sacred Japas. On this blessed occasion, would you like to dedicate your sadhana by offering Anna Santharpana (Food Donation) for devotees and seekers? Try to offer for at least 2 persons.`}
            </Text>

            <TouchableOpacity
              style={styles.annadanamCelebrationYesBtn}
              activeOpacity={0.85}
              onPress={() => {
                setAnnadanamModalTarget(null);
                navigation.navigate('JapaAnnadanam', {
                  persons: 2,
                  suggestPersons: true,
                });
              }}>
              <Text style={styles.annadanamCelebrationYesBtnText}>
                Yes, Perform Annadanam
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.annadanamCelebrationLaterBtn}
              activeOpacity={0.85}
              onPress={() => setAnnadanamModalTarget(null)}>
              <Text style={styles.annadanamCelebrationLaterBtnText}>
                Later
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      </ScreenLayout>
    );
  }

  return (
    <ScreenLayout title={t('japaChanting') || 'Japa Chanting'} showBack tab="JapaHub">
      {error ? (
        <ApiErrorPanel error={error} rawError={rawError} onRetry={load} />
      ) : null}
      <Text style={styles.mode}>
        {challengeId
          ? t('challengeJapa')
          : mode === 'private'
            ? t('myJapa')
            : t('communityJapa')}
      </Text>
      {challengeId ? (
        <Text style={styles.challengeHint}>{t('challengeCountingHint')}</Text>
      ) : null}

      {mode === 'private' ? (
        showMantraPicker || !selected ? (
          <View style={styles.mantraPickerSection}>
            <View style={styles.mantraHeaderRow}>
              <Text style={styles.mantraHeaderTitle}>
                {route.params?.recentOnly && hasPracticedMantras
                  ? t('yourPracticedMantras') || 'Your Practiced Mantras'
                  : t('chooseMantra') || 'Choose Mantra'}
              </Text>
            </View>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}>
        {mantras.map(item => (
          <TouchableOpacity
                  key={item.key}
                  style={[
                    styles.chip,
                    item.own && styles.chipOwn,
                    selected?.key === item.key && styles.chipActive,
                  ]}
                  onPress={() => selectMantra(item)}>
            <Text
              style={[
                styles.chipText,
                      selected?.key === item.key && styles.chipTextActive,
              ]}
              numberOfLines={1}>
                    {mantraLabel(item)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
          </View>
        ) : (
          <View style={styles.selectedMantraContainer}>
            {editingMantra && selected.own ? (
              <TextInput
                style={[
                  styles.mantraEditInput,
                  mantraDraft.trim().length > 80
                    ? styles.mantraTextLong
                    : null,
                ]}
                value={mantraDraft}
                onChangeText={setMantraDraft}
                autoFocus
                maxLength={250}
                multiline
                returnKeyType="done"
                onSubmitEditing={saveMantraName}
              />
            ) : (
              <Text
                style={[
                  styles.selectedMantraText,
                  mantraLabel(selected).length > 80
                    ? styles.mantraTextLong
                    : null,
                ]}>
                {mantraLabel(selected)}
              </Text>
            )}
            <View style={styles.mantraActions}>
              {selected.own ? (
      <TouchableOpacity
                  style={styles.changeMantraButton}
                  activeOpacity={0.7}
                  onPress={editingMantra ? saveMantraName : beginEditMantra}>
                  <Text style={styles.changeMantraText}>
                    {editingMantra ? t('save') : t('edit')}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.changeMantraButton}
                activeOpacity={0.7}
                onPress={() => {
                  setEditingMantra(false);
                  setShowMantraPicker(true);
                }}>
                <Text style={styles.changeMantraText}>{t('changeMantra')}</Text>
                <Text style={styles.changeMantraChevron}>▾</Text>
              </TouchableOpacity>
            </View>
          </View>
        )
      ) : (
        <Text
          style={[
            styles.mantra,
            mode === 'community' && !challengeId && styles.mantraCommunity,
          ]}>
          {challengeId
            ? (challengeMantra && tt(challengeMantra)) ||
              (selected && mantraLabel(selected)) ||
              t('myJapa')
            : (selected && mantraLabel(selected)) ||
              route.params?.privateMantra ||
              t('myJapa')}
        </Text>
      )}
      <Pressable
        onPress={tapChant}
        disabled={goalReached || saving}
        style={({pressed}) => [
          styles.countZone,
          pressed && !goalReached && !saving ? styles.countZonePressed : null,
        ]}>
        <View
          style={[
            styles.ring,
            goalReached && styles.ringPaused,
          ]}>
        <View style={styles.innerRing}>
            {!chantReady ? (
              <>
                <ActivityIndicator size="large" color={Colors.templeGold} />
                <Text style={styles.japas}>
                  {t('pleaseWait') || 'Please wait…'}
                </Text>
              </>
            ) : pastDailyGoal && !challengeId && !isSamuhikaCampaign ? (
              <>
                <Text
                  style={[styles.count, styles.countDailyExtra]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.55}>
                  {`${dailyTarget.toLocaleString()} + ${extrasToday.toLocaleString()}`}
                </Text>
                <Text style={styles.japas}>{t('japasLabel')}</Text>
              </>
            ) : (
              <>
                <Text style={styles.count}>
                  {circleCount.toLocaleString()}
                </Text>
                <Text style={styles.japas}>{t('japasLabel')}</Text>
              </>
            )}
        </View>
        </View>
      <Text style={styles.goal}>
          {challengeId
            ? t('challengeGoalWithCount', {count: goal.toLocaleString()})
            : isSamuhikaCampaign
              ? t('samuhikaCompletedLabel', {
                  done: count.toLocaleString(),
                  target: goal.toLocaleString(),
                })
              : t('goalWithCount', {count: goal.toLocaleString()})}
      </Text>
        {isSamuhikaCampaign && route.params?.deadlineAt ? (
          <Text style={styles.dailyGoalLine}>
            {t('samuhikaDeadlineLine', {
              date: formatIstDateTime12h(route.params.deadlineAt),
            })}
          </Text>
        ) : null}
        {!challengeId && !isSamuhikaCampaign && dailyTarget > 0 ? (
          pastDailyGoal ? (
            <View style={styles.dailyExtraBox}>
              <Text style={styles.dailyGoalDoneLine}>
                {t('dailyGoalCompletedLine', {
                  count: dailyTarget.toLocaleString(),
                }) ||
                  `You completed daily goal ${dailyTarget.toLocaleString()}`}
              </Text>
              <Text style={styles.extraTodayLine}>
                {t('extraJapasTodayLine', {
                  count: extrasToday.toLocaleString(),
                }) ||
                  `You chanted extra ${extrasToday.toLocaleString()}`}
              </Text>
              <Text style={styles.todayTotalLine}>
                {t('todayChantedTotalLine', {
                  count: todayTotal.toLocaleString(),
                }) ||
                  `Total you chanted ${todayTotal.toLocaleString()} japas`}
              </Text>
        </View>
          ) : (
            <Text style={styles.dailyGoalLine}>
              {t('dailyGoalLabel') || 'Daily Goal'}:{' '}
              {todayTotal.toLocaleString()}
              {' / '}
              {dailyTarget.toLocaleString()}
            </Text>
          )
        ) : null}
        <View
          style={[
            styles.tapPromptContainer,
            goalReached && styles.tapPromptContainerDone,
            !chantReady && !goalReached && styles.tapPromptContainerLoading,
          ]}>
          {!chantReady && !goalReached ? (
            <View style={styles.preparingRow}>
              <ActivityIndicator size="small" color={Colors.sacredBrown} />
              <Text style={styles.tapPromptText}>
                {t('pleaseWait') || 'Please wait…'}
              </Text>
      </View>
          ) : (
            <Text
              style={[
                styles.tapPromptText,
                goalReached && styles.tapPromptTextDone,
              ]}>
              {goalReached
                ? challengeId
                  ? `✓ ${t('challengeCompleteLabel') || 'Challenge Complete'}`
                  : `✓ ${t('goalReachedLabel') || 'Goal Reached'}`
                : t('tapAnywhereToChant') || 'Tap anywhere to chant'}
      </Text>
          )}
        </View>
      </Pressable>

      <View style={styles.bottomActions}>
      <TouchableOpacity
        style={styles.save}
        onPress={saveSession}
        disabled={saving}>
        <Text style={styles.saveText}>
            {saving ? t('savingLabel') : t('saveSession')}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
          style={styles.progressBtn}
          onPress={() => {
            if (challengeId) {
              void persistDraft(countRef.current, postedCountRef.current);
              navigation.navigate('ChallengeProgress', {id: challengeId});
              return;
            }
            const chip = selectedRef.current;
            const progressDaily =
              dailyTargetRef.current > 0 ? dailyTargetRef.current : goal;
            const lockedGoalId =
              matchedGoalIdRef.current ||
              Number(route.params?.japaGoalId || 0) ||
              undefined;
            // Keep mid-session draft so Progress can show Resume.
            void persistDraft(countRef.current, postedCountRef.current).then(
              () => {
          navigation.navigate('JapaProgress', {
                  count: savedTotal + countRef.current,
                  goal: progressDaily,
                  dailyTarget: progressDaily,
                  todayCount: todaySavedRef.current,
                  sessionCount: countRef.current,
                  // Lock Progress to THIS mantra — do not fall back to last-chanted other goal.
                  japaGoalId: lockedGoalId,
                  mantraName:
                    chip?.name ||
                    route.params?.privateMantra ||
                    route.params?.challengeMantra,
                });
              },
            );
          }}>
          <Text style={styles.progressBtnText}>
            {challengeId ? t('viewChallengeProgress') : t('viewProgress')}
          </Text>
      </TouchableOpacity>
      </View>
      {message ? (
        <Text style={[styles.message, {color: formMessageColor(message)}]}>
          {message}
        </Text>
      ) : null}

      <Modal
        visible={showDailyGoalModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDailyGoalModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconCircle}>
              <Text style={styles.modalIcon}>🎉</Text>
            </View>
            <Text style={styles.modalTitle}>
              {t('dailyGoalCompletedTitle') || 'Daily Goal Completed! 🎉'}
            </Text>
            <Text style={styles.modalMessage}>
              {t('dailyGoalCompletedMsg', {count: dailyTarget}) ||
                `You have completed your daily goal of ${dailyTarget} Japas! Would you like to chant more or save your session?`}
            </Text>

            <TouchableOpacity
              style={styles.modalChantMoreBtn}
              activeOpacity={0.85}
              onPress={() => setShowDailyGoalModal(false)}>
              <Text style={styles.modalChantMoreBtnText}>
                {t('chantMore') || 'Chant More'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalSaveFinishBtn}
              activeOpacity={0.85}
              onPress={() => {
                setShowDailyGoalModal(false);
                void saveSession();
              }}>
              <Text style={styles.modalSaveFinishBtnText}>
                {t('saveAndFinish') || 'Save & Finish'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(annadanamModalTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setAnnadanamModalTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, styles.annadanamCelebrationCard]}>
            <View style={styles.annadanamCelebrationIconsCircle}>
              <Text style={styles.annadanamCelebrationIcons}>🎉 🍲 🕉️</Text>
            </View>
            <Text style={styles.annadanamCelebrationTitle}>
              Sacred Milestone Reached! 🙏
            </Text>
            <Text style={styles.annadanamCelebrationMessage}>
              {t('annadanamMilestonePrompt', {
                count: (annadanamModalTarget || 5000).toLocaleString('en-IN'),
              }) ||
                `Congratulations! You have completed ${(annadanamModalTarget || 5000).toLocaleString('en-IN')} sacred Japas. On this blessed occasion, would you like to dedicate your sadhana by offering Anna Santharpana (Food Donation) for devotees and seekers? Try to offer for at least 2 persons.`}
            </Text>

            <TouchableOpacity
              style={styles.annadanamCelebrationYesBtn}
              activeOpacity={0.85}
              onPress={() => {
                setAnnadanamModalTarget(null);
                navigation.navigate('JapaAnnadanam', {
                  persons: 2,
                  suggestPersons: true,
                });
              }}>
              <Text style={styles.annadanamCelebrationYesBtnText}>
                Yes, Perform Annadanam
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.annadanamCelebrationLaterBtn}
              activeOpacity={0.85}
              onPress={() => setAnnadanamModalTarget(null)}>
              <Text style={styles.annadanamCelebrationLaterBtnText}>
                Later
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScreenLayout>
  );
};

export default ChantScreen;

const styles = StyleSheet.create({
  mode: {
    color: Colors.leafGreen,
    fontWeight: '800',
    marginBottom: 10,
    fontSize: 16,
    lineHeight: 24,
    includeFontPadding: true,
  },
  challengeHint: {
    marginTop: -4,
    marginBottom: 10,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  mantraPickerSection: {
    marginBottom: 6,
  },
  mantraHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  mantraHeaderTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.leafGreen,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
    marginBottom: 8,
  },
  chip: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 42,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.white,
  },
  chipActive: {
    backgroundColor: Colors.templeGold,
    borderColor: Colors.templeGold,
  },
  chipOwn: {
    borderColor: Colors.selectedOrange,
    borderStyle: 'dashed',
  },
  chipText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: true,
  },
  chipTextActive: {
    color: Colors.white,
  },
  selectedMantraContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 4,
    gap: 8,
  },
  selectedMantraText: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
    lineHeight: 22,
    includeFontPadding: true,
  },
  /** Long own mantras (over 80 chars) use a smaller type so the full text fits. */
  mantraTextLong: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  mantraEditInput: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
    lineHeight: 22,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    backgroundColor: Colors.white,
    paddingHorizontal: 10,
    paddingVertical: 4,
    minHeight: 40,
    maxHeight: 120,
    textAlignVertical: 'top',
  },
  mantraActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  changeMantraButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 2,
    shadowOffset: {width: 0, height: 1},
    elevation: 1,
  },
  changeMantraText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.templeGold,
    marginRight: 4,
  },
  changeMantraChevron: {
    fontSize: 12,
    color: Colors.templeGold,
    fontWeight: '800',
  },
  mantra: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.leafGreen,
    textAlign: 'center',
    lineHeight: 26,
    marginVertical: 6,
    paddingHorizontal: 10,
    paddingVertical: 2,
    includeFontPadding: true,
  },
  mantraCommunity: {
    fontSize: 19,
    lineHeight: 26,
    color: Colors.sacredBrown,
    marginVertical: 6,
  },
  dailyGoalLine: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.leafGreen,
    textAlign: 'center',
  },
  dailyExtraBox: {
    marginTop: 8,
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
  },
  dailyGoalDoneLine: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.leafGreen,
    textAlign: 'center',
  },
  extraTodayLine: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  todayTotalLine: {
    fontSize: 14.5,
    fontWeight: '800',
    color: Colors.templeGold,
    textAlign: 'center',
  },
  countZone: {
    width: '100%',
    minHeight: 390,
    backgroundColor: '#EDE3CE',
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    marginTop: 6,
    marginBottom: 8,
    shadowColor: '#4A3525',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 4},
    elevation: 4,
  },
  countZonePressed: {
    backgroundColor: '#E3D7BF',
  },
  ring: {
    alignSelf: 'center',
    width: 168,
    height: 168,
    borderRadius: 84,
    borderWidth: 3.5,
    borderColor: Colors.templeGold,
    backgroundColor: '#FAF5EA',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.templeGold,
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: {width: 0, height: 2},
    elevation: 2,
  },
  ringPaused: {
    opacity: 0.75,
  },
  innerRing: {
    width: 144,
    height: 144,
    borderRadius: 72,
    borderWidth: 2,
    borderColor: 'rgba(196, 154, 69, 0.45)',
    backgroundColor: '#FFFDF9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {
    fontSize: 42,
    lineHeight: 48,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  /** Daily + extras (e.g. 1223 + 10) — slightly tighter to fit the ring. */
  countDailyExtra: {
    fontSize: 28,
    lineHeight: 34,
    paddingHorizontal: 8,
    textAlign: 'center',
  },
  japas: {
    marginTop: 2,
    color: Colors.templeGold,
    fontWeight: '800',
    letterSpacing: 1.5,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: true,
  },
  goal: {
    marginTop: 14,
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    includeFontPadding: true,
  },
  preparingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  tapPromptContainerLoading: {
    opacity: 0.95,
  },
  tapPromptContainer: {
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: '#E2D3B8',
    borderWidth: 1,
    borderColor: '#CBB896',
  },
  tapPromptContainerDone: {
    backgroundColor: 'rgba(46, 125, 50, 0.15)',
    borderColor: 'rgba(76, 175, 80, 0.4)',
  },
  tapPromptText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
    textAlign: 'center',
    letterSpacing: 0.5,
    includeFontPadding: true,
  },
  tapPromptTextDone: {
    color: '#2E7D32',
  },
  bottomActions: {
    marginTop: 10,
    gap: 12,
  },
  save: {
    backgroundColor: Colors.templeGold,
    borderRadius: 30,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.templeGold,
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 2},
    elevation: 2,
  },
  saveText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 22,
    includeFontPadding: true,
  },
  progressBtn: {
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    borderRadius: 30,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 22,
    includeFontPadding: true,
  },
  message: {
    marginTop: 14,
    fontWeight: '600',
    lineHeight: 22,
    includeFontPadding: true,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 18, 9, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFDF9',
    borderRadius: 24,
    borderWidth: 2,
    borderColor: Colors.templeGold,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 6},
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  modalIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFF3D6',
    borderWidth: 2,
    borderColor: Colors.templeGold,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalIcon: {
    fontSize: 32,
  },
  modalTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.sacredBrown,
    textAlign: 'center',
    marginBottom: 10,
    includeFontPadding: true,
  },
  modalMessage: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
    paddingHorizontal: 8,
    includeFontPadding: true,
  },
  modalChantMoreBtn: {
    width: '100%',
    backgroundColor: Colors.templeGold,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: Colors.templeGold,
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 2,
  },
  modalChantMoreBtnText: {
    color: Colors.sacredBrown,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: 0.5,
    includeFontPadding: true,
  },
  modalSaveFinishBtn: {
    width: '100%',
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSaveFinishBtnText: {
    color: Colors.sacredBrown,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    includeFontPadding: true,
  },

  annadanamCelebrationCard: {
    backgroundColor: '#FFFDF6',
    borderWidth: 2,
    borderColor: '#D4AF37',
    borderRadius: 22,
    padding: 24,
    shadowColor: '#B8860B',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  annadanamCelebrationIconsCircle: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 30,
    backgroundColor: '#FEF3D6',
    borderWidth: 1.5,
    borderColor: '#E6C665',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  annadanamCelebrationIcons: {
    fontSize: 26,
    letterSpacing: 4,
  },
  annadanamCelebrationTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '800',
    color: '#0F5132',
    textAlign: 'center',
    marginBottom: 8,
    includeFontPadding: true,
  },
  annadanamCelebrationMessage: {
    fontSize: 14.5,
    lineHeight: 22,
    fontWeight: '600',
    color: '#4A3B2C',
    textAlign: 'center',
    marginBottom: 22,
    paddingHorizontal: 4,
    includeFontPadding: true,
  },
  annadanamCelebrationYesBtn: {
    width: '100%',
    backgroundColor: '#0F5132',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    shadowColor: '#0F5132',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  annadanamCelebrationYesBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: 0.4,
    includeFontPadding: true,
  },
  annadanamCelebrationLaterBtn: {
    width: '100%',
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: '#D4AF37',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  annadanamCelebrationLaterBtnText: {
    color: Colors.sacredBrown,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    includeFontPadding: true,
  },

});
