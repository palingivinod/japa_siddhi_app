import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {
  isIsoDate,
  localIsoToday,
  monthMatrix,
  parseIso,
} from '../../services/calendarDates';
import {
  listTasks,
  rescheduleUpcomingReminders,
  subscribeTasks,
  syncNow,
} from '../../services/calendarTasks';
import {CalendarTask} from '../../services/calendarTypes';
import Colors from '../../theme/colors';
import ScreenLayout from '../common/ScreenLayout';
import {DAY_KEYS, MONTH_KEYS, formatClock} from './calendarLabels';
import DayLotus from './DayLotus';
import {useSwipeNav} from './useSwipeNav';

const YEAR_MIN = 1;
const YEAR_MAX = 9999;
const YEAR_ITEM_WIDTH = 78;
const PENDING_COLOR = '#E65100';
const PENDING_BG = '#FFF1DE';
const PENDING_BORDER = '#FFD3A1';
const DONE_COLOR = '#2E7D32';
const DONE_BG = '#E6F4E8';
const DONE_BORDER = '#B9DDBE';
const YEARS = Array.from(
  {length: YEAR_MAX - YEAR_MIN + 1},
  (_unused, i) => YEAR_MIN + i,
);

type PickerProps = {
  visible: boolean;
  year: number;
  month: number;
  onClose: () => void;
  onPick: (year: number, month: number) => void;
};

