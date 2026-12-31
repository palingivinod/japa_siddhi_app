import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {useNavigation, useRoute} from '@react-navigation/native';
import {
  errorCodes,
  isErrorWithCode,
  pick,
  types,
} from '@react-native-documents/picker';

import Colors from '../../theme/colors';
import {dismissKeyboardThen} from '../../utils/keyboard';
import PrimaryButton from '../common/PrimaryButton';
import DatePickerModal from '../common/DatePickerModal';
import apiService, {getApiError} from '../../services/apiService';
import {TemplateMedia} from '../../services/activities';
import AdminMultiMediaPicker, {firstMediaUrl} from './AdminMultiMediaPicker';
import {formatAdminLocalDate} from './adminDateDisplay';
import AdminActivityPreview, {
  ActivityPreviewData,
  previewNotification,
} from './AdminActivityPreview';
import AdminScreenLayout from './AdminScreenLayout';
import AdminLanguageTabs, {
  ADMIN_LANGUAGES,
  AdminSupportedLang,
} from './components/AdminLanguageTabs';
import {
  autoTranslateNotification,
  translateText,
} from '../../services/translationService';

type SelectedNotifyUser = {
  id: string;
  name: string;
  userCode?: string;
  mobile?: string;
  email?: string;
};

type ExcelUnmatched = {
  row: number;
  value: string;
  reason: string;
};

type DeliveryMiss = {
  id: number;
  name?: string;
  userCode?: string;
  mobile?: string;
  reason?: string;
};

const wait = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

interface NotificationLangFields {
  title: string;
  message: string;
}

const emptyFields = (): NotificationLangFields => ({
  title: '',
  message: '',
});

const defaultTranslations = (): Record<
  AdminSupportedLang,
  NotificationLangFields
> => ({
  en: emptyFields(),
  te: emptyFields(),
  hi: emptyFields(),
  ta: emptyFields(),
  kn: emptyFields(),
});

const Field = ({
  label,
  value,
  onChangeText,
  placeholder = 'Enter here',
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) => (
  <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput
      style={[styles.input, multiline && styles.inputMultiline]}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Colors.placeholder}
      multiline={multiline}
      textAlignVertical={multiline ? 'top' : 'center'}
    />
  </View>
);

