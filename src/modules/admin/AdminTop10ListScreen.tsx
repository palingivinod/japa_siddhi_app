import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Colors from '../../theme/colors';
import apiService, {getApiError} from '../../services/apiService';
import {formatIsoDateLabel, topChantersReportIso} from '../../utils/istDate';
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

/** Top 10 chanters of any chosen date, with each member's details. */
const AdminTop10ListScreen = () => {
  const [date, setDate] = useState(topChantersReportIso());
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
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

  const latest = report?.latestDate || topChantersReportIso();

  return (
    <AdminScreenLayout title="Top 10 List" tab="AdminDashboard" showBack>
      <Text style={styles.heading}>Top 10 List</Text>
      <Text style={styles.sub}>
        The Top 10 chanters of the date you choose (chants from 12:00 AM to
        9:00 PM India time, same as the list members see).
      </Text>

      <TouchableOpacity
        style={styles.dateBtn}
        onPress={() => setPickerOpen(true)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Choose date">
        <Text style={styles.dateLabel}>Date</Text>
        <Text style={styles.dateValue}>{formatIsoDateLabel(date)}</Text>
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
          No chants were recorded for {formatIsoDateLabel(report.date)}.
        </Text>
      ) : null}

      {!loading && report
        ? report.members.map(member => (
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
              <Line label="Phone" value={member.mobile} />
              <Line label="City" value={member.city} />
              <Line label="Address" value={fullAddress(member)} />
            </View>
          ))
        : null}

      {!loading && report && report.members.length > 0 ? (
        <Text style={styles.note}>
          {report.source === 'saved'
            ? 'This is the saved list members saw for this date.'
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
  note: {
    marginTop: 14,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
});
