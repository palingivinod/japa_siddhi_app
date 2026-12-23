import React, {useMemo, useState} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

import {useLanguage} from '../../../i18n/LanguageContext';
import Colors from '../../../theme/colors';
import {
  formatPreferDateLabel,
  parsePreferDates,
  serializePreferDates,
} from '../../../utils/preferDates';
import MultiDateCalendarModal from '../../common/MultiDateCalendarModal';
import {RATE_PER_PERSON} from './AnnadanamMembersSelector';

type Props = {
  dates: string[];
  onChangeDates: (dates: string[]) => void;
  /** When set, show persons × rate × days cost breakdown. */
  persons?: number;
};

/**
 * Multi prefer-date picker for General / Japa Anna Santharpana.
 * Opens a calendar; devotee taps multiple days, then Done.
 */
const PreferDatesSelector = ({dates, onChangeDates, persons = 0}: Props) => {
  const {t} = useLanguage();
  const [showCalendar, setShowCalendar] = useState(false);
  const sorted = useMemo(() => parsePreferDates(dates.join(',')), [dates]);
  const days = sorted.length;
  const perDay = Math.max(0, persons) * RATE_PER_PERSON;
  const total = perDay * days;

  const removeDate = (iso: string) => {
    onChangeDates(sorted.filter(d => d !== iso));
  };

  const applyDates = (next: string[]) => {
    onChangeDates(serializePreferDates(next).split(',').filter(Boolean));
    setShowCalendar(false);
  };

  const summary =
    sorted.length === 0
      ? t('selectPreferDates') || t('selectDate') || 'Select prefer dates'
      : sorted.map(formatPreferDateLabel).join(', ');

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>
        {t('preferDates') || t('preferDate') || 'Prefer dates'} *
      </Text>
      <Text style={styles.hint}>
        {t('preferDatesMultiHint') ||
          'Tap to open the calendar and select one or more dates.'}
      </Text>

      <TouchableOpacity
        style={styles.field}
        onPress={() => setShowCalendar(true)}
        activeOpacity={0.85}>
        <Text
          style={[styles.fieldText, sorted.length === 0 && styles.fieldPlaceholder]}
          numberOfLines={3}>
          {summary}
        </Text>
        <Text style={styles.fieldChevron}>▾</Text>
      </TouchableOpacity>

      {sorted.length > 0 ? (
        <View style={styles.chipRow}>
          {sorted.map(iso => (
            <TouchableOpacity
              key={iso}
              style={styles.chip}
              onPress={() => removeDate(iso)}
              activeOpacity={0.85}>
              <Text style={styles.chipText}>{formatPreferDateLabel(iso)}</Text>
              <Text style={styles.chipRemove}>×</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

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

      <MultiDateCalendarModal
        visible={showCalendar}
        dates={sorted}
        confirmAfterDays={30}
        onCancel={() => setShowCalendar(false)}
        onConfirm={applyDates}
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
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 48,
  },
  fieldText: {
    flex: 1,
    color: Colors.sacredBrown,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 20,
  },
  fieldPlaceholder: {
    color: Colors.placeholder,
    fontWeight: '600',
  },
  fieldChevron: {
    marginLeft: 8,
    color: Colors.sacredBrown,
    fontSize: 16,
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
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
