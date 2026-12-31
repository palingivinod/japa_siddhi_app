import React, {useEffect, useMemo, useState} from 'react';
import {
  Alert,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {Calendar, DateData} from 'react-native-calendars';

import Colors from '../../theme/colors';
import {translateNow} from '../../i18n';
import {formatPreferDateLabel, parsePreferDates} from '../../utils/preferDates';
import {useSheetBottomPad} from '../../utils/safeArea';

type Props = {
  visible: boolean;
  dates: string[];
  minimumDate?: string;
  /** If set, tapping a date more than N days from today shows a confirm alert. */
  confirmAfterDays?: number;
  onCancel: () => void;
  onConfirm: (dates: string[]) => void;
};

const daysBetweenIso = (fromIso: string, toIso: string): number => {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromIso);
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toIso);
  if (!a || !b) {
    return 0;
  }
  const t1 = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const t2 = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((t2 - t1) / 86400000);
};

const todayStamp = (): string => {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
};

/**
 * Bottom-sheet calendar where the devotee taps days to toggle multi-select,
 * then Done to apply. Native DateTimePicker only allows one day at a time.
 */
const MultiDateCalendarModal: React.FC<Props> = ({
  visible,
  dates,
  minimumDate,
  confirmAfterDays,
  onCancel,
  onConfirm,
}) => {
  const minDate = minimumDate || todayStamp();
  const [draft, setDraft] = useState<string[]>(() => parsePreferDates(dates));
  const sheetBottomPad = useSheetBottomPad(28);

  useEffect(() => {
    if (visible) {
      setDraft(parsePreferDates(dates));
    }
  }, [visible, dates]);

  const markedDates = useMemo(() => {
    const marks: Record<
      string,
      {
        selected: boolean;
        selectedColor: string;
        selectedTextColor: string;
      }
    > = {};
    draft.forEach(iso => {
      marks[iso] = {
        selected: true,
        selectedColor: Colors.leafGreen,
        selectedTextColor: Colors.white,
      };
    });
    return marks;
  }, [draft]);

  const toggleDay = (day: DateData) => {
    const iso = day.dateString;
    if (iso < minDate) {
      return;
    }
    if (draft.includes(iso)) {
      setDraft(prev => prev.filter(d => d !== iso));
      return;
    }
    if (confirmAfterDays && confirmAfterDays > 0) {
      const diffDays = daysBetweenIso(todayStamp(), iso);
      if (diffDays > confirmAfterDays) {
        const label = formatPreferDateLabel(iso);
        Alert.alert(
          translateNow('alertConfirmPreferDate'),
          `You are selecting ${label}, which is ${diffDays} days from today. Are you sure you want to select this date?`,
          [
            {text: 'Change Date', style: 'cancel'},
            {
              text: 'OK',
              onPress: () => {
                setDraft(prev =>
                  prev.includes(iso)
                    ? prev
                    : parsePreferDates([...prev, iso].join(',')),
                );
              },
            },
          ],
        );
        return;
      }
    }
    setDraft(prev => parsePreferDates([...prev, iso].join(',')));
  };

  if (!visible) {
    return null;
  }

  return (
    <Modal
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <TouchableOpacity
          style={styles.dismissArea}
          activeOpacity={1}
          onPress={onCancel}
        />
        <View style={[styles.sheet, {paddingBottom: sheetBottomPad}]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={onCancel} hitSlop={12}>
              <Text style={styles.cancel}>Cancel</Text>
            </TouchableOpacity>
            <Text style={styles.title}>
              {draft.length
                ? `${draft.length} day${draft.length === 1 ? '' : 's'} selected`
                : 'Select dates'}
            </Text>
            <TouchableOpacity
              onPress={() => onConfirm(draft)}
              hitSlop={12}>
              <Text style={styles.done}>Done</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>Tap dates to select or unselect</Text>
          <Calendar
            current={draft[0] || minDate}
            minDate={minDate}
            markedDates={markedDates}
            onDayPress={toggleDay}
            enableSwipeMonths
            theme={{
              backgroundColor: Colors.white,
              calendarBackground: Colors.white,
              textSectionTitleColor: Colors.textSecondary,
              selectedDayBackgroundColor: Colors.leafGreen,
              selectedDayTextColor: Colors.white,
              todayTextColor: Colors.templeGold,
              dayTextColor: Colors.sacredBrown,
              textDisabledColor: Colors.placeholder,
              arrowColor: Colors.sacredBrown,
              monthTextColor: Colors.sacredBrown,
              textDayFontWeight: '600',
              textMonthFontWeight: '800',
              textDayHeaderFontWeight: '700',
            }}
          />
        </View>
      </View>
    </Modal>
  );
};

export default MultiDateCalendarModal;

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  dismissArea: {flex: 1},
  sheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 28,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  cancel: {fontSize: 16, fontWeight: '600', color: Colors.placeholder},
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },
  done: {fontSize: 16, fontWeight: '800', color: Colors.templeGold},
  hint: {
    textAlign: 'center',
    color: Colors.textSecondary,
    fontSize: 12.5,
    marginTop: 10,
    marginBottom: 4,
  },
});
