import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';

import {useLanguage} from '../../i18n/LanguageContext';
import {
  addDaysIso,
  defaultNewTaskTime,
  isIsoDate,
  localIsoToday,
} from '../../services/calendarDates';
import {
  listTasks,
  rescheduleUpcomingReminders,
  subscribeTasks,
  syncNow,
} from '../../services/calendarTasks';
import {CalendarTask} from '../../services/calendarTypes';
import {
  emptyPanchang,
  getPanchangForDate,
  PanchangPayload,
} from '../../services/panchang';
import {translatePanchangValue} from '../../services/panchangTerms';
import Colors from '../../theme/colors';
import ScreenLayout from '../common/ScreenLayout';
import {dayLabel, formatClock, formatHourLabel} from './calendarLabels';
import DayLotus from './DayLotus';
import {useSwipeNav} from './useSwipeNav';

const PENDING_COLOR = '#E65100';
const PENDING_BG = '#FFF1DE';
const PENDING_BORDER = '#FFD3A1';
const DONE_COLOR = '#2E7D32';
const DONE_BG = '#E6F4E8';
const DONE_BORDER = '#B9DDBE';

const HOURS = Array.from({length: 24}, (_unused, i) => i);

const pad2 = (n: number) => String(n).padStart(2, '0');

const taskHour = (task: CalendarTask) => {
  const hour = Number(String(task.taskTime).split(':')[0]);
  return Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : 0;
};

const PanchangItem = ({label, value}: {label: string; value: string}) => (
  <View style={styles.panchangItem}>
    <Text style={styles.panchangLabel}>{label}</Text>
    <Text style={styles.panchangValue}>{value}</Text>
  </View>
);

const CalendarDayScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {t, language} = useLanguage();

  const routeDate = isIsoDate(route.params?.date)
    ? route.params.date
    : localIsoToday();
  const [date, setDate] = useState<string>(routeDate);
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const today = localIsoToday();
  const isToday = date === today;

  // A different date arrives with the route (e.g. from a reminder tap).
  const lastRouteDate = useRef(routeDate);
  useEffect(() => {
    if (routeDate !== lastRouteDate.current) {
      lastRouteDate.current = routeDate;
      setDate(routeDate);
    }
  }, [routeDate]);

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

  const dayTasks = useMemo(
    () => tasks.filter(task => task.taskDate === date),
    [tasks, date],
  );

  // Upcoming summary above Panchangam: earliest time first.
  const dayTasksSorted = useMemo(
    () =>
      [...dayTasks].sort((a, b) =>
        String(a.taskTime).localeCompare(String(b.taskTime)),
      ),
    [dayTasks],
  );

  const tasksByHour = useMemo(() => {
    const map = new Map<number, CalendarTask[]>();
    dayTasks.forEach(task => {
      const hour = taskHour(task);
      const list = map.get(hour) || [];
      list.push(task);
      map.set(hour, list);
    });
    return map;
  }, [dayTasks]);

  const hasUnsynced = dayTasks.some(task => task.pending);

  // ---- Panchang (real data, cached per date by the backend) ----
  const [panchangDay, setPanchangDay] = useState<PanchangPayload | null>(null);
  useEffect(() => {
    let alive = true;
    setPanchangDay(null);
    getPanchangForDate(date, language)
      .then(data => {
        if (alive) {
          setPanchangDay(data);
        }
      })
      .catch(() => {
        if (alive) {
          setPanchangDay(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [date, language]);
  const panchangam = panchangDay ?? emptyPanchang();
  const pName = (value: string) => translatePanchangValue(value, language);

  // ---- Day stepping + swipe ----
  const fade = useRef(new Animated.Value(1)).current;
  // The page opens at the top: day tasks (if any), then Panchangam, then
  // the hour timeline below.
  const scrollRef = useRef<ScrollView>(null);
  const goTo = (iso: string) => {
    setDate(iso);
    scrollRef.current?.scrollTo({y: 0, animated: false});
    fade.setValue(0.35);
    Animated.timing(fade, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();
  };
  // Swipe left = next day, swipe right = previous day (see useSwipeNav).
  const swipeHandlers = useSwipeNav(
    () => goTo(addDaysIso(date, 1)),
    () => goTo(addDaysIso(date, -1)),
  );

  const openTask = (task: CalendarTask) =>
    navigation.navigate('CalendarTask', {date, clientId: task.clientId});

  const addAt = (time: string) =>
    navigation.navigate('CalendarTask', {date, time});

  const defaultTime = isToday ? defaultNewTaskTime() : '09:00';
  const nowHour = new Date().getHours();

  return (
    <ScreenLayout title={t('calTitle')} showBack tab="Profile" scroll={false}>
      <View style={styles.flex} {...swipeHandlers}>
        {/* Day header: arrows for tapping, swipe for gestures */}
        <View style={styles.dayHeader}>
          <TouchableOpacity
            style={styles.navButton}
            accessibilityLabel={t('calPrevDay')}
            onPress={() => goTo(addDaysIso(date, -1))}>
            <Text style={styles.navText}>‹</Text>
          </TouchableOpacity>
          <View style={styles.dayHeaderText}>
            <Text style={styles.dayTitle}>{dayLabel(date, t)}</Text>
            <Text style={styles.swipeHint}>{t('calSwipeHint')}</Text>
          </View>
          <TouchableOpacity
            style={styles.navButton}
            accessibilityLabel={t('calNextDay')}
            onPress={() => goTo(addDaysIso(date, 1))}>
            <Text style={styles.navText}>›</Text>
          </TouchableOpacity>
        </View>

        <Animated.View style={[styles.flex, {opacity: fade}]}>
          <ScrollView
            ref={scrollRef}
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {/* Tasks summary first (before Panchangam) when this day has any. */}
            {dayTasksSorted.length > 0 ? (
              <View style={styles.dayTasksCard}>
                <View style={styles.dayLotusHero}>
                  <DayLotus
                    total={dayTasksSorted.length}
                    done={dayTasksSorted.filter(task => task.isDone).length}
                    size={128}
                  />
                  <Text style={styles.dayLotusMeta}>
                    {dayTasksSorted.every(task => task.isDone)
                      ? t('calLotusBloomed')
                      : t('calLotusDone', {
                          done: dayTasksSorted.filter(task => task.isDone)
                            .length,
                          total: dayTasksSorted.length,
                        })}
                  </Text>
                </View>
                <Text style={styles.dayTasksTitle}>
                  {t('calDayTasksHeading')}
                </Text>
                {dayTasksSorted.map(task => (
                  <TouchableOpacity
                    key={task.clientId}
                    style={[
                      styles.dayTaskRow,
                      task.isDone
                        ? styles.taskCardDone
                        : styles.taskCardPending,
                    ]}
                    activeOpacity={0.75}
                    onPress={() => openTask(task)}>
                    <Text
                      style={[
                        styles.dayTaskLine,
                        task.isDone && styles.taskNameDone,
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
                ))}
              </View>
            ) : null}

            <View style={styles.panchangCard}>
              <Text style={styles.panchangTitle}>{t('calPanchangam')}</Text>
              <View style={styles.panchangGrid}>
                <PanchangItem
                  label={t('labelTithi')}
                  value={`${pName(panchangam.paksha)} ${pName(
                    panchangam.tithi,
                  )}`.trim()}
                />
                <PanchangItem
                  label={t('labelNakshatra')}
                  value={pName(panchangam.nakshatra)}
                />
                <PanchangItem
                  label={t('labelVara')}
                  value={pName(panchangam.vara)}
                />
                <PanchangItem
                  label={t('labelYoga')}
                  value={pName(panchangam.yoga)}
                />
                <PanchangItem
                  label={t('labelKarana')}
                  value={pName(panchangam.karana)}
                />
                <PanchangItem
                  label={t('labelRahuKalam')}
                  value={panchangam.rahuKalam ?? ''}
                />
                <PanchangItem
                  label={t('labelSunrise')}
                  value={panchangam.sunrise ?? ''}
                />
                <PanchangItem
                  label={t('labelSunset')}
                  value={panchangam.sunset ?? ''}
                />
              </View>
            </View>

            <View style={styles.tasksHeader}>
              <View style={styles.flex}>
                <Text style={styles.tasksTitle}>{t('calTimeline')}</Text>
                <Text style={styles.tasksCount}>
                  {dayTasks.length === 1
                    ? t('calOneTask')
                    : t('calTaskCount', {n: dayTasks.length})}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.addButton}
                onPress={() => addAt(defaultTime)}>
                <Text style={styles.addButtonText}>+ {t('calAddTask')}</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.timelineHint}>{t('calTapToAdd')}</Text>
            {hasUnsynced ? (
              <Text style={styles.syncNote}>{t('calStatusPending')}</Text>
            ) : null}

            <View style={styles.timeline}>
              {HOURS.map(hour => {
                const items = tasksByHour.get(hour) || [];
                const isNow = isToday && hour === nowHour;
                const slotTime = `${pad2(hour)}:00`;
                return (
                  <View
                    key={hour}
                    style={[styles.hourRow, isNow && styles.hourRowNow]}>
                    <Text style={[styles.hourText, isNow && styles.hourTextNow]}>
                      {formatHourLabel(hour, t, language)}
                    </Text>
                    <View style={styles.hourBody}>
                      {items.length === 0 ? (
                        <TouchableOpacity
                          style={styles.emptySlot}
                          activeOpacity={0.6}
                          accessibilityLabel={`${t('calAddTask')} ${formatHourLabel(
                            hour,
                            t,
                            language,
                          )}`}
                          onPress={() => addAt(slotTime)}
                        />
                      ) : (
                        <>
                          {items.map(task => (
                            <TouchableOpacity
                              key={task.clientId}
                              style={[
                                styles.taskCard,
                                task.isDone
                                  ? styles.taskCardDone
                                  : styles.taskCardPending,
                              ]}
                              activeOpacity={0.75}
                              onPress={() => openTask(task)}>
                              <View style={styles.taskCardTop}>
                                <Text
                                  style={[
                                    styles.taskTime,
                                    task.isDone && styles.taskTimeDone,
                                  ]}>
                                  {formatClock(task.taskTime, t, language)}
                                </Text>
                                {task.isDone ? (
                                  <Text style={styles.doneBadge}>
                                    {t('calDone')}
                                  </Text>
                                ) : null}
                              </View>
                              <Text
                                style={[
                                  styles.taskName,
                                  task.isDone && styles.taskNameDone,
                                ]}
                                numberOfLines={2}>
                                {task.title}
                              </Text>
                              {task.notes ? (
                                <Text style={styles.taskNotes} numberOfLines={1}>
                                  {task.notes}
                                </Text>
                              ) : null}
                            </TouchableOpacity>
                          ))}
                          <TouchableOpacity
                            style={styles.addMore}
                            onPress={() => addAt(slotTime)}>
                            <Text style={styles.addMoreText}>
                              + {t('calAddTask')}
                            </Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </ScreenLayout>
  );
};

export default CalendarDayScreen;

const styles = StyleSheet.create({
  flex: {flex: 1},
  scrollContent: {paddingBottom: 24},

  dayHeader: {flexDirection: 'row', alignItems: 'center', marginBottom: 10},
  dayHeaderText: {flex: 1, alignItems: 'center', paddingHorizontal: 6},
  dayTitle: {fontSize: 17, fontWeight: '800', color: Colors.sacredBrown},
  swipeHint: {
    fontSize: 10,
    color: Colors.textLight,
    marginTop: 2,
    textAlign: 'center',
  },
  navButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.iconBackground,
  },
  navText: {fontSize: 22, color: Colors.sacredBrown, fontWeight: '700'},

  dayTasksCard: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
    marginBottom: 12,
  },
  dayLotusHero: {
    alignItems: 'center',
    marginBottom: 8,
  },
  dayLotusMeta: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.leafGreen,
  },
  dayTasksTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.sacredBrown,
    marginBottom: 8,
  },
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
  dayTaskLine: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.sacredBrown,
    paddingRight: 8,
  },

  panchangCard: {
    backgroundColor: Colors.cream,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 12,
  },
  panchangTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.templeGold,
    marginBottom: 6,
  },
  panchangGrid: {flexDirection: 'row', flexWrap: 'wrap'},
  panchangItem: {width: '50%', paddingVertical: 4, paddingRight: 6},
  panchangLabel: {fontSize: 10, fontWeight: '700', color: Colors.leafGreen},
  panchangValue: {
    fontSize: 13,
    color: Colors.sacredBrown,
    fontWeight: '600',
    minHeight: 18,
  },

  tasksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
  },
  tasksTitle: {fontSize: 16, fontWeight: '800', color: Colors.sacredBrown},
  tasksCount: {fontSize: 11, color: Colors.textSecondary},
  addButton: {
    backgroundColor: Colors.templeGold,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addButtonText: {color: Colors.white, fontWeight: '800', fontSize: 13},
  timelineHint: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 6,
    marginBottom: 4,
  },
  syncNote: {fontSize: 11, color: Colors.templeGold, marginBottom: 4},

  timeline: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    marginTop: 6,
    overflow: 'hidden',
  },
  hourRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
    minHeight: 56,
  },
  hourRowNow: {backgroundColor: '#FFF6E3'},
  hourText: {
    width: 66,
    paddingTop: 10,
    paddingLeft: 10,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  hourTextNow: {color: Colors.templeGold},
  hourBody: {
    flex: 1,
    borderLeftWidth: 2,
    borderLeftColor: Colors.divider,
    padding: 6,
  },
  emptySlot: {flex: 1, minHeight: 44},

  taskCard: {
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  // Not completed = orange, completed = green.
  taskCardPending: {
    backgroundColor: PENDING_BG,
    borderColor: PENDING_BORDER,
    borderLeftColor: PENDING_COLOR,
  },
  taskCardDone: {
    backgroundColor: DONE_BG,
    borderColor: DONE_BORDER,
    borderLeftColor: DONE_COLOR,
  },
  taskCardTop: {flexDirection: 'row', alignItems: 'center'},
  taskTime: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: PENDING_COLOR,
  },
  taskTimeDone: {color: DONE_COLOR},
  doneBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: DONE_COLOR,
  },
  taskName: {fontSize: 15, fontWeight: '700', color: Colors.sacredBrown},
  taskNameDone: {textDecorationLine: 'line-through', color: DONE_COLOR},
  taskNotes: {fontSize: 12, color: Colors.textSecondary, marginTop: 2},
  addMore: {alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 2},
  addMoreText: {fontSize: 12, fontWeight: '700', color: Colors.leafGreen},
});
