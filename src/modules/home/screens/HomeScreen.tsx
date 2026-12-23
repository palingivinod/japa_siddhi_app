import {shareWithLogo} from '../../../services/shareWithLogo';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Alert,
  Animated,
  Clipboard,
  Image,
  Linking,
  Modal,
  NativeModules,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {useLanguage} from '../../../i18n/LanguageContext';
import AppIcon, {AppIconName} from '../../../components/icons/AppIcon';
import apiService from '../../../services/apiService';
import {fetchHomamUnreadCount} from '../../homam/homamUpdates';
import {fetchAnnaUnreadCount} from '../../donate/annaUpdates';
import {logEngagement} from '../../../services/engagement';
import {
  ActivityKey,
  EMPTY_ACTIVITIES,
  fetchActivitySummaries,
  getSeenActivityVersions,
  markActivitySeen,
} from '../../../services/activities';
import {
  buildPanchangShareText,
  emptyPanchang,
  festivalDateLabel,
  festivalName,
  formatPanchangDisplayDate,
  getPanchangForToday,
  PanchangPayload,
} from '../../../services/panchang';
import {useTabSwipe} from '../../../navigation/useTabSwipe';
import {getStoredUser, hydrateSession, saveSession} from '../../../services/session';
import ProfileApi from '../../auth/services/profileApi';
import {promptRegion, regionMissing} from '../../../navigation/goHomeAfterAuth';
import {getReadCache, READ_TTL_MS, setReadCache} from '../../../services/readCache';
import {
  getLocalizedYantra,
} from '../../../utils/localizedContent';
import Colors from '../../../theme/colors';
import {PLAYSTORE_URL} from '../../../constants/app';
import AppHeader from '../../common/AppHeader';
import BottomTabs from '../../common/BottomTabs';
import PanchangDetails from '../../common/PanchangDetails';
import HomeBanner from '../components/HomeBanner';
import {formatIsoDateLabel, topChantersReportIso} from '../../../utils/istDate';
import {gateBaanalingamSevaPress} from '../../../utils/baanalingamSevaGate';
import {
  isSevaOfferingInStock,
  isSevaStockRoute,
  SevaOfferingsStockMap,
} from '../../../utils/sevaOfferingsStock';
import {getAppVersionName} from '../../../utils/appVersion';
import {
  isValidProfileMobile,
  resolveProfilePhone,
} from '../../../utils/profilePhone';
import {syncAppBadgeWithServer} from '../../../services/appBadge';
import {localIsoToday} from '../../../services/calendarDates';
import {
  listTasks,
  subscribeTasks,
} from '../../../services/calendarTasks';
import {CalendarTask} from '../../../services/calendarTypes';
import {formatClock} from '../../calendar/calendarLabels';

const WHATSAPP_GROUP_URL =
  'https://chat.whatsapp.com/BC0GCM0K5UREZsYSonKFmo?s=cl&p=a&iam=2';
const PENDING_COLOR = '#E65100';
const PENDING_BG = '#FFF1DE';
const PENDING_BORDER = '#FFD3A1';
const DONE_COLOR = '#2E7D32';
const DONE_BG = '#E6F4E8';
const DONE_BORDER = '#B9DDBE';

