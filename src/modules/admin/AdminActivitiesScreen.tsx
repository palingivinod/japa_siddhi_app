import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import DatePickerModal from '../common/DatePickerModal';
import apiService, {getApiError} from '../../services/apiService';
import {autoTranslateFields} from '../../services/translationService';
import {
  pickAudioFiles,
  pickFeedbackVideo,
  pickGalleryVideos,
} from '../../services/mediaPick';
import {pickAndCropPhotos, pickCroppedPhoto} from '../../services/cropPhoto';
import {resolveMediaUrl} from '../../services/profilePhoto';
import AdminScreenLayout from './AdminScreenLayout';
import AdminOtherActivitiesForm from './AdminOtherActivitiesForm';
import AdminActivityPreview, {
  ActivityPreviewData,
  parsePreviewActivityLink,
} from './AdminActivityPreview';
import AdminLanguageTabs, {
  ADMIN_LANGUAGES,
  AdminSupportedLang,
} from './components/AdminLanguageTabs';

/** Single-replace Daily Activities card (Anna only). Homam uses the multi-post form. */
type ActivityKey = 'annasantharpana';
type MediaKind = 'image' | 'video' | 'audio';

/** One file on the card (photo, video or audio). A card holds up to MAX_MEDIA. */
interface MediaItem {
  type: MediaKind;
  url: string;
}

/** A file just picked on the phone, before it is uploaded. */
type PickedFile = {uri: string; type?: string | null; fileName?: string | null};

const MAX_MEDIA = 10;

const KIND_LABEL: Record<MediaKind, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
};

const UPLOAD_ENDPOINT: Record<MediaKind, string> = {
  image: '/admin/notifications/upload-image',
  video: '/admin/notifications/upload-video',
  audio: '/admin/notifications/upload-audio',
};

const FALLBACK_FILE: Record<MediaKind, {type: string; name: string}> = {
  image: {type: 'image/jpeg', name: 'activity.jpg'},
  video: {type: 'video/mp4', name: 'activity.mp4'},
  audio: {type: 'audio/mpeg', name: 'activity.mp3'},
};

interface LangFields {
  title: string;
  subtitle: string;
  description: string;
}

type Translations = Record<AdminSupportedLang, LangFields>;

/** What is saved on the server right now (shown in the "Live on Home now" card). */
interface SavedInfo {
  title: string;
  subtitle: string;
  media: MediaItem[];
  linkUrl: string;
  dateLabel: string;
  savedAt: string;
  description: string;
  linkLabel: string;
  translations: Partial<Record<AdminSupportedLang, Partial<LangFields>>>;
}

const toMediaList = (raw: unknown): MediaItem[] =>
  Array.isArray(raw)
    ? raw
        .filter(
          (item: any) =>
            item &&
            (item.type === 'image' || item.type === 'video' || item.type === 'audio') &&
            item.url,
        )
        .map((item: any) => ({type: item.type as MediaKind, url: String(item.url)}))
    : [];

const toSavedInfo = (data: any): SavedInfo | null =>
  data?.hasData
    ? {
        title: String(data.title || ''),
        subtitle: String(data.subtitle || ''),
        media: [...toMediaList(data.media), ...toMediaList(data.extraMedia)],
        linkUrl: String(data.linkUrl || ''),
        dateLabel: String(data.dateLabel || ''),
        savedAt: String(data.version || ''),
        description: String(data.description || ''),
        linkLabel: String(data.linkLabel || ''),
        translations:
          data.translations && typeof data.translations === 'object'
            ? data.translations
            : {},
      }
    : null;

const countOf = (list: MediaItem[], kind: MediaKind) =>
  list.filter(item => item.type === kind).length;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** Last part of the file link, for a short label in the list. */
