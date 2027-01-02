import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {translateNow} from '../../i18n';
import apiService, {getApiError} from '../../services/apiService';
import {getReadCache, READ_TTL_MS, setReadCache} from '../../services/readCache';
import Colors from '../../theme/colors';
import ApiErrorPanel from '../common/ApiErrorPanel';
import PrimaryButton from '../common/PrimaryButton';
import ScreenLayout from '../common/ScreenLayout';
import {getLocalizedNotification} from '../../utils/localizedContent';
import {
  dismissLingamAdviceBanner,
  isLingamAdviceNotification,
  lingamAdviceMilestone,
} from '../../utils/lingamAdviceBanner';
import {resolveMediaUrl} from '../../services/profilePhoto';
import {parseTemplateMedia} from '../../services/activities';
import {getStoredUser} from '../../services/session';
import {clearAppBadge, setAppBadgeCount} from '../../services/appBadge';
import {playIntroVideo} from '../../services/introVideos';
import InlineVideoPlayer from '../common/InlineVideoPlayer';
import {openWebLink} from '../../utils/openWebLink';

const notificationEmoji = (item: any) => {
  const action = String(item.actionType || '');
  const text = `${action} ${item.title || ''} ${item.message || item.body || ''}`.toLowerCase();
  if (action === 'ADMIN_SEVA_REPLY') {
    return '🪔';
  }
  if (action === 'SEVA_PAYMENT_CONFIRMATION') {
    return '🍲';
  }
  if (action === 'JAPA_MILESTONE' || text.includes('milestone')) {
    return '🏅';
  }
  if (
    action === 'CHALLENGE_DEADLINE' ||
    action === 'CHALLENGE_COMPLETED' ||
    action === 'CHALLENGE_REWARD_READY' ||
    action === 'ADMIN_CHALLENGE_NEW' ||
    text.includes('challenge')
  ) {
    return '🏆';
  }
  if (action === 'ADMIN_MANTRA_NEW' || text.includes('new mantra')) {
    return '🕉️';
  }
  if (action === 'GOAL_DEADLINE' || text.includes('goal')) {
    return '🎯';
  }
  if (action === 'DAILY_JAPA_PENDING' || text.includes('pending')) {
    return '⏰';
  }
  if (
    action === 'DAILY_JAPA_REMINDER' ||
    action === 'IDLE_7_DAYS_REMINDER' ||
    text.includes('daily japa') ||
    text.includes('not chanted') ||
    text.includes('idle from sometime') ||
    text.includes('mantra devata')
  ) {
    return '🙏';
  }
  if (action === 'GOAL_COMPLETED' || action === 'DAILY_GOAL_COMPLETED') {
    return '✅';
  }
  if (text.includes('order') || text.includes('gift') || text.includes('reward')) {
    return '📦';
  }
  if (text.includes('homam')) {
    return '🔥';
  }
  if (text.includes('annadan') || text.includes('japa')) {
    return '🙏';
  }
  if (text.includes('family')) {
    return '👨‍👩‍👧';
  }
  return '🔔';
};

/** Parse API timestamps as UTC when timezone is missing (Render/MySQL NOW()). */
const parseNotificationDate = (rawInput?: string | number | Date | null) => {
  if (rawInput == null || rawInput === '') {
    return null;
  }
  if (rawInput instanceof Date) {
    return Number.isNaN(rawInput.getTime()) ? null : rawInput;
  }
  if (typeof rawInput === 'number' && Number.isFinite(rawInput)) {
    const d = new Date(rawInput < 1e12 ? rawInput * 1000 : rawInput);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const raw = String(rawInput).trim();
  if (!raw) {
    return null;
  }
  // "2026-10-07 07:09:00" / "2026-10-07T07:09:00" without Z → treat as UTC
  if (
    /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(raw) &&
    !/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)
  ) {
    const iso = raw.includes('T') ? `${raw}Z` : `${raw.replace(' ', 'T')}Z`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

const formatInIst = (
  d: Date,
  options: Intl.DateTimeFormatOptions,
) =>
  d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    ...options,
  });

