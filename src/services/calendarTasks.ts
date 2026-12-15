import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import apiService from './apiService';
import {dueAtMsFor} from './calendarDates';
import {
  cancelTaskReminders,
  scheduleTaskReminders,
} from './calendarReminders';
import {CalendarTask, CalendarTaskInput} from './calendarTypes';
import {getToken, userScopedKey} from './session';

/**
 * Offline-first calendar tasks.
 *
 * Every change is saved on the phone FIRST and the screen reads only from the
 * phone, so everything works with no internet. Changes are queued
 * (`pending: true`) and sent to the server whenever the phone is online.
 *
 * Base keys must match the ones listed in session.ts clearSession().
 */
export const CALENDAR_TASKS_KEY = 'calendar_tasks_v1';
export const CALENDAR_CURSOR_KEY = 'calendar_sync_cursor_v1';

const MAX_PUSH_PER_SYNC = 100;
const MAX_SYNC_ROUNDS = 5;

type Listener = () => void;
const listeners = new Set<Listener>();

export const subscribeTasks = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const emit = () => {
  listeners.forEach(listener => {
    try {
      listener();
    } catch {
      // A broken screen must never stop a save.
    }
  });
};

let cache: {key: string; tasks: CalendarTask[]} | null = null;

/** One writer at a time so a sync can never overwrite a fresh edit. */
let chain: Promise<unknown> = Promise.resolve();
const locked = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
};

const loadAll = async (): Promise<CalendarTask[]> => {
  const key = await userScopedKey(CALENDAR_TASKS_KEY);
  if (cache && cache.key === key) {
    return cache.tasks;
  }
  let tasks: CalendarTask[] = [];
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    tasks = Array.isArray(parsed) ? (parsed as CalendarTask[]) : [];
  } catch {
    tasks = [];
  }
  cache = {key, tasks};
  return tasks;
};

const saveAll = async (tasks: CalendarTask[]) => {
  const key = await userScopedKey(CALENDAR_TASKS_KEY);
  cache = {key, tasks};
  try {
    await AsyncStorage.setItem(key, JSON.stringify(tasks));
  } catch (error) {
    console.warn('[calendar] could not save tasks:', error);
  }
};

