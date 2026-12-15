import {Alert, Linking, PermissionsAndroid, Platform} from 'react-native';
import notifee, {
  AlarmType,
  AndroidImportance,
  AndroidNotificationSetting,
  TimestampTrigger,
  TriggerType,
} from '@notifee/react-native';

import {getDictionary, translate} from '../i18n';
import {
  checkAndroidPermission,
  requestAndroidPermissionSafe,
} from '../utils/safeAndroidPermission';
import {formatTime12} from './calendarDates';
import {CalendarTask} from './calendarTypes';
import {getLanguage} from './language';

/**
 * Local (offline) reminders for To Do List tasks.
 *
 * Notifee stores these on the phone and the system fires them, so they work
 * with no internet and survive app restarts. The server also sends FCM as a
 * backup (see JapaSiddhi-Backend calendarTask.reminder.service.ts).
 */

// v3: new display name ("To Do List reminders"). Android cannot rename an
// existing channel, so older channel ids are deleted below.
const CHANNEL_ID = 'calendar_task_reminders_v3';
const OLD_CHANNEL_IDS = [
  'calendar_task_reminders',
  'calendar_task_reminders_v2',
];
/** off, buzz, off, buzz (milliseconds). */
const VIBRATION_PATTERN = [0, 400, 250, 400];
const ID_PREFIX = 'cal_';
/** Never schedule a reminder that is only seconds away or already past. */
const MIN_LEAD_MS = 3000;

let channelReady = false;
let exactAlarmPrompted = false;

export type ScheduleRemindersResult = {
  ok: boolean;
  /** Android 12+: exact alarms are off; reminder may fire late or not at all. */
  needsExactAlarm?: boolean;
};

const ensureChannel = async () => {
  if (channelReady || Platform.OS !== 'android') {
    return;
  }
  for (const oldId of OLD_CHANNEL_IDS) {
    try {
      await notifee.deleteChannel(oldId);
    } catch {
      // Not created on this phone, nothing to remove.
    }
  }
  await notifee.createChannel({
    id: CHANNEL_ID,
    name: translate(getDictionary(await getLanguage()), 'calChannelName'),
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibration: true,
    vibrationPattern: VIBRATION_PATTERN,
  });
  channelReady = true;
};

const leadId = (clientId: string) => `${ID_PREFIX}${clientId}_lead`;
const dueId = (clientId: string) => `${ID_PREFIX}${clientId}_due`;

/** Android 13+ needs the notification permission; older versions do not. */
const hasPermission = async (askUser: boolean): Promise<boolean> => {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) {
    return true;
  }
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (await checkAndroidPermission(permission)) {
    return true;
  }
  if (!askUser) {
    return false;
  }
  return requestAndroidPermissionSafe(permission);
};

/** True when this phone can fire exact AlarmManager triggers. */
export const canScheduleExactAlarms = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') {
    return true;
  }
  try {
    const settings = await notifee.getNotificationSettings();
    const alarm = settings?.android?.alarm;
    // Pre-Android 12 reports NOT_SUPPORTED; treat as allowed.
    return (
      alarm === AndroidNotificationSetting.ENABLED ||
      alarm === AndroidNotificationSetting.NOT_SUPPORTED ||
      alarm == null
    );
  } catch {
    return false;
  }
};

const alarmTypeFor = async (): Promise<{
  type: AlarmType;
  needsExactAlarm: boolean;
}> => {
  if (Platform.OS !== 'android') {
    return {
      type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE,
      needsExactAlarm: false,
    };
  }
  const exact = await canScheduleExactAlarms();
  return {
    type: exact
      ? AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE
      : AlarmType.SET_AND_ALLOW_WHILE_IDLE,
    needsExactAlarm: !exact,
  };
};

/** Opens the system screen where the devotee can allow exact alarms. */
export const openExactAlarmSettings = async () => {
  try {
    await notifee.openAlarmPermissionSettings();
  } catch {
    try {
      await Linking.openSettings();
    } catch {
      // Nothing else we can do from here.
    }
  }
};

/**
 * Once per app session (when saving a task), offer to turn on exact alarms so
 * 11:30 means 11:30, not "sometime later in Doze".
 */
