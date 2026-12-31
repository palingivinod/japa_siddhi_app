import React, {useCallback, useEffect, useState} from 'react';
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
import {useNavigation} from '@react-navigation/native';

import Colors from '../../theme/colors';
import PrimaryButton from '../common/PrimaryButton';
import apiService, {getApiError} from '../../services/apiService';
import {autoTranslateFields} from '../../services/translationService';
import {pickAudioFiles, pickGalleryVideos} from '../../services/mediaPick';
import {pickAndCropPhotos} from '../../services/cropPhoto';
import {resolveMediaUrl} from '../../services/profilePhoto';
import {formatAdminIstDateTime} from './adminDateDisplay';
import {
  ActivityKey,
  parseTemplateMedia,
  TemplateMedia,
} from '../../services/activities';
import AdminScreenLayout from './AdminScreenLayout';
import AdminActivityPreview, {
  ActivityPreviewData,
  parsePreviewActivityLink,
  previewFeedLink,
  previewTodayLabel,
} from './AdminActivityPreview';
import {ADMIN_LANGUAGES} from './components/AdminLanguageTabs';

type MediaKind = TemplateMedia['type'];
type SendMode = 'notification' | 'home' | 'both';
type Translations = Record<string, {title: string; description: string}>;

type Template = {
  id: string;
  kind: ActivityKey;
  title: string;
  description: string;
  media: TemplateMedia[];
  linkUrl: string;
  linkLabel: string;
  translations: Translations;
  lastSentAt: string;
  lastSentMode: string;
};

type Draft = Omit<Template, 'lastSentAt' | 'lastSentMode'>;

const API = '/admin/notification-templates';
const MAX_MEDIA = 100;
const PICK_BATCH = 10;

const KINDS: Array<{key: ActivityKey; label: string}> = [
  {key: 'annasantharpana', label: 'Anna Santharpana'},
  {key: 'homam', label: 'Homam'},
  {key: 'other', label: 'Other Spiritual'},
];

const MODES: Array<{key: SendMode; label: string}> = [
  {key: 'notification', label: 'Only Notification'},
  {key: 'home', label: 'Only Home Cards'},
  {key: 'both', label: 'Both'},
];

const MEDIA_LABEL: Record<MediaKind, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
};

const FALLBACK_FILE: Record<MediaKind, {type: string; name: string}> = {
  image: {type: 'image/jpeg', name: 'template.jpg'},
  video: {type: 'video/mp4', name: 'template.mp4'},
  audio: {type: 'audio/mpeg', name: 'template.mp3'},
};

const kindLabel = (kind: ActivityKey) =>
  KINDS.find(item => item.key === kind)?.label || 'Other Spiritual';

const emptyDraft = (): Draft => ({
  id: '',
  kind: 'annasantharpana',
  title: '',
  description: '',
  media: [],
  linkUrl: '',
  linkLabel: '',
  translations: {},
});

const toTemplate = (row: any): Template => ({
  id: String(row?.id || ''),
  kind: KINDS.some(item => item.key === row?.kind) ? row.kind : 'other',
  title: String(row?.title || ''),
  description: String(row?.description || ''),
  media: parseTemplateMedia(row?.media),
  linkUrl: String(row?.linkUrl || ''),
  linkLabel: String(row?.linkLabel || ''),
  translations:
    row?.translations && typeof row.translations === 'object' ? row.translations : {},
  lastSentAt: String(row?.lastSentAt || ''),
  lastSentMode: String(row?.lastSentMode || ''),
});

const mediaSummary = (media: TemplateMedia[]) =>
  (['image', 'video', 'audio'] as MediaKind[])
    .map(kind => {
      const count = media.filter(item => item.type === kind).length;
      if (!count) {
        return '';
      }
      const word = MEDIA_LABEL[kind].toLowerCase();
      return `${count} ${word}${count > 1 ? 's' : ''}`;
    })
    .filter(Boolean)
    .join(' · ');

