import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';

import Colors from '../../theme/colors';
import apiService, { getApiError } from '../../services/apiService';
import AdminScreenLayout from './AdminScreenLayout';
import DatePickerModal from '../common/DatePickerModal';
import KeyboardSheetBackdrop, {
  useKeyboardHeight,
} from '../../components/KeyboardSheetBackdrop';
import { useSheetBottomPad } from '../../utils/safeArea';
import { alertExcelError, downloadAdminExcel } from './adminExcelDownload';
import { useLanguage } from '../../i18n/LanguageContext';
import { TranslationKey } from '../../i18n/en';
import { pickAudioFile, pickFeedbackVideo } from '../../services/mediaPick';
import { pickCroppedPhoto } from '../../services/cropPhoto';
import { resolveMediaUrl } from '../../services/profilePhoto';
import {
  formatPreferDatesList,
  hasPastPreferDate,
  hasUpcomingPreferDate,
  parsePreferDates,
  preferDatesInclude,
} from '../../utils/preferDates';
import { formatPaymentUtr } from './paymentDisplay';

export type SevaDonationItem = {
  id: string;
  userId?: number | null;
  donationType: string;
  amount: number;
  donorName: string;
  donorPhone: string;
  preferDate: string;
  occasion?: string;
  forWhom?: string;
  personName?: string;
  cityName?: string;
  remarks?: string;
  transactionId?: string;
  donatedAt?: string;
  adminReply?: string | null;
  adminRepliedAt?: string | null;
};

/** A registered devotee the admin added by hand (may have no offering of this seva). */
type ManualDevotee = {
  userId: number;
  userCode?: string;
  name: string;
  email?: string;
  mobile?: string;
  mobileNumber?: string;
  cityName?: string;
  gothram?: string;
  nakshatram?: string;
  /** Optional prefer date (YYYY-MM-DD), Anna Santharpana only. */
  preferDate?: string;
  /** When the admin added the devotee (ISO time). */
  addedAt?: string;
};

/** Selection key for a manually added devotee inside `selectedIds`. */
const manualKey = (userId: number) => `m-${userId}`;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const MONTH_NAME_KEYS: TranslationKey[] = [
  'monthJan',
  'monthFeb',
  'monthMar',
  'monthApr',
  'monthMay',
  'monthJun',
  'monthJul',
  'monthAug',
  'monthSep',
  'monthOct',
  'monthNov',
  'monthDec',
];

/** English month names for Nithya Homam message templates ({month} / {prev_month}). */
const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** YYYY-MM-DD in India time, the same clock the server uses for Upcoming / Past. */
const istDateStamp = (value: Date | number): string => {
  const time = value instanceof Date ? value.getTime() : value;
  return new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);
};

/** YYYY-MM in India time (for Nithya Homam month filter). */
const istMonthStamp = (value: Date | number = Date.now()): string =>
  istDateStamp(value).slice(0, 7);

type TranslateFn = (
  key: TranslationKey,
  vars?: Record<string, string | number>,
) => string;

/** Last 24 months ending at current IST month, newest first (payment-month dropdown). */
const buildMonthOptions = (t: TranslateFn) => {
  const now = new Date(Date.now() + IST_OFFSET_MS);
  const options: { value: string; label: string }[] = [];
  for (let i = 0; i < 24; i += 1) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1),
    );
    const value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(
      2,
      '0',
    )}`;
    options.push({
      value,
      label: `${t(MONTH_NAME_KEYS[d.getUTCMonth()])} ${d.getUTCFullYear()}`,
    });
  }
  return options;
};

const formatMonthLabel = (yyyyMm: string, t: TranslateFn) => {
  if (!/^\d{4}-\d{2}$/.test(yyyyMm)) {
    return yyyyMm;
  }
  const [y, m] = yyyyMm.split('-');
  const monthIdx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${t(MONTH_NAME_KEYS[monthIdx])} ${y}`;
};

/**
 * The date an added devotee is filed under. Same rule as the other cards: the
 * prefer date, or the day they were added when no prefer date is set.
 */
const manualEffectiveDate = (devotee: ManualDevotee): string => {
  const preferred = String(devotee.preferDate || '')
    .trim()
    .slice(0, 10);
  if (preferred) {
    return preferred;
  }
  const added = devotee.addedAt ? new Date(devotee.addedAt) : null;
  return added && !Number.isNaN(added.getTime()) ? istDateStamp(added) : '';
};

/** Upcoming when the date is today or later, otherwise Past (same as the server). */
const manualBucket = (devotee: ManualDevotee): 'upcoming' | 'past' =>
  manualEffectiveDate(devotee) >= istDateStamp(Date.now())
    ? 'upcoming'
    : 'past';

/** Prefer date (first / only), else payment day — used for Homam single-date sort. */
const donationEffectiveDate = (item: SevaDonationItem): string => {
  const dates = parsePreferDates(item.preferDate);
  if (dates.length) {
    return dates[0];
  }
  return String(item.donatedAt || '')
    .trim()
    .slice(0, 10);
};

/**
 * Anna multi-date: a row can count in Upcoming and/or Past when it has dates
 * in both (e.g. today = past, tomorrow = upcoming).
 */
const countDonationBuckets = (
  rows: SevaDonationItem[],
  today: string,
): { upcoming: number; past: number; total: number } => {
  let upcoming = 0;
  let past = 0;
  for (const row of rows) {
    const donated = String(row.donatedAt || '')
      .trim()
      .slice(0, 10);
    const up = hasUpcomingPreferDate(row.preferDate, today, donated);
    const pastDay = hasPastPreferDate(row.preferDate, today, donated);
    if (up) {
      upcoming += 1;
    }
    if (pastDay) {
      past += 1;
    }
    if (!up && !pastDay) {
      past += 1;
    }
  }
  return { upcoming, past, total: rows.length };
};

/** Stamp (YYYY-MM-DD) from a locally picked date. */
const pickedDateStamp = (selected: Date): string => {
  const yyyy = selected.getFullYear();
  const mm = String(selected.getMonth() + 1).padStart(2, '0');
  const dd = String(selected.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

type TabScope = 'upcoming' | 'past' | 'all';

const QUICK_TEMPLATES = [
  'Prasad dispatched 🙏',
  'Sankalpam performed with your Gotram & Nakshatram 🔥',
  'We will contact you shortly regarding the seva arrangements 🪔',
  'Seva successfully performed. May Lord Shiva bless you and your family! 🕉️',
];

/** Title + message template (Nithya Homam). {prev_month} and {month} fill in automatically (IST). */
const NITHYA_FULL_TEMPLATE = {
  title: 'Nitya Homam Blessings🙏',
  message: [
    'Homam and abhishekam on your given names was successfully completed for the month of {prev_month} Please register for Homa bhasmam as prasadham.',
    '',
    'Please continue to pay the pooja dhakshana of 500 rupees for the month of {month}.',
    '',
    'You can see the homam photos in the Daily activities on home screen please continue to see the daily Homam photos and videos done on your name',
    '',
    'Parmeswara anugraham🙌',
    'Maa kali and Bhirav bless your family 🙌',
    '',
    'Ravi Shankar',
  ].join('\n'),
};

/** Anna Santharpana title template. The date in front is today (IST) and editable. */
const ANNA_TITLE_TEMPLATE_BODY =
  'As per your request Anna santhrpana was done as per your given names and gotras Anna Santarpana Anna Seva for 375 persons';

/** Today's date in India as DD.MM.YY, e.g. "02.12.26". */
const istDateDotted = (): string => {
  const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd}.${mm}.${yy}`;
};

/** Replaces {prev_month} and {month} with the IST previous and current month names. */
const fillMonthPlaceholders = (text: string): string => {
  const istMonth = new Date(Date.now() + 5.5 * 60 * 60 * 1000).getUTCMonth();
  const prevMonth = (istMonth + 11) % 12;
  return text
    .replace(/\{prev_month\}/g, MONTH_NAMES_EN[prevMonth])
    .replace(/\{month\}/g, MONTH_NAMES_EN[istMonth]);
};

const pad = (n: number) => String(n).padStart(2, '0');

const toScheduleStamp = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`;

const defaultLater = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d;
};

const formatDateLabel = (date: Date) =>
  date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

const formatTimeLabel = (date: Date) =>
  date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

const handleCall = (mobile?: string) => {
  if (!mobile) return;
  const clean = mobile.replace(/[^\d+]/g, '');
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Call Error', 'Unable to open phone dialer.');
  });
};

const handleWhatsApp = (mobile?: string) => {
  if (!mobile) return;
  let clean = mobile.replace(/[^\d]/g, '');
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('WhatsApp Error', 'Unable to open WhatsApp.');
  });
};

/**
 * Formats prefer date(s). Multi-day lists become "11 Dec 2026, 12 Dec 2026".
 * Single dates stay DD.MM.YYYY for existing admin cards.
 */
const formatPreferDate = (raw?: string | null): string => {
  if (!raw) return '';
  const multi = parsePreferDates(raw);
  if (multi.length > 1) {
    return formatPreferDatesList(raw);
  }
  const str = multi[0] || String(raw).trim();
  if (!str) return '';

  // Already DD.MM.YYYY
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) {
    return str;
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const match = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) {
    const [, y, m, d] = match;
    return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
  }

  try {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, '0');
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      return `${dd}.${mm}.${yyyy}`;
    }
  } catch {
    // fallback
  }

  return str;
};

/**
 * Formats datetime strings (e.g. donatedAt) to DD.MM.YYYY HH:mm:ss
 */
