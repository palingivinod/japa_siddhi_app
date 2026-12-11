import React, {useMemo, useState} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import {useLanguage} from '../../../i18n/LanguageContext';
import Colors from '../../../theme/colors';
import {
  formatPreferDateLabel,
  parsePreferDates,
  serializePreferDates,
} from '../../../utils/preferDates';
import DatePickerModal from '../../common/DatePickerModal';
import {RATE_PER_PERSON} from './AnnadanamMembersSelector';

type Props = {
  dates: string[];
  onChangeDates: (dates: string[]) => void;
  /** When set, show persons × rate × days cost breakdown. */
  persons?: number;
};

const stampOf = (selected: Date): string => {
  const month = String(selected.getMonth() + 1).padStart(2, '0');
  const day = String(selected.getDate()).padStart(2, '0');
  return `${selected.getFullYear()}-${month}-${day}`;
};

/**
 * Multi prefer-date picker for General / Japa Anna Santharpana.
 * Tap "Add day" repeatedly; chips remove a day. Shows clear day/cost math.
 */
const PreferDatesSelector = ({dates, onChangeDates, persons = 0}: Props) => {
  const {t} = useLanguage();
  const [showDate, setShowDate] = useState(false);
  const sorted = useMemo(() => parsePreferDates(dates.join(',')), [dates]);
  const days = sorted.length;
  const perDay = Math.max(0, persons) * RATE_PER_PERSON;
  const total = perDay * days;

  const addDate = (selected: Date) => {
    const next = stampOf(selected);
    onChangeDates(serializePreferDates([...sorted, next]).split(',').filter(Boolean));
    setShowDate(false);
  };

  const removeDate = (iso: string) => {
    onChangeDates(sorted.filter(d => d !== iso));
  };

  const pickerValue = sorted.length
    ? new Date(
        Number(sorted[sorted.length - 1].slice(0, 4)),
        Number(sorted[sorted.length - 1].slice(5, 7)) - 1,
        Number(sorted[sorted.length - 1].slice(8, 10)),
      )
    : new Date();

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>
        {t('preferDates') || t('preferDate') || 'Prefer dates'} *
      </Text>
      <Text style={styles.hint}>
        {t('preferDatesMultiHint') ||
          'You can select multiple days. Tap Add day for each date you want.'}
      </Text>

      <View style={styles.chipRow}>
        {sorted.length === 0 ? (
          <Text style={styles.empty}>
            {t('selectPreferDates') || t('selectDate') || 'Select dates'}
          </Text>
        ) : (
          sorted.map(iso => (
            <TouchableOpacity
              key={iso}
              style={styles.chip}
              onPress={() => removeDate(iso)}
              activeOpacity={0.85}>
              <Text style={styles.chipText}>{formatPreferDateLabel(iso)}</Text>
              <Text style={styles.chipRemove}>×</Text>
            </TouchableOpacity>
          ))
        )}
      </View>

      <TouchableOpacity
        style={styles.addBtn}
        onPress={() => setShowDate(true)}
        activeOpacity={0.85}>
        <Text style={styles.addBtnText}>
          {t('addPreferDay') || '+ ADD DAY'}
        </Text>
      </TouchableOpacity>

      {persons > 0 && days > 0 ? (
        <View style={styles.calcCard}>
          <Text style={styles.calcLine}>
            {persons} {persons === 1 ? t('personOne') : t('personMany')} × ₹
            {RATE_PER_PERSON} = ₹{perDay.toLocaleString('en-IN')}{' '}
            {t('perDay') || 'per day'}
          </Text>
          <Text style={styles.calcLine}>
            ₹{perDay.toLocaleString('en-IN')} × {days}{' '}
            {days === 1 ? t('dayOne') || 'day' : t('dayMany') || 'days'} = ₹
            {total.toLocaleString('en-IN')}
          </Text>
          <Text style={styles.calcTotal}>
            {t('totalAmount') || 'Total'}: ₹{total.toLocaleString('en-IN')}
          </Text>
        </View>
      ) : days > 0 ? (
        <Text style={styles.daysOnly}>
          {days} {days === 1 ? t('dayOne') || 'day' : t('dayMany') || 'days'}{' '}
          {t('selected') || 'selected'}
        </Text>
      ) : null}

      <DatePickerModal
        visible={showDate}
        value={pickerValue}
        minimumDate={new Date()}
        onCancel={() => setShowDate(false)}
        onConfirm={addDate}
      />
    </View>
  );
};

export default PreferDatesSelector;

const styles = StyleSheet.create({
  wrap: {marginTop: 8, marginBottom: 4},
  label: {
    marginBottom: 4,
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14.5,
  },
  hint: {
    marginBottom: 10,
    color: Colors.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    minHeight: 36,
    marginBottom: 10,
  },
  empty: {
    color: Colors.placeholder,
    fontSize: 14,
    paddingVertical: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F8F0',
    borderWidth: 1,
    borderColor: Colors.leafGreen,
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 12,
    gap: 6,
  },
  chipText: {
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 13,
  },
  chipRemove: {
    color: Colors.leafGreen,
    fontWeight: '800',
    fontSize: 16,
    lineHeight: 18,
  },
  addBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1.5,
    borderColor: Colors.sacredBrown,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: Colors.white,
  },
  addBtnText: {
    color: Colors.sacredBrown,
    fontWeight: '800',
    fontSize: 13,
  },
  calcCard: {
    marginTop: 12,
    backgroundColor: Colors.cream,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
  },
  calcLine: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.textPrimary,
    lineHeight: 20,
  },
  calcTotal: {
    marginTop: 8,
    fontSize: 15,
    fontWeight: '800',
    color: Colors.leafGreen,
  },
  daysOnly: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
});