const fileName = (url: string) => {
  const last = url.split('?')[0].split('/').pop() || url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

const sentLabel = (template: Template) => {
  const date = new Date(template.lastSentAt);
  if (!template.lastSentAt || Number.isNaN(date.getTime())) {
    return 'Not sent yet';
  }
  const mode = MODES.find(item => item.key === template.lastSentMode)?.label;
  return `Last sent ${formatAdminIstDateTime(date.getTime())}${mode ? ` (${mode})` : ''}`;
};

const uploadMedia = async (
  kind: MediaKind,
  file: {uri: string; type?: string | null; fileName?: string | null},
) => {
  const formData = new FormData();
  formData.append(kind, {
    uri: file.uri,
    type: file.type || FALLBACK_FILE[kind].type,
    name: file.fileName || FALLBACK_FILE[kind].name,
  } as any);
  const response = await apiService.post(`/admin/notifications/upload-${kind}`, formData);
  const data = response.data?.data || {};
  const url = data[`${kind}Url`] || data.path || '';
  if (!url) {
    throw new Error(`No ${kind} URL returned`);
  }
  return String(url);
};

const translateDraft = async (title: string, description: string) => {
  const codes = ADMIN_LANGUAGES.filter(lang => lang.code !== 'en').map(lang => lang.code);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      autoTranslateFields({title, description}, codes),
      new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), 20000);
      }),
    ]);
    const out: Translations = {};
    codes.forEach(code => {
      const pack = result?.[code];
      if (pack?.title || pack?.description) {
        out[code] = {title: pack.title || '', description: pack.description || ''};
      }
    });
    return out;
  } catch {
    return {};
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
};

const previewOf = (draft: Draft): ActivityPreviewData => {
  const title = draft.title.trim();
  const description = draft.description.trim();
  const dateLabel = previewTodayLabel();
  if (draft.kind === 'annasantharpana') {
    const link = parsePreviewActivityLink(draft.linkUrl);
    const saved = draft.translations.en;
    const unchanged = saved?.title === title && saved?.description === description;
    return {
      kind: 'activity',
      lang: 'en',
      translations: unchanged ? draft.translations : {en: {title, description}},
      item: {
        key: 'annasantharpana',
        hasData: true,
        title,
        subtitle: '',
        description,
        dateLabel,
        media: draft.media,
        linkUrl: link.url,
        linkLabel: link.url
          ? (draft.linkLabel.trim() || link.hint || 'Support Anna Seva').slice(0, 60)
          : '',
        version: '',
      },
    };
  }
  const first = draft.media[0];
  const linkUrl = previewFeedLink(draft.linkUrl);
  return {
    kind: 'feed',
    feed: draft.kind,
    posts: [
      {
        id: draft.id || 'draft',
        title,
        description,
        mediaType: first ? first.type : 'text',
        mediaUrl: first ? first.url : '',
        linkUrl,
        linkLabel: linkUrl ? draft.linkLabel.trim() : '',
        dateLabel,
        mediaList: draft.media,
      },
    ],
  };
};

