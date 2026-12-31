import React, {useState} from 'react';
import {
  Alert,
  Image,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';

import {useLanguage} from '../../i18n/LanguageContext';
import {
  ActivityFeedKey,
  OtherPost,
  TemplateMedia,
} from '../../services/activities';
import {playIntroVideo} from '../../services/introVideos';
import {resolveMediaUrl} from '../../services/profilePhoto';
import Colors from '../../theme/colors';
import InlineVideoPlayer from '../common/InlineVideoPlayer';
import {
  ActivityDetail,
  ActivityDetailContent,
} from '../home/screens/ActivityDetailScreen';
import {OtherActivityPosts} from '../home/screens/OtherActivitiesScreen';
import {ADMIN_LANGUAGES, AdminSupportedLang} from './components/AdminLanguageTabs';

type LangFields = {title?: string; subtitle?: string; description?: string};
type NotificationLangFields = {title?: string; message?: string};

export type ActivityPreviewData =
  | {
      kind: 'activity';
      item: ActivityDetail;
      translations: Partial<Record<AdminSupportedLang, LangFields>>;
      lang: AdminSupportedLang;
    }
  | {kind: 'feed'; feed: ActivityFeedKey; posts: OtherPost[]}
  | {
      kind: 'notification';
      title: string;
      message: string;
      media: TemplateMedia[];
      linkUrl: string;
      linkLabel: string;
      translations?: Partial<Record<AdminSupportedLang, NotificationLangFields>>;
      lang?: AdminSupportedLang;
    };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Today's India date as the server labels new feed posts. */
export const previewTodayLabel = () => {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
};

/** Same link cleanup the server applies to feed posts. */
export const previewFeedLink = (raw: string) => {
  const link = String(raw || '').trim();
  if (!link || /\s/.test(link) || /^https?:\/\//i.test(link)) {
    return link;
  }
  return `https://${link}`;
};

/** Same link parsing the server applies to the Anna Santharpana card. */
export const parsePreviewActivityLink = (raw: string) => {
  const text = String(raw || '').trim();
  if (!text) {
    return {url: '', hint: ''};
  }
  const matches = text.match(/https?:\/\/\S+/gi);
  if (matches?.length) {
    const last = matches[matches.length - 1];
    const hint = text
      .slice(0, text.lastIndexOf(last))
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/[\s:–—-]+$/, '')
      .trim();
    return {url: last.replace(/[),.;]+$/, ''), hint};
  }
  const domain = text.match(/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/i);
  if (domain) {
    const hint = text.replace(domain[0], '').trim().replace(/[\s:–—-]+$/, '').trim();
    return {url: `https://${domain[0].replace(/[),.;]+$/, '')}`, hint};
  }
  return {url: '', hint: ''};
};

/** Build a devotee-notification preview from the admin compose fields. */
export const previewNotification = (input: {
  title: string;
  message: string;
  media?: TemplateMedia[];
  linkUrl?: string;
  linkLabel?: string;
  translations?: Partial<Record<AdminSupportedLang, NotificationLangFields>>;
  lang?: AdminSupportedLang;
}): ActivityPreviewData => {
  const linkUrl = previewFeedLink(String(input.linkUrl || ''));
  return {
    kind: 'notification',
    title: String(input.title || '').trim(),
    message: String(input.message || '').trim(),
    media: Array.isArray(input.media) ? input.media : [],
    linkUrl,
    linkLabel: linkUrl ? String(input.linkLabel || '').trim() : '',
    translations: input.translations,
    lang: input.lang || 'en',
  };
};

const Chip = ({label, active, onPress}: {label: string; active: boolean; onPress: () => void}) => (
  <TouchableOpacity
    style={[styles.chip, active && styles.chipActive]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{selected: active}}>
    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
  </TouchableOpacity>
);

const openPreviewLink = (url: string) => {
  Linking.openURL(url).catch(() => {
    Alert.alert('Could not open link', 'Unable to open link in browser.');
  });
};