const SelectField = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) => (
  <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.selectRow}>
      {options.map(option => {
        const active = option === value;
        return (
          <TouchableOpacity
            key={option}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(option)}>
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {option}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  </View>
);

const pad = (n: number) => String(n).padStart(2, '0');

/** Local wall-clock string the backend stores on the schedule queue. */
const toScheduleStamp = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:00`;

const defaultLater = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d;
};

const formatDateLabel = (date: Date) => formatAdminLocalDate(date);

const formatTimeLabel = (date: Date) =>
  date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

const AdminNotificationsScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [activeLang, setActiveLang] = useState<AdminSupportedLang>('en');
  const [translations, setTranslations] = useState<
    Record<AdminSupportedLang, NotificationLangFields>
  >(defaultTranslations);

  const incomingSelected = Array.isArray(route.params?.selectedUsers)
    ? (route.params.selectedUsers as SelectedNotifyUser[])
    : [];
  const [selectedUsers, setSelectedUsers] =
    useState<SelectedNotifyUser[]>(incomingSelected);
  const cameFromUserManagement = useRef(incomingSelected.length > 0);

  const [target, setTarget] = useState(
    incomingSelected.length > 0 ? 'Selected users' : 'All users',
  );
  const selectedMode = target === 'Selected users';
  const excelMode = target === 'From Excel';
  const [testQuery, setTestQuery] = useState('');
  const [excelUsers, setExcelUsers] = useState<SelectedNotifyUser[]>([]);
  const [excelUnmatched, setExcelUnmatched] = useState<ExcelUnmatched[]>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelBusy, setExcelBusy] = useState(false);
  const [deliveryMisses, setDeliveryMisses] = useState<DeliveryMiss[]>([]);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [deliveryQueueId, setDeliveryQueueId] = useState<number | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<
    SelectedNotifyUser[]
  >([]);
  const [userSearching, setUserSearching] = useState(false);
  const [schedule, setSchedule] = useState('Now');
  const [scheduledAt, setScheduledAt] = useState(defaultLater);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [sending, setSending] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [lastAutoTranslatedAt, setLastAutoTranslatedAt] = useState<number | null>(null);
  const [media, setMedia] = useState<TemplateMedia[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [preview, setPreview] = useState<ActivityPreviewData | null>(null);
  const imageUrl = firstMediaUrl(media, 'image');
  const videoUrl = firstMediaUrl(media, 'video');
  const audioUrl = firstMediaUrl(media, 'audio');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');

  useEffect(() => {
    const incoming = Array.isArray(route.params?.selectedUsers)
      ? (route.params.selectedUsers as SelectedNotifyUser[])
      : [];
    if (!incoming.length) {
      return;
    }
    cameFromUserManagement.current = true;
    setSelectedUsers(prev => {
      const map = new Map(prev.map(u => [String(u.id), u]));
      incoming.forEach(u => map.set(String(u.id), u));
      return Array.from(map.values());
    });
    setTarget('Selected users');
  }, [route.params?.selectedUsers]);

  useEffect(() => {
    if (!selectedMode) {
      setUserSearchResults([]);
      return;
    }
    const q = userSearch.trim();
    if (q.length < 2) {
      setUserSearchResults([]);
      setUserSearching(false);
      return;
    }
    let cancelled = false;
    setUserSearching(true);
    const timer = setTimeout(async () => {
      try {
        const response = await apiService.get('/admin/users', {
          params: {q, page: 1, limit: 20},
        });
        if (cancelled) {
          return;
        }
        const rows = Array.isArray(response.data?.data)
          ? response.data.data
          : [];
        setUserSearchResults(
          rows.map((row: any) => ({
            id: String(row.id),
            name: String(row.name || 'Devotee'),
            userCode: String(row.userCode || '').trim(),
            mobile: row.mobile || '',
            email: row.email || '',
          })),
        );
      } catch {
        if (!cancelled) {
          setUserSearchResults([]);
        }
      } finally {
        if (!cancelled) {
          setUserSearching(false);
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedMode, userSearch]);

  const addSelectedUser = (user: SelectedNotifyUser) => {
    setSelectedUsers(prev => {
      if (prev.some(u => String(u.id) === String(user.id))) {
        return prev;
      }
      return [...prev, user];
    });
    setUserSearch('');
    setUserSearchResults([]);
  };

  const removeSelectedUser = (userId: string) => {
    setSelectedUsers(prev => prev.filter(u => String(u.id) !== String(userId)));
  };

  const latestEnRef = useRef({title: '', message: ''});
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const minDate = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const selectedUserIds = useMemo(
    () =>
      selectedUsers
        .map(user => Number(user.id))
        .filter(id => Number.isFinite(id) && id > 0),
    [selectedUsers],
  );
  const excelUserIds = useMemo(
    () =>
      excelUsers
        .map(user => Number(user.id))
        .filter(id => Number.isFinite(id) && id > 0),
    [excelUsers],
  );

  const pickExcelFile = async () => {
    if (excelBusy || sending) {
      return;
    }
    try {
      const results = await pick({
        type: [types.xlsx, types.xls, types.csv],
        allowMultiSelection: false,
      });
      const file = results?.[0];
      if (!file?.uri) {
        return;
      }
      setExcelBusy(true);
      setDeliveryMisses([]);
      setDeliveryNote('');
      setDeliveryQueueId(null);
      const formData = new FormData();
      formData.append('file', {
        uri: file.uri,
        type: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        name: file.name || 'notification-users.xlsx',
      } as any);
      const response = await apiService.post(
        '/admin/notifications/excel-recipients',
        formData,
      );
      const data = response.data?.data || {};
      const matched = Array.isArray(data.matched) ? data.matched : [];
      setExcelUsers(
        matched.map((row: any) => ({
          id: String(row.id),
          name: String(row.name || 'Devotee'),
          userCode: String(row.userCode || '').trim(),
          mobile: String(row.mobile || ''),
          email: String(row.email || ''),
        })),
      );
      setExcelUnmatched(Array.isArray(data.unmatched) ? data.unmatched : []);
      setExcelFileName(String(file.name || 'Excel file'));
      if (!matched.length) {
        Alert.alert(
          'No users matched',
          'None of the rows in this sheet matched an account. The notification will not be sent.',
        );
      }
    } catch (err: any) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        return;
      }
      Alert.alert(
        'Excel upload failed',
        getApiError(err, 'Could not read this Excel file.'),
      );
    } finally {
      setExcelBusy(false);
    }
  };

  const checkDelivery = async (queueId: number) => {
    setDeliveryNote('Checking who received this notification…');
    for (let attempt = 0; attempt < 25; attempt += 1) {
      try {
        const response = await apiService.get(
          `/admin/notifications/delivery/${queueId}`,
        );
        const data = response.data?.data || {};
        const status = String(data.status || '');
        if (status === 'SENT' || status === 'FAILED') {
          const misses = Array.isArray(data.notReceived) ? data.notReceived : [];
          setDeliveryMisses(misses);
          setDeliveryQueueId(queueId);
          if (status === 'FAILED') {
            setDeliveryNote('Delivery failed. These people were not marked as sent.');
          } else if (misses.length) {
            setDeliveryNote(
              `${misses.length} person(s) did not get the phone alert, or the app could not save it. Check the list below.`,
            );
          } else {
            setDeliveryNote('Every selected person received this notification.');
          }
          return;
        }
      } catch {
        // Keep polling while background delivery finishes.
      }
      await wait(1200);
    }
    setDeliveryQueueId(queueId);
    setDeliveryNote(
      'Delivery is still running. Tap Check delivery in a few seconds.',
    );
  };

  const currentFields = translations[activeLang] || emptyFields();

  const updateField = (key: keyof NotificationLangFields, val: string) => {
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        ...(prev[activeLang] || emptyFields()),
        [key]: val,
      },
    }));
  };

  // Automatic translation effect when English title or message changes
  const enTitle = translations.en.title;
  const enMessage = translations.en.message;

  useEffect(() => {
    const trimmedTitle = enTitle.trim();
    const trimmedMsg = enMessage.trim();

    // Check if the English content has actually changed from what we last translated
    if (
      trimmedTitle === latestEnRef.current.title &&
      trimmedMsg === latestEnRef.current.message
    ) {
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (!trimmedTitle && !trimmedMsg) {
      return;
    }

    debounceTimerRef.current = setTimeout(async () => {
      latestEnRef.current = {title: trimmedTitle, message: trimmedMsg};
      setTranslating(true);
      try {
        const targetCodes = ADMIN_LANGUAGES.filter(l => l.code !== 'en').map(
          l => l.code,
        );
        const translatedMap = await autoTranslateNotification(
          trimmedTitle,
          trimmedMsg,
          targetCodes,
        );
        setTranslations(prev => {
          const next = {...prev};
          targetCodes.forEach(code => {
            if (translatedMap[code]) {
              next[code as AdminSupportedLang] = {
                title: translatedMap[code].title,
                message: translatedMap[code].message,
              };
            }
          });
          return next;
        });
        setLastAutoTranslatedAt(Date.now());
      } catch {
        // Translation network failure handled gracefully in background
      } finally {
        setTranslating(false);
      }
    }, 700);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [enTitle, enMessage]);

  const completedMap = useMemo(() => {
    const map: Partial<Record<AdminSupportedLang, boolean>> = {};
    ADMIN_LANGUAGES.forEach(item => {
      const f = translations[item.code];
      map[item.code] = Boolean(
        f && f.title.trim().length > 0 && f.message.trim().length > 0,
      );
    });
    return map;
  }, [translations]);

  const copyFromEnglish = () => {
    const en = translations.en;
    if (!en.title.trim() && !en.message.trim()) {
      Alert.alert('English text required', 'Enter English notification title and message first.');
      return;
    }
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        title: prev[activeLang].title || en.title,
        message: prev[activeLang].message || en.message,
      },
    }));
  };

  const send = async () => {
    if (sending) {
      return;
    }
    const primaryTitle =
      translations.en.title.trim() || translations[activeLang].title.trim();
    const primaryMessage =
      translations.en.message.trim() || translations[activeLang].message.trim();

    if (!primaryTitle || !primaryMessage) {
      Alert.alert(
        'Notification text required',
        'Enter at least an English or primary notification title and message.',
      );
      return;
    }
    if (schedule === 'Later' && scheduledAt.getTime() <= Date.now() + 60_000) {
      Alert.alert('Invalid schedule', 'Pick a date and time at least one minute from now.');
      return;
    }
    if (selectedMode && !selectedUserIds.length) {
      Alert.alert(
        'No users selected',
        'Search and select at least one user to send this notification.',
      );
      return;
    }
    if (excelMode && !excelUserIds.length) {
      Alert.alert(
        'Excel users required',
        'Upload an Excel sheet and match at least one user. Only those people will get this notification.',
      );
      return;
    }

    const audienceLabel = excelMode
      ? `${excelUserIds.length} Excel user(s) only`
      : selectedMode
        ? `${selectedUserIds.length} selected user(s)`
        : target === 'Test'
          ? `Test → ${testQuery.trim() || 'one person'}`
          : target;
    const whenLabel =
      schedule === 'Later'
        ? `${formatDateLabel(scheduledAt)} ${formatTimeLabel(scheduledAt)} (IST)`
        : 'Now';

    const confirmed = await new Promise<boolean>(resolve => {
      Alert.alert(
        'Confirm send',
        `Send this notification ${
          schedule === 'Later' ? 'later' : 'now'
        }?\n\nTo: ${audienceLabel}\nWhen: ${whenLabel}\n\nSame title + message cannot be sent again within 3 minutes.`,
        [
          {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
          {text: 'Send', onPress: () => resolve(true)},
        ],
        {cancelable: true, onDismiss: () => resolve(false)},
      );
    });
    if (!confirmed) {
      return;
    }
    if (!selectedMode && target === 'Test' && !testQuery.trim()) {
      Alert.alert(
        'Test person required',
        'Enter a name, user id, phone, or email. The notification will only go to that person.',
      );
      return;
    }
    setSending(true);
    try {
      let extractedLink =
        linkUrl.trim() ||
        String(primaryMessage).match(/(?:https?:\/\/|www\.)[^\s]+/i)?.[0] ||
        undefined;
      if (extractedLink) {
        while (/[.,!?);:\]\>]$/.test(extractedLink)) {
          extractedLink = extractedLink.slice(0, -1);
        }
        if (/^www\./i.test(extractedLink)) {
          extractedLink = `https://${extractedLink}`;
        }
      }

      const response = await apiService.post('/admin/notifications/send', {
        title: primaryTitle,
        message: primaryMessage,
        translations,
        target: excelMode
          ? 'From Excel'
          : selectedMode
            ? 'Selected users'
            : target,
        userIds: excelMode
          ? excelUserIds
          : selectedMode
            ? selectedUserIds
            : undefined,
        testQuery:
          !selectedMode && !excelMode && target === 'Test'
            ? testQuery.trim()
            : undefined,
        schedule,
        scheduledAt:
          schedule === 'Later' ? toScheduleStamp(scheduledAt) : undefined,
        imageUrl: imageUrl || undefined,
        videoUrl: videoUrl || undefined,
        audioUrl: audioUrl || undefined,
        mediaList: media,
        url: extractedLink || undefined,
        link: extractedLink || undefined,
        linkUrl: extractedLink || undefined,
        linkLabel: extractedLink
          ? linkLabel.trim() || undefined
          : undefined,
        extraData: {
          ...(extractedLink ? {url: extractedLink, link: extractedLink} : {}),
          ...(extractedLink && linkLabel.trim()
            ? {linkLabel: linkLabel.trim(), linkName: linkLabel.trim()}
            : {}),
          ...(audioUrl ? {audioUrl} : {}),
        },
      });
      const data = response.data?.data || {};
      const isQueued = data.mode === 'sending' || data.mode === 'scheduled';
      const detail =
        response.data?.message ||
        (data.mode === 'scheduled'
          ? `Scheduled for ${data.sendAt}`
          : data.mode === 'sending'
            ? 'Delivery started in the background.'
            : `Delivered to ${data.recipientCount || 0} users`);
      const pushLine =
        data.mode === 'scheduled' || data.mode === 'sending'
          ? data.mode === 'sending'
            ? '\nPush + inbox are sending in the background.'
            : ''
          : `\nPush popups: ${Number(data.pushSent || 0)}` +
            (data.pushSkipped ? `\nPush note: ${data.pushSkipped}` : '');
      const toLine = excelMode
        ? `${excelUserIds.length} Excel user(s) only`
        : selectedMode
          ? `${selectedUserIds.length} selected user(s)`
          : target === 'Test'
            ? `Test → ${data.testUser || testQuery.trim()}`
            : target;
      const mediaBits = [
        imageUrl ? 'Photo' : '',
        videoUrl ? 'Video' : '',
      ].filter(Boolean);
      const mediaLine = mediaBits.length
        ? `\nMedia: ${mediaBits.join(' + ')} included in popup`
        : '';
      Alert.alert(
        data.mode === 'scheduled'
          ? 'Notification scheduled'
          : data.mode === 'sending'
            ? 'Sending started'
            : 'Notification sent',
        `${detail}${pushLine}\n\nTo: ${toLine}\nWhen: ${
          schedule === 'Later'
            ? `${formatDateLabel(scheduledAt)} ${formatTimeLabel(scheduledAt)} (IST)`
            : 'Now'
        }${mediaLine}\n\n${
          isQueued
            ? 'Do not tap Send again for 3 minutes — duplicates are blocked.'
            : 'Devotees will receive this in their preferred language.'
        }`,
      );
      setTranslations(defaultTranslations());
      latestEnRef.current = {title: '', message: ''};
      setLastAutoTranslatedAt(null);
      setTestQuery('');
      setSchedule('Now');
      setScheduledAt(defaultLater());
      setLinkUrl('');
      setLinkLabel('');
      setMedia([]);
      if (selectedMode) {
        setSelectedUsers([]);
        setUserSearch('');
        setUserSearchResults([]);
        navigation.setParams?.({selectedUsers: undefined});
        if (cameFromUserManagement.current) {
          cameFromUserManagement.current = false;
          navigation.navigate('AdminUsers');
        } else {
          setTarget('All users');
        }
      }
      if (excelMode) {
        setExcelUsers([]);
        setExcelUnmatched([]);
        const queueId = Number(data.queueId || 0);
        if (schedule !== 'Later' && queueId) {
          setSending(true);
          await checkDelivery(queueId);
        } else if (schedule === 'Later') {
          setDeliveryNote(
            'Scheduled. After it sends, only the Excel users will be notified.',
          );
          if (queueId) {
            setDeliveryQueueId(queueId);
          }
        }
      } else if (
        (selectedMode || target === 'Test') &&
        schedule !== 'Later' &&
        Number(data.queueId || 0)
      ) {
        await checkDelivery(Number(data.queueId));
      }
    } catch (err: any) {
      const status = Number(err?.response?.status || 0);
      const code = String(err?.code || '');
      const raw = String(
        err?.response?.data?.message || err?.message || '',
      ).toLowerCase();
      const looksLikeTimeout =
        code === 'ECONNABORTED' ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        raw.includes('timeout') ||
        raw.includes('network error');

      if (looksLikeTimeout) {
        Alert.alert(
          'Request timed out',
          'The server may still be delivering this notification. Do not tap Send again for 3 minutes — check devotee Notifications first. Sending again can create duplicates.',
        );
      } else {
        Alert.alert(
          'Send failed',
          getApiError(err, 'Could not send notification.'),
        );
      }
    } finally {
      setSending(false);
    }
  };

  const activeLangOption = ADMIN_LANGUAGES.find(l => l.code === activeLang);

  return (
    <AdminScreenLayout
      title="Notification Management"
      tab="AdminDashboard"
      showBack>
      <Text style={styles.heading}>Notification Management</Text>
      <Text style={styles.sub}>
        Type in English, and it automatically translates into Telugu, Hindi, Tamil, and Kannada. You can switch tabs to review or edit anytime.
      </Text>

      <View style={styles.analyticsNavRow}>
        <TouchableOpacity
          style={styles.analyticsNavBtn}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('AdminNotificationAnalytics')}>
          <View style={styles.analyticsNavLeft}>
            <Text style={styles.analyticsNavIcon}>📊</Text>
            <Text style={styles.analyticsNavText}>
              Notification Analytics & Delivery Stats
            </Text>
          </View>
          <Text style={styles.analyticsNavArrow}>View Stats →</Text>
        </TouchableOpacity>
      </View>

      <AdminLanguageTabs
        activeLang={activeLang}
        onSelectLang={setActiveLang}
        completedMap={completedMap}
        onCopyFromEnglish={copyFromEnglish}
      />

      <View style={styles.langHeaderCard}>
        <View style={styles.langHeaderTop}>
          <View style={styles.langHeaderCopy}>
            <Text style={styles.langHeaderTitle}>
              {activeLang === 'en'
                ? 'English (Primary)'
                : `${activeLangOption?.nativeName} (${activeLangOption?.label})`}
            </Text>
            <Text style={styles.langHeaderHint}>
              {activeLang === 'en'
                ? 'Type here — automatically translates into all 4 other languages.'
                : `Auto-translated from English. You can edit any words here before sending.`}
            </Text>
          </View>
          {translating ? (
            <View style={styles.translatingBadge}>
              <ActivityIndicator size="small" color={Colors.leafGreen} />
              <Text style={styles.translatingText}>Translating...</Text>
            </View>
          ) : lastAutoTranslatedAt ? (
            <View style={styles.translatedBadge}>
              <Text style={styles.translatedText}>✓ Auto-translated</Text>
            </View>
          ) : null}
        </View>
      </View>

      <Field
        label={`Title (${activeLangOption?.nativeName || 'Title'})`}
        value={currentFields.title}
        onChangeText={v => updateField('title', v)}
        placeholder={
          activeLang === 'en'
            ? 'e.g. Daily Japa Reminder'
            : `Title in ${activeLangOption?.nativeName}`
        }
      />
      <Field
        label={`Message (${activeLangOption?.nativeName || 'Message'})`}
        value={currentFields.message}
        onChangeText={v => updateField('message', v)}
        placeholder={
          activeLang === 'en'
            ? 'e.g. Complete your daily 108 chants today.'
            : `Message in ${activeLangOption?.nativeName}`
        }
        multiline
      />

      <Field
        label="Link name (optional)"
        value={linkLabel}
        onChangeText={setLinkLabel}
        placeholder="e.g. Open donation page / Watch video"
      />
      <Text style={styles.linkFieldHint}>
        Users see this name on the link button. Leave empty to show the URL.
      </Text>
      <Field
        label="Link / Website URL (optional)"
        value={linkUrl}
        onChangeText={setLinkUrl}
        placeholder="e.g. https://japasiddhi.com/payments/ or https://..."
      />
      <Text style={styles.linkFieldHint}>
        Devotees will see this clickable link on the notification.
      </Text>

      <View style={styles.divider} />

      <Text style={styles.sectionHeading}>Upload media (optional)</Text>
      <Text style={styles.imageHint}>
        Add photos, videos, and audio for the notification.
      </Text>
      <AdminMultiMediaPicker
        media={media}
        onChange={setMedia}
        onUploadingChange={setUploadingMedia}
        disabled={sending}
      />
      <View style={styles.divider} />

      <Text style={styles.sectionHeading}>Delivery Settings</Text>

      <SelectField
        label="Target Group"
        value={target}
        options={[
          'All users',
          'Active japa',
          'Blocked',
          'Selected users',
          'From Excel',
          'Test',
        ]}
        onChange={value => {
          setTarget(value);
          if (value !== 'From Excel') {
            setExcelUsers([]);
            setExcelUnmatched([]);
            setExcelFileName('');
          }
        }}
      />

      {excelMode ? (
        <View style={styles.selectedUsersCard}>
          <Text style={styles.selectedUsersTitle}>
            From Excel ({excelUsers.length} matched)
          </Text>
          <Text style={styles.selectedUsersHint}>
            Upload a sheet with user_id, user code, or phone. Only the matched
            people get this notification. It will not go to all users.
          </Text>
          <PrimaryButton
            title={excelBusy ? 'Matching Excel…' : 'Upload Excel'}
            onPress={pickExcelFile}
            disabled={excelBusy || sending}
          />
          {excelFileName ? (
            <Text style={[styles.hint, {marginTop: 8}]}>{excelFileName}</Text>
          ) : null}
          {excelUsers.length ? (
            <>
              <Text style={[styles.label, {marginTop: 10}]}>
                Will receive this notification
              </Text>
              {excelUsers.slice(0, 40).map(user => (
                <View key={user.id} style={styles.selectedUserRow}>
                  <View style={styles.userSearchHitCopy}>
                    <Text style={styles.selectedUserName}>{user.name}</Text>
                    <Text style={styles.selectedUserMeta}>
                      {[
                        user.userCode || `ID ${user.id}`,
                        user.mobile || '',
                        user.email || '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </View>
              ))}
              {excelUsers.length > 40 ? (
                <Text style={styles.hint}>
                  And {excelUsers.length - 40} more matched user(s).
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={[styles.hint, {marginTop: 8}]}>
              No Excel users matched yet.
            </Text>
          )}
          {excelUnmatched.length ? (
            <>
              <Text style={[styles.label, {marginTop: 10}]}>
                Not matched ({excelUnmatched.length}) — these will not be sent
              </Text>
              {excelUnmatched.slice(0, 40).map(item => (
                <Text key={`${item.row}-${item.value}`} style={styles.hint}>
                  Row {item.row}: {item.value} — {item.reason}
                </Text>
              ))}
            </>
          ) : null}
        </View>
      ) : null}

      {deliveryNote ? (
        <View style={styles.selectedUsersCard}>
          <Text style={styles.selectedUsersTitle}>Delivery check</Text>
          <Text style={styles.selectedUsersHint}>{deliveryNote}</Text>
          {deliveryQueueId ? (
            <TouchableOpacity
              onPress={() => checkDelivery(deliveryQueueId)}
              style={{marginBottom: 8}}>
              <Text style={styles.clearSelectionText}>Check delivery</Text>
            </TouchableOpacity>
          ) : null}
          {deliveryMisses.slice(0, 80).map(item => (
            <View key={`${item.id}-${item.reason}`} style={styles.selectedUserRow}>
              <View style={styles.userSearchHitCopy}>
                <Text style={styles.selectedUserName}>
                  {item.name || `User ${item.id}`}
                </Text>
                <Text style={styles.selectedUserMeta}>
                  {[
                    item.userCode || `ID ${item.id}`,
                    item.mobile || '',
                    item.reason || '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {selectedMode ? (
        <View style={styles.selectedUsersCard}>
          <Text style={styles.selectedUsersTitle}>
            Selected users ({selectedUsers.length})
          </Text>
          <Text style={styles.selectedUsersHint}>
            Search by name, phone, email, or ID. Tap a result to add. You can
            search again and add more people, then send only to this list.
          </Text>
          <TextInput
            style={styles.userSearchInput}
            value={userSearch}
            onChangeText={setUserSearch}
            placeholder="Search name, phone, email, or ID"
            placeholderTextColor={Colors.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {userSearching ? (
            <View style={styles.userSearchBusy}>
              <ActivityIndicator color={Colors.templeGold} />
            </View>
          ) : null}
          {userSearch.trim().length >= 2 &&
          !userSearching &&
          userSearchResults.length === 0 ? (
            <Text style={styles.hint}>No users matched that search.</Text>
          ) : null}
          {userSearchResults.map(user => {
            const already = selectedUsers.some(
              u => String(u.id) === String(user.id),
            );
            return (
              <TouchableOpacity
                key={`hit-${user.id}`}
                style={[
                  styles.userSearchHit,
                  already && styles.userSearchHitDisabled,
                ]}
                disabled={already}
                onPress={() => addSelectedUser(user)}
                activeOpacity={0.85}>
                <View style={styles.userSearchHitCopy}>
                  <Text style={styles.selectedUserName}>{user.name}</Text>
                  <Text style={styles.selectedUserMeta}>
                    {[
                      user.userCode || `ID ${user.id}`,
                      user.mobile && user.mobile !== '—' ? user.mobile : '',
                      user.email || '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <Text style={styles.userSearchHitAction}>
                  {already ? 'Added' : '+ Add'}
                </Text>
              </TouchableOpacity>
            );
          })}
          {selectedUsers.length ? (
            <>
              <Text style={[styles.label, {marginTop: 10}]}>
                Will receive this notification
              </Text>
              {selectedUsers.map(user => (
                <View key={user.id} style={styles.selectedUserRow}>
                  <View style={styles.userSearchHitCopy}>
                    <Text style={styles.selectedUserName}>{user.name}</Text>
                    <Text style={styles.selectedUserMeta}>
                      {[
                        user.userCode || `ID ${user.id}`,
                        user.mobile && user.mobile !== '—' ? user.mobile : '',
                        user.email || '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => removeSelectedUser(String(user.id))}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
                    <Text style={styles.removeUserText}>Remove</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity
                onPress={() => setSelectedUsers([])}
                style={{marginTop: 6}}>
                <Text style={styles.clearSelectionText}>Clear all selected</Text>
              </TouchableOpacity>
            </>
          ) : (
            <Text style={styles.hint}>
              No users selected yet — search above and tap Add.
            </Text>
          )}
        </View>
      ) : null}

      {target === 'Test' ? (
        <>
          <Field
            label="Test person"
            value={testQuery}
            onChangeText={setTestQuery}
            placeholder="Name, user id, phone, or email"
          />
          <Text style={styles.hint}>
            Sends only to this one person — use this to verify the notification
            before broadcasting.
          </Text>
        </>
      ) : null}
      <SelectField
        label="Schedule"
        value={schedule}
        options={['Now', 'Later']}
        onChange={value => {
          setSchedule(value);
          if (value === 'Later') {
            setScheduledAt(prev =>
              prev.getTime() > Date.now() + 60_000 ? prev : defaultLater(),
            );
          }
        }}
      />
      {schedule === 'Later' ? (
        <View style={styles.scheduleBox}>
          <Text style={styles.hint}>
            Choose the date and time to send. Delivery runs automatically after
            that moment.
          </Text>
          <View style={styles.pickerRow}>
            <TouchableOpacity
              style={styles.pickerBtn}
              onPress={() =>
                dismissKeyboardThen(() => setShowDatePicker(true))
              }>
              <Text style={styles.pickerLabel}>Date</Text>
              <Text style={styles.pickerValue}>
                {formatDateLabel(scheduledAt)}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.pickerBtn}
              onPress={() =>
                dismissKeyboardThen(() => setShowTimePicker(true))
              }>
              <Text style={styles.pickerLabel}>Time</Text>
              <Text style={styles.pickerValue}>
                {formatTimeLabel(scheduledAt)}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <DatePickerModal
        visible={showDatePicker}
        value={scheduledAt}
        mode="date"
        minimumDate={minDate}
        onCancel={() => setShowDatePicker(false)}
        onConfirm={date => {
          setScheduledAt(prev => {
            const next = new Date(prev);
            next.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
            return next;
          });
          setShowDatePicker(false);
        }}
      />
      <DatePickerModal
        visible={showTimePicker}
        value={scheduledAt}
        mode="time"
        onCancel={() => setShowTimePicker(false)}
        onConfirm={date => {
          setScheduledAt(prev => {
            const next = new Date(prev);
            next.setHours(date.getHours(), date.getMinutes(), 0, 0);
            return next;
          });
          setShowTimePicker(false);
        }}
      />

      {sending ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      <TouchableOpacity
        style={[styles.previewBtn, (sending || uploadingMedia) && styles.previewBtnDisabled]}
        disabled={sending || uploadingMedia}
        onPress={() =>
          setPreview(
            previewNotification({
              title: translations[activeLang]?.title || translations.en.title,
              message:
                translations[activeLang]?.message || translations.en.message,
              media,
              linkUrl,
              linkLabel,
              translations,
              lang: activeLang,
            }),
          )
        }>
        <Text style={styles.previewBtnText}>PREVIEW</Text>
      </TouchableOpacity>
      <PrimaryButton
        title={
          sending
            ? 'SENDING...'
            : excelMode
              ? `SEND TO ${excelUsers.length} EXCEL USER${
                  excelUsers.length === 1 ? '' : 'S'
                }`
            : selectedMode
              ? `SEND TO ${selectedUsers.length} USER${
                  selectedUsers.length === 1 ? '' : 'S'
                }`
              : 'SEND NOTIFICATION'
        }
        onPress={send}
        disabled={sending || uploadingMedia || excelBusy}
      />
      <AdminActivityPreview data={preview} onClose={() => setPreview(null)} />
    </AdminScreenLayout>
  );
};

export default AdminNotificationsScreen;

const styles = StyleSheet.create({
  heading: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  sub: {
    marginTop: 6,
    marginBottom: 16,
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  langHeaderCard: {
    backgroundColor: '#F7FAF4',
    borderWidth: 1,
    borderColor: '#E2EBDC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  langHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  langHeaderCopy: {
    flex: 1,
    marginRight: 8,
  },
  translatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F3E4',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  translatingText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
    marginLeft: 6,
  },
  translatedBadge: {
    backgroundColor: '#EDF7E9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  translatedText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  langHeaderTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  langHeaderHint: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  selectedUsersCard: {
    backgroundColor: '#FFF8EE',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    padding: 14,
    marginBottom: 16,
  },
  selectedUsersTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 4,
  },
  selectedUsersHint: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  selectedUserRow: {
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectedUserName: {
    fontWeight: '800',
    color: Colors.sacredBrown,
    fontSize: 14,
  },
  selectedUserMeta: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: 12,
  },
  userSearchInput: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    minHeight: 46,
    color: Colors.sacredBrown,
    fontSize: 15,
    marginBottom: 8,
  },
  userSearchBusy: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  userSearchHit: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  userSearchHitDisabled: {
    opacity: 0.55,
  },
  userSearchHitCopy: {
    flex: 1,
    paddingRight: 8,
  },
  userSearchHitAction: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 13,
  },
  removeUserText: {
    color: Colors.error,
    fontWeight: '800',
    fontSize: 12,
  },
  clearSelectionText: {
    color: Colors.leafGreen,
    fontWeight: '800',
    textAlign: 'center',
  },
  lockedTargetBox: {
    marginBottom: 12,
  },
  lockedTargetValue: {
    marginTop: 6,
    marginBottom: 6,
    backgroundColor: '#FFF8EE',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.templeGold,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: Colors.sacredBrown,
    fontWeight: '800',
  },
  videoAttached: {
    color: Colors.leafGreen,
    fontWeight: '700',
    marginBottom: 10,
  },
  imageHint: {
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 10,
  },
  linkFieldHint: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
    marginTop: -8,
    marginBottom: 14,
    fontStyle: 'italic',
  },
  imagePreview: {
    width: '100%',
    height: 180,
    borderRadius: 14,
    backgroundColor: Colors.background,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  imageActions: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  imageBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    paddingVertical: 12,
    alignItems: 'center',
  },
  imageBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  imageBtnClear: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.error,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageBtnClearText: {
    color: Colors.error,
    fontWeight: '800',
  },
  divider: {
    height: 1,
    backgroundColor: Colors.cardBorder,
    marginVertical: 16,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 12,
  },
  scheduleBox: {marginBottom: 14},
  hint: {
    marginBottom: 10,
    color: Colors.textSecondary,
    fontStyle: 'italic',
  },
  pickerRow: {flexDirection: 'row'},
  pickerBtn: {
    flex: 1,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginRight: 8,
  },
  pickerLabel: {
    color: Colors.leafGreen,
    fontWeight: '700',
    fontSize: 12,
    marginBottom: 4,
  },
  pickerValue: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 15,
  },
  analyticsNavRow: {
    marginTop: 10,
    marginBottom: 16,
  },
  analyticsNavBtn: {
    backgroundColor: '#FFF8EE',
    borderWidth: 1.2,
    borderColor: Colors.templeGold,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  analyticsNavLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  analyticsNavIcon: {
    fontSize: 16,
  },
  analyticsNavText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  analyticsNavArrow: {
    fontSize: 12.5,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  loading: {alignItems: 'center', marginBottom: 10},
  field: {marginBottom: 14},
  label: {
    color: Colors.leafGreen,
    fontWeight: '700',
    marginBottom: 8,
  },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 14,
    backgroundColor: Colors.white,
    paddingHorizontal: 16,
    fontSize: 16,
    color: Colors.textPrimary,
  },
  inputMultiline: {
    minHeight: 80,
    paddingVertical: 12,
  },
  selectRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  chip: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    backgroundColor: Colors.white,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginRight: 8,
    marginBottom: 8,
  },
  chipActive: {
    borderColor: Colors.leafGreen,
    backgroundColor: '#E4EFDF',
  },
  chipText: {
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  chipTextActive: {
    color: Colors.leafGreen,
  },
  previewBtn: {
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: Colors.leafGreen,
    borderRadius: 12,
    alignItems: 'center',
    paddingVertical: 12,
    backgroundColor: Colors.white,
  },
  previewBtnDisabled: {opacity: 0.6},
  previewBtnText: {fontSize: 13, fontWeight: '800', color: Colors.leafGreen},
});