const Radio = ({
  label,
  hint,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) => (
  <TouchableOpacity
    style={[styles.radio, selected && styles.radioOn]}
    activeOpacity={0.85}
    disabled={disabled}
    onPress={onPress}
    accessibilityRole="radio"
    accessibilityState={{checked: selected}}>
    <View style={[styles.radioDot, selected && styles.radioDotOn]}>
      {selected ? <View style={styles.radioFill} /> : null}
    </View>
    <View style={styles.flex}>
      <Text style={styles.radioLabel}>{label}</Text>
      {hint ? <Text style={styles.radioHint}>{hint}</Text> : null}
    </View>
  </TouchableOpacity>
);

const MediaRow = ({
  item,
  list,
  onRemove,
}: {
  item: TemplateMedia;
  list: TemplateMedia[];
  onRemove?: () => void;
}) => {
  const ordinal = list.filter(entry => entry.type === item.type).indexOf(item) + 1;
  return (
    <View style={styles.mediaItem}>
      {item.type === 'image' ? (
        <Image
          source={{uri: resolveMediaUrl(item.url) || undefined}}
          style={styles.thumb}
          resizeMode="cover"
        />
      ) : (
        <View style={[styles.thumb, styles.iconBox]}>
          <Text style={styles.iconText}>{item.type === 'video' ? '▶' : '🔊'}</Text>
        </View>
      )}
      <View style={styles.mediaCopy}>
        <Text style={styles.mediaTitle}>
          {MEDIA_LABEL[item.type]} {ordinal}
        </Text>
        <Text style={styles.mediaUrl} numberOfLines={1}>
          {fileName(item.url)}
        </Text>
      </View>
      {onRemove ? (
        <TouchableOpacity style={styles.removeBtn} onPress={onRemove}>
          <Text style={styles.removeText}>REMOVE</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const AdminNotificationTemplatesScreen = () => {
  const navigation = useNavigation<any>();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [openId, setOpenId] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'' | MediaKind>('');
  const [preview, setPreview] = useState<ActivityPreviewData | null>(null);

  const [sendOpen, setSendOpen] = useState(false);
  const [mode, setMode] = useState<SendMode | ''>('');
  const [isTest, setIsTest] = useState(false);
  const [testQuery, setTestQuery] = useState('');
  const [sending, setSending] = useState(false);

  const opened = templates.find(item => item.id === openId) || null;
  const busy = saving || sending || Boolean(uploading);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await apiService.get(API);
      const rows = Array.isArray(response.data?.data) ? response.data.data : [];
      setTemplates(rows.map(toTemplate));
    } catch (err) {
      setLoadError(getApiError(err, 'Could not load templates.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const closeSend = () => {
    setSendOpen(false);
    setMode('');
    setIsTest(false);
    setTestQuery('');
  };

  const goBack = useCallback(() => {
    if (busy) {
      return;
    }
    if (draft) {
      setDraft(null);
    } else if (sendOpen) {
      closeSend();
    } else {
      setOpenId('');
    }
  }, [busy, draft, sendOpen]);

  const inside = Boolean(draft || opened);
  useEffect(() => {
    if (!inside) {
      return;
    }
    return navigation.addListener('beforeRemove', (event: any) => {
      const type = event.data?.action?.type;
      if (type !== 'GO_BACK' && type !== 'POP') {
        return;
      }
      event.preventDefault();
      goBack();
    });
  }, [inside, navigation, goBack]);

  const patch = (next: Partial<Draft>) =>
    setDraft(prev => (prev ? {...prev, ...next} : prev));

  const addMedia = async (kind: MediaKind) => {
    if (!draft) {
      return;
    }
    const room = Math.min(PICK_BATCH, MAX_MEDIA - draft.media.length);
    if (room <= 0) {
      Alert.alert('Limit reached', `A template can hold up to ${MAX_MEDIA} files.`);
      return;
    }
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
      setUploading(kind);
      for (const file of picked.slice(0, room)) {
        const url = await uploadMedia(kind, file);
        setDraft(prev =>
          prev ? {...prev, media: [...prev.media, {type: kind, url}]} : prev,
        );
      }
    } catch (err: any) {
      const message = String(err?.message || '');
      if (message === 'permission') {
        Alert.alert('Permission needed', 'Please allow gallery access to attach this file.');
      } else if (message === 'not_audio') {
        Alert.alert('Audio file required', 'Please select an audio file (MP3, M4A, WAV).');
      } else {
        Alert.alert(
          'Upload failed',
          getApiError(err, `Could not upload ${MEDIA_LABEL[kind].toLowerCase()}.`),
        );
      }
    } finally {
      setUploading('');
    }
  };

  const save = async () => {
    if (!draft || busy) {
      return;
    }
    const title = draft.title.trim();
    const description = draft.description.trim();
    const linkUrl = draft.linkUrl.trim();
    if (!title) {
      Alert.alert('Title required', 'Enter a title.');
      return;
    }
    if (!description) {
      Alert.alert('Description required', 'Enter a description.');
      return;
    }
    if (/\s/.test(linkUrl)) {
      Alert.alert('Invalid link', 'Enter a valid link without spaces.');
      return;
    }
    setSaving(true);
    try {
      const saved = draft.translations.en;
      const keep =
        saved?.title === title &&
        saved?.description === description &&
        Object.keys(draft.translations).some(code => code !== 'en');
      const translations = keep
        ? draft.translations
        : await translateDraft(title, description);
      const body = {
        kind: draft.kind,
        title,
        description,
        media: draft.media,
        linkUrl,
        linkLabel: linkUrl ? draft.linkLabel.trim() : '',
        translations,
      };
      const response = draft.id
        ? await apiService.put(`${API}/${encodeURIComponent(draft.id)}`, body)
        : await apiService.post(API, body);
      const template = toTemplate(response.data?.data);
      setTemplates(prev => [template, ...prev.filter(item => item.id !== template.id)]);
      setDraft(null);
      closeSend();
      setOpenId(template.id);
      Alert.alert('Saved', 'Template saved. Nothing has been sent to users yet.');
    } catch (err) {
      Alert.alert('Save failed', getApiError(err, 'Could not save this template.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = (template: Template) =>
    Alert.alert(
      'Delete template',
      `Delete "${template.title}"? Anything already sent stays as it is.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              await apiService.delete(`${API}/${encodeURIComponent(template.id)}`);
              closeSend();
              setOpenId('');
              setTemplates(prev => prev.filter(item => item.id !== template.id));
            } catch (err) {
              Alert.alert('Delete failed', getApiError(err, 'Could not delete this template.'));
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );

  const cardEffect = (kind: ActivityKey) =>
    kind === 'annasantharpana'
      ? 'Replaces the current Anna Santharpana card on Home.'
      : `Adds a new post to the ${kindLabel(kind)} card on Home. Members see the latest 4 posts.`;

  const send = async (template: Template, sendMode: SendMode) => {
    setSending(true);
    try {
      const useTest = sendMode !== 'home' && isTest;
      const response = await apiService.post(
        `${API}/${encodeURIComponent(template.id)}/send`,
        {
          mode: sendMode,
          target: useTest ? 'Test' : 'All users',
          testQuery: useTest ? testQuery.trim() : undefined,
        },
      );
      const data = response.data?.data || {};
      if (data.template) {
        const next = toTemplate(data.template);
        setTemplates(prev => prev.map(item => (item.id === next.id ? next : item)));
      }
      const lines: string[] = [];
      if (data.notification) {
        lines.push(
          useTest
            ? `Notification sent to ${data.notification.testUser || testQuery.trim()}.`
            : 'Notification is being sent to all users.',
        );
      }
      if (data.homePublished) {
        lines.push(`Published on the ${kindLabel(template.kind)} Home card.`);
      }
      if (data.homeError) {
        lines.push(`Home card was not published: ${data.homeError}`);
      }
      closeSend();
      Alert.alert(data.homeError ? 'Partly sent' : 'Sent', lines.join('\n'));
    } catch (err) {
      Alert.alert('Send failed', getApiError(err, 'Could not send this template.'));
    } finally {
      setSending(false);
    }
  };

  const confirmSend = (template: Template) => {
    if (!mode) {
      Alert.alert('Choose an option', 'Select how to send this template.');
      return;
    }
    if (mode !== 'home' && isTest && !testQuery.trim()) {
      Alert.alert('Test person required', 'Enter a name, user id, phone, or email.');
      return;
    }
    const lines: string[] = [];
    if (mode !== 'home') {
      lines.push(
        isTest
          ? `Send a notification to ${testQuery.trim()}.`
          : 'Send a notification to all users.',
      );
    }
    if (mode !== 'notification') {
      lines.push(cardEffect(template.kind));
    }
    const sendMode = mode;
    Alert.alert('Send now?', lines.join('\n\n'), [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Send', onPress: () => void send(template, sendMode)},
    ]);
  };

  const renderList = () => (
    <>
      <Text style={styles.heading}>Notification Templates</Text>
      <Text style={styles.sub}>
        Save content once, then send it as a notification, a Home card, or both.
      </Text>
      <View style={styles.gapTop}>
        <PrimaryButton title="+ CREATE TEMPLATE" onPress={() => setDraft(emptyDraft())} />
      </View>
      {loading ? (
        <ActivityIndicator style={styles.loader} color={Colors.templeGold} />
      ) : loadError ? (
        <View style={styles.card}>
          <Text style={styles.sub}>{loadError}</Text>
          <TouchableOpacity style={styles.outlineBtn} onPress={() => void load()}>
            <Text style={styles.outlineText}>RETRY</Text>
          </TouchableOpacity>
        </View>
      ) : templates.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>No templates yet</Text>
          <Text style={styles.sub}>Create your first template to get started.</Text>
        </View>
      ) : (
        templates.map(template => {
          const photo = template.media.find(item => item.type === 'image');
          const summary = mediaSummary(template.media);
          return (
            <TouchableOpacity
              key={template.id}
              style={[styles.card, styles.listCard]}
              activeOpacity={0.85}
              onPress={() => {
                closeSend();
                setOpenId(template.id);
              }}>
              {photo ? (
                <Image
                  source={{uri: resolveMediaUrl(photo.url) || undefined}}
                  style={[styles.thumb, styles.listThumb]}
                  resizeMode="cover"
                />
              ) : null}
              <View style={styles.flex}>
                <Text style={styles.chip}>{kindLabel(template.kind)}</Text>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {template.title}
                </Text>
                <Text style={styles.body} numberOfLines={2}>
                  {template.description}
                </Text>
                {summary ? <Text style={styles.hint}>{summary}</Text> : null}
                <Text style={styles.hint}>{sentLabel(template)}</Text>
              </View>
            </TouchableOpacity>
          );
        })
      )}
    </>
  );

  const renderForm = (form: Draft) => (
    <>
      <Text style={styles.heading}>{form.id ? 'Edit Template' : 'New Template'}</Text>
      <Text style={styles.label}>Type</Text>
      <View style={styles.row}>
        {KINDS.map(item => (
          <TouchableOpacity
            key={item.key}
            style={[styles.tab, form.kind === item.key && styles.tabOn]}
            disabled={busy}
            onPress={() => patch({kind: item.key})}>
            <Text style={[styles.tabText, form.kind === item.key && styles.tabTextOn]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.hint}>
        Home Cards sends this template to the {kindLabel(form.kind)} card in Daily Activities.
      </Text>

      <Text style={styles.label}>Title</Text>
      <TextInput
        style={styles.input}
        value={form.title}
        onChangeText={title => patch({title})}
        maxLength={200}
        editable={!saving}
        placeholder="Title"
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.label}>Description</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={form.description}
        onChangeText={description => patch({description})}
        maxLength={2000}
        editable={!saving}
        multiline
        textAlignVertical="top"
        placeholder="Description"
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.hint}>
        Other languages are translated automatically when you save.
      </Text>

      <Text style={styles.label}>Media ({form.media.length})</Text>
      {form.media.map(item => (
        <MediaRow
          key={item.url}
          item={item}
          list={form.media}
          onRemove={
            busy
              ? undefined
              : () => patch({media: form.media.filter(entry => entry.url !== item.url)})
          }
        />
      ))}
      <View style={styles.row}>
        {(['image', 'video', 'audio'] as MediaKind[]).map(kind => (
          <TouchableOpacity
            key={kind}
            style={styles.mediaBtn}
            disabled={busy}
            onPress={() => void addMedia(kind)}>
            <Text style={styles.mediaBtnText}>
              {uploading === kind
                ? 'UPLOADING...'
                : kind === 'image'
                  ? 'ADD PHOTOS'
                  : kind === 'video'
                    ? 'ADD VIDEOS'
                    : 'ADD AUDIO'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.hint}>
        Pick up to {PICK_BATCH} files at a time and add more as needed.
      </Text>

      <Text style={styles.label}>Link</Text>
      <TextInput
        style={styles.input}
        value={form.linkUrl}
        onChangeText={linkUrl => patch({linkUrl})}
        editable={!saving}
        autoCapitalize="none"
        keyboardType="url"
        placeholder="https://example.com (optional)"
        placeholderTextColor={Colors.placeholder}
      />
      <Text style={styles.label}>Link name</Text>
      <TextInput
        style={styles.input}
        value={form.linkLabel}
        onChangeText={linkLabel => patch({linkLabel})}
        maxLength={60}
        editable={!saving}
        placeholder="Text shown on the link button (optional)"
        placeholderTextColor={Colors.placeholder}
      />

      <TouchableOpacity
        style={[styles.outlineBtn, styles.previewBtn]}
        disabled={busy}
        onPress={() => setPreview(previewOf(form))}>
        <Text style={[styles.outlineText, styles.previewText]}>PREVIEW</Text>
      </TouchableOpacity>
      <View style={styles.gapTop}>
        <PrimaryButton
          title={saving ? 'SAVING...' : 'SAVE TEMPLATE'}
          onPress={() => void save()}
          disabled={busy}
        />
      </View>
      <TouchableOpacity style={styles.outlineBtn} disabled={busy} onPress={goBack}>
        <Text style={styles.outlineText}>CANCEL</Text>
      </TouchableOpacity>
    </>
  );

  const renderDetail = (template: Template) => {
    const card = kindLabel(template.kind);
    const hints: Record<SendMode, string> = {
      notification: 'Users receive this as a notification.',
      home: cardEffect(template.kind),
      both: `Sends the notification and publishes it on the ${card} Home card.`,
    };
    return (
      <>
        <View style={styles.card}>
          <Text style={styles.chip}>{card}</Text>
          <Text style={styles.detailTitle}>{template.title}</Text>
          <Text style={styles.body}>{template.description}</Text>
          {template.linkUrl ? (
            <Text style={styles.hint}>
              🔗 {template.linkLabel ? `${template.linkLabel}: ` : ''}
              {template.linkUrl}
            </Text>
          ) : null}
          <Text style={styles.hint}>{sentLabel(template)}</Text>
        </View>
        {template.media.length ? (
          <View style={styles.gapTop}>
            {template.media.map(item => (
              <MediaRow key={item.url} item={item} list={template.media} />
            ))}
          </View>
        ) : null}

        {sendOpen ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>How do you want to send this?</Text>
            {MODES.map(item => (
              <Radio
                key={item.key}
                label={item.label}
                hint={hints[item.key]}
                selected={mode === item.key}
                disabled={sending}
                onPress={() => setMode(item.key)}
              />
            ))}
            {mode && mode !== 'home' ? (
              <>
                <Text style={styles.label}>Send notification to</Text>
                <Radio
                  label="All users"
                  selected={!isTest}
                  disabled={sending}
                  onPress={() => setIsTest(false)}
                />
                <Radio
                  label="Test"
                  hint="Send the notification to one person only."
                  selected={isTest}
                  disabled={sending}
                  onPress={() => setIsTest(true)}
                />
                {isTest ? (
                  <TextInput
                    style={[styles.input, styles.gapTop]}
                    value={testQuery}
                    onChangeText={setTestQuery}
                    editable={!sending}
                    autoCapitalize="none"
                    placeholder="Name, user id, phone, or email"
                    placeholderTextColor={Colors.placeholder}
                  />
                ) : null}
                {isTest && mode === 'both' ? (
                  <Text style={styles.warn}>
                    Test applies to the notification only. The Home card is visible to all users.
                  </Text>
                ) : null}
              </>
            ) : null}
            <View style={styles.gapTop}>
              <PrimaryButton
                title={sending ? 'SENDING...' : 'SEND'}
                onPress={() => confirmSend(template)}
                disabled={sending || !mode}
              />
            </View>
            <TouchableOpacity style={styles.outlineBtn} disabled={sending} onPress={closeSend}>
              <Text style={styles.outlineText}>CANCEL</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.gapTop}>
              <PrimaryButton
                title="SEND NOTIFICATION"
                onPress={() => setSendOpen(true)}
                disabled={busy}
              />
            </View>
            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.outlineBtn, styles.previewBtn, styles.flex]}
                disabled={busy}
                onPress={() => setPreview(previewOf(template))}>
                <Text style={[styles.outlineText, styles.previewText]}>PREVIEW</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.outlineBtn, styles.flex]}
                disabled={busy}
                onPress={() => setDraft({...template, media: [...template.media]})}>
                <Text style={styles.outlineText}>EDIT</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.outlineBtn, styles.dangerBtn, styles.flex]}
                disabled={busy}
                onPress={() => remove(template)}>
                <Text style={[styles.outlineText, styles.dangerText]}>DELETE</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.outlineBtn} disabled={busy} onPress={goBack}>
              <Text style={styles.outlineText}>BACK TO TEMPLATES</Text>
            </TouchableOpacity>
          </>
        )}
      </>
    );
  };

  return (
    <AdminScreenLayout
      key={draft ? 'form' : opened ? 'detail' : 'list'}
      title="Notification Templates"
      tab="AdminDashboard"
      showBack>
      {draft ? renderForm(draft) : opened ? renderDetail(opened) : renderList()}
      <AdminActivityPreview data={preview} onClose={() => setPreview(null)} />
    </AdminScreenLayout>
  );
};

export default AdminNotificationTemplatesScreen;

const styles = StyleSheet.create({
  flex: {flex: 1},
  heading: {fontSize: 24, fontWeight: '800', color: Colors.sacredBrown},
  sub: {marginTop: 6, color: Colors.textSecondary, lineHeight: 20},
  gapTop: {marginTop: 12},
  loader: {marginTop: 30},
  card: {
    marginTop: 12,
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  listCard: {flexDirection: 'row', alignItems: 'flex-start'},
  listThumb: {marginRight: 10},
  cardTitle: {fontSize: 16, fontWeight: '800', color: Colors.sacredBrown},
  detailTitle: {fontSize: 20, fontWeight: '800', color: Colors.sacredBrown},
  body: {marginTop: 4, fontSize: 14, lineHeight: 20, color: Colors.textPrimary},
  chip: {
    alignSelf: 'flex-start',
    marginBottom: 6,
    fontSize: 11.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
    backgroundColor: '#F3E2C6',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  label: {
    marginTop: 14,
    marginBottom: 6,
    fontSize: 14,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  hint: {marginTop: 6, fontSize: 12.5, color: Colors.textSecondary, lineHeight: 18},
  warn: {marginTop: 8, fontSize: 12.5, color: '#B45309', fontWeight: '700', lineHeight: 18},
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
  multiline: {minHeight: 110},
  row: {flexDirection: 'row', gap: 8},
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
  },
  tabOn: {borderColor: Colors.sacredBrown, backgroundColor: '#F3E2C6'},
  tabText: {fontSize: 13, fontWeight: '700', color: Colors.textSecondary, textAlign: 'center'},
  tabTextOn: {color: Colors.sacredBrown, fontWeight: '800'},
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
  thumb: {width: 52, height: 52, borderRadius: 8, backgroundColor: Colors.cream},
  iconBox: {alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4EFE6'},
  iconText: {fontSize: 20, color: Colors.leafGreen},
  mediaCopy: {flex: 1, marginHorizontal: 8},
  mediaTitle: {fontSize: 13, fontWeight: '800', color: Colors.sacredBrown},
  mediaUrl: {marginTop: 2, fontSize: 11, color: Colors.textSecondary},
  removeBtn: {
    borderWidth: 1,
    borderColor: '#D32F2F',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  removeText: {fontSize: 10.5, fontWeight: '800', color: '#D32F2F'},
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
  mediaBtnText: {fontSize: 11.5, fontWeight: '800', color: Colors.sacredBrown, textAlign: 'center'},
  outlineBtn: {
    marginTop: 10,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    alignItems: 'center',
    paddingVertical: 12,
    backgroundColor: Colors.white,
  },
  outlineText: {fontSize: 13, fontWeight: '800', color: Colors.sacredBrown},
  previewBtn: {borderColor: Colors.leafGreen},
  previewText: {color: Colors.leafGreen},
  dangerBtn: {borderColor: '#D32F2F'},
  dangerText: {color: '#D32F2F'},
  radio: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
  },
  radioOn: {borderColor: Colors.sacredBrown, backgroundColor: '#FBF3E4'},
  radioDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  radioDotOn: {borderColor: Colors.sacredBrown},
  radioFill: {width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.sacredBrown},
  radioLabel: {fontSize: 15, fontWeight: '800', color: Colors.sacredBrown},
  radioHint: {marginTop: 2, fontSize: 12.5, color: Colors.textSecondary, lineHeight: 18},
});
