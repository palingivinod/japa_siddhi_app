import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import {topChantersReportIso} from '../../utils/istDate';
import {formatAdminDate} from './adminDateDisplay';
import DatePickerModal from '../common/DatePickerModal';
import AdminScreenLayout from './AdminScreenLayout';

type Member = {
  rank: number;
  userId: number;
  userCode: string;
  name: string;
  mobile: string;
  city: string;
  address: string;
  postalCode: string;
  stateName: string;
  japaCount: number;
};

type Report = {
  date: string;
  latestDate: string;
  source: 'saved' | 'live';
  isPublished: boolean;
  publishedDate: string | null;
  members: Member[];
};

/** YYYY-MM-DD -> a Date at local midnight (no time zone shifting). */
const isoToLocalDate = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

/** A Date from the picker -> YYYY-MM-DD using the same local day. */
const localDateToIso = (date: Date): string => {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
};

const Line = ({label, value}: {label: string; value?: string}) => (
  <Text selectable={true} style={styles.line}>
    <Text style={styles.lineLabel}>{label}: </Text>
    {value && value.trim() ? value : '—'}
  </Text>
);

const fullAddress = (m: Member) => {
  const parts = [m.address, m.city, m.stateName].filter(
    part => part && part.trim(),
  );
  const joined = parts.join(', ');
  const pin = m.postalCode && m.postalCode.trim() ? m.postalCode.trim() : '';
  if (joined && pin) {
    return `${joined} - ${pin}`;
  }
  return joined || pin;
};

const copyMobile = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  Clipboard.setString(value);
  if (Platform.OS === 'android') {
    ToastAndroid.show('Mobile number copied', ToastAndroid.SHORT);
  } else {
    Alert.alert('Copied', 'Mobile number copied');
  }
};

const handleCall = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  const clean = value.replace(/[^\d+]/g, '');
  Linking.openURL(`tel:${clean}`).catch(() => {
    Alert.alert('Could not open phone dialer', 'Unable to open phone dialer.');
  });
};

const handleMessage = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  const clean = value.replace(/[^\d+]/g, '');
  Linking.openURL(`sms:${clean}`).catch(() => {
    Alert.alert('Could not open messages', 'Unable to open messages.');
  });
};

const handleWhatsApp = (mobile?: string) => {
  const value = String(mobile || '').trim();
  if (!value) {
    return;
  }
  let clean = value.replace(/\D/g, '');
  if (clean.length === 10) {
    clean = `91${clean}`;
  }
  Linking.openURL(`https://wa.me/${clean}`).catch(() => {
    Alert.alert('Could not open WhatsApp', 'Unable to open WhatsApp.');
  });
};

