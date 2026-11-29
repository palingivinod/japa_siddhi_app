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
import {pickAudioFile, pickFeedbackVideo} from '../../services/mediaPick';
import {pickProfilePhoto, resolveMediaUrl} from '../../services/profilePhoto';
import AdminScreenLayout from './AdminScreenLayout';
import AdminLanguageTabs, {
  ADMIN_LANGUAGES,
  AdminSupportedLang,
} from './components/AdminLanguageTabs';

type ActivityKey = 'annasantharpana' | 'homam';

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
  imageUrl: string;
  videoUrl: string;
  audioUrl: string;
  linkUrl: string;
  dateLabel: string;
  savedAt: string;
}

const toSavedInfo = (data: any): SavedInfo | null =>
  data?.hasData
    ? {
        title: String(data.title || ''),
        subtitle: String(data.subtitle || ''),
        imageUrl: String(data.imageUrl || ''),
        videoUrl: String(data.videoUrl || ''),
        audioUrl: String(data.audioUrl || ''),
        linkUrl: String(data.linkUrl || ''),
        dateLabel: String(data.dateLabel || ''),
        savedAt: String(data.version || ''),
      }
    : null;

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

const TABS: Array<{key: ActivityKey; label: string}> = [
  {key: 'annasantharpana', label: 'Anna Santharpana'},
  {key: 'homam', label: 'Homam'},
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

  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const uploading = uploadingImage || uploadingVideo || uploadingAudio;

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
    setImageUrl(String(data?.imageUrl || ''));
    setVideoUrl(String(data?.videoUrl || ''));
    setAudioUrl(String(data?.audioUrl || ''));
    setLinkUrl(String(data?.linkUrl || ''));
    setEventDate(data?.eventDate ? parseIsoDate(data.eventDate) : new Date());
    setHasContent(Boolean(data?.hasData));
    setSaved(toSavedInfo(data));
    setActiveLang('en');
    setLastAutoTranslatedAt(null);
  }, []);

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

  const pickAndUploadImage = async () => {
    try {
      const picked = await pickProfilePhoto({
        title: 'Photo',
        camera: 'Camera',
        gallery: 'Gallery',
        cancel: 'Cancel',
      });
      if (!picked?.uri) {
        return;
      }
      setUploadingImage(true);
      const formData = new FormData();
      formData.append('image', {
        uri: picked.uri,
        type: picked.type || 'image/jpeg',
        name: picked.fileName || 'activity.jpg',
      } as any);
      const response = await apiService.post(
        '/admin/notifications/upload-image',
        formData,
      );
      const uploaded =
        response.data?.data?.imageUrl || response.data?.data?.path || '';
      if (!uploaded) {
        throw new Error('No image URL returned');
      }
      setImageUrl(String(uploaded));
    } catch (err: any) {
      if (String(err?.message || '') === 'native_module_missing') {
        Alert.alert(
          'Photo picker unavailable',
          'Rebuild the app so the image picker native module is linked.',
        );
        return;
      }
      Alert.alert('Upload failed', getApiError(err, 'Could not upload photo.'));
    } finally {
      setUploadingImage(false);
    }
  };

  const pickAndUploadVideo = async () => {
    try {
      const picked = await pickFeedbackVideo();
      if (!picked?.uri) {
        return;
      }
      setUploadingVideo(true);
      const formData = new FormData();
      formData.append('video', {
        uri: picked.uri,
        type: picked.type || 'video/mp4',
        name: picked.fileName || 'activity.mp4',
      } as any);
      const response = await apiService.post(
        '/admin/notifications/upload-video',
        formData,
      );
      const uploaded =
        response.data?.data?.videoUrl || response.data?.data?.path || '';
      if (!uploaded) {
        throw new Error('No video URL returned');
      }
      setVideoUrl(String(uploaded));
    } catch (err: any) {
      if (String(err?.message || '') === 'native_module_missing') {
        Alert.alert(
          'Video picker unavailable',
          'Rebuild the app so the media picker native module is linked.',
        );
        return;
      }
      if (String(err?.message || '') === 'permission') {
        Alert.alert(
          'Permission needed',
          'Please allow gallery access to attach a video.',
        );
        return;
      }
      Alert.alert('Upload failed', getApiError(err, 'Could not upload video.'));
    } finally {
      setUploadingVideo(false);
    }
  };

  const pickAndUploadAudio = async () => {
    try {
      const picked = await pickAudioFile();
      if (!picked?.uri) {
        return;
      }
      setUploadingAudio(true);
      const formData = new FormData();
      formData.append('audio', {
        uri: picked.uri,
        type: picked.type || 'audio/mpeg',
        name: picked.fileName || 'activity.mp3',
      } as any);
      const response = await apiService.post(
        '/admin/notifications/upload-audio',
        formData,
      );
      const uploaded =
        response.data?.data?.audioUrl || response.data?.data?.path || '';
      if (!uploaded) {
        throw new Error('No audio URL returned');
      }
      setAudioUrl(String(uploaded));
    } catch (err: any) {
      if (String(err?.message || '') === 'not_audio') {
        Alert.alert('Audio only', 'Please select an audio file (MP3, M4A, WAV).');
        return;
      }
      Alert.alert('Upload failed', getApiError(err, 'Could not upload audio.'));
    } finally {
      setUploadingAudio(false);
    }
  };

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
    if (link && !/^https?:\/\//i.test(link)) {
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
        imageUrl,
        videoUrl,
        audioUrl,
        linkUrl: link,
        ...(isAnna ? {eventDate: toIsoDate(eventDate)} : {}),
        translations,
      });
      if (opts.silent) {
        // Keep what the admin is typing; only refresh the "saved" details.
        const serverData = response.data?.data || {};
        setSaved(toSavedInfo(serverData));
        setHasContent(Boolean(serverData.hasData));
      } else {
        applyServerData(response.data?.data || {});
        Alert.alert(
          'Saved',
          'Users now see this on the Home card. It replaces the old content.',
        );
      }
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };
  saveRef.current = save;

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
          {saved.imageUrl ? (
            <Image
              source={{uri: resolveMediaUrl(saved.imageUrl) || undefined}}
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
            {saved.imageUrl ? <Text style={styles.chip}>Photo</Text> : null}
            {saved.videoUrl ? <Text style={styles.chip}>Video</Text> : null}
            {saved.audioUrl ? <Text style={styles.chip}>Audio</Text> : null}
            {saved.linkUrl ? <Text style={styles.chip}>Link</Text> : null}
          </View>
          <Text style={styles.statusText}>
            To edit, change the fields below and press REPLACE CONTENT.
          </Text>
          <TouchableOpacity
            style={styles.deleteBtn}
            activeOpacity={0.85}
            onPress={clearContent}
            disabled={saving || uploading}>
            <Text style={styles.clearText}>DELETE CONTENT</Text>
          </TouchableOpacity>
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

      <Text style={styles.label}>Photo, video and audio</Text>
      {imageUrl ? (
        <Image
          source={{uri: resolveMediaUrl(imageUrl) || undefined}}
          style={styles.imagePreview}
          resizeMode="contain"
        />
      ) : null}
      {imageUrl ? <Text style={styles.attached}>Photo attached ✓</Text> : null}
      {videoUrl ? <Text style={styles.attached}>Video attached ✓</Text> : null}
      {audioUrl ? <Text style={styles.attached}>Audio attached ✓</Text> : null}
      <View style={styles.mediaRow}>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void pickAndUploadImage()}
          disabled={uploading || saving}>
          <Text style={styles.mediaBtnText}>
            {uploadingImage
              ? 'UPLOADING...'
              : imageUrl
                ? 'CHANGE PHOTO'
                : 'UPLOAD PHOTO'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void pickAndUploadVideo()}
          disabled={uploading || saving}>
          <Text style={styles.mediaBtnText}>
            {uploadingVideo
              ? 'UPLOADING...'
              : videoUrl
                ? 'CHANGE VIDEO'
                : 'UPLOAD VIDEO'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.mediaBtn}
          onPress={() => void pickAndUploadAudio()}
          disabled={uploading || saving}>
          <Text style={styles.mediaBtnText}>
            {uploadingAudio
              ? 'UPLOADING...'
              : audioUrl
                ? 'CHANGE AUDIO'
                : 'UPLOAD AUDIO'}
          </Text>
        </TouchableOpacity>
      </View>
      {imageUrl || videoUrl || audioUrl ? (
        <View style={styles.mediaRow}>
          {imageUrl ? (
            <TouchableOpacity
              style={styles.mediaClearBtn}
              onPress={() => setImageUrl('')}
              disabled={uploading || saving}>
              <Text style={styles.mediaClearText}>REMOVE PHOTO</Text>
            </TouchableOpacity>
          ) : null}
          {videoUrl ? (
            <TouchableOpacity
              style={styles.mediaClearBtn}
              onPress={() => setVideoUrl('')}
              disabled={uploading || saving}>
              <Text style={styles.mediaClearText}>REMOVE VIDEO</Text>
            </TouchableOpacity>
          ) : null}
          {audioUrl ? (
            <TouchableOpacity
              style={styles.mediaClearBtn}
              onPress={() => setAudioUrl('')}
              disabled={uploading || saving}>
              <Text style={styles.mediaClearText}>REMOVE AUDIO</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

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
        <PrimaryButton
          title={saving ? 'SAVING...' : hasContent ? 'REPLACE CONTENT' : 'SAVE'}
          onPress={() => void save()}
          disabled={saving || uploading}
        />
      </View>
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
  const [tab, setTab] = useState<ActivityKey>('annasantharpana');

  return (
    <AdminScreenLayout title="Daily Activities" tab="AdminDashboard" showBack>
      <Text style={styles.heading}>Daily Activities</Text>
      <Text style={styles.sub}>
        Content for the Anna Santharpana and Homam cards on Home. Each card
        keeps its content until you save new content, which replaces the old.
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

      <ActivityForm key={tab} activityKey={tab} />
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
  tabText: {fontSize: 14, fontWeight: '700', color: Colors.textSecondary},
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
  imagePreview: {
    width: '100%',
    height: 180,
    borderRadius: 12,
    backgroundColor: Colors.cream,
    marginBottom: 8,
  },
  attached: {fontSize: 13, fontWeight: '700', color: Colors.leafGreen, marginBottom: 4},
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
  mediaClearBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D32F2F',
    backgroundColor: Colors.white,
  },
  mediaClearText: {fontSize: 11, fontWeight: '800', color: '#D32F2F'},
  saveWrap: {marginTop: 20},
  clearText: {fontSize: 13, fontWeight: '800', color: '#D32F2F'},
});