const pickNotificationArrival = (item: any) =>
  item?.createdAt ??
  item?.sentAt ??
  item?.created_at ??
  item?.sent_at ??
  item?.updatedAt ??
  item?.updated_at ??
  null;

/** Always show date + time in IST for when the notification arrived. */
const formatNotificationDate = (rawInput?: string | number | Date | null) => {
  try {
    const d = parseNotificationDate(rawInput);
    if (!d) {
      return '';
    }

    const dayKey = (value: Date) =>
      formatInIst(value, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });

    const todayKey = dayKey(new Date());
    const thatKey = dayKey(d);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = dayKey(yesterday);

    const timeStr = formatInIst(d, {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    if (thatKey === todayKey) {
      return `Today, ${timeStr}`;
    }
    if (thatKey === yesterdayKey) {
      return `Yesterday, ${timeStr}`;
    }
    const datePart = formatInIst(d, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return `${datePart}, ${timeStr}`;
  } catch {
    return '';
  }
};

const renderTextWithLinks = (text: string, baseStyle?: any) => {
  if (!text) {
    return null;
  }
  const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
  const parts = text.split(urlRegex);

  return (
    <Text style={baseStyle}>
      {parts.map((part, index) => {
        if (urlRegex.test(part)) {
          let cleanUrl = part;
          let suffix = '';
          while (/[.,!?);:\]\>]$/.test(cleanUrl)) {
            suffix = cleanUrl.slice(-1) + suffix;
            cleanUrl = cleanUrl.slice(0, -1);
          }
          const openTarget = /^www\./i.test(cleanUrl)
            ? `https://${cleanUrl}`
            : cleanUrl;
          return (
            <React.Fragment key={index}>
              <Text
                style={styles.linkText}
                onPress={() => {
                  openWebLink(openTarget).catch(() => {
                    Alert.alert(translateNow('alertCouldNotOpenLink'), 'Unable to open link in browser.');
                  });
                }}>
                {cleanUrl}
              </Text>
              {suffix ? <Text>{suffix}</Text> : null}
            </React.Fragment>
          );
        }
        return <Text key={index}>{part}</Text>;
      })}
    </Text>
  );
};

const extractNotificationLink = (
  item: any,
  subject?: string,
  bodyLine?: string,
): string | null => {
  const extra =
    item?.extraData && typeof item.extraData === 'object'
      ? item.extraData
      : {};
  const candidates: Array<unknown> = [
    item?.url,
    item?.link,
    extra.url,
    extra.link,
    extra.webUrl,
    extra.actionUrl,
    bodyLine,
    subject,
    item?.message,
    item?.body,
    extra.detail,
    extra.pushBody,
    extra.translations?.en?.message,
    extra.translations?.en?.title,
  ];

  const urlRegex = /(?:https?:\/\/|www\.)[^\s]+/i;
  for (const cand of candidates) {
    if (!cand || typeof cand !== 'string') {
      continue;
    }
    const match = cand.match(urlRegex);
    if (match && match[0]) {
      let raw = match[0].trim();
      while (/[.,!?);:\]\>]$/.test(raw)) {
        raw = raw.slice(0, -1);
      }
      if (/^www\./i.test(raw)) {
        raw = `https://${raw}`;
      }
      if (raw.length > 5) {
        return raw;
      }
    }
  }
  return null;
};

const renderParagraphsWithLinks = (text: string, baseStyle?: any) => {
  if (!text) {
    return null;
  }
  const paragraphs = text.split(/\r?\n\r?\n+/);
  if (paragraphs.length <= 1) {
    return renderTextWithLinks(text, baseStyle);
  }

  return (
    <View style={styles.paragraphsBlock}>
      {paragraphs.map((p, pIdx) => {
        const trimmed = p.trim();
        if (!trimmed) {
          return null;
        }
        return (
          <View
            key={`p-${pIdx}`}
            style={pIdx > 0 ? styles.paragraphSpacing : undefined}>
            {renderTextWithLinks(trimmed, [baseStyle, {marginTop: 0}])}
          </View>
        );
      })}
    </View>
  );
};

