import calendarTaskRepository, {
  CalendarTaskWrite,
} from './calendarTask.repository';

const MAX_CHANGES_PER_SYNC = 200;
const MAX_REMIND_BEFORE_MIN = 24 * 60;

type IncomingChange = {
  clientId?: unknown;
  title?: unknown;
  notes?: unknown;
  taskDate?: unknown;
  taskTime?: unknown;
  dueAtMs?: unknown;
  remindBeforeMin?: unknown;
  isDone?: unknown;
  deleted?: unknown;
  localReminderOn?: unknown;
  updatedAtMs?: unknown;
};

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const truthy = (value: unknown) =>
  value === true || value === 1 || value === '1' || value === 'true';

/** Returns a cleaned write model, or null when the change is unusable. */
const normalize = (raw: IncomingChange): CalendarTaskWrite | null => {
  const clientId = String(raw?.clientId ?? '').trim();
  if (!CLIENT_ID_RE.test(clientId)) {
    return null;
  }
  const deleted = truthy(raw.deleted);
  const title = String(raw.title ?? '').trim().slice(0, 160);
  const taskDate = String(raw.taskDate ?? '').trim();
  const taskTime = String(raw.taskTime ?? '').trim();
  const dueAtMs = Number(raw.dueAtMs);

  if (!deleted) {
    if (!title || !DATE_RE.test(taskDate) || !TIME_RE.test(taskTime)) {
      return null;
    }
    if (!Number.isFinite(dueAtMs) || dueAtMs <= 0) {
      return null;
    }
  }

  const remind = Math.round(Number(raw.remindBeforeMin));
  const updatedAtMs = Math.round(Number(raw.updatedAtMs));

  return {
    clientId,
    title: title || 'Task',
    notes: String(raw.notes ?? '').trim().slice(0, 500),
    taskDate: DATE_RE.test(taskDate) ? taskDate : '1970-01-01',
    taskTime: TIME_RE.test(taskTime) ? taskTime : '00:00',
    dueAtMs: Number.isFinite(dueAtMs) && dueAtMs > 0 ? Math.round(dueAtMs) : 1,
    remindBeforeMin:
      Number.isFinite(remind) && remind > 0
        ? Math.min(remind, MAX_REMIND_BEFORE_MIN)
        : 0,
    isDone: truthy(raw.isDone),
    isActive: !deleted,
    localReminderOn: truthy(raw.localReminderOn),
    clientUpdatedAtMs:
      Number.isFinite(updatedAtMs) && updatedAtMs > 0
        ? updatedAtMs
        : Date.now(),
  };
};

class CalendarTaskService {
  /**
   * Offline-first sync in one round trip.
   *  - Applies the phone's queued changes (last write wins by updatedAtMs).
   *  - Returns every task changed since `since`, including deleted ones, so
   *    other devices can drop them.
   */
  async sync(userId: number, body: any) {
    const since = Math.max(0, Math.round(Number(body?.since) || 0));
    const incoming: IncomingChange[] = Array.isArray(body?.changes)
      ? body.changes.slice(0, MAX_CHANGES_PER_SYNC)
      : [];

    const applied: string[] = [];
    const rejected: string[] = [];
    const serverNow = Date.now();

    for (const raw of incoming) {
      const change = normalize(raw);
      if (!change) {
        rejected.push(String(raw?.clientId ?? ''));
        continue;
      }

      const existing = await calendarTaskRepository.findByClientId(
        userId,
        change.clientId,
      );

      if (!existing) {
        // A delete for a task the server never saw needs no row.
        if (change.isActive) {
          await calendarTaskRepository.insert(userId, change, serverNow);
        }
        applied.push(change.clientId);
        continue;
      }

      // Older edit than what the server already holds: skip, the pull below
      // sends the newer copy back to the phone.
      if (change.clientUpdatedAtMs < existing.clientUpdatedAtMs) {
        applied.push(change.clientId);
        continue;
      }

      // A delete is a tombstone: keep the old fields, only switch it off.
      const next: CalendarTaskWrite = change.isActive
        ? change
        : {
            ...change,
            title: existing.title,
            notes: existing.notes,
            taskDate: existing.taskDate,
            taskTime: existing.taskTime,
            dueAtMs: existing.dueAtMs,
            remindBeforeMin: existing.remindBeforeMin,
            isDone: existing.isDone,
          };

      const scheduleChanged =
        next.dueAtMs !== existing.dueAtMs ||
        next.remindBeforeMin !== existing.remindBeforeMin ||
        (existing.isDone && !next.isDone);

      await calendarTaskRepository.update(
        existing.id,
        userId,
        next,
        serverNow,
        scheduleChanged,
      );
      applied.push(change.clientId);
    }

    const tasks = await calendarTaskRepository.listChangedSince(userId, since);
    const cursor = tasks.reduce(
      (max, row) => Math.max(max, row.serverUpdatedAtMs),
      since,
    );

    return {
      tasks,
      cursor,
      serverTime: Date.now(),
      applied,
      rejected,
    };
  }
}

export default new CalendarTaskService();
