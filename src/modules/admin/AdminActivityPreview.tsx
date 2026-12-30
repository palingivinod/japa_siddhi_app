import React, {useState} from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';

import {useLanguage} from '../../i18n/LanguageContext';
import {ActivityFeedKey, OtherPost} from '../../services/activities';
import Colors from '../../theme/colors';
import {
  ActivityDetail,
  ActivityDetailContent,
} from '../home/screens/ActivityDetailScreen';
import {OtherActivityPosts} from '../home/screens/OtherActivitiesScreen';
import {ADMIN_LANGUAGES, AdminSupportedLang} from './components/AdminLanguageTabs';

type LangFields = {title?: string; subtitle?: string; description?: string};

export type ActivityPreviewData =
  | {
      kind: 'activity';
      item: ActivityDetail;
      translations: Partial<Record<AdminSupportedLang, LangFields>>;
      lang: AdminSupportedLang;
    }
  | {kind: 'feed'; feed: ActivityFeedKey; posts: OtherPost[]};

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

const Chip = ({label, active, onPress}: {label: string; active: boolean; onPress: () => void}) => (
  <TouchableOpacity
    style={[styles.chip, active && styles.chipActive]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{selected: active}}>
    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
  </TouchableOpacity>
);

const PreviewBody = ({data, onClose}: {data: ActivityPreviewData; onClose: () => void}) => {
  const {t} = useLanguage();
  const [lang, setLang] = useState<AdminSupportedLang>(
    data.kind === 'activity' ? data.lang : 'en',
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
            <Text style={styles.barSub}>This is how users see the post.</Text>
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
        ) : data.feed === 'homam' ? (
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
});