const HomeScreen = () => {
  const navigation = useNavigation<any>();
  const {t, tt, language} = useLanguage();
  const [name, setName] = useState('Devotee');
  const [today, setToday] = useState(0);
  const [lifetime, setLifetime] = useState(0);
  const [streak, setStreak] = useState(0);
  const [challenge, setChallenge] = useState<any>(null);
  const [todayTasks, setTodayTasks] = useState<CalendarTask[]>([]);
  // "Our Activities" cards: date + content flag from the server, and the
  // version of each card this member has already opened.
  const [activities, setActivities] = useState(EMPTY_ACTIVITIES);
  const [seenVersions, setSeenVersions] = useState<
    Partial<Record<ActivityKey, string>>
  >({});
  const [panchang, setPanchang] = useState<PanchangPayload>(emptyPanchang());
  const [panchangModalVisible, setPanchangModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Unread Nithya Homam messages from the admin (0 for everyone else).
  const [homamUnread, setHomamUnread] = useState(0);
  // Active Nithya Homam enrollment — Daily Activities Homam posts move to Our Services.
  const [homamEnrolledActive, setHomamEnrolledActive] = useState(false);
  // Unread Anna Santharpana messages from the admin (0 for everyone else).
  const [annaUnread, setAnnaUnread] = useState(0);
  // Active Anna Santharpana devotee — Daily Activities Anna posts move to Our Services.
  const [annaEnrolledActive, setAnnaEnrolledActive] = useState(false);

  // Slow border blink so Panchangam / Meeting cards are easy to notice
  const cardBorderAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(cardBorderAnim, {
          toValue: 1,
          duration: 2200,
          useNativeDriver: false,
        }),
        Animated.timing(cardBorderAnim, {
          toValue: 0,
          duration: 2200,
          useNativeDriver: false,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [cardBorderAnim]);

  const panchangBorderColor = cardBorderAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#E8D2A6', '#8C531B'],
  });
  const panchangBorderWidth = cardBorderAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1.5, 2.5],
  });

  // Active meeting configured by Admin
  const [activeMeeting, setActiveMeeting] = useState<{
    enabled: boolean;
    title: string;
    link: string;
    time: string;
    scheduledAt?: string | null;
  } | null>(null);

  const [meetingCountdown, setMeetingCountdown] = useState<string>('');
  const [isMeetingLive, setIsMeetingLive] = useState<boolean>(true);

  // Stronger, slightly quicker border blink for Meeting so it stands out
  const meetingBorderAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(meetingBorderAnim, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: false,
        }),
        Animated.timing(meetingBorderAnim, {
          toValue: 0,
          duration: 1100,
          useNativeDriver: false,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [meetingBorderAnim]);

  const openWhatsAppGroup = async () => {
    try {
      const canOpen = await Linking.canOpenURL(WHATSAPP_GROUP_URL);
      if (canOpen) {
        await Linking.openURL(WHATSAPP_GROUP_URL);
        return;
      }
    } catch {
      // fall through
    }
    Alert.alert(
      t('joinWhatsAppGroup') || 'Join our WhatsApp group',
      t('couldNotOpenLink') || 'Could not open WhatsApp. Please try again.',
    );
  };

  // Opens the in-app Autopay request form (not an external link).
  const openMonthlyAutopayForm = () => {
    navigation.navigate('AutopayRequest');
  };

  // "Top 10 Chanters of 27 Nov 2026" — yesterday's report until 9 PM IST,
  // then today's (the backend picks the list every day at 9 PM).
  const topChantersLabel = t('topChantersButton', {
    date: formatIsoDateLabel(topChantersReportIso()),
  });

  const meetingBorderColor = meetingBorderAnim.interpolate({
    inputRange: [0, 1],
    outputRange: isMeetingLive
      ? ['#F5E6C8', '#B45309']
      : ['#FEF3C7', '#D97706'],
  });
  const meetingBorderWidth = meetingBorderAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 3.5],
  });

  // After 8:30 PM IST hide class card even if this session loaded before cutoff.
  useEffect(() => {
    const isPastAutoOff = () => {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).formatToParts(new Date());
        const hourRaw = Number(parts.find(p => p.type === 'hour')?.value || 0);
        const minute = Number(parts.find(p => p.type === 'minute')?.value || 0);
        const hour = hourRaw === 24 ? 0 : hourRaw;
        return hour * 60 + minute >= 20 * 60 + 30;
      } catch {
        return false;
      }
    };
    const tick = () => {
      if (isPastAutoOff()) {
        setActiveMeeting(null);
      }
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  // Calculate live ticking countdown to scheduled meeting time
  useEffect(() => {
    if (!activeMeeting || !activeMeeting.enabled) {
      setMeetingCountdown('');
      setIsMeetingLive(true);
      return;
    }

    const parseTargetTimestamp = (): number | null => {
      if (activeMeeting.scheduledAt) {
        const ms = new Date(activeMeeting.scheduledAt).getTime();
        if (!isNaN(ms) && ms > 0) {
          return ms;
        }
      }
      const raw = String(activeMeeting.time || '').trim();
      if (!raw) {
        return null;
      }

      // Direct ISO or full date parse
      const direct = new Date(raw).getTime();
      if (!isNaN(direct) && direct > 1000000000000) {
        return direct;
      }

      const now = new Date();
      // Match "3pm", "3:00 PM", "11:30 am", etc.
      const match12 = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
      if (match12) {
        let h = parseInt(match12[1], 10);
        const m = match12[2] ? parseInt(match12[2], 10) : 0;
        const ampm = match12[3].toLowerCase();
        if (ampm === 'pm' && h < 12) {
          h += 12;
        }
        if (ampm === 'am' && h === 12) {
          h = 0;
        }
        const t = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          h,
          m,
          0,
          0,
        );
        if (/tomorrow/i.test(raw)) {
          t.setDate(t.getDate() + 1);
        }
        return t.getTime();
      }

      // Match 24-hr "15:00", "09:30"
      const match24 = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
      if (match24) {
        const h = parseInt(match24[1], 10);
        const m = parseInt(match24[2], 10);
        const t = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          h,
          m,
          0,
          0,
        );
        if (/tomorrow/i.test(raw)) {
          t.setDate(t.getDate() + 1);
        }
        return t.getTime();
      }
      return null;
    };

    const updateCountdown = () => {
      const targetMs = parseTargetTimestamp();
      if (!targetMs) {
        setMeetingCountdown('');
        setIsMeetingLive(true);
        return;
      }

      const diff = targetMs - Date.now();
      if (diff <= 0) {
        setMeetingCountdown('');
        setIsMeetingLive(true);
      } else {
        setIsMeetingLive(false);
        const totalSec = Math.floor(diff / 1000);
        const days = Math.floor(totalSec / 86400);
        const h = Math.floor((totalSec % 86400) / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = totalSec % 60;
        const pad = (n: number) => String(n).padStart(2, '0');
        if (days > 0) {
          setMeetingCountdown(`${days}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`);
        } else if (h > 0) {
          setMeetingCountdown(`${pad(h)}h ${pad(m)}m ${pad(s)}s`);
        } else {
          setMeetingCountdown(`${pad(m)}m ${pad(s)}s`);
        }
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [activeMeeting]);

  const onOpenMeeting = async (meetingUrl: string, meetingTitle?: string) => {
    const trimmed = String(meetingUrl || '').trim();
    if (!trimmed) {
      return;
    }
    const targetUrl =
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? trimmed
        : `https://${trimmed}`;
    try {
      await Linking.openURL(targetUrl);
    } catch {
      Alert.alert(
        meetingTitle || t('lalithaSahasramClass') || 'Online Class',
        'Could not open Google Meet. Please ensure a browser or the Google Meet app is installed.',
      );
    }
  };

  const onMeetingCardPress = () => {
    if (!activeMeeting || !activeMeeting.link) {
      return;
    }
    if (!isMeetingLive) {
      Alert.alert(
        activeMeeting.title || t('lalithaSahasramClass') || 'Online Class',
        `Class is scheduled at ${activeMeeting.time || 'the announced time'}.\n\n⏳ Starts in: ${meetingCountdown}\n\nThe Join link will activate automatically when the countdown ends!`,
      );
      return;
    }
    onOpenMeeting(activeMeeting.link, activeMeeting.title);
  };
  const [homeBanners, setHomeBanners] = useState<
    Array<{
      id: number;
      title: string;
      subtitle: string;
      imageUrl: string;
      buttonText?: string;
    }>
  >([]);
  const [annadanamVisibility, setAnnadanamVisibility] = useState({
    japa: true,
    general: true,
    campaigns: true,
    any: true,
  });
  const [sevaStock, setSevaStock] = useState<SevaOfferingsStockMap>({});
  const [templeReclaimOngoingCount, setTempleReclaimOngoingCount] = useState(0);
  const [templeReclaimLatestId, setTempleReclaimLatestId] = useState(0);
  const [templeReclaimSeenId, setTempleReclaimSeenId] = useState(0);
  const [lekhanaCategory, setLekhanaCategory] = useState<{
    id: number | string;
    key?: string;
    name: string;
    description?: string;
    imageUrl?: string;
    translations?: any;
  } | null>(null);
  const [lekhanaBooks, setLekhanaBooks] = useState<
    Array<{
      id: string;
      title: string;
      description?: string;
      imageUrl?: string;
      japaUnlockCount?: number;
      translations?: any;
    }>
  >([]);
  const [showTotalJapaBanner, setShowTotalJapaBanner] = useState(true);
  const [globalTotalJapaCount, setGlobalTotalJapaCount] = useState(0);

  useEffect(() => {
    AsyncStorage.getItem('temple_reclaim_seen_latest_id')
      .then(val => {
        const parsed = Number(val || 0);
        if (Number.isFinite(parsed) && parsed > 0) {
          setTempleReclaimSeenId(parsed);
        }
      })
      .catch(() => {});
  }, []);

  const tiles = useMemo(
    () => [
      {
        title: t('tileJapaChanting'),
        itemName: t('tileJapaChanting'),
        sub: t('tileJapaSub'),
        route: 'JapaHub',
        icon: 'prayer' as AppIconName,
        tone: 'gold' as const,
      },
      {
        title: t('tileNithyaHomam'),
        itemName: t('tileNithyaHomam'),
        sub: t('tileNithyaHomamSub'),
        route: 'NithyaHomam',
        icon: 'homam' as AppIconName,
        tone: 'green' as const,
      },
      {
        title: t('tileAnnadanam'),
        itemName: t('tileAnnadanam'),
        sub: t('tileAnnadanamSub'),
        route: 'Donate',
        icon: 'annaSeva' as AppIconName,
        tone: 'gold' as const,
      },
      {
        title: t('tileMonthlySupport'),
        itemName: t('tileMonthlySupport'),
        sub: t('tileMonthlySupportSub'),
        route: 'MonthlySupport',
        icon: 'bowl' as AppIconName,
        tone: 'gold' as const,
      },
      {
        title: t('tileBaanalingam'),
        itemName: t('tileBaanalingam'),
        sub: t('tileBaanalingamSub'),
        route: 'BanaLingam',
        icon: 'banalingam' as AppIconName,
        tone: 'green' as const,
        freeOfCost: true,
      },
      {
        title: t('tileBirava'),
        itemName: t('tileBirava'),
        sub: t('tileBiravaSub'),
        route: 'BiravaPendant',
        icon: 'biravaPendant' as AppIconName,
        tone: 'gold' as const,
        freeOfCost: true,
      },
      {
        title: t('tileRamakoti'),
        itemName: t('tileRamakoti'),
        sub: t('tileRamakotiSub'),
        route: 'RamakotiBooks',
        icon: 'ramakoti' as AppIconName,
        tone: 'gold' as const,
        freeOfCost: true,
      },
      {
        title: t('tileShivakoti'),
        itemName: t('tileShivakoti'),
        sub: t('tileShivakotiSub'),
        route: 'ShivakotiBooks',
        icon: 'shivakoti' as AppIconName,
        tone: 'green' as const,
        freeOfCost: true,
      },
      ...lekhanaBooks.map(book => {
        const localized = getLocalizedYantra(
          {
            title: book.title,
            description: book.description,
            translations: book.translations,
          },
          language,
        );
        const name = localized?.title || book.title;
        return {
          tileKey: `lekhana_${book.id}`,
          title: name,
          itemName: name,
          sub: localized?.description || t('tileLekhanaGrandhaluSub'),
          route: 'SevaHubForm',
          icon: 'ramakoti' as AppIconName,
          tone: 'gold' as const,
          freeOfCost: true,
          imageUrl: book.imageUrl || '',
          sevaProduct: book,
        };
      }),
      {
        title: t('tileHomaBhasma'),
        itemName: t('tileHomaBhasma'),
        sub: t('tileHomaBhasmaSub'),
        route: 'HomaBhasma',
        icon: 'homaBhasma' as AppIconName,
        tone: 'green' as const,
        freeOfCost: true,
      },
      {
        title: t('tileGouMayaBhasma'),
        itemName: t('tileGouMayaBhasma'),
        sub: t('tileGouMayaBhasmaSub'),
        route: 'GouMayaBhasma',
        icon: 'gouMayaBhasma' as AppIconName,
        tone: 'gold' as const,
        freeOfCost: true,
      },
      {
        title: t('tileYantras'),
        itemName: t('tileYantras'),
        sub: t('tileYantrasSub'),
        route: 'Yantras',
        icon: 'yantras' as AppIconName,
        tone: 'gold' as const,
        freeOfCost: true,
      },
      {
        title: t('templePrathistaYantras'),
        itemName: t('templePrathistaYantras'),
        sub: t('templePrathistaYantrasSub'),
        route: 'TemplePrathistaYantras',
        icon: 'templePrathistaYantra' as AppIconName,
        tone: 'gold' as const,
        freeOfCost: true,
      },
      {
        title: t('tileTempleReclaim'),
        itemName: t('tileTempleReclaim'),
        sub: t('tileTempleReclaimSub'),
        route: 'TempleReclaim',
        icon: 'homam' as AppIconName,
        tone: 'gold' as const,
      },
      {
        title: t('tileCustomerCare'),
        itemName: t('tileCustomerCare'),
        sub: t('tileCustomerCareSub'),
        route: 'CustomerCare',
        icon: 'care' as AppIconName,
        tone: 'green' as const,
      },
    ],
    [t, language, lekhanaCategory, lekhanaBooks],
  );

  const loadSecondaryHome = async () => {
    try {
      const cachedChallenges = getReadCache<any[]>('home:challenges');
      if (cachedChallenges) {
        setChallenge(
          cachedChallenges.find((item: any) => item.joined) ||
            cachedChallenges[0] ||
            null,
        );
      }
      const [
        challenges,
        bannersRes,
        annadanamRes,
        meetingRes,
        sevaStockRes,
        templeReclaimRes,
        totalJapaBannerRes,
        sevaCategoriesRes,
      ] = await Promise.allSettled([
        apiService.get('/challenges'),
        apiService.get('/banners/active', {
          params: {module: 'Home', lang: language || 'en'},
        }),
        apiService.get('/annadanam/visibility'),
        apiService.get('/home/meeting'),
        apiService.get('/home/seva-offerings-stock'),
        apiService.get('/temple-reclaim/summary'),
        apiService.get('/banners/total-japa-count'),
        apiService.get('/home/seva-hub-categories'),
      ]);
      if (challenges.status === 'fulfilled') {
        const list = challenges.value.data.data ?? [];
        setReadCache('home:challenges', list, READ_TTL_MS);
        setChallenge(list.find((item: any) => item.joined) || list[0] || null);
      }
      if (bannersRes.status === 'fulfilled') {
        const rows = Array.isArray(bannersRes.value.data?.data)
          ? bannersRes.value.data.data
          : [];
        setHomeBanners(
          rows.map((row: any) => ({
            id: Number(row.id) || 0,
            title: String(row.title || ''),
            subtitle: String(row.subtitle || ''),
            imageUrl: String(row.imageUrl || ''),
            buttonText: String(row.buttonText || t('startChanting')),
          })),
        );
      } else {
        setHomeBanners([]);
      }
      if (annadanamRes.status === 'fulfilled') {
        const data = annadanamRes.value.data?.data || {};
        setAnnadanamVisibility({
          japa: data.japa !== false,
          general: data.general !== false,
          campaigns: data.campaigns !== false,
          any: data.any !== false,
        });
      }
      if (meetingRes.status === 'fulfilled' && meetingRes.value?.data?.data) {
        const m = meetingRes.value.data.data;
        if (m.enabled && m.link) {
          setActiveMeeting(m);
        } else {
          setActiveMeeting(null);
        }
      } else {
        setActiveMeeting(null);
      }
      if (sevaStockRes.status === 'fulfilled') {
        setSevaStock(sevaStockRes.value?.data?.data || {});
      }
      if (templeReclaimRes.status === 'fulfilled') {
        const trData = templeReclaimRes.value?.data?.data || {};
        const ongoingCnt = Number(trData.ongoingCount || 0);
        const latestId = Number(trData.latestOngoingId ?? ongoingCnt);
        setTempleReclaimOngoingCount(ongoingCnt);
        setTempleReclaimLatestId(latestId);
      }
      if (totalJapaBannerRes.status === 'fulfilled') {
        const d = totalJapaBannerRes.value?.data?.data || {};
        setShowTotalJapaBanner(d.showTotalJapaCount !== false);
        setGlobalTotalJapaCount(Number(d.totalJapaCount || 0));
      }
      if (sevaCategoriesRes.status === 'fulfilled') {
        const cats: any[] = sevaCategoriesRes.value?.data?.data || [];
        const found = cats.find(c => {
          const nm = String(c?.name || '').toLowerCase();
          return nm.includes('lekhana') || nm.includes('grandh');
        });
        if (found) {
          setLekhanaCategory({
            id: found.id,
            key: String(found.key || ''),
            name: String(found.name || 'Lekhana Grandhalu'),
            description: String(found.description || ''),
            imageUrl: String(found.imageUrl || ''),
            translations: found.translations,
          });
          apiService
            .get(
              `/home/seva-hub-categories/${encodeURIComponent(String(found.id))}/products`,
            )
            .then(pRes => {
              const prods: any[] = Array.isArray(pRes?.data?.data?.products)
                ? pRes.data.data.products
                : [];
              setLekhanaBooks(
                prods.map(p => ({
                  id: String(p.id || ''),
                  title: String(p.title || ''),
                  description: String(p.description || ''),
                  imageUrl: String(p.imageUrl || ''),
                  japaUnlockCount: Number(p.japaUnlockCount || 0),
                  translations: p.translations,
                })),
              );
            })
            .catch(() => {});
        }
      }
    } catch (error) {
      console.log('Home secondary unavailable', error);
    }
  };

  const load = async () => {
    const user = await getStoredUser();
    const display =
      user?.fullName || user?.full_name || user?.firstName || t('devotee');
    setName(String(display).trim() || t('devotee'));

    try {
      // Critical path only — japa counts/goals always fresh (never cached).
      // Secondary cards load after so Home paints sooner.
      void loadSecondaryHome();
      const [summary, panchangRes] = await Promise.allSettled([
        apiService.get('/japa/summary'),
        getPanchangForToday(language),
      ]);
      if (summary.status === 'fulfilled') {
        const data = summary.value.data.data ?? {};
        setToday(Number(data.todayJapaCount ?? data.todayCount ?? 0));
        setLifetime(Number(data.totalJapaCount ?? data.lifetimeCount ?? 0));
        setStreak(Number(data.streakDays ?? data.currentStreak ?? 0));
      }
      if (panchangRes.status === 'fulfilled' && panchangRes.value) {
        setPanchang(panchangRes.value);
      }
    } catch (error) {
      console.log('Home summary unavailable', error);
    }
  };

  useFocusEffect(
    useCallback(() => {
      load();
      // Badge after paint — not on critical japa path.
      setTimeout(() => {
        syncAppBadgeWithServer().catch(() => undefined);
      }, 0);
    }, [t, language]),
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      fetchHomamUnreadCount().then(count => {
        if (active) {
          setHomamUnread(count);
        }
      });
      fetchAnnaUnreadCount().then(count => {
        if (active) {
          setAnnaUnread(count);
        }
      });
      // Prefer cached Homam status so the Home cards do not flash the wrong badge.
      const cached = getReadCache<{enrollment: {status?: string} | null}>(
        'homam:status',
      );
      if (cached) {
        setHomamEnrolledActive(cached.enrollment?.status === 'Active');
      }
      apiService
        .get('/donations/homam-status')
        .then(response => {
          if (!active) {
            return;
          }
          const statusRow = response.data?.data || null;
          let enrolled = false;
          if (statusRow?.id) {
            const payment = String(statusRow.paymentStatus || '').toUpperCase();
            const orderStatus = String(
              statusRow.orderStatus || '',
            ).toUpperCase();
            if (
              orderStatus !== 'INACTIVE' &&
              orderStatus !== 'CANCELLED' &&
              (payment === 'SUCCESS' || orderStatus === 'ACTIVE')
            ) {
              enrolled = true;
            }
          }
          setHomamEnrolledActive(enrolled);
        })
        .catch(() => {
          if (active && !cached) {
            setHomamEnrolledActive(false);
          }
        });
      apiService
        .get('/donations/anna-status')
        .then(response => {
          if (!active) {
            return;
          }
          const statusRow = response.data?.data || null;
          setAnnaEnrolledActive(Boolean(statusRow?.id));
        })
        .catch(() => {
          if (active) {
            setAnnaEnrolledActive(false);
          }
        });
      return () => {
        active = false;
      };
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const askForRegion = async () => {
        const session = await hydrateSession();
        if (!active || !session.token) {
          return;
        }
        let user = session.user;
        try {
          const profile = await ProfileApi.getProfile();
          if (profile) {
            user = {...(user || {}), ...profile};
            await saveSession(session.token, user);
          }
        } catch {
          // Use the stored profile if the refresh fails.
        }
        if (!active) {
          return;
        }
        const role = String(user?.role || '').toUpperCase();
        const dob = String(
          user?.dateOfBirth || user?.date_of_birth || user?.dob || '',
        ).slice(0, 10);
        const hasValidDob = /^\d{4}-\d{2}-\d{2}$/.test(dob);
        const phone = resolveProfilePhone(user);
        const hasValidPhone = isValidProfileMobile(
          phone.countryCode,
          phone.mobile,
        );
        const phoneRequired = Platform.OS !== 'ios';

        if (role !== 'ADMIN' && (!hasValidDob || (phoneRequired && !hasValidPhone))) {
          const missing: string[] = [];
          if (!hasValidDob) {
            missing.push('Date of Birth');
          }
          if (phoneRequired && !hasValidPhone) {
            missing.push('Phone number');
          }
          const missingLabel =
            missing.length <= 1
              ? missing[0]
              : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
          Alert.alert(
            (t as any)('profileDetailsRequiredTitle') ||
              'Profile details required 🙏',
            `Please enter your ${missingLabel} in your profile to continue.`,
            [
              {
                text: t('ok') || 'OK',
                onPress: () =>
                  navigation.navigate('PersonalDetails', {
                    startEditing: true,
                    fromHomeGate: true,
                  }),
              },
            ],
            {cancelable: false},
          );
          return;
        }

        if (role === 'ADMIN' || !regionMissing(user)) {
          return;
        }
        promptRegion(navigation, {
          title: t('regionRequiredTitle'),
          message: t('regionRequiredMessage'),
          ok: t('ok'),
        });
      };
      askForRegion();
      return () => {
        active = false;
      };
    }, [navigation, t]),
  );

  useFocusEffect(
    useCallback(() => {
      const installed = getAppVersionName();
      if (installed && installed !== '—') {
        apiService
          .post('/auth/app-version', {appVersion: installed})
          .catch(() => undefined);
      }
    }, []),
  );

  const loadActivities = useCallback(async () => {
    try {
      const [summaries, seen] = await Promise.all([
        fetchActivitySummaries(language),
        getSeenActivityVersions(),
      ]);
      setActivities(summaries);
      setSeenVersions(seen);
    } catch {
      // Keep whatever is already on screen when offline.
    }
  }, [language]);

  useFocusEffect(
    useCallback(() => {
      void loadActivities();
    }, [loadActivities]),
  );

  const refreshTodayTasks = useCallback(async () => {
    const iso = localIsoToday();
    const all = await listTasks();
    setTodayTasks(
      all
        .filter(task => task.taskDate === iso)
        .sort((a, b) => String(a.taskTime).localeCompare(String(b.taskTime))),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshTodayTasks().catch(() => undefined);
      return subscribeTasks(() => {
        refreshTodayTasks().catch(() => undefined);
      });
    }, [refreshTodayTasks]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), loadActivities(), refreshTodayTasks()]);
    setRefreshing(false);
  };

  const activityCards = useMemo(
    () => [
      {
        key: 'annasantharpana' as ActivityKey,
        title: t('tileAnnaSeva'),
        sub: t('activityAnnaSub'),
        icon: 'annaSeva' as AppIconName,
        tone: 'gold' as const,
      },
      {
        key: 'homam' as ActivityKey,
        title: t('tileHomamActivity'),
        sub: t('activityHomamSub'),
        icon: 'homam' as AppIconName,
        tone: 'green' as const,
      },
    ],
    [t],
  );

  // Third Daily Activities card (Other Spiritual).
  const otherCard = useMemo(
    () => ({
      key: 'other' as ActivityKey,
      title: t('tileOtherActivities'),
      sub: t('activityOtherSub'),
      icon: 'flame' as AppIconName,
      tone: 'gold' as const,
    }),
    [t],
  );

  // Fourth Daily Activities card — Orders & Tracking (moved from Our Services).
  const ordersActivityCard = useMemo(
    () => ({
      title: t('tileOrders'),
      sub: t('tileOrdersSub'),
      icon: 'box' as AppIconName,
      tone: 'green' as const,
    }),
    [t],
  );

  const onActivityPress = (key: ActivityKey) => {
    const info = activities[key];
    const card =
      key === 'other'
        ? otherCard
        : activityCards.find(item => item.key === key);
    // Counts every tap (admin: Our Activities Analytics).
    logEngagement('ACTIVITY_OPEN', key, 'home');
    // Enrolled devotees see Homam / Anna Daily Activities posts on Our Services instead.
    if (
      (key === 'homam' && homamEnrolledActive) ||
      (key === 'annasantharpana' && annaEnrolledActive)
    ) {
      Alert.alert(card?.title || t('ourActivities'), t('activityNoData'), [
        {text: t('ok') || 'OK'},
      ]);
      return;
    }
    if (!info.hasData) {
      Alert.alert(card?.title || t('ourActivities'), t('activityNoData'), [
        {text: t('ok') || 'OK'},
      ]);
      return;
    }
    // Back to the normal border once the member has opened it.
    setSeenVersions(prev => ({...prev, [key]: info.version}));
    void markActivitySeen(key, info.version);
    if (key === 'other' || key === 'homam') {
      navigation.navigate('OtherActivities', {feed: key});
      return;
    }
    navigation.navigate('ActivityDetail', {activityKey: key});
  };

  const openNithyaHomamFromServices = () => {
    // Not enrolled → always the enroll screen.
    if (!homamEnrolledActive) {
      navigation.navigate('NithyaHomam');
      return;
    }
    const homamInfo = activities.homam;
    // Enrolled + admin Homam messages → updates only (no enroll UI).
    if (homamUnread > 0) {
      navigation.navigate('HomamUpdates', {source: 'services'});
      return;
    }
    // Enrolled + Daily Activities Homam posts → show that feed on Services path.
    if (homamInfo.hasData) {
      setSeenVersions(prev => ({...prev, homam: homamInfo.version}));
      void markActivitySeen('homam', homamInfo.version);
      logEngagement('ACTIVITY_OPEN', 'homam', 'services');
      navigation.navigate('OtherActivities', {feed: 'homam'});
      return;
    }
    // Enrolled but no Homam data yet → status / enroll screen.
    navigation.navigate('NithyaHomam');
  };

  const openAnnaFromServices = () => {
    if (!annaEnrolledActive) {
      navigation.navigate('Donate');
      return;
    }
    const annaInfo = activities.annasantharpana;
    if (annaUnread > 0) {
      navigation.navigate('AnnaUpdates', {source: 'services'});
      return;
    }
    if (annaInfo.hasData) {
      setSeenVersions(prev => ({...prev, annasantharpana: annaInfo.version}));
      void markActivitySeen('annasantharpana', annaInfo.version);
      logEngagement('ACTIVITY_OPEN', 'annasantharpana', 'services');
      navigation.navigate('ActivityDetail', {activityKey: 'annasantharpana'});
      return;
    }
    navigation.navigate('Donate');
  };

  const handleBannerStartJapa = () => {
    navigation.navigate('YourJapas');
  };

  const onSharePanchang = async () => {
    const festival = panchang.festival ? tt(festivalName(panchang.festival)) : '';
    const nextLine =
      panchang.nextFestival && !panchang.festival
        ? `${t('next')}: ${tt(festivalName(panchang.nextFestival))} · ${festivalDateLabel(
            panchang.nextFestival.festivalDate,
            t,
          )}`
        : '';
    const message = buildPanchangShareText(panchang, t, language, {
      festival,
      nextLine,
    });
    (Clipboard as {setString?: (value: string) => void}).setString?.(message);
    try {
      await shareWithLogo(message);
    } catch {
      // The text is already on the clipboard if the share sheet is dismissed.
    }
  };

  const onShareApp = async () => {
    Clipboard.setString(PLAYSTORE_URL);
    const message = `Japa Siddhi\n${PLAYSTORE_URL}`;
    try {
      if (Platform.OS === 'android' && NativeModules.AppShare?.shareLogo) {
        await NativeModules.AppShare.shareLogo(message);
        return;
      }
      await Share.share(
        Platform.OS === 'ios'
          ? {url: PLAYSTORE_URL, message: 'Japa Siddhi'}
          : {title: 'Japa Siddhi', message},
      );
    } catch {
      try {
        await Share.share({title: 'Japa Siddhi', message});
      } catch {
        // The link is already on the clipboard.
      }
    }
  };

  const showJapaAnnadanam =
    annadanamVisibility.japa && lifetime >= 5000;
  const visibleTiles = tiles.filter(item => {
    if (item.route !== 'Donate') {
      return true;
    }
    return annadanamVisibility.any;
  });
  const tabSwipe = useTabSwipe('Home');

  return (
    <SafeAreaView
      style={styles.container}
      edges={['top', 'left', 'right', 'bottom']}
      {...tabSwipe.panHandlers}>
      <View style={styles.body}>
        <AppHeader
          title="Japa Siddhi"
          subtitle={t('unitOfTrust')}
          showBell
          leftAction={
            <TouchableOpacity
              style={styles.shareBtn}
              onPress={onShareApp}
              hitSlop={{top: 8, bottom: 8, left: 4, right: 8}}
              accessibilityRole="button"
              accessibilityLabel={t('share')}>
              <Text style={styles.shareLabel}>{t('share')}</Text>
            </TouchableOpacity>
          }
        />
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          removeClippedSubviews={false}
          overScrollMode="never"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[Colors.templeGold]}
            />
          }>
          <Text style={styles.greet}>{t('namaste', {name})}</Text>
          <HomeBanner
            banner={{
              id: 1,
              title: t('beginYourJapa'),
              subtitle: t('bannerSubtitle'),
              imageUrl: '',
              buttonText: t('startChanting'),
            }}
            onPress={handleBannerStartJapa}
            secondaryButtonText={t('whyJapaSiddhiApp')}
            secondaryButtonSubtext={
              t('whyJapaSiddhiAppHint') || '(click to see videos)'
            }
            onSecondaryPress={() => navigation.navigate('IntroVideos')}
            announcements={homeBanners.map(item => ({
              id: item.id,
              title: tt(item.title),
              subtitle: item.subtitle ? tt(item.subtitle) : '',
            }))}
            onAnnouncementPress={
              homeBanners[0]?.id
                ? () => {
                    logEngagement('BANNER_TAP', homeBanners[0].id, 'home');
                    navigation.navigate('BannerDetail', {
                      bannerId: homeBanners[0].id,
                    });
                  }
                : undefined
            }
            totalJapaCount={
              showTotalJapaBanner && globalTotalJapaCount > 0
                ? globalTotalJapaCount
                : null
            }
          />

          {/* India-flag colours: saffron, white (Ashoka Chakra blue text), green */}
          <TouchableOpacity
            style={styles.topChantersBtn}
            onPress={() => navigation.navigate('TopChanters', {source: 'home'})}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={topChantersLabel}>
            <Text style={styles.topChantersBtnText}>{topChantersLabel}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.monthlyAutopayBtn}
            onPress={openMonthlyAutopayForm}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={
              t('monthlyAutoPayLinkButton') ||
              'Monthly Auto-Pay Link for small offerings'
            }>
            <Text style={styles.monthlyAutopayBtnText}>
              {t('monthlyAutoPayLinkButton') ||
                'Monthly Auto-Pay Link for small offerings'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.whatsappGroupBtn}
            onPress={() => void openWhatsAppGroup()}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={
              t('joinWhatsAppGroup') || 'Join our WhatsApp group'
            }>
            <Image
              source={require('../../../assets/images/whatsapp_logo.png')}
              style={styles.whatsappGroupLogo}
              resizeMode="contain"
            />
            <Text style={styles.whatsappGroupText}>
              {t('joinWhatsAppGroup') || 'Join our WhatsApp group'}
            </Text>
          </TouchableOpacity>

          {/* Meeting / Class — same slow border blink */}
          {activeMeeting && activeMeeting.enabled && activeMeeting.link ? (
            <Animated.View
              style={[
                styles.meetingCardWrapper,
                {
                  borderColor: meetingBorderColor,
                  borderWidth: meetingBorderWidth,
                },
              ]}>
          <TouchableOpacity
                style={styles.lalithaClassCard}
                onPress={onMeetingCardPress}
                activeOpacity={0.85}>
                <View style={styles.lalithaClassLeft}>
                  <View style={styles.lalithaClassIconBox}>
                    <Text style={styles.lalithaClassEmoji}>🪔</Text>
                  </View>
                  <View style={styles.lalithaClassCopy}>
                    <View style={styles.lalithaClassTitleRow}>
                      <Text style={styles.lalithaClassTitle} numberOfLines={2}>
                        {activeMeeting.title || t('lalithaSahasramClass')}
                      </Text>
                      {isMeetingLive ? (
                        <View style={styles.panchangLiveTag}>
                          <Text style={styles.panchangLiveDot}>●</Text>
                          <Text style={styles.panchangLiveText}>
                            {t('liveNow') || 'LIVE NOW'}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.meetingUpcomingTag}>
                          <Text style={styles.meetingUpcomingTagDot}>⏳</Text>
                          <Text style={styles.meetingUpcomingTagText}>
                            {t('startsIn') || 'STARTS IN'}
                          </Text>
                        </View>
                      )}
                    </View>
                    {!isMeetingLive && meetingCountdown ? (
                      <View style={styles.meetingCountdownBox}>
                        <Text style={styles.meetingCountdownDigits}>
                          ⏳ {meetingCountdown}
                        </Text>
                        {activeMeeting.time ? (
                          <Text
                            style={styles.meetingScheduledAtText}
                            numberOfLines={1}>
                            {' '}({activeMeeting.time})
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <Text style={styles.lalithaClassSub} numberOfLines={1}>
                        {activeMeeting.time
                          ? `⏰ ${activeMeeting.time}`
                          : t('lalithaSahasramClassSub')}
                      </Text>
                    )}
                  </View>
                </View>
                {isMeetingLive ? (
                  <View style={styles.lalithaJoinBtn}>
                    <Text style={styles.lalithaJoinText}>
                      {t('joinClass') || 'JOIN'}
                    </Text>
                    <Text style={styles.lalithaJoinArrow}>↗</Text>
                  </View>
                ) : (
                  <View style={styles.meetingSoonBtn}>
                    <Text style={styles.meetingSoonText}>WAIT ⏳</Text>
                  </View>
                )}
              </TouchableOpacity>
            </Animated.View>
          ) : null}

          <Modal
            visible={panchangModalVisible}
            animationType="fade"
            transparent={true}
            onRequestClose={() => setPanchangModalVisible(false)}>
            <View style={styles.modalBackdrop}>
              <TouchableOpacity
                style={styles.modalDismissArea}
                activeOpacity={1}
                onPress={() => setPanchangModalVisible(false)}
              />
              <View style={styles.panchangModalCard}>
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.modalKicker}>
              {panchang.festival ? t('todayFestival') : t('todayPanchangam')}
            </Text>
                  <View style={styles.modalActionRow}>
                    <TouchableOpacity
                      onPress={onSharePanchang}
                      hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                      style={styles.modalShareBadge}
                      activeOpacity={0.7}>
                      <Text style={styles.modalShareBadgeText}>
                        {t('sharePanchangam')}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setPanchangModalVisible(false)}
                      hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                      style={styles.modalCloseBtn}
                      activeOpacity={0.7}>
                      <Text style={styles.modalCloseText}>✕</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.panchangModalScrollContent}>
            <Text style={styles.dateLine}>
                    {formatPanchangDisplayDate(panchang, t) ||
                      panchang.displayDate ||
                      t('loadingToday')}
            </Text>
                  {panchang.festival ? (
                    <View style={styles.modalFestivalBlock}>
            <Text style={styles.cardTitle}>
                        {tt(festivalName(panchang.festival))}
            </Text>
                      {panchang.festival.description ? (
            <Text style={styles.cardMeta}>
                          {tt(panchang.festival.description)}
            </Text>
                      ) : null}
                    </View>
                  ) : null}
            {panchang.nextFestival && !panchang.festival ? (
              <Text style={styles.nextFestival}>
                      {t('next')}: {tt(festivalName(panchang.nextFestival))} ·{' '}
                      {festivalDateLabel(panchang.nextFestival.festivalDate, t)}
              </Text>
            ) : null}
                  <PanchangDetails panchang={panchang} />
                </ScrollView>

                <TouchableOpacity
                  style={styles.modalCloseFullBtn}
                  onPress={() => setPanchangModalVisible(false)}
                  activeOpacity={0.85}>
                  <Text style={styles.modalCloseFullBtnText}>
                    {t('cancel') || 'Close'}
                  </Text>
          </TouchableOpacity>
              </View>
            </View>
          </Modal>

          <Text style={[styles.section, styles.activitySection]}>
            {t('ourActivities')}
          </Text>
          <View style={[styles.grid, styles.activityGrid]}>
            {activityCards.map(card => {
              const info = activities[card.key];
              // Enrolled: Homam / Anna Daily Activities notice/data lives on Our Services.
              const hideForEnrolled =
                (card.key === 'homam' && homamEnrolledActive) ||
                (card.key === 'annasantharpana' && annaEnrolledActive);
              const isNew =
                !hideForEnrolled &&
                info.hasData &&
                seenVersions[card.key] !== info.version;
              const dateLabel = hideForEnrolled ? '' : info.dateLabel;
              return (
                <View key={card.key} style={styles.activityCol}>
                  <TouchableOpacity
                    style={[
                      styles.tile,
                      styles.activityTile,
                      isNew && styles.tileNotice,
                    ]}
                    activeOpacity={0.85}
                    onPress={() => onActivityPress(card.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${card.title}. ${card.sub}`}>
                    <View style={styles.activityTop}>
                      <View
                        style={[
                          styles.tileIcon,
                          styles.activityIcon,
                          card.tone === 'green'
                            ? styles.tileIconGreen
                            : styles.tileIconGold,
                        ]}>
                        <AppIcon
                          name={card.icon}
                          size={38}
                          color={Colors.sacredBrown}
                        />
                      </View>
                      {dateLabel ? (
                        <Text
                          style={styles.activityDateInTile}
                          numberOfLines={2}>
                          {dateLabel}
                        </Text>
                      ) : null}
                    </View>
                    {isNew ? (
                      <View style={styles.tileBadge}>
                        <Text style={styles.tileBadgeText}>1</Text>
                      </View>
                    ) : null}
                    <Text
                      style={styles.tileTitle}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}>
                      {card.title}
                    </Text>
                    {isNew ? (
                      <Text style={styles.tileNoticeText}>
                        🔔 {t('homamNewNotifications', {count: 1})}
                      </Text>
                    ) : (
                      <Text style={styles.tileSub}>{card.sub}</Text>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          <View
            style={[
              styles.grid,
              styles.activityGrid,
              styles.activityGridRow2,
            ]}>
            {(() => {
              const info = activities.other;
              const isNew =
                info.hasData && seenVersions.other !== info.version;
              return (
                <View style={styles.activityCol}>
                  <TouchableOpacity
                    style={[
                      styles.tile,
                      styles.activityTile,
                      isNew && styles.tileNotice,
                    ]}
                    activeOpacity={0.85}
                    onPress={() => onActivityPress('other')}
                    accessibilityRole="button"
                    accessibilityLabel={`${otherCard.title}. ${otherCard.sub}`}>
                    <View style={styles.activityTop}>
                      <View
                        style={[
                          styles.tileIcon,
                          styles.activityIcon,
                          styles.tileIconGold,
                        ]}>
                        <AppIcon
                          name={otherCard.icon}
                          size={38}
                          color={Colors.sacredBrown}
                        />
                      </View>
                      {info.dateLabel ? (
                        <Text
                          style={styles.activityDateInTile}
                          numberOfLines={2}>
                          {info.dateLabel}
                        </Text>
                      ) : null}
                    </View>
                    {isNew ? (
                      <View style={styles.tileBadge}>
                        <Text style={styles.tileBadgeText}>1</Text>
                      </View>
                    ) : null}
                    <Text
                      style={styles.tileTitle}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}>
                      {otherCard.title}
                    </Text>
                    {isNew ? (
                      <Text style={styles.tileNoticeText}>
                        🔔 {t('homamNewNotifications', {count: 1})}
                      </Text>
                    ) : (
                      <Text style={styles.tileSub}>{otherCard.sub}</Text>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })()}
            <View style={styles.activityCol}>
              <TouchableOpacity
                style={[styles.tile, styles.activityTile]}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('Orders')}
                accessibilityRole="button"
                accessibilityLabel={`${ordersActivityCard.title}. ${ordersActivityCard.sub}`}>
                <View style={styles.activityTop}>
                  <View
                    style={[
                      styles.tileIcon,
                      styles.activityIcon,
                      styles.tileIconGreen,
                    ]}>
                    <AppIcon
                      name={ordersActivityCard.icon}
                      size={38}
                      color={Colors.sacredBrown}
                    />
                  </View>
                </View>
                <Text
                  style={styles.tileTitle}
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}>
                  {ordersActivityCard.title}
                </Text>
                <Text style={styles.tileSub}>{ordersActivityCard.sub}</Text>
              </TouchableOpacity>
            </View>
          </View>

          <Text style={styles.section}>{t('quickActions')}</Text>
          <View style={styles.grid}>
            {visibleTiles.map((item, idx) => {
              const isOddLastTile =
                visibleTiles.length % 2 === 1 &&
                idx === visibleTiles.length - 1;
              const outOfStock =
                isSevaStockRoute(item.route) &&
                !isSevaOfferingInStock(sevaStock, item.route);
              const homamActivityNew =
                item.route === 'NithyaHomam' &&
                homamEnrolledActive &&
                activities.homam.hasData &&
                seenVersions.homam !== activities.homam.version;
              const annaActivityNew =
                item.route === 'Donate' &&
                annaEnrolledActive &&
                activities.annasantharpana.hasData &&
                seenVersions.annasantharpana !==
                  activities.annasantharpana.version;
              // Red card + badge = unread admin messages for that seva.
              // Enrolled: also surface Daily Activities Homam / Anna posts here.
              const templeReclaimUnread =
                templeReclaimOngoingCount > 0 &&
                templeReclaimLatestId > templeReclaimSeenId
                  ? templeReclaimOngoingCount
                  : 0;
              const sevaUnread =
                item.route === 'NithyaHomam'
                  ? homamUnread
                  : item.route === 'Donate'
                    ? annaUnread
                    : item.route === 'TempleReclaim'
                      ? templeReclaimUnread
                      : 0;
              const activityNewCount =
                (homamActivityNew ? 1 : 0) + (annaActivityNew ? 1 : 0);
              const noticeCount =
                sevaUnread + activityNewCount > 0
                  ? sevaUnread + activityNewCount
                  : 0;
              // Our Services tiles always show their Book Here / Enroll Here subtitle.
              const servicesSub = item.sub;
              return (
                <TouchableOpacity
                  key={(item as any).tileKey || item.route}
                  style={[
                    styles.tile,
                    isOddLastTile && styles.tileFullWidth,
                    noticeCount > 0 && styles.tileNotice,
                  ]}
                  activeOpacity={0.85}
                  onPress={() => {
                    if (outOfStock) {
                      Alert.alert(
                        t('outOfStockTitle') || 'Out of Stock',
                        t('sevaItemOutOfStockSoon', {item: item.itemName}) ||
                          `${item.itemName} is not available right now. It will be in stock soon.`,
                        [{text: t('ok') || 'OK'}],
                      );
                      return;
                    }
                    if (item.route === 'BanaLingam') {
                      void gateBaanalingamSevaPress({
                        t,
                        onAllow: () => navigation.navigate(item.route),
                        onAlreadyOrderedOk: () =>
                          navigation.navigate('SevaHub'),
                      });
                      return;
                    }
                    if (item.route === 'NithyaHomam') {
                      openNithyaHomamFromServices();
                      return;
                    }
                    if (item.route === 'Donate') {
                      openAnnaFromServices();
                      return;
                    }
                    if (item.route === 'TempleReclaim') {
                      if (templeReclaimLatestId > templeReclaimSeenId) {
                        setTempleReclaimSeenId(templeReclaimLatestId);
                        void AsyncStorage.setItem(
                          'temple_reclaim_seen_latest_id',
                          String(templeReclaimLatestId),
                        ).catch(() => {});
                      }
                      navigation.navigate(item.route);
                      return;
                    }
                    if (item.route === 'SevaHubForm') {
                      const book = (item as any).sevaProduct;
                      if (lekhanaCategory?.id && book?.id) {
                        navigation.navigate('SevaHubForm', {
                          sevaCategoryId: String(lekhanaCategory.id),
                          sevaCategoryKey: String(lekhanaCategory.key || ''),
                          sevaCategoryName: String(
                            lekhanaCategory.name || 'Lekhana Grandhalu',
                          ),
                          sevaProductId: String(book.id),
                          sevaProductTitle: String(item.itemName || book.title),
                          sevaProductDescription: String(
                            item.sub || book.description || '',
                          ),
                          sevaProductImageUrl: String(book.imageUrl || ''),
                          sevaProductJapaUnlockCount: Number(
                            book.japaUnlockCount || 0,
                          ),
                        });
                      } else {
                        navigation.navigate('SevaHub');
                      }
                      return;
                    }
                    navigation.navigate(item.route);
                  }}>
                  <View style={styles.tileTop}>
                    <View
                      style={[
                        styles.tileIcon,
                        item.tone === 'green'
                          ? styles.tileIconGreen
                          : styles.tileIconGold,
                      ]}>
                      {(item as any).imageUrl ? (
                        <Image
                          source={{uri: (item as any).imageUrl}}
                          style={{width: 38, height: 38, borderRadius: 10}}
                          resizeMode="cover"
                        />
                      ) : (
                        <AppIcon
                          name={item.icon}
                          size={38}
                          color={Colors.sacredBrown}
                        />
                      )}
                    </View>
                    {item.freeOfCost ? (
                      <Text style={styles.tileFreeLabel} numberOfLines={2}>
                        {t('freeOfCost')}
                      </Text>
                    ) : null}
                  </View>
                  {noticeCount > 0 ? (
                    <View style={styles.tileBadge}>
                      <Text style={styles.tileBadgeText}>
                        {noticeCount > 99 ? '99+' : noticeCount}
                      </Text>
                    </View>
                  ) : null}
                  <Text style={styles.tileTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  {noticeCount > 0 ? (
                    <Text style={styles.tileNoticeText}>
                      🔔 {t('homamNewNotifications', {count: noticeCount})}
                    </Text>
                  ) : (
                    <Text style={styles.tileSub} numberOfLines={3}>
                      {servicesSub}
                    </Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Today's To Do tasks above Panchangam when any exist. */}
          {todayTasks.length > 0 ? (
            <View style={styles.homeTasksCard}>
              <Text style={styles.homeTasksTitle}>
                {t('calDayTasksHeading')}
              </Text>
              {todayTasks.map(task => (
                <TouchableOpacity
                  key={task.clientId}
                  style={[
                    styles.homeTaskRow,
                    task.isDone
                      ? styles.homeTaskRowDone
                      : styles.homeTaskRowPending,
                  ]}
                  activeOpacity={0.75}
                  onPress={() =>
                    navigation.navigate('CalendarDay', {
                      date: task.taskDate,
                    })
                  }>
                  <Text
                    style={[
                      styles.homeTaskLine,
                      task.isDone && styles.homeTaskLineDone,
                    ]}>
                    {t('calTaskForTime', {
                      title: task.title,
                      time: formatClock(task.taskTime, t, language),
                    })}
                  </Text>
                  {task.isDone ? (
                    <Text style={styles.homeTaskDoneBadge}>{t('calDone')}</Text>
                  ) : null}
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          {/* After all Our Services tiles */}
          <View style={styles.todoCardWrapper}>
            <TouchableOpacity
              style={styles.panchangButton}
              onPress={() => navigation.navigate('Calendar')}
              activeOpacity={0.85}>
              <View style={styles.panchangButtonLeft}>
                <Text style={styles.panchangButtonIcon}>✅</Text>
                <View>
                  <Text style={styles.panchangButtonText}>
                    {t('todoList') || 'To-Do List'}
                  </Text>
                  <Text style={styles.todoCardSub}>
                    {t('todoListSub') || 'Manage your daily spiritual tasks'}
                  </Text>
                </View>
              </View>
              <View style={styles.panchangButtonRight}>
                <Text style={styles.panchangButtonArrow}>→</Text>
              </View>
            </TouchableOpacity>
          </View>

          <Animated.View
            style={[
              styles.panchangCardWrapper,
              {
                borderColor: panchangBorderColor,
                borderWidth: panchangBorderWidth,
              },
            ]}>
            <TouchableOpacity
              style={styles.panchangButton}
              onPress={() => navigation.navigate('Festivals')}
              activeOpacity={0.85}>
              <View style={styles.panchangButtonLeft}>
                <Text style={styles.panchangButtonIcon}>📅</Text>
                <Text style={styles.panchangButtonText}>
                  {t('panchangam') || 'Panchangam'}
                </Text>
              </View>
              <View style={styles.panchangButtonRight}>
                <Text style={styles.panchangButtonDate} numberOfLines={1}>
                  {formatPanchangDisplayDate(panchang, t) ||
                    panchang.displayDate ||
                    ''}
                </Text>
                <Text style={styles.panchangButtonArrow}>→</Text>
              </View>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>
      </View>
      <BottomTabs active="Home" />
    </SafeAreaView>
  );
};

export default HomeScreen;

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Colors.background},
  shareBtn: {
    justifyContent: 'center',
  },
  shareLabel: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  body: {flex: 1, paddingHorizontal: 12},
  scrollContent: {paddingBottom: 40},
  greet: {
    fontSize: 22,
    lineHeight: 32,
    fontWeight: '800',
    color: Colors.leafGreen,
    includeFontPadding: true,
    marginBottom: 8,
  },
  wish: {
    marginTop: 4,
    marginBottom: 16,
    color: Colors.sacredBrown,
    lineHeight: 22,
    includeFontPadding: true,
  },
  noticeCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    padding: 14,
    marginBottom: 14,
  },
  noticeCopy: {flex: 1},
  noticeKicker: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 11,
    lineHeight: 18,
    includeFontPadding: true,
  },
  noticeTitle: {
    marginTop: 4,
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 17,
    lineHeight: 26,
    includeFontPadding: true,
  },
  noticeSub: {
    marginTop: 4,
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    includeFontPadding: true,
  },
  festival: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    marginBottom: 14,
  },
  homeTasksCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
    marginBottom: 12,
  },
  homeTasksTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
  homeTaskRow: {
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 4,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  homeTaskRowPending: {
    backgroundColor: PENDING_BG,
    borderColor: PENDING_BORDER,
    borderLeftColor: PENDING_COLOR,
  },
  homeTaskRowDone: {
    backgroundColor: DONE_BG,
    borderColor: DONE_BORDER,
    borderLeftColor: DONE_COLOR,
  },
  homeTaskLine: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
    paddingRight: 8,
  },
  homeTaskLineDone: {
    textDecorationLine: 'line-through',
    color: DONE_COLOR,
  },
  homeTaskDoneBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: DONE_COLOR,
  },
  todoCardWrapper: {
    marginTop: 14,
    marginBottom: 4,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E8D2A6',
    backgroundColor: Colors.white,
    overflow: 'hidden',
  },
  todoCardSub: {
    marginTop: 2,
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  panchangCardWrapper: {
    backgroundColor: '#FFFDF7',
    borderRadius: 16,
    borderWidth: 1.5,
    marginBottom: 12,
    shadowColor: '#56350F',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 2,
    overflow: 'hidden',
  },
  panchangButton: {
    backgroundColor: '#FFFDF7',
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panchangLiveTag: {
    backgroundColor: '#DC2626',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginLeft: 4,
  },
  panchangLiveDot: {
    color: '#FFF',
    fontSize: 7,
  },
  panchangLiveText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  whatsappGroupBtn: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#25D366',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 16,
    marginTop: 0,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#1EBE57',
  },
  // Logo sits directly before the text, in the same centred row.
  whatsappGroupLogo: {
    width: 22,
    height: 22,
    marginRight: 8,
  },
  whatsappGroupText: {
    flexShrink: 1,
    color: '#FFFFFF',
    // Lighter than the other buttons' 800 because the text is larger (17 px).
    fontWeight: '600',
    fontSize: 17,
    textAlign: 'center',
  },
  // Saffron (top of the India flag): official flag colour #FF9933.
  topChantersBtn: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF9933',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E67E22',
  },
  topChantersBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
    textAlign: 'center',
  },
  // White with Ashoka Chakra blue text (middle of the India flag).
  monthlyAutopayBtn: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: '#06038D',
  },
  monthlyAutopayBtnText: {
    color: '#06038D',
    fontWeight: '800',
    fontSize: 14,
    textAlign: 'center',
  },
  meetingCardWrapper: {
    backgroundColor: '#FFFDF7',
    borderRadius: 16,
    borderWidth: 1.5,
    marginBottom: 16,
    shadowColor: '#56350F',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 2,
    overflow: 'hidden',
  },
  lalithaClassCard: {
    backgroundColor: '#FFFDF7',
    paddingVertical: 13,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lalithaClassLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    paddingRight: 8,
  },
  lalithaClassIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lalithaClassEmoji: {
    fontSize: 22,
  },
  lalithaClassCopy: {
    flex: 1,
  },
  lalithaClassTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  lalithaClassTitle: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: '55%',
    color: Colors.sacredBrown,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  meetingUpcomingTag: {
    backgroundColor: '#FEF3C7',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginLeft: 4,
  },
  meetingUpcomingTagDot: {
    fontSize: 8,
  },
  meetingUpcomingTagText: {
    color: '#B45309',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  meetingCountdownBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    flexWrap: 'wrap',
  },
  meetingCountdownDigits: {
    color: '#D97706',
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  meetingScheduledAtText: {
    color: '#8C6C42',
    fontSize: 11.5,
    fontWeight: '600',
  },
  meetingSoonBtn: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meetingSoonText: {
    color: '#92400E',
    fontWeight: '900',
    fontSize: 11,
    letterSpacing: 0.3,
  },
  lalithaClassSub: {
    color: '#8C6C42',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  lalithaJoinBtn: {
    backgroundColor: Colors.templeGold,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  lalithaJoinText: {
    color: Colors.sacredBrown,
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.4,
  },
  lalithaJoinArrow: {
    color: Colors.sacredBrown,
    fontWeight: '900',
    fontSize: 13,
  },
  panchangButtonLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  panchangButtonIcon: {
    fontSize: 18,
  },
  panchangButtonText: {
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
    includeFontPadding: true,
  },
  panchangButtonRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  panchangButtonDate: {
    color: '#8C6C42',
    fontSize: 13,
    fontWeight: '700',
    maxWidth: 160,
    includeFontPadding: true,
  },
  panchangButtonArrow: {
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalDismissArea: {
    ...StyleSheet.absoluteFillObject,
  },
  panchangModalCard: {
    width: '100%',
    maxHeight: '85%',
    backgroundColor: Colors.white,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F2EBE0',
  },
  modalKicker: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.5,
    includeFontPadding: true,
  },
  modalActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalShareBadge: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    backgroundColor: '#E4EFDF',
    borderRadius: 12,
  },
  modalShareBadgeText: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 12,
    letterSpacing: 0.5,
  },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F3EBE0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  panchangModalScrollContent: {
    paddingVertical: 8,
  },
  modalFestivalBlock: {
    marginTop: 6,
    marginBottom: 4,
  },
  modalCloseFullBtn: {
    marginTop: 12,
    backgroundColor: Colors.leafGreen,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseFullBtnText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
  panchangHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  panchangHeadTitle: {
    flex: 1,
  },
  dateLine: {
    marginTop: 8,
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 14,
    lineHeight: 22,
    includeFontPadding: true,
  },
  nextFestival: {
    marginTop: 8,
    color: Colors.sacredBrown,
    fontWeight: '700',
    lineHeight: 22,
    includeFontPadding: true,
  },
  resumeChevron: {
    fontSize: 14,
    color: Colors.templeGold,
    fontWeight: '800',
    flexShrink: 0,
    marginLeft: 8,
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#F2EBE0',
    marginVertical: 12,
  },
  todayLabel: {
    marginTop: 14,
    color: Colors.leafGreen,
    fontWeight: '700',
    lineHeight: 22,
    includeFontPadding: true,
  },
  row: {flexDirection: 'row', gap: 10, marginBottom: 14},
  half: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  kicker: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 12,
    lineHeight: 20,
    letterSpacing: 0,
    includeFontPadding: true,
  },
  big: {
    marginTop: 8,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  cardTitle: {
    marginTop: 6,
    fontSize: 17,
    lineHeight: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: true,
  },
  cardMeta: {
    marginTop: 4,
    color: Colors.textSecondary,
    lineHeight: 22,
    includeFontPadding: true,
  },
  promo: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    marginBottom: 12,
  },
  link: {
    marginTop: 10,
    color: Colors.templeGold,
    fontWeight: '800',
    lineHeight: 22,
    includeFontPadding: true,
  },
  section: {
    marginTop: 8,
    marginBottom: 10,
    fontSize: 18,
    lineHeight: 28,
    // A touch bolder for Daily Activities / Our Services only (not tile titles).
    fontWeight: '900',
    fontFamily: Platform.OS === 'android' ? 'sans-serif-medium' : undefined,
    color: Colors.leafGreen,
    includeFontPadding: true,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingBottom: 24,
  },
  tileFullWidth: {
    width: '100%',
  },
  tile: {
    width: '48%',
    backgroundColor: Colors.white,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 9,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  tileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
    minHeight: 42,
  },
  tileIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  tileIconGold: {
    backgroundColor: '#F3E2C6',
  },
  tileIconGreen: {
    backgroundColor: '#E4EFDF',
  },
  tileFreeLabel: {
    flex: 1,
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: Colors.leafGreen,
    includeFontPadding: false,
  },
  tileTitle: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '800',
    color: Colors.sacredBrown,
    includeFontPadding: false,
    paddingBottom: 1,
  },
  tileSub: {
    marginTop: 3,
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 18,
    includeFontPadding: false,
    paddingBottom: 1,
  },
  // Daily Activities: keep icon + date row; only share larger type/icons.
  activitySection: {marginBottom: 4},
  activityGrid: {paddingBottom: 0},
  activityGridRow2: {marginTop: 4},
  activityCol: {width: '48%', marginBottom: 0},
  activityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  activityIcon: {marginBottom: 0},
  activityDateInTile: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  activityTile: {width: '100%', flex: 1, marginBottom: 0},
  otherActivityTile: {width: '100%', marginBottom: 0},
  // New content the member has not opened yet.
  tileNew: {
    borderColor: '#E67E22',
    borderWidth: 2,
    backgroundColor: '#FFF8EC',
  },
  tileNotice: {
    borderColor: '#D32F2F',
    borderWidth: 1.5,
  },
  tileBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 5,
    backgroundColor: '#D32F2F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    includeFontPadding: false,
  },
  tileNoticeText: {
    marginTop: 3,
    color: '#B3261E',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    includeFontPadding: false,
    paddingBottom: 1,
  },
});