const NotificationPreviewCard = ({
  title,
  message,
  media,
  linkUrl,
  linkLabel,
}: {
  title: string;
  message: string;
  media: TemplateMedia[];
  linkUrl: string;
  linkLabel: string;
}) => {
  const images = media
    .filter(item => item.type === 'image')
    .map(item => resolveMediaUrl(item.url))
    .filter((uri): uri is string => Boolean(uri));
  const videos = media
    .filter(item => item.type === 'video')
    .map(item => resolveMediaUrl(item.url))
    .filter((uri): uri is string => Boolean(uri));
  const audios = media
    .filter(item => item.type === 'audio')
    .map(item => resolveMediaUrl(item.url))
    .filter((uri): uri is string => Boolean(uri));
  const linkDisplay =
    linkLabel || (linkUrl ? linkUrl.replace(/^https?:\/\//i, '') : '');

  if (!title && !message && !images.length && !videos.length && !audios.length && !linkUrl) {
    return (
      <Text style={styles.emptyPreview}>
        Add a title, message, media, or link to preview this notification.
      </Text>
    );
  }

  return (
    <View style={styles.notifyCard}>
      <View style={styles.notifyDot}>
        <Text style={styles.notifyEmoji}>🔔</Text>
      </View>
      <View style={styles.notifyCopy}>
        <Text style={styles.notifyBrand}>Japasiddhi - Bilva Patra Trust</Text>
        {images.map(uri => (
          <Image
            key={uri}
            source={{uri}}
            style={styles.notifyImage}
            resizeMode="cover"
          />
        ))}
        {videos.map(uri => (
          <View key={uri} style={styles.notifyVideo}>
            <InlineVideoPlayer uri={uri} />
          </View>
        ))}
        {audios.map((uri, index) => (
          <Text
            key={uri}
            style={styles.notifyLink}
            onPress={() => {
              void (async () => {
                const ok = await playIntroVideo(uri);
                if (!ok) {
                  Alert.alert(
                    'Could not play audio',
                    'Could not play this audio. Check your connection.',
                  );
                }
              })();
            }}>
            🔊 Play audio{audios.length > 1 ? ` ${index + 1}` : ''}
          </Text>
        ))}
        {title ? <Text style={styles.notifyTitle}>{title}</Text> : null}
        {message ? <Text style={styles.notifyMessage}>{message}</Text> : null}
        {linkUrl ? (
          <TouchableOpacity
            style={styles.notifyOpenBtn}
            activeOpacity={0.8}
            onPress={() => openPreviewLink(linkUrl)}>
            <Text style={styles.notifyOpenBtnText}>
              🔗 {linkLabel || 'Open Link'}
            </Text>
          </TouchableOpacity>
        ) : null}
        {linkUrl && !linkLabel ? (
          <Text style={styles.notifyLink} onPress={() => openPreviewLink(linkUrl)}>
            {linkDisplay}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

const PreviewBody = ({data, onClose}: {data: ActivityPreviewData; onClose: () => void}) => {
  const {t} = useLanguage();
  const [lang, setLang] = useState<AdminSupportedLang>(
    data.kind === 'activity'
      ? data.lang
      : data.kind === 'notification'
        ? data.lang || 'en'
        : 'en',
  );
  const [enrolled, setEnrolled] = useState(false);

  let content: React.ReactNode;
  if (data.kind === 'activity') {
    const pack = data.translations[lang] || {};
    const item: ActivityDetail = {
      ...data.item,
      title: String(pack.title || data.item.title || '').trim(),
      subtitle: String(pack.subtitle || data.item.subtitle || '').trim(),
      description: String(pack.description || data.item.description || '').trim(),
    };
    content = <ActivityDetailContent item={item} annaEnrolled={enrolled} />;
  } else if (data.kind === 'notification') {
    const pack = data.translations?.[lang] || {};
    content = (
      <NotificationPreviewCard
        title={String(pack.title || data.title || '').trim()}
        message={String(pack.message || data.message || '').trim()}
        media={data.media}
        linkUrl={data.linkUrl}
        linkLabel={data.linkLabel}
      />
    );
  } else {
    content = (
      <>
        <Text style={styles.cardName}>
          {data.feed === 'homam' ? t('tileHomamActivity') : t('tileOtherActivities')}
        </Text>
        <OtherActivityPosts feed={data.feed} posts={data.posts} homamEnrolled={enrolled} />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.bar}>
        <View style={styles.barTop}>
          <View style={styles.barCopy}>
            <Text style={styles.barTitle}>Preview</Text>
            <Text style={styles.barSub}>
              {data.kind === 'notification'
                ? 'This is how users see the notification.'
                : 'This is how users see the post.'}
            </Text>
          </View>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityRole="button">
            <Text style={styles.closeText}>CLOSE</Text>
          </TouchableOpacity>
        </View>
        {data.kind === 'activity' ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {ADMIN_LANGUAGES.map(option => (
                <Chip
                  key={option.code}
                  label={option.nativeName}
                  active={lang === option.code}
                  onPress={() => setLang(option.code)}
                />
              ))}
            </ScrollView>
            {data.item.key === 'annasantharpana' ? (
              <View style={styles.chips}>
                <Chip label="Not enrolled user" active={!enrolled} onPress={() => setEnrolled(false)} />
                <Chip label="Enrolled user" active={enrolled} onPress={() => setEnrolled(true)} />
              </View>
            ) : null}
          </>
        ) : data.kind === 'notification' && data.translations ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {ADMIN_LANGUAGES.map(option => (
              <Chip
                key={option.code}
                label={option.nativeName}
                active={lang === option.code}
                onPress={() => setLang(option.code)}
              />
            ))}
          </ScrollView>
        ) : data.kind === 'feed' && data.feed === 'homam' ? (
          <View style={styles.chips}>
            <Chip label="Not enrolled user" active={!enrolled} onPress={() => setEnrolled(false)} />
            <Chip label="Enrolled user" active={enrolled} onPress={() => setEnrolled(true)} />
          </View>
        ) : null}
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {content}
      </ScrollView>
    </SafeAreaView>
  );
};

const AdminActivityPreview = ({
  data,
  onClose,
}: {
  data: ActivityPreviewData | null;
  onClose: () => void;
}) => (
  <Modal visible={Boolean(data)} animationType="slide" onRequestClose={onClose}>
    <SafeAreaProvider>
      {data ? <PreviewBody data={data} onClose={onClose} /> : null}
    </SafeAreaProvider>
  </Modal>
);

export default AdminActivityPreview;

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: Colors.background},
  bar: {
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  barTop: {flexDirection: 'row', alignItems: 'center'},
  barCopy: {flex: 1},
  barTitle: {fontSize: 17, fontWeight: '800', color: Colors.sacredBrown},
  barSub: {marginTop: 2, fontSize: 12, color: Colors.textSecondary},
  closeBtn: {
    backgroundColor: Colors.sacredBrown,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  closeText: {color: Colors.white, fontWeight: '800', fontSize: 12},
  chips: {flexDirection: 'row', gap: 8, paddingTop: 10},
  chip: {
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: Colors.white,
  },
  chipActive: {borderColor: Colors.leafGreen, backgroundColor: Colors.leafGreen},
  chipText: {fontSize: 12.5, fontWeight: '700', color: Colors.sacredBrown},
  chipTextActive: {color: Colors.white},
  scroll: {flex: 1},
  content: {paddingHorizontal: 12, paddingTop: 14, paddingBottom: 60},
  cardName: {fontSize: 18, fontWeight: '800', color: Colors.leafGreen, marginBottom: 4},
  emptyPreview: {
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 24,
  },
  notifyCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  notifyDot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.lightGold,
    marginRight: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifyEmoji: {fontSize: 22},
  notifyCopy: {flex: 1},
  notifyBrand: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.templeGold,
    lineHeight: 18,
  },
  notifyImage: {
    width: '100%',
    height: 180,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: '#FAF5EE',
  },
  notifyVideo: {marginTop: 8, marginBottom: 8},
  notifyTitle: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
    lineHeight: 24,
  },
  notifyMessage: {
    marginTop: 4,
    fontSize: 14,
    color: Colors.textSecondary,
    lineHeight: 22,
  },
  notifyLink: {
    marginTop: 8,
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 13,
  },
  notifyOpenBtn: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.templeGold,
    paddingVertical: 10,
    alignItems: 'center',
  },
  notifyOpenBtnText: {
    color: Colors.templeGold,
    fontWeight: '800',
    fontSize: 13,
  },
});