const readCursor = async (): Promise<number> => {
  try {
    const key = await userScopedKey(CALENDAR_CURSOR_KEY);
    return Number(await AsyncStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};

const writeCursor = async (cursor: number) => {
  try {
    const key = await userScopedKey(CALENDAR_CURSOR_KEY);
    await AsyncStorage.setItem(key, String(cursor));
  } catch {
    // Next sync just pulls a little more.
  }
};

const newClientId = () =>
  `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

const byTime = (a: CalendarTask, b: CalendarTask) =>
  a.dueAtMs - b.dueAtMs || a.updatedAtMs - b.updatedAtMs;

/** Live (not deleted) tasks, earliest first. */
export const listTasks = async (): Promise<CalendarTask[]> => {
  const all = await loadAll();
  return all.filter(task => !task.deleted).sort(byTime);
};

export const countPendingChanges = async (): Promise<number> => {
  const all = await loadAll();
  return all.filter(task => task.pending).length;
};

const fireSync = () => {
  syncNow().catch(() => undefined);
};

export const createTask = async (
  input: CalendarTaskInput,
): Promise<{
  task: CalendarTask;
  remindersOk: boolean;
  needsExactAlarm?: boolean;
}> => {
  const result = await locked(async () => {
    const now = Date.now();
    let task: CalendarTask = {
      clientId: newClientId(),
      title: input.title.trim(),
      notes: input.notes.trim(),
      taskDate: input.taskDate,
      taskTime: input.taskTime,
      dueAtMs: dueAtMsFor(input.taskDate, input.taskTime),
      remindBeforeMin: input.remindBeforeMin,
      isDone: false,
      updatedAtMs: now,
      pending: true,
      localReminderOn: false,
    };
    const scheduled = await scheduleTaskReminders(task, true);
    task = {...task, localReminderOn: scheduled.ok};
    const all = await loadAll();
    await saveAll([...all, task]);
    return {
      task,
      remindersOk: scheduled.ok,
      needsExactAlarm: Boolean(scheduled.needsExactAlarm),
    };
  });
  emit();
  fireSync();
  return result;
};

export const updateTask = async (
  clientId: string,
  input: CalendarTaskInput,
): Promise<{
  task: CalendarTask | null;
  remindersOk: boolean;
  needsExactAlarm?: boolean;
}> => {
  const result = await locked(async () => {
    const all = await loadAll();
    const index = all.findIndex(t => t.clientId === clientId && !t.deleted);
    if (index < 0) {
      return {task: null, remindersOk: true, needsExactAlarm: false};
    }
    let task: CalendarTask = {
      ...all[index],
      title: input.title.trim(),
      notes: input.notes.trim(),
      taskDate: input.taskDate,
      taskTime: input.taskTime,
      dueAtMs: dueAtMsFor(input.taskDate, input.taskTime),
      remindBeforeMin: input.remindBeforeMin,
      updatedAtMs: Date.now(),
      pending: true,
    };
    const scheduled = await scheduleTaskReminders(task, true);
    task = {...task, localReminderOn: scheduled.ok};
    const next = [...all];
    next[index] = task;
    await saveAll(next);
    return {
      task,
      remindersOk: scheduled.ok,
      needsExactAlarm: Boolean(scheduled.needsExactAlarm),
    };
  });
  emit();
  fireSync();
  return result;
};

export const setTaskDone = async (clientId: string, isDone: boolean) => {
  await locked(async () => {
    const all = await loadAll();
    const index = all.findIndex(t => t.clientId === clientId && !t.deleted);
    if (index < 0) {
      return;
    }
    let task: CalendarTask = {
      ...all[index],
      isDone,
      updatedAtMs: Date.now(),
      pending: true,
    };
    // Done tasks stop reminding; un-doing brings the reminders back.
    const scheduled = await scheduleTaskReminders(task, false);
    task = {...task, localReminderOn: scheduled.ok};
    const next = [...all];
    next[index] = task;
    await saveAll(next);
  });
  emit();
  fireSync();
};

export const removeTask = async (clientId: string) => {
  await locked(async () => {
    const all = await loadAll();
    const index = all.findIndex(t => t.clientId === clientId);
    if (index < 0) {
      return;
    }
    await cancelTaskReminders(clientId);
    // Keep a tombstone until the server confirms, so the delete is not lost
    // when the phone is offline.
    const next = [...all];
    next[index] = {
      ...all[index],
      deleted: true,
      updatedAtMs: Date.now(),
      pending: true,
    };
    await saveAll(next);
  });
  emit();
  fireSync();
};

/**
 * Re-creates reminders for upcoming tasks. Cheap and safe to repeat: it heals
 * reminders after a reinstall, a cleared notification channel, or permission
 * granted later. If the result differs from what the server knows, the task
 * is queued so the server learns it too.
 */
export const rescheduleUpcomingReminders = async () => {
  await locked(async () => {
    const all = await loadAll();
    const now = Date.now();
    let changed = false;
    const next: CalendarTask[] = [];
    for (const task of all) {
      if (task.deleted || task.isDone || task.dueAtMs <= now) {
        next.push(task);
        continue;
      }
      const scheduled = await scheduleTaskReminders(task, false);
      if (scheduled.ok !== task.localReminderOn) {
        changed = true;
        next.push({...task, localReminderOn: scheduled.ok, pending: true});
      } else {
        next.push(task);
      }
    }
    if (changed) {
      await saveAll(next);
    }
  });
};

export type SyncResult = {ok: boolean; offline?: boolean};

let syncing: Promise<SyncResult> | null = null;
let syncAgain = false;

const isOnline = async () => {
  try {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected) && state.isInternetReachable !== false;
  } catch {
    return false;
  }
};

type ServerTask = {
  id: number;
  clientId: string;
  title: string;
  notes: string;
  taskDate: string;
  taskTime: string;
  dueAtMs: number;
  remindBeforeMin: number;
  isDone: boolean;
  isActive: boolean;
  clientUpdatedAtMs: number;
};

const runSync = async (): Promise<SyncResult> => {
  if (!(await isOnline())) {
    return {ok: false, offline: true};
  }
  if (!(await getToken())) {
    return {ok: false};
  }

  for (let round = 0; round < MAX_SYNC_ROUNDS; round += 1) {
    const snapshot = await locked(() => loadAll());
    const pushed = snapshot
      .filter(task => task.pending)
      .slice(0, MAX_PUSH_PER_SYNC);
    const since = await readCursor();

    let data: any;
    try {
      const response = await apiService.post('/calendar-tasks/sync', {
        since,
        changes: pushed.map(task => ({
          clientId: task.clientId,
          title: task.title,
          notes: task.notes,
          taskDate: task.taskDate,
          taskTime: task.taskTime,
          dueAtMs: task.dueAtMs,
          remindBeforeMin: task.remindBeforeMin,
          isDone: task.isDone,
          deleted: Boolean(task.deleted),
          localReminderOn: task.localReminderOn,
          updatedAtMs: task.updatedAtMs,
        })),
      });
      data = response.data?.data;
    } catch {
      // Offline mid-request, server asleep, etc. Changes stay queued.
      return {ok: false};
    }
    if (!data) {
      return {ok: false};
    }

    const sent = new Map(pushed.map(task => [task.clientId, task.updatedAtMs]));
    const toSchedule: CalendarTask[] = [];
    const toCancel: string[] = [];

    await locked(async () => {
      const local = await loadAll();
      const map = new Map(local.map(task => [task.clientId, task]));

      // 1) Changes the server took (or refused as invalid) leave the queue.
      sent.forEach((sentUpdatedAt, clientId) => {
        const task = map.get(clientId);
        if (!task || task.updatedAtMs !== sentUpdatedAt) {
          return; // edited again while syncing -> still queued
        }
        if (task.deleted) {
          map.delete(clientId);
        } else {
          map.set(clientId, {...task, pending: false});
        }
      });

      // 2) Apply what the server says changed (other phones, reinstall).
      const serverTasks: ServerTask[] = Array.isArray(data.tasks)
        ? data.tasks
        : [];
      serverTasks.forEach(server => {
        const existing = map.get(server.clientId);

        // A newer edit made on this phone wins and is still queued to push.
        if (
          existing &&
          existing.pending &&
          existing.updatedAtMs > Number(server.clientUpdatedAtMs)
        ) {
          return;
        }

        if (!server.isActive) {
          if (existing) {
            map.delete(server.clientId);
            toCancel.push(server.clientId);
          }
          return;
        }

        const sameVersion =
          existing &&
          !existing.pending &&
          existing.updatedAtMs === Number(server.clientUpdatedAtMs);
        if (sameVersion && existing) {
          map.set(server.clientId, {...existing, serverId: server.id});
          return;
        }

        const merged: CalendarTask = {
          clientId: server.clientId,
          serverId: server.id,
          title: server.title,
          notes: server.notes || '',
          taskDate: server.taskDate,
          taskTime: server.taskTime,
          dueAtMs: Number(server.dueAtMs),
          remindBeforeMin: Number(server.remindBeforeMin) || 0,
          isDone: Boolean(server.isDone),
          updatedAtMs: Number(server.clientUpdatedAtMs),
          pending: false,
          localReminderOn: existing?.localReminderOn ?? false,
        };
        map.set(server.clientId, merged);
        toSchedule.push(merged);
      });

      await saveAll(Array.from(map.values()));
    });

    await writeCursor(Number(data.cursor) || since);

    // This phone schedules its own reminders for tasks that came from the
    // server, so they also work offline here.
    for (const clientId of toCancel) {
      await cancelTaskReminders(clientId);
    }
    if (toSchedule.length) {
      await locked(async () => {
        const local = await loadAll();
        const map = new Map(local.map(task => [task.clientId, task]));
        for (const task of toSchedule) {
          const current = map.get(task.clientId);
          if (!current || current.updatedAtMs !== task.updatedAtMs) {
            continue;
          }
          const scheduled = await scheduleTaskReminders(current, false);
          map.set(task.clientId, {
            ...current,
            localReminderOn: scheduled.ok,
          });
        }
        await saveAll(Array.from(map.values()));
      });
    }

    emit();

    const left = (await loadAll()).filter(task => task.pending).length;
    if (left === 0 || pushed.length < MAX_PUSH_PER_SYNC) {
      return {ok: true};
    }
  }
  return {ok: true};
};

/** Push queued changes and pull new ones. Safe to call any time. */
export const syncNow = (): Promise<SyncResult> => {
  if (syncing) {
    syncAgain = true;
    return syncing;
  }
  syncing = runSync()
    .catch((): SyncResult => ({ok: false}))
    .finally(() => {
      syncing = null;
      if (syncAgain) {
        syncAgain = false;
        fireSync();
      }
    });
  return syncing;
};

/** Called on logout / session clear. */
export const resetCalendarCache = () => {
  cache = null;
  emit();
};
