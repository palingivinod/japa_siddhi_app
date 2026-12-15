import mysql from '../../database/mysql';

/**
 * Calendar tasks (Settings → Calendar). The phone is the source of truth while
 * offline; this table is the cloud copy that survives reinstall / new phone.
 *
 * The table is created on first use (same approach as notification_action_dedupe)
 * so this module stays self-contained and works on Postgres, SQLite and MySQL.
 */

export type CalendarTaskRow = {
  id: number;
  userId: number;
  clientId: string;
  title: string;
  notes: string;
  taskDate: string;
  taskTime: string;
  dueAtMs: number;
  remindBeforeMin: number;
  isDone: boolean;
  isActive: boolean;
  localReminderOn: boolean;
  clientUpdatedAtMs: number;
  serverUpdatedAtMs: number;
};

export type CalendarTaskWrite = {
  clientId: string;
  title: string;
  notes: string;
  taskDate: string;
  taskTime: string;
  dueAtMs: number;
  remindBeforeMin: number;
  isDone: boolean;
  isActive: boolean;
  localReminderOn: boolean;
  clientUpdatedAtMs: number;
};

let tableReady: Promise<void> | null = null;

const ddl = (engine: string) => {
  if (engine === 'postgres') {
    return `
      CREATE TABLE IF NOT EXISTS calendar_tasks (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        client_id VARCHAR(64) NOT NULL,
        title VARCHAR(160) NOT NULL,
        notes TEXT,
        task_date VARCHAR(10) NOT NULL,
        task_time VARCHAR(5) NOT NULL,
        due_at_ms BIGINT NOT NULL,
        remind_before_min INTEGER NOT NULL DEFAULT 0,
        is_done INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        local_reminder_on INTEGER NOT NULL DEFAULT 0,
        push_lead_sent INTEGER NOT NULL DEFAULT 0,
        push_due_sent INTEGER NOT NULL DEFAULT 0,
        client_updated_at_ms BIGINT NOT NULL DEFAULT 0,
        server_updated_at_ms BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_calendar_tasks_user_client UNIQUE (user_id, client_id)
      )
    `;
  }
  if (engine === 'mysql') {
    return `
      CREATE TABLE IF NOT EXISTS calendar_tasks (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        client_id VARCHAR(64) NOT NULL,
        title VARCHAR(160) NOT NULL,
        notes TEXT,
        task_date VARCHAR(10) NOT NULL,
        task_time VARCHAR(5) NOT NULL,
        due_at_ms BIGINT NOT NULL,
        remind_before_min INT NOT NULL DEFAULT 0,
        is_done TINYINT NOT NULL DEFAULT 0,
        is_active TINYINT NOT NULL DEFAULT 1,
        local_reminder_on TINYINT NOT NULL DEFAULT 0,
        push_lead_sent TINYINT NOT NULL DEFAULT 0,
        push_due_sent TINYINT NOT NULL DEFAULT 0,
        client_updated_at_ms BIGINT NOT NULL DEFAULT 0,
        server_updated_at_ms BIGINT NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_calendar_tasks_user_client (user_id, client_id)
      )
    `;
  }
  return `
    CREATE TABLE IF NOT EXISTS calendar_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      client_id TEXT NOT NULL,
      title TEXT NOT NULL,
      notes TEXT,
      task_date TEXT NOT NULL,
      task_time TEXT NOT NULL,
      due_at_ms INTEGER NOT NULL,
      remind_before_min INTEGER NOT NULL DEFAULT 0,
      is_done INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      local_reminder_on INTEGER NOT NULL DEFAULT 0,
      push_lead_sent INTEGER NOT NULL DEFAULT 0,
      push_due_sent INTEGER NOT NULL DEFAULT 0,
      client_updated_at_ms INTEGER NOT NULL DEFAULT 0,
      server_updated_at_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, client_id)
    )
  `;
};