const formatDisplayDate = (raw?: string | null): string => {
  if (!raw) return '—';
  const str = String(raw).trim();
  if (!str || str === '—') return '—';

  // YYYY-MM-DD HH:mm:ss
  const matchWithTime = str.match(
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s+(\d{1,2}:\d{2}(?::\d{2})?)/,
  );
  if (matchWithTime) {
    const [, y, m, d, time] = matchWithTime;
    return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y} ${time}`;
  }

  // YYYY-MM-DD
  const matchDate = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (matchDate) {
    const [, y, m, d] = matchDate;
    return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
  }

  try {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, '0');
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      const hh = String(parsed.getHours()).padStart(2, '0');
      const min = String(parsed.getMinutes()).padStart(2, '0');
      const sec = String(parsed.getSeconds()).padStart(2, '0');
      return `${dd}.${mm}.${yyyy} ${hh}:${min}:${sec}`;
    }
  } catch {
    // fallback
  }

  return str;
};

const formatDate = (raw?: string) => formatPreferDate(raw) || '—';

const remarkField = (remarks: string | undefined, label: string) => {
  const raw = String(remarks || '');
  if (!raw) {
    return '';
  }
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = raw.match(new RegExp(`${escaped}\\s*:\\s*([^|]+)`, 'i'));
  return String(match?.[1] || '').trim();
};

const AdminSevaDetailListScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const sheetBottomPad = useSheetBottomPad(20);
  const keyboardHeight = useKeyboardHeight();
  const { t } = useLanguage();

  const sevaType = String(route.params?.type || 'ANNADANAM').toUpperCase();
  const screenTitle =
    route.params?.title ||
    (sevaType === 'ANNADANAM'
      ? t('annaSantharpana') || 'Anna Santharpana'
      : t('nithyaHomam') || 'Nithya Homam');

  const [activeTab, setActiveTab] = useState<TabScope>('upcoming');
  const [preferDateFilter, setPreferDateFilter] = useState('');
  // Nithya Homam: filter paid cards by payment month (donated_at; default = current IST month).
  const [paymentMonth, setPaymentMonth] = useState(
    sevaType === 'NITHYA_HOMAM' ? istMonthStamp() : '',
  );
  const [monthDropdownOpen, setMonthDropdownOpen] = useState(false);
  const monthOptions = useMemo(() => buildMonthOptions(t), [t]);
  const paymentMonthLabel = useMemo(() => {
    if (!paymentMonth) {
      return t('allMonths') || 'All months';
    }
    return (
      monthOptions.find(opt => opt.value === paymentMonth)?.label ||
      formatMonthLabel(paymentMonth, t)
    );
  }, [paymentMonth, monthOptions, t]);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<SevaDonationItem[]>([]);
  const [counts, setCounts] = useState({ upcoming: 0, past: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Date picker state (filter vs edit prefer-date)
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [datePickerValue, setDatePickerValue] = useState<Date>(new Date());
  const [datePickerMode, setDatePickerMode] = useState<
    'filter' | 'edit' | 'manualAdd' | 'manualEdit'
  >('filter');
  // Added devotee whose prefer date is being chosen (on Add, or later on edit).
  const [manualDateTarget, setManualDateTarget] =
    useState<ManualDevotee | null>(null);

  // Reply modal state
  const [replyModalVisible, setReplyModalVisible] = useState(false);
  const [selectedDonation, setSelectedDonation] =
    useState<SevaDonationItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Edit modal state
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editDonorName, setEditDonorName] = useState('');
  const [editDonorPhone, setEditDonorPhone] = useState('');
  const [editPreferDate, setEditPreferDate] = useState('');
  const [editOccasion, setEditOccasion] = useState('');
  const [editForWhom, setEditForWhom] = useState('');
  const [editPersonName, setEditPersonName] = useState('');
  const [editGothram, setEditGothram] = useState('');
  const [editNakshatram, setEditNakshatram] = useState('');
  const [editComments, setEditComments] = useState('');

  // Devotees added by hand (saved on the server per seva).
  const [manualDevotees, setManualDevotees] = useState<ManualDevotee[]>([]);
  const [addQuery, setAddQuery] = useState('');
  const [addResults, setAddResults] = useState<ManualDevotee[]>([]);
  const [addSearching, setAddSearching] = useState(false);
  const [addSearched, setAddSearched] = useState(false);
  const [addingUserId, setAddingUserId] = useState<number | null>(null);

  // Checklist & Broadcast State
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [broadcastTitle, setBroadcastTitle] = useState(
    sevaType === 'NITHYA_HOMAM' ? 'Monthly Subscription Post' : '',
  );
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastSchedule, setBroadcastSchedule] = useState<'Now' | 'Later'>(
    'Now',
  );
  const [broadcastScheduledAt, setBroadcastScheduledAt] =
    useState<Date>(defaultLater);
  const [showBroadcastDate, setShowBroadcastDate] = useState(false);
  const [showBroadcastTime, setShowBroadcastTime] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  // Optional photo / video / audio / link sent with a Nithya Homam message.
  const [homamImageUrl, setHomamImageUrl] = useState('');
  const [homamVideoUrl, setHomamVideoUrl] = useState('');
  const [homamAudioUrl, setHomamAudioUrl] = useState('');
  const [homamLinkUrl, setHomamLinkUrl] = useState('');
  const [homamLinkLabel, setHomamLinkLabel] = useState('');
  const [homamUploading, setHomamUploading] = useState<
    '' | 'image' | 'video' | 'audio'
  >('');

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await downloadAdminExcel('seva', `${screenTitle} Report`, {
        sevaType,
        scope: activeTab,
        preferDate: preferDateFilter,
        ...(sevaType === 'NITHYA_HOMAM' && paymentMonth
          ? { paymentMonth }
          : {}),
      });
    } catch (err) {
      alertExcelError(err);
    } finally {
      setExporting(false);
    }
  };

  const loadData = useCallback(async () => {
    setError('');
    try {
      const params = new URLSearchParams();
      params.append('type', sevaType);
      // Homam + Anna: load full set, then bucket Upcoming/Past locally so
      // multi prefer-dates (Anna) and payment-month (Homam) stay consistent.
      params.append(
        'scope',
        sevaType === 'NITHYA_HOMAM' || sevaType === 'ANNADANAM'
          ? 'all'
          : activeTab,
      );
      if (preferDateFilter) {
        params.append('preferDate', preferDateFilter);
      }
      if (sevaType === 'NITHYA_HOMAM' && paymentMonth) {
        params.append('paymentMonth', paymentMonth);
      }
      if (search.trim()) {
        params.append('search', search.trim());
      }

      const res = await apiService.get(
        `/admin/seva-donations?${params.toString()}`,
      );
      const data = res.data?.data || {};
      let allRows: SevaDonationItem[] = data.items || [];
      const today = String(data.today || istDateStamp(Date.now())).slice(0, 10);

      // Prefer-date filter must match any selected day in a multi-date list.
      if (
        sevaType === 'ANNADANAM' &&
        preferDateFilter &&
        preferDateFilter !== '__none__' &&
        /^\d{4}-\d{2}-\d{2}$/.test(preferDateFilter)
      ) {
        allRows = allRows.filter(row =>
          preferDatesInclude(row.preferDate, preferDateFilter),
        );
      }

      if (sevaType === 'NITHYA_HOMAM' || sevaType === 'ANNADANAM') {
        const bucketed = countDonationBuckets(allRows, today);
        setCounts(bucketed);
        if (activeTab === 'upcoming') {
          setItems(
            allRows.filter(row =>
              hasUpcomingPreferDate(
                row.preferDate,
                today,
                String(row.donatedAt || '').slice(0, 10),
              ),
            ),
          );
        } else if (activeTab === 'past') {
          setItems(
            allRows.filter(row =>
              hasPastPreferDate(
                row.preferDate,
                today,
                String(row.donatedAt || '').slice(0, 10),
              ),
            ),
          );
        } else {
          setItems(allRows);
        }
      } else {
        setItems(allRows);
        if (data.counts) {
          setCounts({
            upcoming: Number(data.counts.upcoming || 0),
            past: Number(data.counts.past || 0),
            total: Number(data.counts.total || 0),
          });
        }
      }
    } catch (err) {
      setError(getApiError(err, 'Could not load seva offerings.'));
      setItems([]);
      if (sevaType === 'NITHYA_HOMAM') {
        setCounts({ upcoming: 0, past: 0, total: 0 });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sevaType, activeTab, preferDateFilter, paymentMonth, search]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );

  const loadManualDevotees = useCallback(async () => {
    try {
      const res = await apiService.get(
        `/admin/seva-recipients?type=${encodeURIComponent(sevaType)}`,
      );
      setManualDevotees(res.data?.data?.users || []);
    } catch {
      // Keep whatever is already shown; the main list reports its own errors.
    }
  }, [sevaType]);

  useFocusEffect(
    useCallback(() => {
      loadManualDevotees();
    }, [loadManualDevotees]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
    loadManualDevotees();
  };

  const searchDevoteesToAdd = async () => {
    const q = addQuery.trim();
    if (q.length < 2 && !/^\d+$/.test(q)) {
      Alert.alert(
        'Search devotee',
        'Enter a user ID, phone number, name or email (at least 2 characters).',
      );
      return;
    }
    setAddSearching(true);
    try {
      const res = await apiService.get(
        `/admin/seva-recipients/search?q=${encodeURIComponent(q)}`,
      );
      setAddResults(res.data?.data?.users || []);
      setAddSearched(true);
    } catch (err) {
      Alert.alert(
        'Search failed',
        getApiError(err, 'Could not search devotees.'),
      );
    } finally {
      setAddSearching(false);
    }
  };

  const addDevotee = async (devotee: ManualDevotee, preferDate = '') => {
    setAddingUserId(devotee.userId);
    try {
      const res = await apiService.post('/admin/seva-recipients', {
        type: sevaType,
        userId: devotee.userId,
        // Optional: an empty date never blocks adding.
        ...(sevaType === 'ANNADANAM' && preferDate ? { preferDate } : {}),
      });
      const user: ManualDevotee = {
        ...devotee,
        ...(res.data?.data?.user || {}),
      };
      setManualDevotees(prev =>
        prev.some(item => item.userId === user.userId)
          ? prev.map(item => (item.userId === user.userId ? user : item))
          : [user, ...prev],
      );
      // Added devotees start ticked so they are included in the message.
      setSelectedIds(prev => ({ ...prev, [manualKey(user.userId)]: true }));
      setAddResults(prev => prev.filter(item => item.userId !== user.userId));
      if (res.data?.data?.alreadyAdded) {
        Alert.alert('Already added', 'This devotee is already in the list.');
      } else if (sevaType === 'ANNADANAM') {
        const bucket = manualBucket(user);
        if (activeTab !== 'all' && bucket !== activeTab) {
          Alert.alert(
            'Devotee added',
            `${user.name || 'Devotee'} was added and is shown in the ${
              bucket === 'upcoming' ? 'Upcoming' : 'Past'
            } tab.`,
          );
        }
      }
    } catch (err) {
      Alert.alert('Add failed', getApiError(err, 'Could not add devotee.'));
    } finally {
      setAddingUserId(null);
    }
  };

  /** Add button: Anna Santharpana asks for an optional prefer date first. */
  const onAddPress = (devotee: ManualDevotee) => {
    if (sevaType !== 'ANNADANAM') {
      addDevotee(devotee);
      return;
    }
    Alert.alert(
      'Prefer date',
      `Choose a prefer date for ${
        devotee.name || 'this devotee'
      }. It is optional and you can add or change it later.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Add without date', onPress: () => addDevotee(devotee) },
        {
          text: 'Choose date',
          onPress: () => {
            setManualDateTarget(devotee);
            setDatePickerMode('manualAdd');
            setDatePickerValue(new Date());
            setShowDatePicker(true);
          },
        },
      ],
    );
  };

  /** Save a new, changed or cleared prefer date on an added devotee. */
  const saveManualPreferDate = async (
    devotee: ManualDevotee,
    preferDate: string,
  ) => {
    try {
      await apiService.put(
        `/admin/seva-recipients/${devotee.userId}/prefer-date`,
        {
          type: sevaType,
          preferDate,
        },
      );
      setManualDevotees(prev =>
        prev.map(item =>
          item.userId === devotee.userId ? { ...item, preferDate } : item,
        ),
      );
    } catch (err) {
      Alert.alert(
        'Could not save date',
        getApiError(err, 'Could not save the prefer date.'),
      );
    }
  };

  const editManualPreferDate = (devotee: ManualDevotee) => {
    const openPicker = () => {
      setManualDateTarget(devotee);
      setDatePickerMode('manualEdit');
      const parsed = devotee.preferDate ? new Date(devotee.preferDate) : null;
      setDatePickerValue(
        parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date(),
      );
      setShowDatePicker(true);
    };
    const buttons: any[] = [{ text: 'Cancel', style: 'cancel' }];
    if (devotee.preferDate) {
      buttons.push({
        text: 'Clear date',
        style: 'destructive',
        onPress: () => saveManualPreferDate(devotee, ''),
      });
    }
    buttons.push({
      text: devotee.preferDate ? 'Change date' : 'Choose date',
      onPress: openPicker,
    });
    Alert.alert(
      'Prefer date',
      `${devotee.name || 'Devotee'}${
        devotee.preferDate
          ? ` - ${formatPreferDate(devotee.preferDate)}`
          : ' - not specified'
      }`,
      buttons,
    );
  };

  const removeDevotee = (devotee: ManualDevotee) => {
    Alert.alert(
      'Remove devotee',
      `Remove ${
        devotee.name || 'this devotee'
      } from this list? Their account is not deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiService.delete(
                `/admin/seva-recipients/${
                  devotee.userId
                }?type=${encodeURIComponent(sevaType)}`,
              );
              setManualDevotees(prev =>
                prev.filter(item => item.userId !== devotee.userId),
              );
              setSelectedIds(prev => {
                const next = { ...prev };
                delete next[manualKey(devotee.userId)];
                return next;
              });
            } catch (err) {
              Alert.alert(
                'Remove failed',
                getApiError(err, 'Could not remove devotee.'),
              );
            }
          },
        },
      ],
    );
  };

  const openDatePicker = () => {
    setDatePickerMode('filter');
    if (preferDateFilter && preferDateFilter !== '__none__') {
      try {
        const parsed = new Date(preferDateFilter);
        if (!isNaN(parsed.getTime())) {
          setDatePickerValue(parsed);
        }
      } catch {
        setDatePickerValue(new Date());
      }
    } else {
      setDatePickerValue(new Date());
    }
    setShowDatePicker(true);
  };

  const onDatePicked = (selected: Date) => {
    setShowDatePicker(false);
    const stamp = pickedDateStamp(selected);
    if (datePickerMode === 'manualAdd' || datePickerMode === 'manualEdit') {
      const target = manualDateTarget;
      setManualDateTarget(null);
      if (target) {
        if (datePickerMode === 'manualAdd') {
          addDevotee(target, stamp);
        } else {
          saveManualPreferDate(target, stamp);
        }
      }
      return;
    }
    if (datePickerMode === 'edit') {
      setEditPreferDate(stamp);
      return;
    }
    setPreferDateFilter(stamp);
  };

  const clearDateFilter = () => {
    setPreferDateFilter('');
  };

  const openEditPreferDatePicker = () => {
    setDatePickerMode('edit');
    if (editPreferDate) {
      const parsed = new Date(editPreferDate);
      if (!Number.isNaN(parsed.getTime())) {
        setDatePickerValue(parsed);
      }
    } else {
      setDatePickerValue(new Date());
    }
    setShowDatePicker(true);
  };

  const openReplyModal = (item: SevaDonationItem) => {
    setSelectedDonation(item);
    setReplyText(item.adminReply || '');
    setReplyModalVisible(true);
  };

  const openEditModal = (item: SevaDonationItem) => {
    setSelectedDonation(item);
    setEditDonorName(String(item.donorName || ''));
    setEditDonorPhone(
      String(item.donorPhone || '')
        .replace(/\D/g, '')
        .slice(-10),
    );
    setEditPreferDate(String(item.preferDate || ''));
    setEditOccasion(String(item.occasion || ''));
    setEditForWhom(String(item.forWhom || ''));
    setEditPersonName(String(item.personName || ''));
    setEditGothram(remarkField(item.remarks, 'Gothram'));
    setEditNakshatram(remarkField(item.remarks, 'Nakshatram'));
    setEditComments(remarkField(item.remarks, 'Comments'));
    setEditModalVisible(true);
  };

  const closeEditModal = () => {
    setEditModalVisible(false);
    setSelectedDonation(null);
    setSavingEdit(false);
  };

  const submitEdit = async () => {
    if (!selectedDonation) {
      return;
    }
    const name = editDonorName.trim();
    if (!name) {
      Alert.alert('Required', 'Devotee name is required.');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await apiService.put(
        `/admin/seva-donations/${selectedDonation.id}`,
        {
          donorName: name,
          donorPhone: editDonorPhone.trim(),
          preferDate: editPreferDate.trim() || null,
          occasion: editOccasion.trim(),
          forWhom: editForWhom.trim(),
          personName: editPersonName.trim(),
          gothram: editGothram.trim(),
          nakshatram: editNakshatram.trim(),
          comments: editComments.trim(),
        },
      );
      const updated = res.data?.data || {};
      setItems(prev =>
        prev.map(i =>
          String(i.id) === String(selectedDonation.id)
            ? {
                ...i,
                donorName: updated.donorName ?? name,
                donorPhone: updated.donorPhone ?? editDonorPhone.trim(),
                preferDate: updated.preferDate ?? editPreferDate.trim(),
                occasion: updated.occasion ?? editOccasion.trim(),
                forWhom: updated.forWhom ?? editForWhom.trim(),
                personName: updated.personName ?? editPersonName.trim(),
                remarks: updated.remarks ?? i.remarks,
              }
            : i,
        ),
      );
      closeEditModal();
      Alert.alert('Saved', 'Devotee seva details updated.');
    } catch (err) {
      Alert.alert(
        'Update failed',
        getApiError(err, 'Could not update seva details.'),
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const closeReplyModal = () => {
    setReplyModalVisible(false);
    setSelectedDonation(null);
    setReplyText('');
  };

  const submitReply = async () => {
    if (!selectedDonation) return;
    const clean = replyText.trim();
    if (!clean) {
      Alert.alert(
        'Empty Reply',
        'Please enter a reply message before sending.',
      );
      return;
    }

    setSubmittingReply(true);
    try {
      const res = await apiService.post(
        `/admin/seva-donations/${selectedDonation.id}/reply`,
        { reply: clean },
      );
      const resData = res.data?.data || {};

      setItems(prev =>
        prev.map(i =>
          i.id === selectedDonation.id
            ? {
                ...i,
                adminReply: clean,
                adminRepliedAt: resData.adminRepliedAt || 'Just now',
              }
            : i,
        ),
      );

      closeReplyModal();
      Alert.alert(
        'Reply Sent 🙏',
        resData.pushSent
          ? 'Reply sent! In-app notification and instant push pop-up sent to devotee.'
          : 'Reply sent! In-app notification stored in devotee’s notifications screen.',
      );
    } catch (err) {
      Alert.alert(
        'Send Error',
        getApiError(err, 'Failed to send reply to devotee.'),
      );
    } finally {
      setSubmittingReply(false);
    }
  };

  useEffect(() => {
    // Filters only change the offering cards; keep ticks on added devotees.
    // Month change clears paid-card ticks so notify/reply-all stays within that month.
    setSelectedIds(prev => {
      const kept: Record<string, boolean> = {};
      Object.keys(prev).forEach(key => {
        if (key.startsWith('m-') && prev[key]) {
          kept[key] = true;
        }
      });
      return kept;
    });
  }, [activeTab, preferDateFilter, paymentMonth, search]);

  const broadcastTemplates = useMemo(
    () =>
      sevaType === 'NITHYA_HOMAM'
        ? [
            'Sankalpam performed with your Gotram & Nakshatram 🔥',
            'Homam Prasadam dispatched to your address 🙏',
            'Nithya Homam completed today. May Lord Shiva bless you and your family! 🕉️',
            'We will perform special prayers on your requested prefer date 🪔',
          ]
        : [
            'Anna Santharpana Seva successfully performed in your name 🙏',
            'Prasad dispatched to your address 📦',
            'Devotees served today with your generous anna offering 🍚',
            'May Lord Shiva bless you and your family! 🕉️',
          ],
    [sevaType],
  );

  // Anna Santharpana: added devotees follow the Upcoming / Past / All tabs and
  // the prefer date filter. Nithya Homam month view = paid cards for that
  // payment month only so notify/reply-all stays within that month.
  const visibleManual = useMemo(() => {
    if (sevaType === 'NITHYA_HOMAM') {
      if (paymentMonth) {
        return [];
      }
      return manualDevotees;
    }
    if (sevaType !== 'ANNADANAM') {
      return manualDevotees;
    }
    const filtered = manualDevotees.filter(devotee => {
      if (activeTab !== 'all' && manualBucket(devotee) !== activeTab) {
        return false;
      }
      const preferred = String(devotee.preferDate || '').trim();
      if (preferDateFilter === '__none__') {
        return !preferred;
      }
      if (preferDateFilter) {
        return preferDatesInclude(preferred, preferDateFilter);
      }
      return true;
    });
    // Upcoming: nearest date first. Past and All: latest date first.
    const direction = activeTab === 'upcoming' ? 1 : -1;
    return filtered.sort(
      (a, b) =>
        direction *
        manualEffectiveDate(a).localeCompare(manualEffectiveDate(b)),
    );
  }, [manualDevotees, sevaType, activeTab, preferDateFilter, paymentMonth]);

  const preferDateDaySummary = useMemo(() => {
    if (
      sevaType !== 'ANNADANAM' ||
      !preferDateFilter ||
      preferDateFilter === '__none__' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(preferDateFilter)
    ) {
      return null;
    }
    let dayTotalAmount = 0;
    for (const item of items) {
      const amt = Number(item.amount) || 0;
      if (amt <= 0) {
        continue;
      }
      const dates = parsePreferDates(item.preferDate);
      const dayCount = Math.max(1, dates.length);
      dayTotalAmount += amt / dayCount;
    }
    const roundedAmount = Math.round(dayTotalAmount);
    const persons = Math.round(dayTotalAmount / 80);
    return {
      dateLabel: formatPreferDate(preferDateFilter) || preferDateFilter,
      devotees: items.length,
      amount: roundedAmount,
      persons,
    };
  }, [sevaType, preferDateFilter, items]);

  const tabCounts = useMemo(() => {
    if (sevaType !== 'ANNADANAM') {
      return counts;
    }
    const upcoming = manualDevotees.filter(
      item => manualBucket(item) === 'upcoming',
    ).length;
    return {
      upcoming: counts.upcoming + upcoming,
      past: counts.past + (manualDevotees.length - upcoming),
      total: counts.total + manualDevotees.length,
    };
  }, [counts, manualDevotees, sevaType]);

  const notifyableItems = useMemo(
    () => items.filter(item => Boolean(item.userId && Number(item.userId) > 0)),
    [items],
  );

  const selectedItems = useMemo(
    () => notifyableItems.filter(item => selectedIds[item.id]),
    [notifyableItems, selectedIds],
  );

  const selectedManual = useMemo(
    () => visibleManual.filter(item => selectedIds[manualKey(item.userId)]),
    [visibleManual, selectedIds],
  );

  const selectableTotal = notifyableItems.length + visibleManual.length;
  const selectedTotal = selectedItems.length + selectedManual.length;

  const allSelected =
    selectableTotal > 0 &&
    notifyableItems.every(item => selectedIds[item.id]) &&
    visibleManual.every(item => selectedIds[manualKey(item.userId)]);

  const toggleSelectAll = () => {
    if (!selectableTotal) return;
    const next: Record<string, boolean> = { ...selectedIds };
    const val = !allSelected;
    notifyableItems.forEach(item => {
      next[item.id] = val;
    });
    visibleManual.forEach(item => {
      next[manualKey(item.userId)] = val;
    });
    setSelectedIds(next);
  };

  const toggleOne = (id: string) => {
    setSelectedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const uploadHomamMedia = async (kind: 'image' | 'video' | 'audio') => {
    try {
      const formData = new FormData();
      let endpoint = '';
      if (kind === 'image') {
        const picked = await pickCroppedPhoto({
          title: 'Homam photo',
          camera: 'Camera',
          gallery: 'Gallery',
          cancel: 'Cancel',
        });
        if (!picked?.uri) {
          return;
        }
        setHomamUploading('image');
        formData.append('image', {
          uri: picked.uri,
          type: picked.type || 'image/jpeg',
          name: picked.fileName || 'homam.jpg',
        } as any);
        endpoint = '/admin/notifications/upload-image';
      } else if (kind === 'video') {
        const picked = await pickFeedbackVideo();
        if (!picked?.uri) {
          return;
        }
        setHomamUploading('video');
        formData.append('video', {
          uri: picked.uri,
          type: picked.type || 'video/mp4',
          name: picked.fileName || 'homam.mp4',
        } as any);
        endpoint = '/admin/notifications/upload-video';
      } else {
        const picked = await pickAudioFile();
        if (!picked?.uri) {
          return;
        }
        setHomamUploading('audio');
        formData.append('audio', {
          uri: picked.uri,
          type: picked.type || 'audio/mpeg',
          name: picked.fileName || 'homam.mp3',
        } as any);
        endpoint = '/admin/notifications/upload-audio';
      }
      const response = await apiService.post(endpoint, formData);
      const data = response.data?.data || {};
      const uploaded = String(
        (kind === 'image'
          ? data.imageUrl
          : kind === 'video'
          ? data.videoUrl
          : data.audioUrl) ||
          data.path ||
          '',
      );
      if (!uploaded) {
        throw new Error('Upload returned no file URL');
      }
      if (kind === 'image') {
        setHomamImageUrl(uploaded);
      } else if (kind === 'video') {
        setHomamVideoUrl(uploaded);
      } else {
        setHomamAudioUrl(uploaded);
      }
    } catch (err: any) {
      const code = String(err?.message || '');
      if (code === 'native_module_missing') {
        Alert.alert(
          'Picker unavailable',
          'Rebuild the app so the media picker is linked.',
        );
      } else if (code === 'permission') {
        Alert.alert(
          'Permission needed',
          'Please allow gallery access to attach a file.',
        );
      } else if (code === 'not_audio') {
        Alert.alert(
          'Audio only',
          'Please select an audio file (MP3, M4A, WAV).',
        );
      } else {
        Alert.alert(
          'Upload failed',
          getApiError(err, 'Could not upload the file.'),
        );
      }
    } finally {
      setHomamUploading('');
    }
  };

  const sendBroadcastMessage = async () => {
    const userIds = Array.from(
      new Set(
        [
          ...selectedItems.map(item => Number(item.userId)),
          ...selectedManual.map(item => Number(item.userId)),
        ].filter(id => Boolean(id && id > 0)),
      ),
    );

    if (!userIds.length) {
      Alert.alert(
        'Select Devotees',
        'Please select at least one devotee with an app account.',
      );
      return;
    }

    const cleanMsg = broadcastMessage.trim();
    if (!cleanMsg) {
      Alert.alert(
        'Message Required',
        'Please enter a message to send to the selected devotees.',
      );
      return;
    }

    if (
      broadcastSchedule === 'Later' &&
      broadcastScheduledAt.getTime() <= Date.now() + 60_000
    ) {
      Alert.alert(
        'Schedule Error',
        'Pick a date and time at least one minute in the future.',
      );
      return;
    }

    const defTitle =
      sevaType === 'NITHYA_HOMAM'
        ? 'Nithya Homam Blessing 🙏'
        : `${screenTitle} Blessing 🙏`;
    const finalTitle = broadcastTitle.trim() || defTitle;

    setBroadcasting(true);
    try {
      const response = await apiService.post('/admin/seva-donations/notify', {
        sevaType,
        userIds,
        title: finalTitle,
        message: cleanMsg,
        // Photo / video / audio / link are optional for Nithya Homam and Anna Santharpana.
        imageUrl: homamImageUrl || undefined,
        videoUrl: homamVideoUrl || undefined,
        audioUrl: homamAudioUrl || undefined,
        linkUrl: homamLinkUrl.trim()
          ? /^https?:\/\//i.test(homamLinkUrl.trim())
            ? homamLinkUrl.trim()
            : `https://${homamLinkUrl.trim()}`
          : undefined,
        linkLabel: homamLinkUrl.trim()
          ? homamLinkLabel.trim() || undefined
          : undefined,
        schedule: broadcastSchedule,
        scheduledAt:
          broadcastSchedule === 'Later'
            ? toScheduleStamp(broadcastScheduledAt)
            : undefined,
      });

      const resData = response.data?.data || {};
      const detail =
        response.data?.message ||
        (resData.mode === 'scheduled'
          ? `Scheduled for ${resData.sendAt}`
          : `Sent to ${resData.recipientCount || userIds.length} devotees`);

      Alert.alert(
        resData.mode === 'scheduled'
          ? 'Message Scheduled ⏰'
          : 'Message Sent 🙏',
        `${detail}\n\n${t('selectedOfTotal', {
          selected: userIds.length,
          total: selectableTotal,
        })}${
          sevaType === 'NITHYA_HOMAM' && paymentMonth
            ? `\n${t('monthLabelShort', {
                month: formatMonthLabel(paymentMonth, t),
              })}`
            : ''
        }\nDelivery: ${
          broadcastSchedule === 'Later'
            ? `${formatDateLabel(broadcastScheduledAt)} ${formatTimeLabel(
                broadcastScheduledAt,
              )} (IST)`
            : 'Immediate Push'
        }`,
      );

      setBroadcastMessage('');
      setHomamImageUrl('');
      setHomamVideoUrl('');
      setHomamAudioUrl('');
      setHomamLinkUrl('');
      setHomamLinkLabel('');
      setBroadcastSchedule('Now');
      setBroadcastScheduledAt(defaultLater());
      setSelectedIds({});
    } catch (err) {
      Alert.alert(
        'Send Failed',
        getApiError(err, 'Could not broadcast message.'),
      );
    } finally {
      setBroadcasting(false);
    }
  };

  return (
    <AdminScreenLayout
      title={screenTitle}
      tab="AdminMore"
      showBack
      enableScrollToTop
      enableScrollBottom
      enableFastScroll
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{screenTitle}</Text>
              <Text style={styles.subtitle}>
                Devotee donation offerings, contact options, prefer dates, and
                immediate replies.
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.exportBtn, exporting && styles.exportBtnBusy]}
              disabled={exporting}
              onPress={handleExportExcel}
              activeOpacity={0.8}
            >
              {exporting ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <>
                  <Text style={styles.exportBtnIcon}>📊</Text>
                  <Text style={styles.exportBtnText}>
                    {t('exportExcel') || 'Export XL'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Tab Filter Bar */}
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[
              styles.tabBtn,
              activeTab === 'upcoming' && styles.tabBtnActive,
            ]}
            onPress={() => setActiveTab('upcoming')}
          >
            <Text
              style={[
                styles.tabBtnText,
                activeTab === 'upcoming' && styles.tabBtnTextActive,
              ]}
            >
              {t('upcomingTab') || 'Upcoming'} ({tabCounts.upcoming})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'past' && styles.tabBtnActive]}
            onPress={() => setActiveTab('past')}
          >
            <Text
              style={[
                styles.tabBtnText,
                activeTab === 'past' && styles.tabBtnTextActive,
              ]}
            >
              {t('pastTab') || 'Past'} ({tabCounts.past})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'all' && styles.tabBtnActive]}
            onPress={() => setActiveTab('all')}
          >
            <Text
              style={[
                styles.tabBtnText,
                activeTab === 'all' && styles.tabBtnTextActive,
              ]}
            >
              {t('orderTabAll') || 'All'} ({tabCounts.total})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Nithya Homam: payment-month dropdown filter */}
        {sevaType === 'NITHYA_HOMAM' ? (
          <View style={styles.filterCard}>
            <View style={styles.filterHeaderRow}>
              <Text style={styles.filterLabel}>
                {t('filterByMonth') || 'FILTER BY MONTH'}
              </Text>
              {paymentMonth ? (
                <TouchableOpacity
                  onPress={() => {
                    setPaymentMonth('');
                    setPreferDateFilter('');
                  }}
                  style={styles.clearDateBtn}
                >
                  <Text style={styles.clearDateText}>
                    ✕ {t('allMonths') || 'All months'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <TouchableOpacity
              style={styles.monthDropdown}
              onPress={() => setMonthDropdownOpen(true)}
              activeOpacity={0.85}
            >
              <Text style={styles.monthDropdownValue} numberOfLines={1}>
                {paymentMonthLabel}
              </Text>
              <Text style={styles.monthDropdownChevron}>▼</Text>
            </TouchableOpacity>
            <View style={styles.monthSummaryBox}>
              <Text style={styles.monthSummaryText}>
                {paymentMonth
                  ? t('nithyaHomamPaidForMonth', {
                      month: formatMonthLabel(paymentMonth, t),
                      total: tabCounts.total,
                      upcoming: tabCounts.upcoming,
                      past: tabCounts.past,
                    })
                  : t('nithyaHomamAllMonthsTotal', { total: tabCounts.total })}
              </Text>
              <Text style={styles.monthSummaryHint}>
                {t('nithyaHomamMonthNotifyHint')}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Prefer Date Filter Bar */}
        <View style={styles.filterCard}>
          <View style={styles.filterHeaderRow}>
            <Text style={styles.filterLabel}>
              {t('filterByDate') || 'FILTER BY PREFER DATE'}:
            </Text>
            {preferDateFilter ? (
              <TouchableOpacity
                onPress={clearDateFilter}
                style={styles.clearDateBtn}
              >
                <Text style={styles.clearDateText}>✕ Clear Filter</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.filterChipRow}>
            {sevaType === 'NITHYA_HOMAM' && paymentMonth ? null : (
              <TouchableOpacity
                style={[
                  styles.filterChip,
                  preferDateFilter === '__none__'
                    ? styles.filterChipActive
                    : null,
                ]}
                onPress={() =>
                  setPreferDateFilter(prev =>
                    prev === '__none__' ? '' : '__none__',
                  )
                }
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    preferDateFilter === '__none__'
                      ? styles.filterChipTextActive
                      : null,
                  ]}
                >
                  No prefer date
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[
              styles.datePickerBtn,
              preferDateFilter && preferDateFilter !== '__none__'
                ? styles.datePickerBtnActive
                : null,
            ]}
            onPress={openDatePicker}
            activeOpacity={0.8}
          >
            <Text style={styles.datePickerIcon}>📅</Text>
            <Text
              style={[
                styles.datePickerText,
                preferDateFilter && preferDateFilter !== '__none__'
                  ? styles.datePickerTextActive
                  : null,
              ]}
            >
              {preferDateFilter === '__none__'
                ? 'Showing: No prefer date'
                : preferDateFilter
                ? `Prefer Date: ${formatPreferDate(preferDateFilter)}`
                : 'Tap to select a prefer date...'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Search Input */}
        <View style={styles.searchWrap}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search by devotee name, phone, occasion..."
            placeholderTextColor={Colors.placeholder}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity
              onPress={() => setSearch('')}
              style={styles.clearBtn}
            >
              <Text style={styles.clearText}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Loading Indicator */}
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={Colors.templeGold} size="large" />
            <Text style={styles.loadingText}>Loading devotee offerings...</Text>
          </View>
        ) : null}

        {/* Error Notice */}
        {error ? (
          <TouchableOpacity onPress={loadData} style={styles.errorBox}>
            <Text style={styles.errorText}>{error} Tap to retry.</Text>
          </TouchableOpacity>
        ) : null}

        {/* Empty Notice */}
        {!loading && !error && preferDateDaySummary ? (
          <View style={styles.daySummaryCard}>
            <Text style={styles.daySummaryTitle}>
              📅 {preferDateDaySummary.dateLabel} — Anna Santharpana Summary
            </Text>
            <View style={styles.daySummaryRow}>
              <View style={styles.daySummaryStat}>
                <Text style={styles.daySummaryValue}>
                  {preferDateDaySummary.devotees}
                </Text>
                <Text style={styles.daySummaryLabel}>Devotees</Text>
              </View>
              <View style={styles.daySummaryStat}>
                <Text style={styles.daySummaryValue}>
                  ₹{preferDateDaySummary.amount.toLocaleString('en-IN')}
                </Text>
                <Text style={styles.daySummaryLabel}>Day Amount</Text>
              </View>
              <View style={styles.daySummaryStat}>
                <Text style={[styles.daySummaryValue, styles.daySummaryPersons]}>
                  {preferDateDaySummary.persons}
                </Text>
                <Text style={styles.daySummaryLabel}>Persons (÷ ₹80)</Text>
              </View>
            </View>
          </View>
        ) : null}

        {!loading &&
        !error &&
        items.length === 0 &&
        visibleManual.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyEmoji}>🪔</Text>
            <Text style={styles.emptyTitle}>No offerings found</Text>
            <Text style={styles.emptySubtitle}>
              {paymentMonth
                ? t('nithyaHomamNoPaidCardsInMonth', {
                    month: formatMonthLabel(paymentMonth, t),
                    tab: activeTab,
                  })
                : preferDateFilter === '__none__'
                ? `No devotees without a prefer date in the ${activeTab} view.`
                : preferDateFilter
                ? `No devotees have selected ${formatPreferDate(
                    preferDateFilter,
                  )} in the ${activeTab} view.`
                : `There are currently no records in the ${activeTab} tab.`}
            </Text>
            {preferDateFilter ? (
              <TouchableOpacity
                onPress={clearDateFilter}
                style={styles.resetFilterBtn}
              >
                <Text style={styles.resetFilterText}>Show All Dates</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {/* Add a registered devotee by id / phone / name / email */}
        <View style={styles.addDevoteeCard}>
          <Text style={styles.addDevoteeTitle}>Add devotee to message</Text>
          <Text style={styles.addDevoteeHint}>
            Search by user ID, phone, name or email. Added devotees stay saved
            here until you remove them.
          </Text>
          <View style={styles.addDevoteeRow}>
            <TextInput
              style={styles.addDevoteeInput}
              value={addQuery}
              onChangeText={text => {
                setAddQuery(text);
                setAddSearched(false);
              }}
              placeholder="User ID, phone, name or email"
              placeholderTextColor={Colors.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={searchDevoteesToAdd}
            />
            <TouchableOpacity
              style={[
                styles.addDevoteeSearchBtn,
                addSearching && styles.addDevoteeSearchBtnBusy,
              ]}
              onPress={searchDevoteesToAdd}
              disabled={addSearching}
              activeOpacity={0.8}
            >
              {addSearching ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <Text style={styles.addDevoteeSearchText}>Search</Text>
              )}
            </TouchableOpacity>
          </View>

          {addSearched && addResults.length === 0 ? (
            <Text style={styles.addDevoteeEmpty}>
              No devotee found, or already added. Check the ID, phone, name or
              email and try again.
            </Text>
          ) : null}

          {addResults.map(user => {
            const already = manualDevotees.some(
              item => item.userId === user.userId,
            );
            return (
              <View key={user.userId} style={styles.addResultRow}>
                <View style={styles.addResultInfo}>
                  <Text selectable style={styles.addResultName}>
                    {user.name || 'Devotee'}
                  </Text>
                  <Text selectable style={styles.addResultMeta}>
                    ID {user.userId}
                    {user.userCode ? ` · ${user.userCode}` : ''}
                    {user.mobile && user.mobile !== '—'
                      ? ` · ${user.mobile}`
                      : ''}
                  </Text>
                  {user.email ? (
                    <Text selectable style={styles.addResultMeta}>
                      {user.email}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  style={[
                    styles.addResultBtn,
                    (already || addingUserId === user.userId) &&
                      styles.addDevoteeSearchBtnBusy,
                  ]}
                  onPress={() => onAddPress(user)}
                  disabled={already || addingUserId === user.userId}
                  activeOpacity={0.8}
                >
                  {addingUserId === user.userId ? (
                    <ActivityIndicator size="small" color={Colors.white} />
                  ) : (
                    <Text style={styles.addDevoteeSearchText}>
                      {already ? 'Added' : 'Add'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>

        {/* Bulk Select Bar */}
        {!loading && (items.length > 0 || visibleManual.length > 0) ? (
          <View style={styles.selectBar}>
            <TouchableOpacity
              style={styles.selectAllBtn}
              onPress={toggleSelectAll}
              disabled={!notifyableItems.length}
              activeOpacity={0.7}
            >
              <View style={[styles.checkbox, allSelected && styles.checkboxOn]}>
                {allSelected ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <Text style={styles.selectAllText}>
                {t('selectAll') || 'Select all'}
              </Text>
            </TouchableOpacity>
            <Text style={styles.countText}>
              {t('selectedOfTotal', {
                selected: selectedTotal,
                total: selectableTotal,
              })}
              {items.length !== notifyableItems.length
                ? ` ${t('noAppAccountCount', {
                    count: items.length - notifyableItems.length,
                  })}`
                : ''}
            </Text>
          </View>
        ) : null}

        {/* Devotees added by hand */}
        {visibleManual.length > 0 ? (
          <Text style={styles.manualSectionTitle}>
            Added devotees ({visibleManual.length})
          </Text>
        ) : null}
        {visibleManual.map(devotee => {
          const checked = Boolean(selectedIds[manualKey(devotee.userId)]);
          // Same badge colours as the other cards: coloured only when a date is set.
          const manualUpcoming =
            Boolean(devotee.preferDate) && manualBucket(devotee) === 'upcoming';
          const phone = String(devotee.mobileNumber || '').trim();
          return (
            <View key={`m-${devotee.userId}`} style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <TouchableOpacity
                  style={styles.cardCheckHit}
                  onPress={() => toggleOne(manualKey(devotee.userId))}
                  activeOpacity={0.7}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                    {checked ? <Text style={styles.checkMark}>✓</Text> : null}
                  </View>
                </TouchableOpacity>

                <View style={styles.nameCol}>
                  <Text selectable style={styles.devoteeName}>
                    {devotee.name || 'Devotee'}
                  </Text>
                  <Text selectable style={styles.donatedAtText}>
                    User ID: {devotee.userId}
                    {devotee.userCode ? ` · ${devotee.userCode}` : ''}
                  </Text>
                </View>
                <View style={styles.manualTag}>
                  <Text style={styles.manualTagText}>Added manually</Text>
                </View>
              </View>

              {sevaType === 'ANNADANAM' ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Prefer Date:</Text>
                  <TouchableOpacity
                    onPress={() => editManualPreferDate(devotee)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <View
                      style={[
                        styles.preferDateBadge,
                        manualUpcoming
                          ? styles.preferDateUpcoming
                          : styles.preferDatePast,
                      ]}
                    >
                      <Text
                        style={[
                          styles.preferDateText,
                          manualUpcoming
                            ? styles.preferDateTextUpcoming
                            : styles.preferDateTextPast,
                        ]}
                      >
                        📅{' '}
                        {formatPreferDate(devotee.preferDate) ||
                          'Not specified'}
                        {'  ✎'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              ) : null}

              {devotee.email ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Email:</Text>
                  <Text selectable style={styles.detailValue}>
                    {devotee.email}
                  </Text>
                </View>
              ) : null}
              {sevaType === 'ANNADANAM' ||
              String(devotee.cityName || '').trim() ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>City:</Text>
                  <Text selectable style={styles.detailValue}>
                    {String(devotee.cityName || '').trim() || 'Not specified'}
                  </Text>
                </View>
              ) : null}
              {String(devotee.gothram || '').trim() &&
              sevaType !== 'ANNADANAM' ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Gothram:</Text>
                  <Text selectable style={styles.detailValue}>
                    {String(devotee.gothram).trim()}
                  </Text>
                </View>
              ) : null}
              {String(devotee.nakshatram || '').trim() &&
              sevaType !== 'ANNADANAM' ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Nakshatram / Star:</Text>
                  <Text selectable style={styles.detailValue}>
                    {String(devotee.nakshatram).trim()}
                  </Text>
                </View>
              ) : null}

              <View style={styles.contactRow}>
                <View style={styles.phoneCol}>
                  <Text style={styles.phoneLabel}>Phone:</Text>
                  <Text selectable style={styles.phoneNumber}>
                    {devotee.mobile || '—'}
                  </Text>
                </View>
                <View style={styles.actionButtonsRow}>
                  {phone ? (
                    <>
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.callBtn]}
                        onPress={() => handleCall(phone)}
                        activeOpacity={0.75}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.actionBtnIcon}>📞</Text>
                        <Text style={styles.actionBtnText}>Call</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.whatsappBtn]}
                        onPress={() => handleWhatsApp(phone)}
                        activeOpacity={0.75}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.actionBtnIcon}>💬</Text>
                        <Text style={styles.actionBtnText}>Msg</Text>
                      </TouchableOpacity>
                    </>
                  ) : null}
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.removeManualBtn]}
                    onPress={() => removeDevotee(devotee)}
                    activeOpacity={0.75}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.actionBtnIcon}>🗑️</Text>
                    <Text style={styles.actionBtnText}>Remove</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        })}

        {/* Devotee Offerings List */}
        {items.map(item => {
          const isUpcoming =
            item.preferDate &&
            hasUpcomingPreferDate(
              item.preferDate,
              istDateStamp(Date.now()),
              String(item.donatedAt || '').slice(0, 10),
            );
          const gothram = remarkField(item.remarks, 'Gothram');
          const nakshatram = remarkField(item.remarks, 'Nakshatram');
          const comments = remarkField(item.remarks, 'Comments');
          const canNotify = Boolean(item.userId && Number(item.userId) > 0);
          const checked = Boolean(selectedIds[item.id]);

          return (
            <View key={item.id} style={styles.card}>
              {/* Card Top: Checkbox, Name & Amount */}
              <View style={styles.cardHeaderRow}>
                <TouchableOpacity
                  style={styles.cardCheckHit}
                  onPress={() => (canNotify ? toggleOne(item.id) : undefined)}
                  disabled={!canNotify}
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.checkbox,
                      checked && styles.checkboxOn,
                      !canNotify && styles.checkboxDisabled,
                    ]}
                  >
                    {checked ? <Text style={styles.checkMark}>✓</Text> : null}
                  </View>
                </TouchableOpacity>

                <View style={styles.nameCol}>
                  <Text selectable style={styles.devoteeName}>
                    {item.donorName || 'Devotee'}
                  </Text>
                  <Text selectable style={styles.donatedAtText}>
                    Date: {formatDisplayDate(item.donatedAt) || '—'}
                    {!canNotify
                      ? ` · ${t('noAppAccountLabel') || 'no app account'}`
                      : ''}
                  </Text>
                </View>
                <View style={styles.amountBadge}>
                  <Text selectable style={styles.amountText}>
                    ₹{item.amount}
                  </Text>
                </View>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>UTR:</Text>
                <Text selectable style={styles.detailValue}>
                  {formatPaymentUtr(item)}
                </Text>
              </View>

              {/* Prefer Date Badge */}
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Prefer Date:</Text>
                <View
                  style={[
                    styles.preferDateBadge,
                    isUpcoming
                      ? styles.preferDateUpcoming
                      : styles.preferDatePast,
                  ]}
                >
                  <Text
                    selectable
                    style={[
                      styles.preferDateText,
                      isUpcoming
                        ? styles.preferDateTextUpcoming
                        : styles.preferDateTextPast,
                    ]}
                  >
                    📅 {formatPreferDate(item.preferDate) || 'Not specified'}
                  </Text>
                </View>
              </View>

              {/* Occasion / Purpose */}
              {item.occasion ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Occasion / Purpose:</Text>
                  <Text selectable style={styles.detailValue}>
                    {item.occasion}
                  </Text>
                </View>
              ) : null}

              {/* For Whom / Person Name */}
              {item.forWhom || item.personName ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>For:</Text>
                  <Text selectable style={styles.detailValue}>
                    {[item.forWhom, item.personName]
                      .filter(Boolean)
                      .join(' - ')}
                  </Text>
                </View>
              ) : null}

              {sevaType === 'ANNADANAM' ||
              String(item.cityName || '').trim() ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>City:</Text>
                  <Text selectable style={styles.detailValue}>
                    {String(item.cityName || '').trim() || 'Not specified'}
                  </Text>
                </View>
              ) : null}

              {/* Anna Santharpana does not use Gothram / Nakshatram. */}
              {gothram && sevaType !== 'ANNADANAM' ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Gothram:</Text>
                  <Text selectable style={styles.detailValue}>
                    {gothram}
                  </Text>
                </View>
              ) : null}
              {nakshatram && sevaType !== 'ANNADANAM' ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Nakshatram / Star:</Text>
                  <Text selectable style={styles.detailValue}>
                    {nakshatram}
                  </Text>
                </View>
              ) : null}
              {comments ? (
                <View style={styles.remarksBox}>
                  <Text style={styles.remarksLabel}>Comments:</Text>
                  <Text selectable style={styles.remarksText}>
                    {comments}
                  </Text>
                </View>
              ) : null}

              {/* Full remarks fallback when structured fields missing */}
              {item.remarks && !gothram && !nakshatram && !comments ? (
                <View style={styles.remarksBox}>
                  <Text style={styles.remarksLabel}>Devotee Details:</Text>
                  <Text selectable style={styles.remarksText}>
                    {item.remarks}
                  </Text>
                </View>
              ) : null}

              {/* Admin Reply Section (if reply already sent) */}
              {item.adminReply ? (
                <View style={styles.existingReplyBox}>
                  <View style={styles.replyHeaderRow}>
                    <Text style={styles.replyBadgeText}>
                      ✓ Admin Reply Dispatched
                    </Text>
                    {item.adminRepliedAt ? (
                      <Text selectable style={styles.replyTimeText}>
                        {formatDisplayDate(item.adminRepliedAt)}
                      </Text>
                    ) : null}
                  </View>
                  <Text selectable style={styles.replyContentText}>
                    {item.adminReply}
                  </Text>
                </View>
              ) : null}

              {/* Contact & Reply Action Bar */}
              <View style={styles.contactRow}>
                <View style={styles.phoneCol}>
                  <Text style={styles.phoneLabel}>Phone:</Text>
                  <Text selectable style={styles.phoneNumber}>
                    {item.donorPhone || '—'}
                  </Text>
                </View>

                <View style={styles.actionButtonsRow}>
                  {item.donorPhone ? (
                    <>
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.callBtn]}
                        onPress={() => handleCall(item.donorPhone)}
                        activeOpacity={0.75}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.actionBtnIcon}>📞</Text>
                        <Text style={styles.actionBtnText}>Call</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.actionBtn, styles.whatsappBtn]}
                        onPress={() => handleWhatsApp(item.donorPhone)}
                        activeOpacity={0.75}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.actionBtnIcon}>💬</Text>
                        <Text style={styles.actionBtnText}>Msg</Text>
                      </TouchableOpacity>
                    </>
                  ) : null}

                  <TouchableOpacity
                    style={[styles.actionBtn, styles.replyBtn]}
                    onPress={() => openReplyModal(item)}
                    activeOpacity={0.75}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.actionBtnIcon}>✉️</Text>
                    <Text style={styles.actionBtnText}>
                      {item.adminReply ? 'Update' : 'Reply'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtn, styles.editBtn]}
                    onPress={() => openEditModal(item)}
                    activeOpacity={0.75}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.actionBtnIcon}>✏️</Text>
                    <Text style={styles.actionBtnText}>Edit</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        })}
        {/* Broadcast Message Card */}
        {!loading && (items.length > 0 || visibleManual.length > 0) ? (
          <View style={styles.broadcastCard}>
            <View style={styles.broadcastHeader}>
              <Text style={styles.broadcastTitle}>
                Send Message to Devotees
              </Text>
              <Text style={styles.broadcastSubtitle}>
                Compose a message and broadcast directly to all selected
                devotees simultaneously via push notification.
              </Text>
            </View>

            <Text style={styles.broadcastInputLabel}>Notification Title</Text>
            <TextInput
              style={styles.broadcastInput}
              value={broadcastTitle}
              onChangeText={setBroadcastTitle}
              placeholder={
                sevaType === 'NITHYA_HOMAM'
                  ? 'Nithya Homam Blessing 🙏'
                  : `${screenTitle} Blessing 🙏`
              }
              placeholderTextColor={Colors.placeholder}
            />

            {sevaType === 'ANNADANAM' ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.titleTemplateRow}
                contentContainerStyle={styles.templateScroll}
              >
                <TouchableOpacity
                  style={styles.broadcastTemplateChip}
                  onPress={() =>
                    setBroadcastTitle(
                      `${istDateDotted()} ${ANNA_TITLE_TEMPLATE_BODY}`,
                    )
                  }
                  activeOpacity={0.7}
                >
                  <Text
                    style={styles.broadcastTemplateChipText}
                    numberOfLines={1}
                  >
                    {`${istDateDotted()} ${ANNA_TITLE_TEMPLATE_BODY}`}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            ) : null}

            <Text
              style={[
                styles.broadcastInputLabel,
                styles.broadcastInputLabelSpaced,
              ]}
            >
              Message
            </Text>
            <TextInput
              style={[styles.broadcastInput, styles.broadcastInputMultiline]}
              value={broadcastMessage}
              onChangeText={setBroadcastMessage}
              placeholder="Write homam update, sankalpam blessings, or prasad dispatch notes…"
              placeholderTextColor={Colors.placeholder}
              multiline
              textAlignVertical="top"
            />

            {/* Quick Templates */}
            <Text
              style={[
                styles.broadcastInputLabel,
                styles.broadcastInputLabelSpaced,
              ]}
            >
              Quick Templates
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.templateScroll}
            >
              {sevaType === 'NITHYA_HOMAM' ? (
                <TouchableOpacity
                  style={styles.broadcastTemplateChip}
                  onPress={() => {
                    setBroadcastTitle(
                      fillMonthPlaceholders(NITHYA_FULL_TEMPLATE.title),
                    );
                    setBroadcastMessage(
                      fillMonthPlaceholders(NITHYA_FULL_TEMPLATE.message),
                    );
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={styles.broadcastTemplateChipText}
                    numberOfLines={1}
                  >
                    {NITHYA_FULL_TEMPLATE.title}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {broadcastTemplates.map((template, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.broadcastTemplateChip}
                  onPress={() => setBroadcastMessage(template)}
                  activeOpacity={0.7}
                >
                  <Text
                    style={styles.broadcastTemplateChipText}
                    numberOfLines={1}
                  >
                    {template}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Same media section for Nithya Homam and Anna Santharpana. */}
            <>
              <Text
                style={[
                  styles.broadcastInputLabel,
                  styles.broadcastInputLabelSpaced,
                ]}
              >
                Photo, Video, Audio & Link (optional)
              </Text>
              {homamImageUrl ? (
                <Image
                  source={{ uri: resolveMediaUrl(homamImageUrl) || undefined }}
                  style={styles.homamImagePreview}
                  resizeMode="cover"
                />
              ) : null}
              <View style={styles.homamMediaRow}>
                {(
                  [
                    ['image', '📷 Photo', homamImageUrl, setHomamImageUrl],
                    ['video', '🎬 Video', homamVideoUrl, setHomamVideoUrl],
                    ['audio', '🎵 Audio', homamAudioUrl, setHomamAudioUrl],
                  ] as const
                ).map(([kind, label, value, setValue]) => (
                  <View key={kind} style={styles.homamMediaItem}>
                    <TouchableOpacity
                      style={[
                        styles.homamMediaBtn,
                        value ? styles.homamMediaBtnDone : null,
                      ]}
                      disabled={homamUploading !== '' || broadcasting}
                      onPress={() => void uploadHomamMedia(kind)}
                      activeOpacity={0.8}
                    >
                      {homamUploading === kind ? (
                        <ActivityIndicator
                          size="small"
                          color={Colors.sacredBrown}
                        />
                      ) : (
                        <Text style={styles.homamMediaBtnText}>
                          {value ? `${label} ✓` : label}
                        </Text>
                      )}
                    </TouchableOpacity>
                    {value ? (
                      <TouchableOpacity
                        onPress={() => setValue('')}
                        disabled={broadcasting}
                      >
                        <Text style={styles.homamMediaRemove}>Remove</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}
              </View>
              <TextInput
                style={[styles.broadcastInput, styles.homamLinkInput]}
                value={homamLinkLabel}
                onChangeText={setHomamLinkLabel}
                maxLength={60}
                placeholder="Link name, e.g. Watch video (optional)"
                placeholderTextColor={Colors.placeholder}
              />
              <TextInput
                style={[styles.broadcastInput, styles.homamLinkInput]}
                value={homamLinkUrl}
                onChangeText={setHomamLinkUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                placeholder="Link, e.g. https://example.com (optional)"
                placeholderTextColor={Colors.placeholder}
              />
            </>

            <Text
              style={[
                styles.broadcastInputLabel,
                styles.broadcastInputLabelSpaced,
              ]}
            >
              When to Send
            </Text>
            <View style={styles.broadcastChipRow}>
              {(['Now', 'Later'] as const).map(option => {
                const active = broadcastSchedule === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.broadcastChip,
                      active && styles.broadcastChipActive,
                    ]}
                    onPress={() => setBroadcastSchedule(option)}
                  >
                    <Text
                      style={[
                        styles.broadcastChipText,
                        active && styles.broadcastChipTextActive,
                      ]}
                    >
                      {option === 'Now'
                        ? '⚡ Now (Instant)'
                        : '⏰ Later (Schedule)'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {broadcastSchedule === 'Later' ? (
              <View style={styles.scheduleRow}>
                <TouchableOpacity
                  style={styles.scheduleBtn}
                  onPress={() => setShowBroadcastDate(true)}
                >
                  <Text style={styles.scheduleBtnIcon}>📅</Text>
                  <Text style={styles.scheduleText}>
                    {formatDateLabel(broadcastScheduledAt)}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.scheduleBtn}
                  onPress={() => setShowBroadcastTime(true)}
                >
                  <Text style={styles.scheduleBtnIcon}>⏰</Text>
                  <Text style={styles.scheduleText}>
                    {formatTimeLabel(broadcastScheduledAt)}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <Text style={styles.broadcastCountHint}>
              Ready to send to {selectedItems.length} of{' '}
              {notifyableItems.length} selected devotees
            </Text>

            <TouchableOpacity
              style={[
                styles.broadcastSendBtn,
                (broadcasting ||
                  homamUploading !== '' ||
                  !selectedItems.length) &&
                  styles.broadcastSendBtnDisabled,
              ]}
              disabled={
                broadcasting || homamUploading !== '' || !selectedItems.length
              }
              onPress={sendBroadcastMessage}
              activeOpacity={0.85}
            >
              {broadcasting ? (
                <ActivityIndicator color={Colors.white} size="small" />
              ) : (
                <Text style={styles.broadcastSendText}>
                  {broadcastSchedule === 'Later'
                    ? `SCHEDULE MESSAGE (${selectedItems.length})`
                    : `SEND TO ALL SELECTED (${selectedItems.length})`}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <Modal
        visible={monthDropdownOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMonthDropdownOpen(false)}
      >
        <TouchableOpacity
          style={styles.monthModalBackdrop}
          activeOpacity={1}
          onPress={() => setMonthDropdownOpen(false)}
        >
          <View style={styles.monthDropdownSheet}>
            <Text style={styles.monthSheetTitle}>
              {t('filterByMonth') || 'FILTER BY MONTH'}
            </Text>
            <ScrollView style={styles.monthSheetScroll}>
              <TouchableOpacity
                style={[
                  styles.monthSheetRow,
                  !paymentMonth ? styles.monthSheetRowActive : null,
                ]}
                onPress={() => {
                  setPaymentMonth('');
                  setPreferDateFilter('');
                  setMonthDropdownOpen(false);
                }}
              >
                <Text
                  style={[
                    styles.monthSheetRowText,
                    !paymentMonth ? styles.monthSheetRowTextActive : null,
                  ]}
                >
                  {t('allMonths') || 'All months'}
                </Text>
              </TouchableOpacity>
              {monthOptions.map(opt => {
                const active = paymentMonth === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[
                      styles.monthSheetRow,
                      active ? styles.monthSheetRowActive : null,
                    ]}
                    onPress={() => {
                      setPaymentMonth(opt.value);
                      if (
                        preferDateFilter &&
                        preferDateFilter !== '__none__' &&
                        !preferDateFilter.startsWith(opt.value)
                      ) {
                        setPreferDateFilter('');
                      }
                      if (preferDateFilter === '__none__') {
                        setPreferDateFilter('');
                      }
                      setMonthDropdownOpen(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.monthSheetRowText,
                        active ? styles.monthSheetRowTextActive : null,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Broadcast Date Pickers */}
      <DatePickerModal
        visible={showBroadcastDate}
        value={broadcastScheduledAt}
        mode="date"
        onCancel={() => setShowBroadcastDate(false)}
        onConfirm={selected => {
          setShowBroadcastDate(false);
          setBroadcastScheduledAt(prev => {
            const next = new Date(prev);
            next.setFullYear(
              selected.getFullYear(),
              selected.getMonth(),
              selected.getDate(),
            );
            return next;
          });
        }}
      />
      <DatePickerModal
        visible={showBroadcastTime}
        value={broadcastScheduledAt}
        mode="time"
        onCancel={() => setShowBroadcastTime(false)}
        onConfirm={selected => {
          setShowBroadcastTime(false);
          setBroadcastScheduledAt(prev => {
            const next = new Date(prev);
            next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
            return next;
          });
        }}
      />

      {/* Date Picker Modal */}
      <DatePickerModal
        visible={showDatePicker}
        value={datePickerValue}
        onCancel={() => {
          setShowDatePicker(false);
          setManualDateTarget(null);
        }}
        onConfirm={onDatePicked}
      />

      {/* Reply Modal */}
      <Modal
        visible={replyModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeReplyModal}
      >
        <KeyboardSheetBackdrop style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              styles.editModalCard,
              { paddingBottom: sheetBottomPad },
            ]}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  Reply to {selectedDonation?.donorName || 'Devotee'}
                </Text>
                <Text style={styles.modalSub}>
                  {screenTitle} • Prefer Date:{' '}
                  {formatPreferDate(selectedDonation?.preferDate) || 'N/A'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeReplyModal}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.quickTemplateLabel}>Quick Templates:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickTemplatesScroll}
            >
              {QUICK_TEMPLATES.map((tmpl, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.templateChip}
                  onPress={() => setReplyText(tmpl)}
                >
                  <Text style={styles.templateChipText}>{tmpl}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.inputLabel}>Your Message to Devotee:</Text>
            <TextInput
              style={styles.replyInput}
              multiline
              numberOfLines={4}
              placeholder="Type your personal message / seva confirmation..."
              placeholderTextColor={Colors.placeholder}
              value={replyText}
              onChangeText={setReplyText}
            />

            <View style={styles.notificationNotice}>
              <Text style={styles.notificationNoticeIcon}>ℹ️</Text>
              <Text style={styles.notificationNoticeText}>
                Devotee will immediately receive an in-app notification and an
                instant pop-up on their phone.
              </Text>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={closeReplyModal}
                disabled={submittingReply}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalSendBtn,
                  submittingReply && styles.modalSendBtnDisabled,
                ]}
                onPress={submitReply}
                disabled={submittingReply}
              >
                {submittingReply ? (
                  <ActivityIndicator color={Colors.white} size="small" />
                ) : (
                  <Text style={styles.modalSendText}>Send Reply</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardSheetBackdrop>
      </Modal>

      {/* Edit devotee-submitted details */}
      <Modal
        visible={editModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeEditModal}
      >
        <KeyboardSheetBackdrop style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              styles.editModalCard,
              { paddingBottom: sheetBottomPad },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.modalTitle}>Edit Seva Details</Text>
                <Text style={styles.modalSub}>
                  {screenTitle} • ₹{selectedDonation?.amount ?? '—'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeEditModal}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.editScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.editFormScroll,
                { paddingBottom: 8 + keyboardHeight },
              ]}
            >
              <Text style={styles.inputLabel}>Devotee name</Text>
              <TextInput
                style={styles.editInput}
                value={editDonorName}
                onChangeText={setEditDonorName}
                placeholder="Full name"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>Phone</Text>
              <TextInput
                style={styles.editInput}
                value={editDonorPhone}
                onChangeText={text =>
                  setEditDonorPhone(text.replace(/\D/g, '').slice(0, 10))
                }
                keyboardType="phone-pad"
                placeholder="10-digit mobile"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>Prefer date</Text>
              <View style={styles.editDateRow}>
                <TouchableOpacity
                  style={[styles.editInput, styles.editDateBtn]}
                  onPress={openEditPreferDatePicker}
                  activeOpacity={0.8}
                >
                  <Text
                    style={
                      editPreferDate
                        ? styles.editDateValue
                        : styles.editDatePlaceholder
                    }
                  >
                    {formatPreferDate(editPreferDate) || 'Tap to select date'}
                  </Text>
                </TouchableOpacity>
                {editPreferDate ? (
                  <TouchableOpacity
                    style={styles.editClearDateBtn}
                    onPress={() => setEditPreferDate('')}
                  >
                    <Text style={styles.editClearDateText}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <Text style={styles.inputLabel}>Occasion / Purpose</Text>
              <TextInput
                style={styles.editInput}
                value={editOccasion}
                onChangeText={setEditOccasion}
                placeholder="Occasion or purpose"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>For whom</Text>
              <TextInput
                style={styles.editInput}
                value={editForWhom}
                onChangeText={setEditForWhom}
                placeholder="Self / family / other"
                placeholderTextColor={Colors.placeholder}
              />

              <Text style={styles.inputLabel}>Person name</Text>
              <TextInput
                style={styles.editInput}
                value={editPersonName}
                onChangeText={setEditPersonName}
                placeholder="Person name (if any)"
                placeholderTextColor={Colors.placeholder}
              />

              {sevaType === 'NITHYA_HOMAM' ? (
                <>
                  <Text style={styles.inputLabel}>Gothram</Text>
                  <TextInput
                    style={styles.editInput}
                    value={editGothram}
                    onChangeText={setEditGothram}
                    placeholder="Gothram"
                    placeholderTextColor={Colors.placeholder}
                  />

                  <Text style={styles.inputLabel}>Nakshatram / Star</Text>
                  <TextInput
                    style={styles.editInput}
                    value={editNakshatram}
                    onChangeText={setEditNakshatram}
                    placeholder="Nakshatram"
                    placeholderTextColor={Colors.placeholder}
                  />
                </>
              ) : null}

              <Text style={styles.inputLabel}>Comments / names</Text>
              <TextInput
                style={[styles.editInput, styles.editInputMultiline]}
                value={editComments}
                onChangeText={setEditComments}
                multiline
                textAlignVertical="top"
                placeholder="Comments or family names"
                placeholderTextColor={Colors.placeholder}
              />
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={closeEditModal}
                disabled={savingEdit}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalSendBtn,
                  savingEdit && styles.modalSendBtnDisabled,
                ]}
                onPress={submitEdit}
                disabled={savingEdit}
              >
                {savingEdit ? (
                  <ActivityIndicator color={Colors.white} size="small" />
                ) : (
                  <Text style={styles.modalSendText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardSheetBackdrop>
      </Modal>
    </AdminScreenLayout>
  );
};

export default AdminSevaDetailListScreen;

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  header: {
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  subtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 4,
    lineHeight: 18,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 6,
    shadowColor: '#059669',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
    marginTop: 2,
  },
  exportBtnBusy: {
    opacity: 0.7,
  },
  exportBtnIcon: {
    fontSize: 14,
  },
  exportBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.white,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#EFEAE2',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 9,
  },
  tabBtnActive: {
    backgroundColor: Colors.white,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  tabBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  tabBtnTextActive: {
    color: Colors.sacredBrown,
    fontWeight: '800',
  },
  filterCard: {
    backgroundColor: '#FAF8F5',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#ECE6DF',
  },
  filterHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.textSecondary,
    letterSpacing: 0.4,
  },
  clearDateBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  clearDateText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  filterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  monthDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  monthDropdownValue: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginRight: 8,
  },
  monthDropdownChevron: {
    fontSize: 12,
    color: Colors.templeGold,
    fontWeight: '800',
  },
  monthModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  monthDropdownSheet: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    maxHeight: '70%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  monthSheetTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textSecondary,
    letterSpacing: 0.4,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  monthSheetScroll: {
    maxHeight: 360,
  },
  monthSheetRow: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
  },
  monthSheetRowActive: {
    backgroundColor: '#F3F8F1',
  },
  monthSheetRowText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.sacredBrown,
  },
  monthSheetRowTextActive: {
    fontWeight: '800',
    color: Colors.templeGold,
  },
  monthSummaryBox: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  monthSummaryText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  monthSummaryHint: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  filterChip: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  filterChipActive: {
    borderColor: Colors.leafGreen,
    backgroundColor: '#EEF7E8',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  filterChipTextActive: {
    color: Colors.leafGreen,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    gap: 8,
  },
  datePickerBtnActive: {
    borderColor: Colors.templeGold,
    backgroundColor: '#FFFBEB',
  },
  datePickerIcon: {
    fontSize: 16,
  },
  datePickerText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  datePickerTextActive: {
    color: '#92400E',
    fontWeight: '800',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    height: 42,
    fontSize: 13,
    color: Colors.sacredBrown,
  },
  clearBtn: {
    padding: 6,
  },
  clearText: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 30,
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
    marginBottom: 12,
  },
  errorText: {
    fontSize: 13,
    color: '#DC2626',
    fontWeight: '600',
    textAlign: 'center',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyEmoji: {
    fontSize: 36,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  emptySubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  resetFilterBtn: {
    marginTop: 14,
    backgroundColor: Colors.templeGold,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  resetFilterText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  nameCol: {
    flex: 1,
    marginRight: 8,
  },
  devoteeName: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  donatedAtText: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  amountBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  amountText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#92400E',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    flex: 1,
  },
  daySummaryCard: {
    backgroundColor: '#FFF7E6',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    padding: 14,
    marginBottom: 14,
  },
  daySummaryTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 10,
  },
  daySummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  daySummaryStat: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F3E6D0',
  },
  daySummaryValue: {
    fontSize: 18,
    fontWeight: '900',
    color: Colors.sacredBrown,
  },
  daySummaryPersons: {
    color: Colors.leafGreen,
  },
  daySummaryLabel: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  preferDateBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  preferDateUpcoming: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  preferDatePast: {
    backgroundColor: '#F3F4F6',
    borderColor: '#E5E7EB',
  },
  preferDateText: {
    fontSize: 12,
    fontWeight: '800',
  },
  preferDateTextUpcoming: {
    color: '#B45309',
  },
  preferDateTextPast: {
    color: '#6B7280',
  },
  remarksBox: {
    backgroundColor: '#FAF8F5',
    borderRadius: 8,
    padding: 9,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#ECE6DF',
  },
  remarksLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  remarksText: {
    fontSize: 12,
    color: Colors.sacredBrown,
    lineHeight: 16,
  },
  existingReplyBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  replyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  replyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803D',
  },
  replyTimeText: {
    fontSize: 10,
    color: Colors.textSecondary,
  },
  replyContentText: {
    fontSize: 13,
    color: '#166534',
    lineHeight: 17,
  },
  contactRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FAF8F5',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
    flexWrap: 'wrap',
    gap: 8,
  },
  phoneCol: {
    flex: 1,
    minWidth: 100,
  },
  phoneLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  phoneNumber: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginTop: 1,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    gap: 4,
  },
  callBtn: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  whatsappBtn: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  replyBtn: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  editBtn: {
    backgroundColor: '#F3E8FF',
    borderColor: '#D8B4FE',
  },
  actionBtnIcon: {
    fontSize: 13,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  editModalCard: {
    height: '90%',
    maxHeight: '90%',
  },
  editScroll: {
    flex: 1,
  },
  editFormScroll: {
    paddingBottom: 8,
  },
  editInput: {
    borderWidth: 1,
    borderColor: Colors.inputBorder || Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.sacredBrown,
    backgroundColor: Colors.white,
    marginBottom: 10,
  },
  editInputMultiline: {
    minHeight: 88,
  },
  editDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  editDateBtn: {
    flex: 1,
    marginBottom: 0,
    justifyContent: 'center',
  },
  editDateValue: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14,
  },
  editDatePlaceholder: {
    color: Colors.placeholder,
    fontSize: 14,
  },
  editClearDateBtn: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  editClearDateText: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 13,
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  modalSub: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalCloseText: {
    fontSize: 18,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  quickTemplateLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 6,
  },
  quickTemplatesScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 10,
  },
  templateChip: {
    backgroundColor: '#FAF8F5',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ECE6DF',
  },
  templateChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.sacredBrown,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: 6,
    marginBottom: 6,
  },
  replyInput: {
    backgroundColor: '#FAF8F5',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
    fontSize: 14,
    color: Colors.sacredBrown,
    textAlignVertical: 'top',
    minHeight: 90,
  },
  notificationNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    padding: 10,
    borderRadius: 8,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  notificationNoticeIcon: {
    fontSize: 14,
  },
  notificationNoticeText: {
    fontSize: 11,
    color: '#92400E',
    fontWeight: '600',
    flex: 1,
    lineHeight: 15,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  modalSendBtn: {
    flex: 2,
    backgroundColor: Colors.templeGold,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSendBtnDisabled: {
    opacity: 0.6,
  },
  modalSendText: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.white,
  },
  selectBar: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectAllText: {
    fontWeight: '800',
    color: Colors.sacredBrown,
    fontSize: 15,
  },
  countText: {
    color: Colors.textSecondary,
    fontWeight: '600',
    fontSize: 13,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.white,
  },
  checkboxOn: {
    backgroundColor: Colors.sacredBrown,
  },
  checkboxDisabled: {
    opacity: 0.35,
  },
  checkMark: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13,
    lineHeight: 16,
  },
  cardCheckHit: {
    paddingRight: 10,
    paddingTop: 2,
    justifyContent: 'center',
  },
  addDevoteeCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    marginBottom: 12,
  },
  addDevoteeTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  addDevoteeHint: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
    marginBottom: 10,
    lineHeight: 16,
  },
  addDevoteeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addDevoteeInput: {
    flex: 1,
    height: 42,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13,
    color: Colors.sacredBrown,
    fontWeight: '600',
  },
  addDevoteeSearchBtn: {
    minWidth: 72,
    height: 42,
    borderRadius: 10,
    backgroundColor: Colors.templeGold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  addDevoteeSearchBtnBusy: {
    opacity: 0.6,
  },
  addDevoteeSearchText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 13,
  },
  addDevoteeEmpty: {
    marginTop: 10,
    fontSize: 12,
    color: Colors.textSecondary,
  },
  addResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#ECE6DF',
  },
  addResultInfo: {
    flex: 1,
  },
  addResultName: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  addResultMeta: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  addResultBtn: {
    minWidth: 64,
    height: 36,
    borderRadius: 8,
    backgroundColor: Colors.templeGold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  manualSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 8,
    marginLeft: 2,
  },
  manualTag: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  manualTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0369A1',
  },
  removeManualBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  broadcastCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 16,
    marginTop: 8,
    marginBottom: 24,
    elevation: 2,
    shadowColor: Colors.sacredBrown,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
  },
  broadcastHeader: {
    marginBottom: 14,
  },
  broadcastTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  broadcastSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 4,
    lineHeight: 16,
  },
  broadcastInputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
    marginBottom: 6,
  },
  broadcastInputLabelSpaced: {
    marginTop: 12,
  },
  broadcastInput: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.sacredBrown,
    fontWeight: '600',
  },
  broadcastInputMultiline: {
    minHeight: 85,
    textAlignVertical: 'top',
  },
  homamImagePreview: {
    width: '100%',
    height: 150,
    borderRadius: 12,
    marginBottom: 8,
    backgroundColor: Colors.background,
  },
  homamMediaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  homamMediaItem: {
    flex: 1,
    alignItems: 'center',
  },
  homamMediaBtn: {
    width: '100%',
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.background,
    paddingHorizontal: 4,
  },
  homamMediaBtnDone: {
    borderColor: '#4E6B21',
    backgroundColor: '#EEF4E3',
  },
  homamMediaBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  homamMediaRemove: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    color: '#B3261E',
  },
  homamLinkInput: {
    marginTop: 10,
  },
  templateScroll: {
    gap: 8,
    paddingVertical: 2,
  },
  titleTemplateRow: {
    marginTop: 8,
  },
  broadcastTemplateChip: {
    backgroundColor: '#F8F4EE',
    borderWidth: 1,
    borderColor: '#E7DEC8',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: 280,
  },
  broadcastTemplateChipText: {
    fontSize: 12,
    color: Colors.sacredBrown,
    fontWeight: '600',
  },
  broadcastChipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  broadcastChip: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: Colors.background,
  },
  broadcastChipActive: {
    backgroundColor: Colors.sacredBrown,
    borderColor: Colors.sacredBrown,
  },
  broadcastChipText: {
    fontWeight: '700',
    color: Colors.sacredBrown,
    fontSize: 13,
  },
  broadcastChipTextActive: {
    color: Colors.white,
  },
  scheduleRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  scheduleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingVertical: 12,
    paddingHorizontal: 10,
    backgroundColor: Colors.background,
  },
  scheduleBtnIcon: {
    fontSize: 15,
  },
  scheduleText: {
    fontWeight: '700',
    color: Colors.sacredBrown,
    fontSize: 13,
  },
  broadcastCountHint: {
    marginTop: 14,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  broadcastSendBtn: {
    marginTop: 10,
    borderRadius: 28,
    backgroundColor: Colors.sacredBrown,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  broadcastSendBtnDisabled: {
    opacity: 0.5,
  },
  broadcastSendText: {
    color: Colors.white,
    fontWeight: '800',
    fontSize: 14,
    letterSpacing: 0.4,
  },
});