const NotificationCardImage: React.FC<{
  uri: string;
  onPress: () => void;
}> = ({uri, onPress}) => {
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      style={styles.imageWrap}>
      <Image
        source={{uri}}
        style={styles.bannerImage}
        resizeMode="cover"
        onLoadStart={() => {
          setLoading(true);
          setHasError(false);
        }}
        onLoadEnd={() => setLoading(false)}
        onError={() => {
          setLoading(false);
          setHasError(true);
        }}
      />
      {loading ? (
        <View style={styles.imageLoaderWrap}>
          <ActivityIndicator size="small" color={Colors.templeGold} />
        </View>
      ) : null}
      {hasError ? (
        <View style={styles.imageErrorWrap}>
          <Text style={styles.imageErrorText}>
            Image unavailable (link may be expired)
          </Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

/** Inline play/pause + fullscreen for admin reply / notification videos. */
const NotificationCardVideo: React.FC<{uri: string}> = ({uri}) => (
  <InlineVideoPlayer uri={uri} height={200} style={styles.inlineVideo} />
);

const dismissLingamBannerForItem = async (item: any) => {
  if (!isLingamAdviceNotification(item)) {
    return;
  }
  try {
    const stored = await getStoredUser();
    const userId = stored?.id || stored?.userId || 'anon';
    await dismissLingamAdviceBanner(userId, lingamAdviceMilestone(item) || 5000);
  } catch {
    // ignore
  }
};

const NotificationsScreen = () => {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const {t, tt, language} = useLanguage();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rawError, setRawError] = useState<any>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const highlightTimerRef = useRef<any>(null);

  const incomingHighlightId = route.params?.highlightId
    ? String(route.params.highlightId)
    : null;

  const hasItemsRef = useRef(false);

  const load = useCallback(async () => {
    // Soft refresh — keep previous inbox visible while updating.
    const cached = getReadCache<any[]>('notifications:list');
    if (cached?.length && !hasItemsRef.current) {
      setItems(cached);
      hasItemsRef.current = true;
      setLoading(false);
    } else if (!hasItemsRef.current) {
    setLoading(true);
    }
    setError('');
    setRawError(null);
    try {
      const [response, storedCleared] = await Promise.all([
        // Only the latest handful — full history is not needed for the inbox UI.
        apiService.get('/notifications', {params: {limit: 15}}),
        AsyncStorage.getItem('cleared_notification_ids'),
      ]);
      const clearedSet = new Set<string>(
        storedCleared ? JSON.parse(storedCleared) : [],
      );
      const rawList = Array.isArray(response.data?.data)
        ? response.data.data
        : [];
      const visible = rawList.filter(
        (item: any) => !clearedSet.has(String(item.id)),
      );
      // Opening the inbox counts as reading everything — clear dots + badge immediately.
      const hasUnread = visible.some((item: any) => !item.isRead);
      const shown = hasUnread
        ? visible.map((item: any) => ({...item, isRead: true}))
        : visible;
      setItems(shown);
      hasItemsRef.current = shown.length > 0;
      setReadCache('notifications:list', shown, READ_TTL_MS);
      setAppBadgeCount(0).catch(() => undefined);
      if (hasUnread) {
        apiService.put('/notifications/read-all').catch(() => undefined);
      }
      // Opening notifications dismisses the Your Japas lingam-advice banner.
      shown.forEach((row: any) => {
        if (isLingamAdviceNotification(row)) {
          void dismissLingamBannerForItem(row);
        }
      });
    } catch (err) {
      if (!hasItemsRef.current) {
        setRawError(err);
        setError(getApiError(err, t('couldNotLoadMilestones')));
      }
    } finally {
      setLoading(false);
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Handle incoming notification highlight from notification bar click
  useEffect(() => {
    if (!incomingHighlightId || items.length === 0) {
      return;
    }

    const matched = items.find(
      it =>
        String(it.id) === incomingHighlightId ||
        String(it.actionId) === incomingHighlightId,
    );

    if (matched) {
      setHighlightedId(String(matched.id));
      void dismissLingamBannerForItem(matched);
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
      // Highlight for 3 seconds, then return to normal
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedId(null);
      }, 3000);
    }

    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, [incomingHighlightId, items]);

  const recordClearedId = async (id: string) => {
    try {
      const storedCleared = await AsyncStorage.getItem('cleared_notification_ids');
      const existing: string[] = storedCleared ? JSON.parse(storedCleared) : [];
      const combined = Array.from(new Set([...existing, id]));
      await AsyncStorage.setItem('cleared_notification_ids', JSON.stringify(combined));
    } catch {
      // ignore
    }
  };

  /**
   * When user taps a notification:
   * 1. Mark as read (dot clears) but keep it visible.
   * 2. Backend schedules auto-delete after about one day.
   * 3. Deep-link: goal/challenge → count page; idle/admin → stay in inbox route.
   */
  const handleNotificationPress = async (item: any) => {
    setItems(current =>
      current.map(row => (row.id === item.id ? {...row, isRead: true} : row)),
    );
    const remainingUnread = items.filter(
      row => row.id !== item.id && !row.isRead,
    ).length;
    setAppBadgeCount(remainingUnread).catch(() => undefined);

    const action = String(item.actionType || '');
    const extra =
      item.extraData && typeof item.extraData === 'object'
        ? item.extraData
        : {};

    // Mark as read on server immediately for any notification clicked
    try {
      apiService.put(`/notifications/${item.id}/read`).catch(() => undefined);
    } catch {
      // ignore
    }

    void dismissLingamBannerForItem(item);

    // Completions / lingam advice: stay on this screen (Grab Reward CTA below).
    if (
      action === 'GOAL_COMPLETED' ||
      action === 'DAILY_GOAL_COMPLETED' ||
      action === 'CHALLENGE_COMPLETED' ||
      action === 'LINGAM_ADVICE' ||
      isLingamAdviceNotification(item)
    ) {
      return;
    }

    const {openFromNotificationPayload} = await import(
      '../../navigation/notificationDeepLink'
    );
    await openFromNotificationPayload({
      ...extra,
      actionType: action,
      notificationId: item.id,
      actionId: item.actionId,
      type: action,
    });
  };

  /**
   * Mark a single notification as read explicitly
   */
  const markSingleNotificationAsRead = async (item: any) => {
    setItems(current =>
      current.map(row => (row.id === item.id ? {...row, isRead: true} : row)),
    );
    try {
      await apiService.put(`/notifications/${item.id}/read`);
    } catch {
      // ignore
    }
    const remainingUnread = items.filter(
      row => row.id !== item.id && !row.isRead,
    ).length;
    setAppBadgeCount(remainingUnread).catch(() => undefined);
  };

  /**
   * Delete a single notification directly
   */
  const deleteSingleNotification = async (item: any) => {
    const itemId = String(item.id);
    void dismissLingamBannerForItem(item);
    setItems(current => current.filter(row => row.id !== item.id));
    const remainingUnread = items.filter(
      row => row.id !== item.id && !row.isRead,
    ).length;
    setAppBadgeCount(remainingUnread).catch(() => undefined);
    try {
      await apiService.delete(`/notifications/${item.id}`).catch(() => undefined);
    } catch {
      // ignore
    }
    await recordClearedId(itemId);
  };

  const handleMarkAllAsRead = async () => {
    setItems(current => current.map(row => ({...row, isRead: true})));
    setAppBadgeCount(0).catch(() => undefined);
    try {
      await apiService.put('/notifications/read-all');
    } catch {
      // ignore
    }
  };

  const clearNotifications = () => {
    if (items.length === 0) {
      return;
    }
    Alert.alert(
      (t as any)('clearNotificationsConfirmTitle') || 'Clear Notifications',
      (t as any)('clearNotificationsConfirmMsg') || 'Are you sure you want to clear all notifications?',
      [
        {
          text: t('cancel') || 'Cancel',
          style: 'cancel',
        },
        {
          text: t('clearAll') || 'Clear all',
          style: 'destructive',
          onPress: async () => {
            const currentIds = items.map(item => String(item.id));
            items.forEach(row => {
              if (isLingamAdviceNotification(row)) {
                void dismissLingamBannerForItem(row);
              }
            });
            setItems([]);
            clearAppBadge().catch(() => undefined);
            try {
              await Promise.allSettled([
                apiService.delete('/notifications/clear'),
                apiService.delete('/notifications'),
                apiService.put('/notifications/clear'),
              ]);
            } catch {
              // ignore
            }
            try {
              const storedCleared = await AsyncStorage.getItem(
                'cleared_notification_ids',
              );
              const existing: string[] = storedCleared
                ? JSON.parse(storedCleared)
                : [];
              const combined = Array.from(
                new Set([...existing, ...currentIds]),
              );
              await AsyncStorage.setItem(
                'cleared_notification_ids',
                JSON.stringify(combined),
              );
            } catch {
              // ignore
            }
          },
        },
      ],
    );
  };

  return (
    <ScreenLayout title={(t as any)('notifications') || 'Notifications'} showBack>
      {/* Top Action Row: Header + Medium Sized Clear Button */}
      {!loading && items.length > 0 ? (
        <View style={styles.topActionRow}>
          <Text style={styles.sectionHeading}>
            {t('recentNotifications') || 'Recent notifications'} ({items.length})
          </Text>
          <View style={styles.headerBtnRow}>
            {items.some(it => !it.isRead) ? (
              <TouchableOpacity
                style={styles.markAllReadBtn}
                activeOpacity={0.8}
                onPress={handleMarkAllAsRead}>
                <Text style={styles.markAllReadBtnText}>
                  {(t as any)('markAllRead') || 'Mark all read'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.clearBtnTop}
              activeOpacity={0.8}
              onPress={clearNotifications}>
              <Text style={styles.clearBtnTopText}>
                {t('clearAll') || 'Clear all'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {loading ? <ActivityIndicator color={Colors.templeGold} /> : null}
      {error ? (
        <ApiErrorPanel error={error} rawError={rawError} onRetry={load} />
      ) : null}
      {!loading && !error && items.length === 0 ? (
        <Text style={styles.empty}>{t('noNotificationsYet') || 'No notifications yet'}</Text>
      ) : null}
      {items.map(item => {
        const isUnread = !item.isRead;
        const isHighlighted = highlightedId === String(item.id);
        return (
          <TouchableOpacity
          key={item.id}
            activeOpacity={0.75}
            style={[
              styles.card,
              isUnread && styles.cardUnread,
              isHighlighted && styles.cardHighlighted,
            ]}
            onPress={() => handleNotificationPress(item)}>
            <View
              style={[
                styles.dot,
                isUnread && styles.dotUnread,
                isHighlighted && styles.dotHighlighted,
              ]}>
              <Text style={styles.emoji}>{notificationEmoji(item)}</Text>
            </View>
            <View style={styles.copy}>
              <View style={styles.titleRow}>
                <Text
                  style={[
                    styles.brandTitle,
                    isUnread && styles.titleUnread,
                    isHighlighted && styles.titleHighlighted,
                  ]}
                  numberOfLines={3}>
                  {getLocalizedNotification(item, language).brandTitle ||
                    tt(item.title) ||
                    'Japasiddhi - Bilva Patra Trust'}
                </Text>
                {isHighlighted ? (
                  <View style={styles.highlightBadge}>
                    <Text style={styles.highlightBadgeText}>✨ New</Text>
                  </View>
                ) : isUnread ? (
                  <View style={styles.unreadDot} />
                ) : null}
              </View>
              {(() => {
                const extra =
                  item.extraData && typeof item.extraData === 'object'
                    ? item.extraData
                    : {};
                const localized = getLocalizedNotification(item, language);
                const isAdmin =
                  String(item.actionType || '') === 'ADMIN_BROADCAST' ||
                  String(item.actionType || '').startsWith('DAILY_ACTIVITY_') ||
                  String(extra.category || '')
                    .toLowerCase()
                    .includes('announcement');
                const mantraName = localized.hasTranslationPack
                  ? localized.title
                  : String(extra.mantraName || '').trim();
                const shortLine = isAdmin
                  ? ''
                  : String(extra.shortLine || '').trim();
                const subject =
                  mantraName && shortLine
                    ? `${tt(mantraName)} — ${shortLine}`
                    : mantraName ||
                      (localized.hasTranslationPack ? localized.title : '') ||
                      String(localized.title || '').trim();
                const category = isAdmin
                  ? ''
                  : String(extra.category || '').trim();
                const detail = localized.hasTranslationPack
                  ? localized.message
                  : String(extra.detail || localized.message || '').trim();
                const bodyLine =
                  category && detail
                    ? `${category} — ${detail}`
                    : [category, detail].filter(Boolean).join(' · ');
                const rawImg =
                  item.imageUrl ||
                  extra.imageUrl ||
                  extra.image ||
                  extra.bigPicture ||
                  null;
                const noteImage = resolveMediaUrl(rawImg);
                const rawVideo =
                  item.videoUrl ||
                  extra.videoUrl ||
                  extra.video ||
                  null;
                const noteVideo = resolveMediaUrl(rawVideo);
                const rawAudio =
                  item.audioUrl ||
                  extra.audioUrl ||
                  extra.audio ||
                  null;
                const noteAudio = resolveMediaUrl(rawAudio);
                const templateMedia = parseTemplateMedia(
                  item.mediaList || extra.mediaList,
                );
                const extraMedia = (
                  type: 'image' | 'video' | 'audio',
                  shown: string | null | undefined,
                ) =>
                  templateMedia
                    .filter(entry => entry.type === type)
                    .map(entry => resolveMediaUrl(entry.url))
                    .filter((uri): uri is string => Boolean(uri) && uri !== shown);
                const cleanLink = extractNotificationLink(item, subject, bodyLine);
                const linkLabel = String(
                  extra.linkLabel || extra.linkName || '',
                ).trim();
                const linkDisplay =
                  linkLabel ||
                  (cleanLink ? cleanLink.replace(/^https?:\/\//i, '') : '');
                const linkAlreadyInBody =
                  cleanLink &&
                  (String(subject || '').toLowerCase().includes(cleanLink.toLowerCase()) ||
                    String(bodyLine || '').toLowerCase().includes(cleanLink.toLowerCase()) ||
                    String(`${subject} ${bodyLine}`)
                      .toLowerCase()
                      .includes(cleanLink.replace(/^https?:\/\//i, '').toLowerCase()));

                return (
                  <>
                    {noteImage ? (
                      <NotificationCardImage
                        uri={noteImage}
                        onPress={() => setSelectedImage(noteImage)}
                      />
                    ) : null}
                    {extraMedia('image', noteImage).map(uri => (
                      <NotificationCardImage
                        key={uri}
                        uri={uri}
                        onPress={() => setSelectedImage(uri)}
                      />
                    ))}
                    {noteVideo ? <NotificationCardVideo uri={noteVideo} /> : null}
                    {extraMedia('video', noteVideo).map(uri => (
                      <NotificationCardVideo key={uri} uri={uri} />
                    ))}
                    {noteAudio ? (
                      <Text
                        style={[styles.linkText, styles.standaloneLink]}
                        onPress={() => {
                          void (async () => {
                            const ok = await playIntroVideo(noteAudio);
                            if (!ok) {
                              Alert.alert(
                                t('alertCouldNotPlayAudio'),
                                'Could not play this audio. Check your connection.',
                              );
                            }
                          })();
                        }}>
                        🔊 Play audio
                      </Text>
                    ) : null}
                    {extraMedia('audio', noteAudio).map((uri, index) => (
                      <Text
                        key={uri}
                        style={[styles.linkText, styles.standaloneLink]}
                        onPress={() => {
                          void (async () => {
                            const ok = await playIntroVideo(uri);
                            if (!ok) {
                              Alert.alert(
                                t('alertCouldNotPlayAudio'),
                                'Could not play this audio. Check your connection.',
                              );
                            }
                          })();
                        }}>
                        🔊 Play audio {index + 2}
                      </Text>
                    ))}
                    {subject ? (
                      renderTextWithLinks(
                        subject,
                        [
                          styles.mantraHighlight,
                          isUnread && styles.mantraHighlightUnread,
                        ],
                      )
                    ) : null}
                    {bodyLine ? (
                      renderParagraphsWithLinks(bodyLine, styles.subtitle)
                    ) : null}
                    {cleanLink && !linkLabel && !linkAlreadyInBody ? (
                      <Text
                        style={[styles.linkText, styles.standaloneLink]}
                        onPress={() => {
                          openWebLink(cleanLink).catch(() => {
                            Alert.alert(translateNow('alertCouldNotOpenLink'), 'Unable to open link in browser.');
                          });
                        }}>
                        {linkDisplay}
                      </Text>
                    ) : null}
                    {cleanLink ? (
                      <TouchableOpacity
                        style={styles.openLinkBtn}
                        activeOpacity={0.8}
          onPress={() => {
                          openWebLink(cleanLink).catch(() => {
                            Alert.alert(translateNow('alertCouldNotOpenLink'), 'Unable to open link in browser.');
                          });
                        }}>
                        <Text style={styles.openLinkBtnText}>
                          🔗 {linkLabel || 'Open Link'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    {isLingamAdviceNotification(item) ? (
                      <TouchableOpacity
                        style={styles.grabRewardBtn}
                        activeOpacity={0.85}
                        onPress={() => {
                          void dismissLingamBannerForItem(item);
                          navigation.navigate('AvailableRewards');
                        }}>
                        <Text style={styles.grabRewardBtnText}>
                          {t('clickHereToGrabReward') || 'Grab your reward'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </>
                );
              })()}
              <View style={styles.footerRow}>
                {(() => {
                  const arrivalLabel = formatNotificationDate(
                    pickNotificationArrival(item),
                  );
                  return arrivalLabel ? (
                    <Text style={styles.time} numberOfLines={1}>
                      {arrivalLabel}
                    </Text>
                  ) : (
                    <View style={styles.timeSpacer} />
                  );
                })()}
                <View style={styles.actionRowRight}>
                  {isUnread ? (
                    <TouchableOpacity
                      style={styles.markReadBtn}
                      activeOpacity={0.7}
                      hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
                      onPress={() => markSingleNotificationAsRead(item)}>
                      <Text style={styles.markReadBtnText}>✓ Mark as read</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.readPill}>
                      <Text style={styles.readPillText}>✓ Read</Text>
                    </View>
                  )}
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                    onPress={() => deleteSingleNotification(item)}>
                    <Text style={styles.deleteBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </TouchableOpacity>
        );
      })}
      <Modal
        visible={Boolean(selectedImage)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedImage(null)}>
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setSelectedImage(null)}>
          <View style={styles.modalContent}>
            {selectedImage ? (
              <Image
                source={{uri: selectedImage}}
                style={styles.fullImage}
                resizeMode="contain"
              />
            ) : null}
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setSelectedImage(null)}>
              <Text style={styles.modalCloseBtnText}>✕</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </ScreenLayout>
  );
};

export default NotificationsScreen;

const styles = StyleSheet.create({
  topActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  headerBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  markAllReadBtn: {
    backgroundColor: '#E8F5E9',
    borderWidth: 1,
    borderColor: '#A5D6A7',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
  },
  markAllReadBtnText: {
    color: '#2E7D32',
    fontSize: 12,
    fontWeight: '700',
  },
  clearBtnTop: {
    backgroundColor: Colors.templeGold,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    shadowColor: Colors.templeGold,
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: {width: 0, height: 1},
    elevation: 2,
  },
  clearBtnTopText: {
    color: Colors.white,
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  empty: {
    color: Colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginVertical: 24,
    fontWeight: '600',
    includeFontPadding: true,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  cardUnread: {
    backgroundColor: '#FFFCF5',
    borderColor: Colors.lightGold,
  },
  cardHighlighted: {
    backgroundColor: '#FFF9EB',
    borderColor: Colors.templeGold,
    borderWidth: 2,
    shadowColor: Colors.templeGold,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: {width: 0, height: 3},
    elevation: 5,
  },
  dot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.lightGold,
    marginRight: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotUnread: {
    backgroundColor: '#FFF0D0',
  },
  dotHighlighted: {
    backgroundColor: '#FFE6A5',
  },
  emoji: {
    fontSize: 22,
  },
  copy: {
    flex: 1,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.sacredBrown,
    lineHeight: 22,
    includeFontPadding: true,
    flex: 1,
  },
  brandTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.templeGold,
    lineHeight: 18,
    includeFontPadding: true,
    flex: 1,
  },
  mantraHighlight: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    lineHeight: 24,
    includeFontPadding: true,
  },
  mantraHighlightUnread: {
    color: Colors.sacredBrown,
  },
  titleUnread: {
    fontWeight: '800',
  },
  titleHighlighted: {
    color: Colors.sacredBrown,
    fontWeight: '800',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.selectedOrange,
    marginLeft: 8,
  },
  highlightBadge: {
    backgroundColor: Colors.templeGold,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 8,
  },
  highlightBadgeText: {
    color: Colors.white,
    fontSize: 11,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginTop: 4,
    lineHeight: 22,
    includeFontPadding: true,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  time: {
    flex: 1,
    marginRight: 10,
    fontSize: 12,
    color: Colors.sacredBrown,
    fontWeight: '700',
    opacity: 0.72,
  },
  timeSpacer: {
    flex: 1,
  },
  actionRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  markReadBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#EDF7E9',
    borderWidth: 1,
    borderColor: '#C8E6C9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  markReadBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2E7D32',
  },
  readPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#F5F5F5',
  },
  readPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.textSecondary,
    opacity: 0.7,
  },
  deleteBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#F2EFE9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  imageWrap: {
    width: '100%',
    height: 180,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: '#FAF5EE',
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  inlineVideo: {
    marginTop: 8,
    marginBottom: 8,
  },
  bannerImage: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
  },
  imageLoaderWrap: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(250, 245, 238, 0.5)',
  },
  imageErrorWrap: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FAF5EE',
  },
  imageErrorText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContent: {
    width: '100%',
    height: '80%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  fullImage: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
  },
  modalCloseBtn: {
    position: 'absolute',
    top: -42,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 18,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseBtnText: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: '800',
  },
  linkText: {
    color: '#1D4ED8',
    textDecorationLine: 'underline',
    fontWeight: '700',
  },
  standaloneLink: {
    marginTop: 8,
    marginBottom: 4,
    fontSize: 13.5,
    lineHeight: 20,
  },
  openLinkBtn: {
    marginTop: 8,
    marginBottom: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  openLinkBtnText: {
    color: '#1D4ED8',
    fontSize: 13,
    fontWeight: '700',
  },
  grabRewardBtn: {
    marginTop: 12,
    marginBottom: 4,
    alignSelf: 'flex-start',
    backgroundColor: Colors.templeGold || '#C9A227',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  grabRewardBtnText: {
    color: '#1A1208',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  paragraphsBlock: {
    marginTop: 4,
  },
  paragraphSpacing: {
    marginTop: 10,
  },
});