export const ensureCalendarTaskTable = async (): Promise<void> => {
  if (!tableReady) {
    tableReady = (async () => {
      // Resolves the engine (and runs init) before we read its name.
      await mysql.query('SELECT 1');
      const engine = mysql.getEngineName() || 'sqlite';
      await mysql.query(ddl(engine));
      const indexes = [
        'CREATE INDEX IF NOT EXISTS idx_calendar_tasks_user_sync ON calendar_tasks(user_id, server_updated_at_ms)',
        'CREATE INDEX IF NOT EXISTS idx_calendar_tasks_due ON calendar_tasks(due_at_ms)',
      ];
      for (const sql of indexes) {
        try {
          await mysql.query(sql);
        } catch {
          // MySQL has no IF NOT EXISTS for indexes; a duplicate is harmless.
        }
      }
    })().catch(error => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
};

const SELECT_COLUMNS = `
  id,
  user_id AS userId,
  client_id AS clientId,
  title,
  IFNULL(notes, '') AS notes,
  task_date AS taskDate,
  task_time AS taskTime,
  due_at_ms AS dueAtMs,
  remind_before_min AS remindBeforeMin,
  is_done AS isDone,
  is_active AS isActive,
  local_reminder_on AS localReminderOn,
  client_updated_at_ms AS clientUpdatedAtMs,
  server_updated_at_ms AS serverUpdatedAtMs
`;

const toRow = (raw: any): CalendarTaskRow => ({
  id: Number(raw.id),
  userId: Number(raw.userId),
  clientId: String(raw.clientId),
  title: String(raw.title || ''),
  notes: String(raw.notes || ''),
  taskDate: String(raw.taskDate || ''),
  taskTime: String(raw.taskTime || ''),
  dueAtMs: Number(raw.dueAtMs) || 0,
  remindBeforeMin: Number(raw.remindBeforeMin) || 0,
  isDone: Number(raw.isDone) === 1,
  isActive: Number(raw.isActive) === 1,
  localReminderOn: Number(raw.localReminderOn) === 1,
  clientUpdatedAtMs: Number(raw.clientUpdatedAtMs) || 0,
  serverUpdatedAtMs: Number(raw.serverUpdatedAtMs) || 0,
});

class CalendarTaskRepository {
  async findByClientId(
    userId: number,
    clientId: string,
  ): Promise<CalendarTaskRow | null> {
    await ensureCalendarTaskTable();
    const rows = await mysql.query<any[]>(
      `SELECT ${SELECT_COLUMNS} FROM calendar_tasks WHERE user_id = ? AND client_id = ? LIMIT 1`,
      [userId, clientId],
    );
    return rows?.[0] ? toRow(rows[0]) : null;
  }

  async insert(
    userId: number,
    data: CalendarTaskWrite,
    serverUpdatedAtMs: number,
  ): Promise<void> {
    await ensureCalendarTaskTable();
    await mysql.query(
      `
      INSERT INTO calendar_tasks
        (user_id, client_id, title, notes, task_date, task_time, due_at_ms,
         remind_before_min, is_done, is_active, local_reminder_on,
         client_updated_at_ms, server_updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        userId,
        data.clientId,
        data.title,
        data.notes,
        data.taskDate,
        data.taskTime,
        data.dueAtMs,
        data.remindBeforeMin,
        data.isDone ? 1 : 0,
        data.isActive ? 1 : 0,
        data.localReminderOn ? 1 : 0,
        data.clientUpdatedAtMs,
        serverUpdatedAtMs,
      ],
    );
  }

  /**
   * Updates an existing task. When the due time or lead time changes the push
   * flags are reset so the new schedule can notify again.
   */
  async update(
    id: number,
    userId: number,
    data: CalendarTaskWrite,
    serverUpdatedAtMs: number,
    resetPushFlags: boolean,
  ): Promise<void> {
    await ensureCalendarTaskTable();
    await mysql.query(
      `
      UPDATE calendar_tasks
      SET title = ?,
          notes = ?,
          task_date = ?,
          task_time = ?,
          due_at_ms = ?,
          remind_before_min = ?,
          is_done = ?,
          is_active = ?,
          local_reminder_on = ?,
          client_updated_at_ms = ?,
          server_updated_at_ms = ?,
          push_lead_sent = CASE WHEN ? = 1 THEN 0 ELSE push_lead_sent END,
          push_due_sent = CASE WHEN ? = 1 THEN 0 ELSE push_due_sent END
      WHERE id = ? AND user_id = ?
      `,
      [
        data.title,
        data.notes,
        data.taskDate,
        data.taskTime,
        data.dueAtMs,
        data.remindBeforeMin,
        data.isDone ? 1 : 0,
        data.isActive ? 1 : 0,
        data.localReminderOn ? 1 : 0,
        data.clientUpdatedAtMs,
        serverUpdatedAtMs,
        resetPushFlags ? 1 : 0,
        resetPushFlags ? 1 : 0,
        id,
        userId,
      ],
    );
  }

  /** Everything changed after the cursor, including deleted tombstones. */
  async listChangedSince(
    userId: number,
    since: number,
  ): Promise<CalendarTaskRow[]> {
    await ensureCalendarTaskTable();
    const rows = await mysql.query<any[]>(
      `
      SELECT ${SELECT_COLUMNS}
      FROM calendar_tasks
      WHERE user_id = ? AND server_updated_at_ms > ?
      ORDER BY server_updated_at_ms ASC, id ASC
      LIMIT 1000
      `,
      [userId, since],
    );
    return (rows || []).map(toRow);
  }
}

export default new CalendarTaskRepository();
