import mysql from '../../database/mysql';
import {isMinuteSchedulerLeader} from '../../database/minuteSchedulerLeader';
import {ensureCalendarTaskTable} from './calendarTask.repository';

/**
 * Online reminders for calendar tasks.
 *
 * The phone schedules its own local (exact) notifications for offline use.
 * This FCM sweep is the online backup so a missed local alarm still reaches
 * the devotee. Default is always-on; set CALENDAR_TASK_PUSH_MODE=fallback to
 * only push when the phone reported localReminderOn=0.
 */

const SWEEP_EVERY_MS = 60 * 1000;
/** A due reminder older than this is stale and is dropped, not sent late. */
const DUE_GRACE_MS = 30 * 60 * 1000;

/** Default always. Use "fallback" to skip tasks that already have local alarms. */
const pushAlways = () => {
  const mode = String(process.env.CALENDAR_TASK_PUSH_MODE || 'always')
    .trim()
    .toLowerCase();
  return mode !== 'fallback' && mode !== 'local-only';
};

type DueRow = {
  id: number;
  userId: number;
  clientId: string;
  title: string;
  taskDate: string;
  taskTime: string;
  dueAtMs: number;
  remindBeforeMin: number;
  pushLeadSent: number;
  pushDueSent: number;
  fcmToken: string;
};

const claim = async (id: number, kind: 'lead' | 'due'): Promise<boolean> => {
  const sql =
    kind === 'due'
      ? 'UPDATE calendar_tasks SET push_due_sent = 1, push_lead_sent = 1 WHERE id = ? AND push_due_sent = 0'
      : 'UPDATE calendar_tasks SET push_lead_sent = 1 WHERE id = ? AND push_lead_sent = 0';
  try {
    const res = await mysql.query<any>(sql, [id]);
    return Number(res?.affectedRows ?? res?.rowCount ?? 1) > 0;
  } catch (error) {
    console.warn('[calendarTask] claim failed', id, error);
    return false;
  }
};

export const flushCalendarTaskReminders = async () => {
  await ensureCalendarTaskTable();
  const now = Date.now();

  const rows = await mysql.query<any[]>(
    `
    SELECT
      t.id AS id,
      t.user_id AS userId,
      t.client_id AS clientId,
      t.title AS title,
      t.task_date AS taskDate,
      t.task_time AS taskTime,
      t.due_at_ms AS dueAtMs,
      t.remind_before_min AS remindBeforeMin,
      t.push_lead_sent AS pushLeadSent,
      t.push_due_sent AS pushDueSent,
      u.fcm_token AS fcmToken,
      us.language_code AS languageCode
    FROM calendar_tasks t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN user_settings us ON us.user_id = t.user_id
    WHERE t.is_active = 1
      AND t.is_done = 0
      AND u.deleted_at IS NULL
      AND u.fcm_token IS NOT NULL
      AND u.fcm_token <> ''
      ${pushAlways() ? '' : 'AND t.local_reminder_on = 0'}
      AND NOT EXISTS (
        SELECT 1 FROM user_settings s
        WHERE s.user_id = t.user_id AND s.notifications_on = 0
      )
      AND (
        (t.push_lead_sent = 0 AND t.remind_before_min > 0
          AND t.due_at_ms - (t.remind_before_min * 60000) <= ?
          AND t.due_at_ms > ?)
        OR
        (t.push_due_sent = 0 AND t.due_at_ms <= ? AND t.due_at_ms >= ?)
      )
    LIMIT 200
    `,
    [now, now, now, now - DUE_GRACE_MS],
  );

  if (!rows?.length) {
    return {sent: 0};
  }

  const {sendPushToTokens} = await import('../admin/adminNotification.service');
  let sent = 0;

  for (const raw of rows) {
    const row: DueRow = {
      id: Number(raw.id),
      userId: Number(raw.userId),
      clientId: String(raw.clientId),
      title: String(raw.title || 'Task'),
      taskDate: String(raw.taskDate || ''),
      taskTime: String(raw.taskTime || ''),
      dueAtMs: Number(raw.dueAtMs) || 0,
      remindBeforeMin: Number(raw.remindBeforeMin) || 0,
      pushLeadSent: Number(raw.pushLeadSent) || 0,
      pushDueSent: Number(raw.pushDueSent) || 0,
      fcmToken: String(raw.fcmToken || '').trim(),
    };
    const languageCode = String(raw.languageCode || 'en').toLowerCase();
    if (!row.fcmToken) {
      continue;
    }

    const kind: 'lead' | 'due' = row.dueAtMs <= now ? 'due' : 'lead';
    // Atomic claim so two server instances never send the same reminder.
    if (!(await claim(row.id, kind))) {
      continue;
    }

    const minutesLeft = Math.max(1, Math.round((row.dueAtMs - now) / 60000));
    const telugu = languageCode === 'te';
    const title =
      kind === 'due'
        ? telugu
          ? 'పని సమయం అయింది'
          : 'Task due now'
        : telugu
        ? ` నిమిషాల్లో పని`
        : `Task in ${minutesLeft} min`;
    const body = `${row.taskTime} · ${row.title}`;

    try {
      // Quiet hours do not apply: the devotee chose this time themselves.
      const result = await sendPushToTokens(
        [row.fcmToken],
        title,
        body,
        'CALENDAR_TASK',
        {
          actionId: String(row.id),
          clientId: row.clientId,
          taskDate: row.taskDate,
          taskTime: row.taskTime,
          kind,
        },
        true,
      );
      if (Number(result?.pushSent || 0) > 0) {
        sent += 1;
      }
    } catch (error) {
      console.warn('[calendarTask] push failed', row.id, error);
    }
  }

  return {sent};
};

let timer: NodeJS.Timeout | null = null;
let running = false;

export const startCalendarTaskReminderScheduler = () => {
  if (timer) {
    return;
  }
  timer = setInterval(() => {
    if (!isMinuteSchedulerLeader() || running) {
      return;
    }
    running = true;
    flushCalendarTaskReminders()
      .catch(error => console.warn('[calendarTask] sweep failed', error))
      .finally(() => {
        running = false;
      });
  }, SWEEP_EVERY_MS);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
};