const shortFileName = (url: string) => {
  const last = String(url || '').split('/').pop() || '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

const MONTHS_SHORT_UI = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** "2026-11-29T12:05:00.000Z" -> "29 Nov 2026, 17:35" (India time). */
const formatSavedAt = (iso: string): string => {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) {
    return '';
  }
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(ist.getUTCDate())} ${MONTHS_SHORT_UI[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
};

const emptyFields = (): LangFields => ({title: '', subtitle: '', description: ''});

const emptyTranslations = (): Translations => ({
  en: emptyFields(),
  te: emptyFields(),
  hi: emptyFields(),
  ta: emptyFields(),
  kn: emptyFields(),
});

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const formatDate = (date: Date) =>
  `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;

const toIsoDate = (date: Date) => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const parseIsoDate = (raw?: string) => {
  const match = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return new Date();
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

/** Name on the devotee's link button when the admin does not type one. */
const DEFAULT_LINK_LABEL: Record<ActivityKey, string> = {
  annasantharpana: 'Support Anna Seva',
};

type TabKey = ActivityKey | 'homam' | 'other';

const TABS: Array<{key: TabKey; label: string}> = [
  {key: 'annasantharpana', label: 'Anna Santharpana'},
  {key: 'homam', label: 'Homam'},
  {key: 'other', label: 'Other Spiritual'},
];

/**
 * One form per activity. Saving replaces whatever the card showed before, and
 * the new content stays on Home until the admin saves again.
 */
const ActivityForm = ({activityKey}: {activityKey: ActivityKey}) => {
  const isAnna = activityKey === 'annasantharpana';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  const [saved, setSaved] = useState<SavedInfo | null>(null);
  const [activeLang, setActiveLang] = useState<AdminSupportedLang>('en');
  const [translations, setTranslations] = useState(emptyTranslations);
  const [translating, setTranslating] = useState(false);
  const [lastAutoTranslatedAt, setLastAutoTranslatedAt] = useState<
    number | null
  >(null);
  const [eventDate, setEventDate] = useState(() => new Date());
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const [media, setMedia] = useState<MediaItem[]>([]);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState(DEFAULT_LINK_LABEL[activityKey]);
  const [uploadingKind, setUploadingKind] = useState<'' | MediaKind>('');
  const uploading = uploadingKind !== '';
  const [preview, setPreview] = useState<ActivityPreviewData | null>(null);

  const latestEnRef = useRef({title: '', subtitle: '', description: ''});
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set when the admin saves while translation is still running; the form is
  // saved again quietly once translation finishes, so nothing is lost.
  const translationSavePendingRef = useRef(false);
  const saveRef = useRef<((opts?: {silent?: boolean}) => Promise<void>) | null>(
    null,
  );

  const applyServerData = useCallback((data: any) => {
    const pack =
      data?.translations && typeof data.translations === 'object'
        ? data.translations
        : {};
    const next = emptyTranslations();
    ADMIN_LANGUAGES.forEach(lang => {
      const fields = pack[lang.code] || {};
      next[lang.code] = {
        title: String(
          fields.title || (lang.code === 'en' ? data?.title : '') || '',
        ).trim(),
        subtitle: String(
          fields.subtitle || (lang.code === 'en' ? data?.subtitle : '') || '',
        ).trim(),
        description: String(
          fields.description ||
            (lang.code === 'en' ? data?.description : '') ||
            '',
        ).trim(),
      };
    });
    // Do not re-translate (and overwrite) what is already saved.
    latestEnRef.current = {
      title: next.en.title,
      subtitle: next.en.subtitle,
      description: next.en.description,
    };
    setTranslations(next);
    setMedia(toMediaList(data?.media));
    setLinkUrl(String(data?.linkUrl || ''));
    setLinkLabel(
      String(data?.linkLabel || '').trim() || DEFAULT_LINK_LABEL[activityKey],
    );
    setEventDate(data?.eventDate ? parseIsoDate(data.eventDate) : new Date());
    setHasContent(Boolean(data?.hasData));
    setSaved(toSavedInfo(data));
    setActiveLang('en');
    setLastAutoTranslatedAt(null);
  }, [activityKey]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiService.get(`/admin/activities/${activityKey}`);
      applyServerData(response.data?.data || {});
    } catch (err) {
      Alert.alert('Error', getApiError(err, 'Could not load this activity.'));
    } finally {
      setLoading(false);
    }
  }, [activityKey, applyServerData]);

  useEffect(() => {
    void load();
  }, [load]);

  const enTitle = translations.en.title;
  const enSubtitle = translations.en.subtitle;
  const enDescription = translations.en.description;

  // English is typed; the other four languages are filled in automatically.
  useEffect(() => {
    const title = enTitle.trim();
    const subtitle = enSubtitle.trim();
    const description = enDescription.trim();
    if (
      title === latestEnRef.current.title &&
      subtitle === latestEnRef.current.subtitle &&
      description === latestEnRef.current.description
    ) {
      return;
    }
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (!title && !subtitle && !description) {
      return;
    }
    debounceRef.current = setTimeout(async () => {
      debounceRef.current = null;
      latestEnRef.current = {title, subtitle, description};
      setTranslating(true);
      try {
        const targetCodes = ADMIN_LANGUAGES.filter(l => l.code !== 'en').map(
          l => l.code,
        );
        const translatedMap = await autoTranslateFields(
          {title, subtitle, description},
          targetCodes,
        );
        setTranslations(prev => {
          const next = {...prev};
          targetCodes.forEach(code => {
            if (translatedMap[code]) {
              next[code as AdminSupportedLang] = {
                title: translatedMap[code].title || '',
                subtitle: translatedMap[code].subtitle || '',
                description: translatedMap[code].description || '',
              };
            }
          });
          return next;
        });
        setLastAutoTranslatedAt(Date.now());
      } catch {
        // Translation is a convenience; the admin can still edit by hand.
      } finally {
        setTranslating(false);
      }
    }, 700);
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [enTitle, enSubtitle, enDescription]);

  // Translation finished: if the admin saved during it, save the new
  // translations quietly in the background (the Save button never waits).
  useEffect(() => {
    if (!translating && translationSavePendingRef.current) {
      translationSavePendingRef.current = false;
      void saveRef.current?.({silent: true});
    }
  }, [translating]);

  const completedMap = useMemo(() => {
    const map: Partial<Record<AdminSupportedLang, boolean>> = {};
    ADMIN_LANGUAGES.forEach(item => {
      map[item.code] = Boolean(translations[item.code]?.title.trim());
    });
    return map;
  }, [translations]);

  const currentFields = translations[activeLang] || emptyFields();
  const activeLangOption = ADMIN_LANGUAGES.find(l => l.code === activeLang);

  const updateField = (key: keyof LangFields, val: string) => {
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {...(prev[activeLang] || emptyFields()), [key]: val},
    }));
  };

  const copyFromEnglish = () => {
    const en = translations.en;
    if (!en.title.trim()) {
      Alert.alert('Notice', 'Enter the English title first.');
      return;
    }
    setTranslations(prev => ({
      ...prev,
      [activeLang]: {
        title: prev[activeLang].title || en.title,
        subtitle: prev[activeLang].subtitle || en.subtitle,
        description: prev[activeLang].description || en.description,
      },
    }));
  };

  /** Uploads one picked file and returns its server link. */
  const uploadOne = async (
    kind: MediaKind,
    picked: PickedFile,
  ): Promise<string> => {
    const formData = new FormData();
    formData.append(kind, {
      uri: picked.uri,
      type: picked.type || FALLBACK_FILE[kind].type,
      name: picked.fileName || FALLBACK_FILE[kind].name,
    } as any);
    const response = await apiService.post(UPLOAD_ENDPOINT[kind], formData);
    const data = response.data?.data || {};
    const uploaded =
      (kind === 'image'
        ? data.imageUrl
        : kind === 'video'
          ? data.videoUrl
          : data.audioUrl) ||
      data.path ||
      '';
    if (!uploaded) {
      throw new Error(`No ${kind} URL returned`);
    }
    return String(uploaded);
  };

  const reportUploadError = (err: any, kind: MediaKind) => {
    const message = String(err?.message || '');
    if (message === 'native_module_missing') {
      Alert.alert(
        'Picker unavailable',
        'Rebuild the app so the media picker native module is linked.',
      );
      return;
    }
    if (message === 'permission') {
      Alert.alert(
        'Permission needed',
        'Please allow gallery access to attach this file.',
      );
      return;
    }
    if (message === 'not_audio') {
      Alert.alert('Audio only', 'Please select an audio file (MP3, M4A, WAV).');
      return;
    }
    Alert.alert(
      'Upload failed',
      getApiError(err, `Could not upload ${KIND_LABEL[kind].toLowerCase()}.`),
    );
  };

  /** Adds several photos, videos or audio files. Existing files are kept. */
  const addMedia = async (kind: MediaKind) => {
    const room = MAX_MEDIA - media.length;
    if (room <= 0) {
      Alert.alert(
        'Limit reached',
        `You can add up to ${MAX_MEDIA} files to one card. Remove a file first.`,
      );
      return;
    }
    const uploaded: string[] = [];
    try {
      const picked =
        kind === 'image'
          ? await pickAndCropPhotos(room)
          : kind === 'video'
            ? await pickGalleryVideos(room)
            : await pickAudioFiles(room);
      if (!picked.length) {
        return;
      }
      setUploadingKind(kind);
      for (const file of picked.slice(0, room)) {
        uploaded.push(await uploadOne(kind, file));
      }
    } catch (err: any) {
      reportUploadError(err, kind);
    } finally {
      // Keep the files that did upload, even if a later one failed.
      if (uploaded.length) {
        setMedia(prev =>
          [...prev, ...uploaded.map(url => ({type: kind, url}))].slice(
            0,
            MAX_MEDIA,
          ),
        );
      }
      setUploadingKind('');
    }
  };

  /** Swaps one file for a new one of the same kind. */
  const replaceItem = async (index: number) => {
    const current = media[index];
    if (!current) {
      return;
    }
    const kind = current.type;
    try {
      let picked: PickedFile | null = null;
      if (kind === 'image') {
        picked = await pickCroppedPhoto({
          title: 'Photo',
          camera: 'Camera',
          gallery: 'Gallery',
          cancel: 'Cancel',
        });
      } else if (kind === 'video') {
        picked = await pickFeedbackVideo();
      } else {
        const [first] = await pickAudioFiles(1);
        picked = first || null;
      }
      if (!picked?.uri) {
        return;
      }
      setUploadingKind(kind);
      const url = await uploadOne(kind, picked);
      setMedia(prev =>
        prev.map((item, i) => (i === index ? {type: kind, url} : item)),
      );
    } catch (err: any) {
      reportUploadError(err, kind);
    } finally {
      setUploadingKind('');
    }
  };

  const removeItem = (index: number) =>
    setMedia(prev => prev.filter((_, i) => i !== index));

  const removeAll = () =>
    Alert.alert(
      'Remove all files',
      'Remove every photo, video and audio file from this card? Press save to apply.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Remove', style: 'destructive', onPress: () => setMedia([])},
      ],
    );

  const save = async (opts: {silent?: boolean} = {}) => {
    // Do not wait for translation: save now, and re-save quietly when it ends.
    if (!opts.silent && (translating || debounceRef.current)) {
      translationSavePendingRef.current = true;
    }
    const title =
      translations.en.title.trim() || translations[activeLang].title.trim();
    if (!title) {
      if (!opts.silent) {
        Alert.alert('Required', 'Enter at least an English title.');
      }
      return;
    }
    let link = linkUrl.trim();
    // A plain "example.com" gets https://. Text with spaces or a full address
    // inside is sent as typed; the server picks out the real address.
    if (link && !/\s/.test(link) && !/^https?:\/\//i.test(link)) {
      link = `https://${link}`;
    }
    setSaving(true);
    try {
      const response = await apiService.put(`/admin/activities/${activityKey}`, {
        title,
        subtitle:
          translations.en.subtitle.trim() ||
          translations[activeLang].subtitle.trim(),
        description:
          translations.en.description.trim() ||
          translations[activeLang].description.trim(),
        media: media.map(item => ({type: item.type, url: item.url})),
        linkUrl: link,
        linkLabel: link ? linkLabel.trim() : '',
        ...(isAnna ? {eventDate: toIsoDate(eventDate)} : {}),
        translations,
        notifyUsers: !opts.silent,
      });
      if (opts.silent) {
        // Keep what the admin is typing; only refresh the "saved" details.
        const serverData = response.data?.data || {};
        setSaved(toSavedInfo(serverData));
        setHasContent(Boolean(serverData.hasData));
      } else {
        applyServerData(response.data?.data || {});
        const notifyError = String(
          response.data?.data?.notificationError || '',
        ).trim();
        Alert.alert(
          'Saved',
          notifyError
            ? `Users now see this on the Home card. The notification was not sent: ${notifyError}`
            : 'Users now see this on the Home card and in Notifications.',
        );
      }
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };
  saveRef.current = save;

  const previewLive = () => {
    if (!saved) {
      return;
    }
    setPreview({
      kind: 'activity',
      lang: 'en',
      translations: saved.translations,
      item: {
        key: activityKey,
        hasData: true,
        title: saved.title,
        subtitle: saved.subtitle,
        description: saved.description,
        dateLabel: saved.dateLabel,
        media: saved.media,
        linkUrl: saved.linkUrl,
        linkLabel: saved.linkLabel,
        version: saved.savedAt,
      },
    });
  };

  const previewDraft = () => {
    const pick = (field: keyof LangFields) =>
      translations.en[field].trim() || translations[activeLang][field].trim();
    const title = pick('title');
    if (!title) {
      Alert.alert('Required', 'Enter at least an English title.');
      return;
    }
    const link = parsePreviewActivityLink(linkUrl);
    const seen = new Set<string>();
    const uniqueMedia = media.filter(item => {
      if (seen.has(item.url)) {
        return false;
      }
      seen.add(item.url);
      return true;
    });
    setPreview({
      kind: 'activity',
      lang: activeLang,
      translations,
      item: {
        key: activityKey,
        hasData: true,
        title,
        subtitle: pick('subtitle'),
        description: pick('description'),
        dateLabel: formatDate(eventDate),
        media: uniqueMedia,
        linkUrl: link.url,
        linkLabel: link.url
          ? (linkLabel.trim() || link.hint || DEFAULT_LINK_LABEL[activityKey]).slice(0, 60)
          : '',
        version: '',
      },
    });
  };

  const clearContent = () => {
    Alert.alert(
      'Clear content',
      'Users will see "No data yet" on this card until you add new content.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              const response = await apiService.delete(
                `/admin/activities/${activityKey}`,
              );
              applyServerData(response.data?.data || {});
            } catch (err) {
              Alert.alert('Failed', getApiError(err, 'Could not clear.'));
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Colors.templeGold} />
      </View>
    );
  }

  const savedPhoto = saved?.media.find(item => item.type === 'image');

  return (
    <View>
      {hasContent && saved ? (
        <View style={styles.liveCard}>
          <Text style={styles.statusTitle}>Live on Home now</Text>
          {saved.savedAt ? (
            <Text style={styles.liveSaved}>
              Saved {formatSavedAt(saved.savedAt)}
            </Text>
          ) : null}
          {savedPhoto ? (
            <Image
              source={{uri: resolveMediaUrl(savedPhoto.url) || undefined}}
              style={styles.liveThumb}
              resizeMode="cover"
            />
          ) : null}
          <Text style={styles.liveTitle}>{saved.title || '—'}</Text>
          {saved.subtitle ? (
            <Text style={styles.liveSub}>{saved.subtitle}</Text>
          ) : null}
          <Text style={styles.statusText}>
            Date on the card: {saved.dateLabel || '—'}
          </Text>
          <View style={styles.chipRow}>
            {countOf(saved.media, 'image') ? (
              <Text style={styles.chip}>
                {plural(countOf(saved.media, 'image'), 'photo', 'photos')}
              </Text>
            ) : null}
            {countOf(saved.media, 'video') ? (
              <Text style={styles.chip}>
                {plural(countOf(saved.media, 'video'), 'video', 'videos')}
              </Text>
            ) : null}
            {countOf(saved.media, 'audio') ? (
              <Text style={styles.chip}>
                {plural(countOf(saved.media, 'audio'), 'audio', 'audio files')}
              </Text>
            ) : null}
            {saved.linkUrl ? <Text style={styles.chip}>Link</Text> : null}
          </View>
          <Text style={styles.statusText}>
            To edit, change the fields below and press REPLACE CONTENT.
          </Text>
          {saved.media.length > MAX_MEDIA ? (
            <Text style={styles.statusText}>
              This content came from a template with {saved.media.length} files.
              Replacing it here keeps only the files listed below.
            </Text>
          ) : null}
          <View style={styles.liveActions}>
            <TouchableOpacity
              style={[styles.previewBtn, styles.liveAction]}
              activeOpacity={0.85}
              onPress={previewLive}>
              <Text style={styles.previewText}>PREVIEW</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.deleteBtn, styles.liveAction]}
              activeOpacity={0.85}
              onPress={clearContent}
              disabled={saving || uploading}>
              <Text style={styles.clearText}>DELETE CONTENT</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.statusCard}>
          <Text style={styles.statusTitle}>No content yet</Text>
          <Text style={styles.statusText}>
            Users see "No data yet" when they tap this card.
          </Text>
        </View>
      )}

      {isAnna ? (
        <>
          <Text style={styles.label}>Date shown on the card</Text>
          <TouchableOpacity
            style={styles.dateBtn}
            activeOpacity={0.85}
            onPress={() => setDatePickerOpen(true)}>
            <Text style={styles.dateText}>📅 {formatDate(eventDate)}</Text>
          </TouchableOpacity>
          <Text style={styles.hint}>
            Pick any date. Users see it above the Anna Santharpana card.
          </Text>
        </>
      ) : (
        <Text style={styles.hint}>
          The date above the Homam card is the day you save (today:{' '}
          {formatDate(new Date())}).
        </Text>
      )}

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
                : 'Auto-translated from English. You can edit any words here before saving.'}
            </Text>
          </View>
          {translating ? (
            <View style={styles.badge}>
              <ActivityIndicator size="small" color={Colors.leafGreen} />
              <Text style={styles.badgeText}>Translating...</Text>
            </View>
          ) : lastAutoTranslatedAt ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>✓ Auto-translated</Text>
            </View>
          ) : null}
        </View>
      </View>

      <Text style={styles.label}>
        Title ({activeLangOption?.nativeName || 'Title'})
      </Text>
      <TextInput
        style={styles.input}
        value={currentFields.title}
        onChangeText={v => updateField('title', v)}
        placeholder={
          activeLang === 'en' ? 'Title' : `Title in ${activeLangOption?.nativeName}`
        }
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.label}>
        Subtitle ({activeLangOption?.nativeName || 'Subtitle'})
      </Text>
      <TextInput
        style={styles.input}
        value={currentFields.subtitle}
        onChangeText={v => updateField('subtitle', v)}
        placeholder={
          activeLang === 'en'
            ? 'Subtitle (optional)'
            : `Subtitle in ${activeLangOption?.nativeName}`
        }
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.label}>
        Description ({activeLangOption?.nativeName || 'Description'})
      </Text>
      <TextInput
        style={[styles.input, styles.inputMultiline]}
        value={currentFields.description}
        onChangeText={v => updateField('description', v)}
        multiline
        textAlignVertical="top"
        placeholder={
          activeLang === 'en'
            ? 'Description (optional)'
            : `Description in ${activeLangOption?.nativeName}`
        }
        placeholderTextColor={Colors.placeholder}
      />

      <Text style={styles.label}>
        Photos, videos and audio ({media.length}/{MAX_MEDIA})
      </Text>
      {media.length === 0 ? (
        <Text style={styles.hint}>No photos, videos or audio yet.</Text>
      ) : null}
      {media.map((item, index) => {
        const ordinal = media
          .slice(0, index + 1)
          .filter(entry => entry.type === item.type).length;
        return (
          <View key={`${item.type}-${index}-${item.url}`} style={styles.mediaItem}>
            {item.type === 'image' ? (
              <Image
                source={{uri: resolveMediaUrl(item.url) || undefined}}
                style={styles.mediaThumb}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.mediaIconBox}>
                <Text style={styles.mediaIconText}>
                  {item.type === 'video' ? '▶' : '🔊'}
                </Text>
              </View>
            )}
            <View style={styles.mediaItemCopy}>
              <Text style={styles.mediaItemTitle}>
                {KIND_LABEL[item.type]} {ordinal}
              </Text>
              <Text style={styles.mediaItemUrl} numberOfLines={1}>
                {shortFileName(item.url)}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.miniBtn}
              onPress={() => void replaceItem(index)}
              disabled={uploading || saving}>
              <Text style={styles.miniBtnText}>REPLACE</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.miniBtn, styles.miniBtnDanger]}
              onPress={() => removeItem(index)}
              disabled={uploading || saving}>
              <Text style={styles.miniBtnDangerText}>REMOVE</Text>
            </TouchableOpacity>
          </View>
        );
      })}

      <View style={styles.mediaRow}>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void addMedia('image')}
          disabled={uploading || saving}>
          <Text style={styles.mediaBtnText}>
            {uploadingKind === 'image' ? 'UPLOADING...' : 'ADD PHOTOS'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void addMedia('video')}
          disabled={uploading || saving}>
          <Text style={styles.mediaBtnText}>
            {uploadingKind === 'video' ? 'UPLOADING...' : 'ADD VIDEOS'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void addMedia('audio')}
          disabled={uploading || saving}>
          <Text style={styles.mediaBtnText}>
            {uploadingKind === 'audio' ? 'UPLOADING...' : 'ADD AUDIO'}
          </Text>
        </TouchableOpacity>
      </View>
      {media.length > 0 ? (
        <TouchableOpacity
          style={styles.mediaClearAll}
          onPress={removeAll}
          disabled={uploading || saving}>
          <Text style={styles.mediaClearText}>REMOVE ALL FILES</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={styles.hint}>
        Add keeps the files already on the card. REPLACE swaps one file. Up to{' '}
        {MAX_MEDIA} files per card, in any mix of photos, videos and audio.
      </Text>

      <Text style={styles.label}>Link name (shown on the button)</Text>
      <TextInput
        style={styles.input}
        value={linkLabel}
        onChangeText={setLinkLabel}
        maxLength={60}
        placeholder={DEFAULT_LINK_LABEL[activityKey]}
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.hint}>
        Users see this name on the link button. The button only shows when a
        link is added below.
      </Text>

      <Text style={styles.label}>Link</Text>
      <TextInput
        style={styles.input}
        value={linkUrl}
        onChangeText={setLinkUrl}
        autoCapitalize="none"
        keyboardType="url"
        placeholder="https://example.com (optional)"
        placeholderTextColor={Colors.placeholder}
      />

      <View style={styles.saveWrap}>
        <TouchableOpacity
          style={[styles.previewBtn, styles.previewDraftBtn]}
          activeOpacity={0.85}
          onPress={previewDraft}
          disabled={saving || uploading}>
          <Text style={styles.previewText}>PREVIEW</Text>
        </TouchableOpacity>
        <PrimaryButton
          title={saving ? 'SAVING...' : hasContent ? 'REPLACE CONTENT' : 'SAVE'}
          onPress={() => void save()}
          disabled={saving || uploading}
        />
      </View>
      <AdminActivityPreview data={preview} onClose={() => setPreview(null)} />
      <DatePickerModal
        visible={datePickerOpen}
        mode="date"
        value={eventDate}
        onCancel={() => setDatePickerOpen(false)}
        onConfirm={selected => {
          setEventDate(selected);
          setDatePickerOpen(false);
        }}
      />
    </View>
  );
};