/** Top 10 chanters of any chosen date — review, then Publish for users. */
const AdminTop10ListScreen = () => {
  const [date, setDate] = useState(topChantersReportIso());
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  const load = useCallback(async (isoDate: string) => {
    setLoading(true);
    setError('');
    try {
      const response = await apiService.get('/admin/top-chanters', {
        params: {date: isoDate},
      });
      const d = response.data?.data || {};
      setReport({
        date: d.date || isoDate,
        latestDate: d.latestDate || topChantersReportIso(),
        source: d.source === 'saved' ? 'saved' : 'live',
        isPublished: Boolean(d.isPublished),
        publishedDate: d.publishedDate ? String(d.publishedDate) : null,
        members: Array.isArray(d.members) ? d.members : [],
      });
    } catch (err) {
      setReport(null);
      setError(getApiError(err, 'Could not load the Top 10 list.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(date);
  }, [date, load]);

  const onPublish = async () => {
    if (!report || report.members.length === 0) {
      Alert.alert('Could not load Top 10', 'There is no list to publish for this date.');
      return;
    }
    setSaving(true);
    try {
      await apiService.post('/admin/top-chanters/publish', {date: report.date});
      await load(report.date);
      Alert.alert('Published', 'Users can now see this Top 10 list.');
    } catch (err) {
      Alert.alert('Publish failed', getApiError(err, 'Could not publish.'));
    } finally {
      setSaving(false);
    }
  };

  const onUnpublish = async () => {
    if (!report) {
      return;
    }
    setSaving(true);
    try {
      await apiService.post('/admin/top-chanters/unpublish', {
        date: report.date,
      });
      await load(report.date);
      Alert.alert(
        'Unpublished',
        'Users will see “Not yet updated” until you publish again.',
      );
    } catch (err) {
      Alert.alert(
        'Unpublish failed',
        getApiError(err, 'Could not unpublish.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const latest = report?.latestDate || topChantersReportIso();
  const isPublished = Boolean(report?.isPublished);

  return (
    <AdminScreenLayout
      title="Top 10 List"
      tab="AdminDashboard"
      showBack
      enableScrollToTop
      enableScrollBottom
      enableFastScroll>
      <Text style={styles.heading}>Top 10 List</Text>
      <Text style={styles.sub}>
        Picked every day at 9:00 PM IST for your review. Users see this list
        only after you Publish. Until then they see “Not yet updated”.
      </Text>

      <TouchableOpacity
        style={styles.dateBtn}
        onPress={() => setPickerOpen(true)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Choose date">
        <Text style={styles.dateLabel}>Date</Text>
        <Text style={styles.dateValue}>{formatAdminDate(date)}</Text>
        <Text style={styles.dateChange}>Change</Text>
      </TouchableOpacity>

      <DatePickerModal
        visible={pickerOpen}
        value={isoToLocalDate(date)}
        maximumDate={isoToLocalDate(latest)}
        onCancel={() => setPickerOpen(false)}
        onConfirm={picked => {
          setPickerOpen(false);
          setDate(localDateToIso(picked));
        }}
      />

      {!loading && report ? (
        <View
          style={[
            styles.statusBox,
            isPublished ? styles.statusPublished : styles.statusDraft,
          ]}>
          <Text style={styles.statusText}>
            {isPublished
              ? 'Published — visible to users'
              : 'Not published — users see “Not yet updated”'}
          </Text>
          {report.publishedDate && !isPublished ? (
            <Text style={styles.statusHint}>
              Currently published date:{' '}
              {formatAdminDate(report.publishedDate)}
            </Text>
          ) : null}
        </View>
      ) : null}

      {!loading && report ? (
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.publishBtn,
              (saving || report.members.length === 0) && styles.actionDisabled,
            ]}
            disabled={saving || report.members.length === 0 || isPublished}
            onPress={() => void onPublish()}
            activeOpacity={0.85}>
            {saving && !isPublished ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.actionBtnText}>
                {isPublished ? 'Published' : 'Publish'}
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.unpublishBtn,
              (saving || !isPublished) && styles.actionDisabled,
            ]}
            disabled={saving || !isPublished}
            onPress={() => void onUnpublish()}
            activeOpacity={0.85}>
            {saving && isPublished ? (
              <ActivityIndicator color={Colors.sacredBrown} />
            ) : (
              <Text style={[styles.actionBtnText, styles.unpublishBtnText]}>
                Unpublish
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.templeGold} />
        </View>
      ) : null}

      {!loading && error ? (
        <TouchableOpacity onPress={() => void load(date)}>
          <Text style={styles.error}>{error} Tap to retry.</Text>
        </TouchableOpacity>
      ) : null}

      {!loading && report && report.members.length === 0 ? (
        <Text style={styles.empty}>
          No chants were recorded for {formatAdminDate(report.date)}.
        </Text>
      ) : null}

      {!loading && report
        ? report.members.map(member => {
            const mobile = String(member.mobile || '').trim();
            return (
              <View key={`${member.rank}-${member.userId}`} style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.rankBadge}>
                    <Text style={styles.rankText}>{member.rank}</Text>
                  </View>
                  <Text style={styles.name} numberOfLines={2}>
                    {member.name}
                  </Text>
                  <View style={styles.countBox}>
                    <Text style={styles.countValue}>
                      {Number(member.japaCount).toLocaleString('en-IN')}
                    </Text>
                    <Text style={styles.countLabel}>japa</Text>
                  </View>
                </View>
                <Line
                  label="ID"
                  value={
                    member.userCode
                      ? `${member.userCode} (#${member.userId})`
                      : `#${member.userId}`
                  }
                />
                <Line label="Phone" value={mobile || '—'} />
                {mobile ? (
                  <View style={styles.contactRow}>
                    <TouchableOpacity
                      style={styles.contactBtn}
                      onPress={() => copyMobile(mobile)}
                      activeOpacity={0.85}>
                      <Text style={styles.contactBtnText}>Copy</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.contactBtn}
                      onPress={() => handleCall(mobile)}
                      activeOpacity={0.85}>
                      <Text style={styles.contactBtnText}>Call</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.contactBtn}
                      onPress={() => handleMessage(mobile)}
                      activeOpacity={0.85}>
                      <Text style={styles.contactBtnText}>Msg</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.contactBtn, styles.whatsappBtn]}
                      onPress={() => handleWhatsApp(mobile)}
                      activeOpacity={0.85}>
                      <Text style={styles.contactBtnText}>WhatsApp</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                <Line label="City" value={member.city} />
                <Line label="Address" value={fullAddress(member)} />
              </View>
            );
          })
        : null}

      {!loading && report && report.members.length > 0 ? (
        <Text style={styles.note}>
          {report.source === 'saved'
            ? 'Saved snapshot for this date (picked at 9 PM IST).'
            : 'Counted now from the japa records for this date.'}
        </Text>
      ) : null}
    </AdminScreenLayout>
  );
};

export default AdminTop10ListScreen;

const styles = StyleSheet.create({
  heading: {fontSize: 26, fontWeight: '800', color: Colors.sacredBrown},
  sub: {marginTop: 6, color: Colors.textSecondary, lineHeight: 20},
  dateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    backgroundColor: Colors.white,
  },
  dateLabel: {fontSize: 13, fontWeight: '700', color: Colors.textSecondary},
  dateValue: {
    flex: 1,
    marginLeft: 10,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  dateChange: {fontSize: 14, fontWeight: '800', color: Colors.templeGold},
  statusBox: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  statusPublished: {
    backgroundColor: '#ECFDF5',
    borderColor: '#059669',
  },
  statusDraft: {
    backgroundColor: '#FFF7ED',
    borderColor: '#EA580C',
  },
  statusText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  statusHint: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  actionRow: {flexDirection: 'row', gap: 10, marginTop: 12},
  actionBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  publishBtn: {backgroundColor: Colors.leafGreen},
  unpublishBtn: {
    backgroundColor: Colors.white,
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
  },
  actionDisabled: {opacity: 0.45},
  actionBtnText: {color: Colors.white, fontWeight: '800', fontSize: 15},
  unpublishBtnText: {color: Colors.sacredBrown},
  center: {paddingVertical: 30, alignItems: 'center'},
  error: {color: '#B3261E', fontWeight: '700', marginTop: 16},
  empty: {
    marginTop: 20,
    color: Colors.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
  },
  card: {
    marginTop: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.white,
  },
  cardHead: {flexDirection: 'row', alignItems: 'center', marginBottom: 8},
  rankBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3E2C6',
    marginRight: 10,
  },
  rankText: {fontSize: 15, fontWeight: '800', color: Colors.sacredBrown},
  name: {flex: 1, fontSize: 17, fontWeight: '800', color: Colors.sacredBrown},
  countBox: {alignItems: 'flex-end', marginLeft: 8},
  countValue: {fontSize: 18, fontWeight: '800', color: Colors.templeGold},
  countLabel: {fontSize: 11, fontWeight: '700', color: Colors.textSecondary},
  line: {fontSize: 14, color: Colors.textPrimary, lineHeight: 21},
  lineLabel: {fontWeight: '700', color: Colors.sacredBrown},
  contactRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    marginBottom: 4,
  },
  contactBtn: {
    backgroundColor: Colors.sacredBrown,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  whatsappBtn: {backgroundColor: '#128C7E'},
  contactBtnText: {color: Colors.white, fontWeight: '800', fontSize: 12},
  note: {
    marginTop: 14,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
});