/** Pick any year (scroll sideways) and then a month. */
const MonthYearPicker: React.FC<PickerProps> = ({
  visible,
  year,
  month,
  onClose,
  onPick,
}) => {
  const {t} = useLanguage();
  const [pickYear, setPickYear] = useState(year);
  const [yearText, setYearText] = useState(String(year));
  const [typing, setTyping] = useState(false);
  const listRef = useRef<FlatList<number>>(null);

  useEffect(() => {
    if (visible) {
      setPickYear(year);
      setYearText(String(year));
      setTyping(false);
    }
  }, [visible, year]);

  const startIndex = Math.max(0, year - YEAR_MIN - 2);

  const choose = (value: number) => {
    setPickYear(value);
    setYearText(String(value));
  };

  const onTypeYear = (raw: string) => {
    const digits = raw.replace(/[^0-9]/g, '').slice(0, 4);
    setYearText(digits);
    const value = Number(digits);
    if (digits && value >= YEAR_MIN && value <= YEAR_MAX) {
      setPickYear(value);
      listRef.current?.scrollToIndex({
        index: Math.max(0, value - YEAR_MIN - 2),
        animated: false,
      });
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <Pressable
        style={[styles.pickerBackdrop, typing && styles.pickerBackdropTop]}
        onPress={onClose}>
        {/* Inner Pressable swallows taps so only the dim area closes it. */}
        <Pressable style={styles.pickerCard} onPress={() => undefined}>
          <Text style={styles.pickerTitle}>{t('calPickMonthYear')}</Text>

          <Text style={styles.pickerLabel}>{t('calYear')}</Text>
          <FlatList
            ref={listRef}
            data={YEARS}
            horizontal
            initialNumToRender={12}
            maxToRenderPerBatch={16}
            windowSize={9}
            keyExtractor={item => String(item)}
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={startIndex}
            getItemLayout={(_data, index) => ({
              length: YEAR_ITEM_WIDTH,
              offset: YEAR_ITEM_WIDTH * index,
              index,
            })}
            renderItem={({item}) => {
              const active = item === pickYear;
              return (
                <TouchableOpacity
                  style={[styles.yearChip, active && styles.chipActive]}
                  onPress={() => choose(item)}>
                  <Text
                    style={[styles.yearChipText, active && styles.chipTextActive]}>
                    {item}
                  </Text>
                </TouchableOpacity>
              );
            }}
          />
          <Text style={styles.pickerLabel}>{t('calTypeYear')}</Text>
          <TextInput
            style={styles.yearInput}
            value={yearText}
            onChangeText={onTypeYear}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            keyboardType="number-pad"
            maxLength={4}
            returnKeyType="done"
            selectTextOnFocus
          />

          <Text style={styles.pickerLabel}>{t('calMonth')}</Text>
          <View style={styles.monthGrid}>
            {MONTH_KEYS.map((key, index) => {
              const active = pickYear === year && index + 1 === month;
              return (
                <View key={key} style={styles.monthChipWrap}>
                  <TouchableOpacity
                    style={[styles.monthChip, active && styles.chipActive]}
                    onPress={() => onPick(pickYear, index + 1)}>
                    <Text
                      style={[
                        styles.monthChipText,
                        active && styles.chipTextActive,
                      ]}>
                      {t(key)}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          <TouchableOpacity style={styles.pickerClose} onPress={onClose}>
            <Text style={styles.pickerCloseText}>{t('cancel')}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const CalendarScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t, language} = useLanguage();

  const routeDate = isIsoDate(route.params?.date) ? route.params.date : null;
  const startDate = routeDate ?? localIsoToday();

  const [selected, setSelected] = useState(startDate);
  const [view, setView] = useState(() => {
    const p = parseIso(startDate);
    return {y: p.y, m: p.m};
  });
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const [online, setOnline] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);

  const today = localIsoToday();

  const selectedTasks = useMemo(
    () =>
      tasks
        .filter(task => task.taskDate === selected)
        .sort((a, b) => String(a.taskTime).localeCompare(String(b.taskTime))),
    [tasks, selected],
  );

  const refresh = useCallback(async () => {
    setTasks(await listTasks());
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
      rescheduleUpcomingReminders()
        .catch(() => undefined)
        .then(() => syncNow())
        .catch(() => undefined);
    }, [refresh]),
  );

  useEffect(
    () => subscribeTasks(() => refresh().catch(() => undefined)),
    [refresh],
  );

  // Back online -> push queued changes and pull new ones.
  useEffect(() => {
    return NetInfo.addEventListener(state => {
      const isOnline =
        Boolean(state.isConnected) && state.isInternetReachable !== false;
      setOnline(isOnline);
      if (isOnline) {
        syncNow().catch(() => undefined);
      }
    });
  }, []);

  const lastRouteDate = useRef<string | null>(null);
  useEffect(() => {
    if (routeDate && routeDate !== lastRouteDate.current) {
      lastRouteDate.current = routeDate;
      setSelected(routeDate);
      const p = parseIso(routeDate);
      setView({y: p.y, m: p.m});
    }
  }, [routeDate]);

  const changeMonth = (delta: number) =>
    setView(current => {
      const index = current.y * 12 + (current.m - 1) + delta;
      const y = Math.floor(index / 12);
      if (y < YEAR_MIN || y > YEAR_MAX) {
        return current;
      }
      return {y, m: (index % 12) + 1};
    });

  const changeYear = (delta: number) =>
    setView(current => {
      const y = current.y + delta;
      return y < YEAR_MIN || y > YEAR_MAX ? current : {y, m: current.m};
    });

  // Swipe left = next month, swipe right = previous month (see useSwipeNav).
  const swipeHandlers = useSwipeNav(
    () => changeMonth(1),
    () => changeMonth(-1),
  );

  const cells = useMemo(() => monthMatrix(view.y, view.m), [view]);

  // Per day: how many tasks, and how many are still not completed.
  const statsByDate = useMemo(() => {
    const map = new Map<string, {count: number; open: number}>();
    tasks.forEach(task => {
      const current = map.get(task.taskDate) || {count: 0, open: 0};
      current.count += 1;
      if (!task.isDone) {
        current.open += 1;
      }
      map.set(task.taskDate, current);
    });
    return map;
  }, [tasks]);

  const openDay = (iso: string) => {
    const parsed = parseIso(iso);
    if (!isIsoDate(iso) || parsed.y < YEAR_MIN || parsed.y > YEAR_MAX) {
      return; // grey filler cells just outside the supported years
    }
    setSelected(iso);
    // Keep the month view on the tapped day (including adjacent-month cells).
    if (parsed.y !== view.y || parsed.m !== view.m) {
      setView({y: parsed.y, m: parsed.m});
    }
    // Same as before: open that day's timeline (add task, Panchangam, hours).
    navigation.navigate('CalendarDay', {date: iso});
  };

  const openTask = (task: CalendarTask) =>
    navigation.navigate('CalendarTask', {
      date: task.taskDate,
      clientId: task.clientId,
    });

  const openDayView = () =>
    navigation.navigate('CalendarDay', {date: selected});

  const addTask = () =>
    navigation.navigate('CalendarTask', {date: selected});

  const goToToday = () => {
    const p = parseIso(today);
    setView({y: p.y, m: p.m});
    setSelected(today);
  };

  return (
    <ScreenLayout title={t('calTitle')} showBack tab="Profile" scroll={false}>
      {/* The whole page listens for the month swipe, not just the grid. */}
      <View style={styles.swipeArea} {...swipeHandlers}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.pageContent}>
      {!online ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{t('calOfflineNote')}</Text>
        </View>
      ) : null}

      <View style={styles.monthCard}>
        <View style={styles.monthHeader}>
          <TouchableOpacity
            style={styles.navButton}
            accessibilityLabel={t('calPrevYear')}
            onPress={() => changeYear(-1)}>
            <Text style={styles.navText}>«</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.navButton}
            accessibilityLabel={t('calPrevMonth')}
            onPress={() => changeMonth(-1)}>
            <Text style={styles.navText}>‹</Text>
          </TouchableOpacity>

          {/* Tap the title to pick any month and year. */}
          <TouchableOpacity
            style={styles.monthTitleWrap}
            accessibilityLabel={t('calPickMonthYear')}
            onPress={() => setPickerOpen(true)}>
            <View style={styles.monthTitlePill}>
              <Text style={styles.monthTitle}>
                {t(MONTH_KEYS[view.m - 1])} {view.y}
              </Text>
              <Text style={styles.monthTitleCaret}>▼</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.navButton}
            accessibilityLabel={t('calNextMonth')}
            onPress={() => changeMonth(1)}>
            <Text style={styles.navText}>›</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.navButton}
            accessibilityLabel={t('calNextYear')}
            onPress={() => changeYear(1)}>
            <Text style={styles.navText}>»</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.weekRow}>
          {DAY_KEYS.map(key => (
            <Text key={key} style={styles.weekDay}>
              {t(key)}
            </Text>
          ))}
        </View>

        <View style={styles.grid}>
          {cells.map(cell => {
            const isSelected = cell.iso === selected;
            const isToday = cell.iso === today;
            const stats = statsByDate.get(cell.iso);
            const count = stats ? stats.count : 0;
            const doneCount = stats ? stats.count - stats.open : 0;
            return (
              <TouchableOpacity
                key={cell.iso}
                style={styles.cellWrap}
                activeOpacity={0.7}
                onPress={() => openDay(cell.iso)}>
                <View
                  style={[
                    styles.cell,
                    isToday && styles.cellToday,
                    isSelected && styles.cellSelected,
                  ]}>
                  <Text
                    style={[
                      styles.cellText,
                      !cell.inMonth && styles.cellTextMuted,
                      isSelected && styles.cellTextSelected,
                    ]}>
                    {cell.day}
                  </Text>
                  {count > 0 ? (
                    <View style={styles.cellLotus}>
                      <DayLotus
                        total={count}
                        done={doneCount}
                        size={16}
                        onGold={isSelected}
                      />
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity style={styles.todayButton} onPress={goToToday}>
          <Text style={styles.todayButtonText}>{t('calToday')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.dayTasksCard}>
        <View style={styles.dayTasksHeader}>
          <View style={styles.dayLotusHead}>
            {selectedTasks.length > 0 ? (
              <DayLotus
                total={selectedTasks.length}
                done={selectedTasks.filter(task => task.isDone).length}
                size={44}
              />
            ) : null}
            <View style={styles.dayLotusCopy}>
              <Text style={styles.dayTasksTitle}>{t('calDayTasksHeading')}</Text>
              {selectedTasks.length > 0 ? (
                <Text style={styles.dayLotusMeta}>
                  {selectedTasks.every(task => task.isDone)
                    ? t('calLotusBloomed')
                    : t('calLotusDone', {
                        done: selectedTasks.filter(task => task.isDone).length,
                        total: selectedTasks.length,
                      })}
                </Text>
              ) : null}
            </View>
          </View>
          <TouchableOpacity style={styles.addChip} onPress={addTask}>
            <Text style={styles.addChipText}>{t('calAddTask')}</Text>
          </TouchableOpacity>
        </View>

        {selectedTasks.length > 0 ? (
          selectedTasks.map(task => (
            <TouchableOpacity
              key={task.clientId}
              style={[
                styles.dayTaskRow,
                task.isDone ? styles.taskRowDone : styles.taskRowPending,
              ]}
              activeOpacity={0.75}
              onPress={() => openTask(task)}>
              <Text
                style={[
                  styles.dayTaskLine,
                  task.isDone && styles.dayTaskLineDone,
                ]}>
                {t('calTaskForTime', {
                  title: task.title,
                  time: formatClock(task.taskTime, t, language),
                })}
              </Text>
              {task.isDone ? (
                <Text style={styles.doneBadge}>{t('calDone')}</Text>
              ) : null}
            </TouchableOpacity>
          ))
        ) : (
          <Text style={styles.emptyTasks}>{t('calNoTasks')}</Text>
        )}

        <TouchableOpacity style={styles.openDayBtn} onPress={openDayView}>
          <Text style={styles.openDayBtnText}>
            {t('calPanchangam')} · {t('calTimeline')}
          </Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.hint}>{t('calSwipeMonthHint')}</Text>
        </ScrollView>
      </View>

      <MonthYearPicker
        visible={pickerOpen}
        year={view.y}
        month={view.m}
        onClose={() => setPickerOpen(false)}
        onPick={(y, m) => {
          setView({y, m});
          setPickerOpen(false);
        }}
      />
    </ScreenLayout>
  );
};

export default CalendarScreen;

const styles = StyleSheet.create({
  swipeArea: {flex: 1},
  pageContent: {paddingBottom: 24},
  banner: {
    backgroundColor: '#FFF1D6',
    borderColor: Colors.gold,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  bannerText: {color: Colors.sacredBrown, fontSize: 12, lineHeight: 17},

  monthCard: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 10,
    marginBottom: 12,
  },
  monthHeader: {flexDirection: 'row', alignItems: 'center', marginBottom: 8},
  navButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.iconBackground,
  },
  navText: {fontSize: 20, color: Colors.sacredBrown, fontWeight: '700'},
  monthTitleWrap: {flex: 1, alignItems: 'center'},
  monthTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.cream,
  },
  monthTitle: {fontSize: 15, fontWeight: '800', color: Colors.sacredBrown},
  monthTitleCaret: {fontSize: 9, color: Colors.templeGold, marginLeft: 6},
  weekRow: {flexDirection: 'row', marginBottom: 4},
  weekDay: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  grid: {flexDirection: 'row', flexWrap: 'wrap'},
  cellWrap: {width: '14.2857%', alignItems: 'center', paddingVertical: 2},
  cell: {
    width: 40,
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cellLotus: {marginTop: 1},
  cellToday: {borderColor: Colors.templeGold},
  cellSelected: {backgroundColor: Colors.templeGold, borderColor: Colors.templeGold},
  cellText: {fontSize: 14, fontWeight: '600', color: Colors.sacredBrown},
  cellTextMuted: {color: Colors.textLight, fontWeight: '400'},
  cellTextSelected: {color: Colors.white, fontWeight: '800'},
  cellDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginTop: 2,
    backgroundColor: Colors.leafGreen,
  },
  // Orange = something still to do that day, green = everything completed.
  cellDotOpen: {backgroundColor: '#E65100'},
  cellDotDone: {backgroundColor: '#2E7D32'},
  cellDotSelected: {backgroundColor: Colors.white},
  todayButton: {
    alignSelf: 'center',
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: Colors.iconBackground,
  },
  todayButtonText: {color: Colors.sacredBrown, fontWeight: '700', fontSize: 12},
  hint: {
    fontSize: 12,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: 12,
    marginTop: 4,
  },

  dayTasksCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
    marginBottom: 8,
  },
  dayTasksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  dayLotusHead: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 8,
  },
  dayLotusCopy: {flex: 1, paddingLeft: 8},
  dayTasksTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
  },
  dayLotusMeta: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  addChip: {
    backgroundColor: Colors.templeGold,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  addChipText: {color: Colors.white, fontWeight: '800', fontSize: 12},
  dayTaskRow: {
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 4,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  taskRowPending: {
    backgroundColor: PENDING_BG,
    borderColor: PENDING_BORDER,
    borderLeftColor: PENDING_COLOR,
  },
  taskRowDone: {
    backgroundColor: DONE_BG,
    borderColor: DONE_BORDER,
    borderLeftColor: DONE_COLOR,
  },
  dayTaskLine: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
    paddingRight: 8,
  },
  dayTaskLineDone: {
    textDecorationLine: 'line-through',
    color: DONE_COLOR,
  },
  doneBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: DONE_COLOR,
  },
  emptyTasks: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 18,
    marginBottom: 8,
  },
  openDayBtn: {
    alignSelf: 'stretch',
    marginTop: 2,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: Colors.cream,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
  },
  openDayBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.sacredBrown,
  },

  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  // While the number keyboard is open the card sits at the top, so the
  // keyboard never covers the year or month choices.
  pickerBackdropTop: {justifyContent: 'flex-start', paddingTop: 48},
  yearInput: {
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    fontWeight: '700',
    color: Colors.sacredBrown,
    backgroundColor: Colors.inputBackground,
  },
  pickerCard: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: 16,
  },
  pickerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 4,
  },
  pickerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.leafGreen,
    marginTop: 12,
    marginBottom: 6,
  },
  yearChip: {
    width: YEAR_ITEM_WIDTH - 8,
    marginRight: 8,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    backgroundColor: Colors.white,
  },
  yearChipText: {fontSize: 14, fontWeight: '700', color: Colors.sacredBrown},
  monthGrid: {flexDirection: 'row', flexWrap: 'wrap'},
  monthChipWrap: {width: '33.3333%', padding: 4},
  monthChip: {
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.inputBorder,
    backgroundColor: Colors.white,
  },
  monthChipText: {fontSize: 14, fontWeight: '700', color: Colors.sacredBrown},
  chipActive: {backgroundColor: Colors.templeGold, borderColor: Colors.templeGold},
  chipTextActive: {color: Colors.white},
  pickerClose: {alignSelf: 'center', marginTop: 12, padding: 8},
  pickerCloseText: {color: Colors.sacredBrown, fontWeight: '700'},
});
