import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Alert,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import {useNavigation, useRoute} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {
  dateFromHhmm,
  defaultNewTaskTime,
  hhmmFromDate,
  isIsoDate,
  localIsoToday,
  parseIso,
  toIso,
} from '../../services/calendarDates';
import {promptExactAlarmIfNeeded} from '../../services/calendarReminders';
import {
  createTask,
  listTasks,
  removeTask,
  setTaskDone,
  subscribeTasks,
  updateTask,
} from '../../services/calendarTasks';
import {
  CalendarTask,
  REMIND_BEFORE_OPTIONS,
} from '../../services/calendarTypes';
import Colors from '../../theme/colors';
import ScreenLayout from '../common/ScreenLayout';
import {dayLabel, formatClock, remindLabel} from './calendarLabels';

/**
 * One screen for adding a task and for opening/editing an existing one.
 * It is a normal full screen (not a popup), so the form scrolls above the
 * keyboard instead of being covered by it.
 */
const CalendarTaskScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t, language} = useLanguage();

  const clientId: string | undefined = route.params?.clientId;
  const routeDate = isIsoDate(route.params?.date)
    ? route.params.date
    : localIsoToday();
  const routeTime: string | undefined = /^\d{2}:\d{2}$/.test(
    String(route.params?.time ?? ''),
  )
    ? route.params.time
    : undefined;
  const isEdit = Boolean(clientId);

  const [task, setTask] = useState<CalendarTask | null>(null);
  const [missing, setMissing] = useState(false);
  const [ready, setReady] = useState(!isEdit);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(routeDate);
  const [time, setTime] = useState(routeTime ?? defaultNewTaskTime());
  const [remind, setRemind] = useState<number>(15);
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);
  const [busy, setBusy] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Form fields are filled once; later sync updates only refresh the status.
  const filled = useRef(false);
  const load = useCallback(async () => {
    if (!clientId) {
      return;
    }
    const found = (await listTasks()).find(item => item.clientId === clientId);
    if (!found) {
      setMissing(true);
      setTask(null);
      setReady(true);
      return;
    }
    setMissing(false);
    setTask(found);
    if (!filled.current) {
      filled.current = true;
      setTitle(found.title);
      setNotes(found.notes);
      setDate(found.taskDate);
      setTime(found.taskTime);
      setRemind(found.remindBeforeMin);
    }
    setReady(true);
  }, [clientId]);

  useEffect(() => {
    load().catch(() => undefined);
    return subscribeTasks(() => load().catch(() => undefined));
  }, [load]);

  // Extra scroll room while the keyboard is open, so every field and the Save
  // button can be scrolled above it.
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e =>
      setKeyboardHeight(e.endCoordinates?.height ?? 0),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setKeyboardHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const onPickDateTime = (event: DateTimePickerEvent, picked?: Date) => {
    const kind = picker;
    setPicker(null);
    if (event.type !== 'set' || !picked) {
      return;
    }
    if (kind === 'time') {
      setTime(hhmmFromDate(picked));
    } else if (kind === 'date') {
      setDate(toIso(picked.getFullYear(), picked.getMonth() + 1, picked.getDate()));
    }
  };

  const dateAsDate = () => {
    const p = parseIso(date);
    return new Date(p.y, p.m - 1, p.d, 12, 0, 0, 0);
  };

  const save = async () => {
    if (!title.trim()) {
      Alert.alert(t('alertTaskNameRequired'), t('calTitleRequired'));
      return;
    }
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const input = {
        title,
        notes,
        taskDate: date,
        taskTime: time,
        remindBeforeMin: remind,
      };
      const result =
        isEdit && clientId
          ? await updateTask(clientId, input)
          : await createTask(input);
      navigation.goBack();
      if (!result.remindersOk) {
        Alert.alert(t('alertReminderPermission'), t('calReminderPermission'));
      } else if (result.needsExactAlarm) {
        // After leave so the settings prompt is not dropped with this screen.
        setTimeout(() => {
          promptExactAlarmIfNeeded(true).catch(() => undefined);
        }, 350);
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleDone = async () => {
    if (!task || busy) {
      return;
    }
    setBusy(true);
    try {
      await setTaskDone(task.clientId, !task.isDone);
      navigation.goBack();
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    if (!task) {
      return;
    }
    Alert.alert(t('calDeleteTitle'), t('calDeleteMsg'), [
      {text: t('cancel'), style: 'cancel'},
      {
        text: t('delete'),
        style: 'destructive',
        onPress: () => {
          removeTask(task.clientId).catch(() => undefined);
          navigation.goBack();
        },
      },
    ]);
  };

  const heading = isEdit ? t('calEditTask') : t('calAddTask');

  if (isEdit && ready && missing) {
    return (
      <ScreenLayout title={heading} showBack>
        <Text style={styles.missing}>{t('calTaskMissing')}</Text>
        <TouchableOpacity
          style={[styles.button, styles.secondary]}
          onPress={() => navigation.goBack()}>
          <Text style={styles.secondaryText}>{t('back')}</Text>
        </TouchableOpacity>
      </ScreenLayout>
    );
  }

  return (
    <ScreenLayout title={heading} showBack>
      <View style={styles.card}>
        {isEdit && task ? (
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusDot,
                task.pending ? styles.dotPending : styles.dotSynced,
              ]}
            />
            <Text style={styles.statusText}>
              {task.pending ? t('calStatusPending') : t('calStatusSynced')}
            </Text>
          </View>
        ) : null}

        <Text style={styles.fieldLabelFirst}>{t('calTaskName')}</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder={t('calTaskNameHint')}
          placeholderTextColor={Colors.placeholder}
          maxLength={160}
          autoFocus={!isEdit}
          returnKeyType="next"
        />

        <View style={styles.row2}>
          <View style={styles.col}>
            <Text style={styles.fieldLabel}>{t('calTaskDate')}</Text>
            <TouchableOpacity
              style={styles.pickButton}
              onPress={() => {
                Keyboard.dismiss();
                setPicker('date');
              }}>
              <Text style={styles.pickText} numberOfLines={1}>
                {dayLabel(date, t)}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={styles.colGap} />
          <View style={styles.colSmall}>
            <Text style={styles.fieldLabel}>{t('calTaskTime')}</Text>
            <TouchableOpacity
              style={styles.pickButton}
              onPress={() => {
                Keyboard.dismiss();
                setPicker('time');
              }}>
              <Text style={styles.pickText}>{formatClock(time, t, language)}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {picker ? (
          <DateTimePicker
            value={picker === 'time' ? dateFromHhmm(time) : dateAsDate()}
            mode={picker}
            is24Hour={false}
            display={Platform.OS === 'android' ? 'default' : 'spinner'}
            onChange={onPickDateTime}
          />
        ) : null}

        <Text style={styles.fieldLabel}>{t('calRemindMe')}</Text>
        <View style={styles.chipRow}>
          {REMIND_BEFORE_OPTIONS.map(option => {
            const active = option === remind;
            return (
              <TouchableOpacity
                key={option}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setRemind(option)}>
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {remindLabel(option, t)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.fieldLabel}>{t('calTaskNotes')}</Text>
        <TextInput
          style={[styles.input, styles.inputMultiline]}
          value={notes}
          onChangeText={setNotes}
          placeholderTextColor={Colors.placeholder}
          multiline
          maxLength={500}
        />

        <TouchableOpacity
          style={[styles.button, styles.primary]}
          onPress={save}
          disabled={busy}>
          <Text style={styles.primaryText}>{t('calSaveTask')}</Text>
        </TouchableOpacity>

        {isEdit && task ? (
          <>
            <TouchableOpacity
              style={[styles.button, styles.secondary]}
              onPress={toggleDone}
              disabled={busy}>
              <Text style={styles.secondaryText}>
                {task.isDone ? t('calMarkUndone') : t('calMarkDone')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.danger]}
              onPress={confirmDelete}
              disabled={busy}>
              <Text style={styles.dangerText}>{t('calDeleteTask')}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity
            style={[styles.button, styles.secondary]}
            onPress={() => navigation.goBack()}>
            <Text style={styles.secondaryText}>{t('cancel')}</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={{height: keyboardHeight}} />
    </ScreenLayout>
  );
};

export default CalendarTaskScreen;

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  statusRow: {flexDirection: 'row', alignItems: 'center', marginBottom: 10},
  statusDot: {width: 9, height: 9, borderRadius: 5, marginRight: 8},
  dotPending: {backgroundColor: Colors.templeGold},
  dotSynced: {backgroundColor: Colors.leafGreen},
  statusText: {flex: 1, fontSize: 12, color: Colors.textSecondary},

  fieldLabelFirst: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
    marginBottom: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
    marginTop: 14,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.sacredBrown,
    backgroundColor: Colors.inputBackground,
  },
  inputMultiline: {minHeight: 80, textAlignVertical: 'top'},

  row2: {flexDirection: 'row'},
  col: {flex: 1.5},
  colSmall: {flex: 1},
  colGap: {width: 10},
  pickButton: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: Colors.inputBackground,
  },
  pickText: {fontSize: 14, fontWeight: '700', color: Colors.sacredBrown},

  chipRow: {flexDirection: 'row', flexWrap: 'wrap'},
  chip: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
    marginBottom: 8,
    backgroundColor: Colors.white,
  },
  chipActive: {backgroundColor: Colors.templeGold, borderColor: Colors.templeGold},
  chipText: {fontSize: 12, color: Colors.sacredBrown, fontWeight: '600'},
  chipTextActive: {color: Colors.white, fontWeight: '800'},

  button: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  primary: {backgroundColor: Colors.templeGold, marginTop: 20},
  primaryText: {color: Colors.white, fontWeight: '800', fontSize: 15},
  secondary: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    backgroundColor: Colors.white,
  },
  secondaryText: {color: Colors.sacredBrown, fontWeight: '700', fontSize: 14},
  danger: {
    borderWidth: 1,
    borderColor: '#D32F2F',
    backgroundColor: Colors.white,
  },
  dangerText: {color: '#D32F2F', fontWeight: '800', fontSize: 14},
  missing: {
    color: Colors.textSecondary,
    fontSize: 14,
    paddingVertical: 20,
    textAlign: 'center',
  },
});
