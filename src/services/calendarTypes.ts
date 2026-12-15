/**
 * One task on the devotee's calendar. Lives on the phone first (works with no
 * internet) and is copied to the server whenever the phone is online.
 */
export type CalendarTask = {
  /** Generated on the phone; the stable id shared with the server. */
  clientId: string;
  /** Server row id once the task has reached the server. */
  serverId?: number;
  title: string;
  notes: string;
  /** Calendar day, YYYY-MM-DD. */
  taskDate: string;
  /** 24-hour time, HH:mm. */
  taskTime: string;
  /** The task time as epoch ms in the phone's own timezone. */
  dueAtMs: number;
  /** 0 = only at the task time. */
  remindBeforeMin: number;
  isDone: boolean;
  /** Tombstone: deleted on the phone, waiting to tell the server. */
  deleted?: boolean;
  /** Last local edit; the server keeps the newest edit per task. */
  updatedAtMs: number;
  /** True while this change has not reached the server yet. */
  pending: boolean;
  /** True when this phone scheduled its own (offline) reminders. */
  localReminderOn: boolean;
};

export type CalendarTaskInput = {
  title: string;
  notes: string;
  taskDate: string;
  taskTime: string;
  remindBeforeMin: number;
};

/** Lead times offered when adding a task, in minutes. */
export const REMIND_BEFORE_OPTIONS = [0, 5, 15, 30, 60, 1440] as const;