/** Admin: the two "Our Activities" cards shown on the member Home screen. */
const AdminActivitiesScreen = () => {
  const [tab, setTab] = useState<TabKey>('annasantharpana');

  return (
    <AdminScreenLayout title="Daily Activities" tab="AdminDashboard" showBack>
      <Text style={styles.heading}>Daily Activities</Text>
      <Text style={styles.sub}>
        Content for the Anna Santharpana, Homam and Other Spiritual Activities
        cards on Home. Anna keeps one live entry until you replace it. Homam
        and Other Spiritual post title, text, link and media; members see the latest 4
        posts, newest on top.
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

      {tab === 'homam' || tab === 'other' ? (
        <AdminOtherActivitiesForm key={tab} feed={tab} />
      ) : (
        <ActivityForm key={tab} activityKey={tab} />
      )}
    </AdminScreenLayout>
  );
};

export default AdminActivitiesScreen;

const styles = StyleSheet.create({
  heading: {fontSize: 26, fontWeight: '800', color: Colors.sacredBrown},
  sub: {marginTop: 6, color: Colors.textSecondary, lineHeight: 20},
  center: {paddingVertical: 40, alignItems: 'center'},
  tabs: {flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 12},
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
  statusCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  statusTitle: {fontSize: 15, fontWeight: '800', color: Colors.sacredBrown},
  statusText: {marginTop: 4, color: Colors.textSecondary, lineHeight: 20},
  liveCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  liveSaved: {marginTop: 2, fontSize: 12, color: Colors.textSecondary},
  liveThumb: {
    width: '100%',
    height: 150,
    borderRadius: 10,
    marginTop: 10,
    backgroundColor: '#F4EFE6',
  },
  liveTitle: {
    marginTop: 10,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  liveSub: {marginTop: 2, color: Colors.textSecondary},
  chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10},
  chip: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.sacredBrown,
    backgroundColor: '#F4EFE6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  deleteBtn: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: '#D32F2F',
    borderRadius: 12,
    alignItems: 'center',
    paddingVertical: 12,
  },
  label: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 14,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  hint: {marginTop: 6, fontSize: 12.5, color: Colors.textSecondary, lineHeight: 18},
  dateBtn: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  dateText: {fontSize: 15, fontWeight: '700', color: Colors.sacredBrown},
  langHeaderCard: {
    marginTop: 10,
    backgroundColor: '#F6F1E6',
    borderRadius: 12,
    padding: 12,
  },
  langHeaderTop: {flexDirection: 'row', alignItems: 'center', gap: 8},
  langHeaderCopy: {flex: 1},
  langHeaderTitle: {fontSize: 14, fontWeight: '800', color: Colors.sacredBrown},
  langHeaderHint: {marginTop: 2, fontSize: 12, color: Colors.textSecondary},
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E4EFDF',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: {fontSize: 11.5, fontWeight: '700', color: Colors.leafGreen},
  input: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  inputMultiline: {minHeight: 110},
  mediaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 8,
    marginBottom: 8,
  },
  mediaThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: Colors.cream,
  },
  mediaIconBox: {
    width: 52,
    height: 52,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4EFE6',
  },
  mediaIconText: {fontSize: 20, color: Colors.leafGreen},
  mediaItemCopy: {flex: 1, marginHorizontal: 8},
  mediaItemTitle: {fontSize: 13, fontWeight: '800', color: Colors.sacredBrown},
  mediaItemUrl: {marginTop: 2, fontSize: 11, color: Colors.textSecondary},
  miniBtn: {
    borderWidth: 1,
    borderColor: Colors.sacredBrown,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginLeft: 6,
  },
  miniBtnText: {fontSize: 10.5, fontWeight: '800', color: Colors.sacredBrown},
  miniBtnDanger: {borderColor: '#D32F2F'},
  miniBtnDangerText: {fontSize: 10.5, fontWeight: '800', color: '#D32F2F'},
  mediaRow: {flexDirection: 'row', gap: 8, marginTop: 6},
  mediaBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  mediaBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
    textAlign: 'center',
  },
  mediaClearAll: {
    marginTop: 8,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D32F2F',
    backgroundColor: Colors.white,
  },
  mediaClearText: {fontSize: 11, fontWeight: '800', color: '#D32F2F'},
  saveWrap: {marginTop: 20},
  liveActions: {flexDirection: 'row', gap: 8},
  liveAction: {flex: 1},
  previewBtn: {
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: Colors.leafGreen,
    borderRadius: 12,
    alignItems: 'center',
    paddingVertical: 12,
    backgroundColor: Colors.white,
  },
  previewDraftBtn: {marginTop: 0, marginBottom: 10},
  previewText: {fontSize: 13, fontWeight: '800', color: Colors.leafGreen},
  clearText: {fontSize: 13, fontWeight: '800', color: '#D32F2F'},
});