export const promptExactAlarmIfNeeded = async (needed: boolean) => {
  if (!needed || Platform.OS !== 'android' || exactAlarmPrompted) {
    return;
  }
  exactAlarmPrompted = true;
  const dict = getDictionary(await getLanguage());
  Alert.alert(
    translate(dict, 'calExactAlarmTitle'),
    translate(dict, 'calExactAlarmMsg'),
    [
      {text: translate(dict, 'cancel'), style: 'cancel'},
      {
        text: translate(dict, 'calExactAlarmOpen'),
        onPress: () => {
          openExactAlarmSettings().catch(() => undefined);
        },
      },
    ],
  );
};

export const cancelTaskReminders = async (clientId: string) => {
  try {
    await notifee.cancelTriggerNotifications([leadId(clientId), dueId(clientId)]);
  } catch {
    // Nothing scheduled, or notifee unavailable.
  }
};

/** Used on logout so the next devotee never sees this one's reminders. */
export const cancelAllTaskReminders = async () => {
  try {
    const ids = await notifee.getTriggerNotificationIds();
    const mine = ids.filter(id => id.startsWith(ID_PREFIX));
    if (mine.length) {
      await notifee.cancelTriggerNotifications(mine);
    }
  } catch {
    // Best effort.
  }
};

const schedule = async (
  id: string,
  timestamp: number,
  title: string,
  body: string,
  task: CalendarTask,
  kind: 'lead' | 'due',
  alarmType: AlarmType,
) => {
  const trigger: TimestampTrigger = {
    type: TriggerType.TIMESTAMP,
    timestamp,
    alarmManager: {type: alarmType},
  };
  await notifee.createTriggerNotification(
    {
      id,
      title,
      body,
      data: {
        actionType: 'CALENDAR_TASK',
        clientId: task.clientId,
        taskDate: task.taskDate,
        taskTime: task.taskTime,
        kind,
      },
      android: {
        channelId: CHANNEL_ID,
        importance: AndroidImportance.HIGH,
        vibrationPattern: VIBRATION_PATTERN,
        smallIcon: 'ic_notification',
        color: '#C17A2F',
        pressAction: {id: 'default', launchActivity: 'default'},
      },
      ios: {sound: 'default'},
    },
    trigger,
  );
};

/**
 * (Re)schedules this task's reminders from scratch. Returns ok when the phone
 * is able to show reminders (permission granted), even if every time has
 * already passed. Returns ok=false when reminders cannot be shown.
 */
export const scheduleTaskReminders = async (
  task: CalendarTask,
  askUser = false,
): Promise<ScheduleRemindersResult> => {
  try {
    await cancelTaskReminders(task.clientId);
    if (task.deleted || task.isDone) {
      return {ok: true};
    }
    const allowed = await hasPermission(askUser);
    if (!allowed) {
      return {ok: false};
    }
    await ensureChannel();

    const {type: alarmType, needsExactAlarm} = await alarmTypeFor();
    const dict = getDictionary(await getLanguage());
    const body = `${formatTime12(task.taskTime)} · ${task.title}`;
    const now = Date.now();

    if (task.remindBeforeMin > 0) {
      const leadAt = task.dueAtMs - task.remindBeforeMin * 60 * 1000;
      if (leadAt > now + MIN_LEAD_MS) {
        const n = task.remindBeforeMin;
        const leadTitle =
          n >= 1440
            ? translate(dict, 'calReminderDayTitle')
            : n >= 60 && n % 60 === 0
              ? translate(dict, 'calReminderHourTitle', {n: n / 60})
              : translate(dict, 'calReminderSoonTitle', {n});
        await schedule(
          leadId(task.clientId),
          leadAt,
          leadTitle,
          body,
          task,
          'lead',
          alarmType,
        );
      }
    }

    // "At the time" (remindBeforeMin === 0) still gets this due alarm.
    if (task.dueAtMs > now + MIN_LEAD_MS) {
      await schedule(
        dueId(task.clientId),
        task.dueAtMs,
        translate(dict, 'calReminderNowTitle'),
        body,
        task,
        'due',
        alarmType,
      );
    }
    return {ok: true, needsExactAlarm};
  } catch (error) {
    console.warn('[calendar] could not schedule reminders:', error);
    return {ok: false};
  }
};
