import fs from 'fs';
import path from 'path';

import mysql from '../../database/mysql';
import {uploadsRoot} from '../../middleware/upload.middleware';

/**
 * Admin-only todo list, grouped by area.
 * Title / description / mobile / audio are all optional.
 */

export const TODO_CATEGORIES = [
  {key: 'all', label: 'All'},
  {key: 'anna_seva', label: 'Anna Seva (Daily Activities)'},
  {key: 'homam', label: 'Homam / Abhishekam (Daily Activities)'},
  {key: 'other_spiritual', label: 'Other Spiritual Activities (Daily Activities)'},
  {key: 'baanalingam', label: 'Baanalingam'},
  {key: 'bhirava_pendant', label: 'Bhirava Pendant'},
  {key: 'ramakoti_books', label: 'Ramakoti Books'},
  {key: 'siva_koti_books', label: 'Siva Koti Books'},
  {key: 'homa_bhasmam', label: 'Homa Bhasmam'},
  {key: 'pooja_bhasmam', label: 'Pooja Bhasmam'},
  {key: 'yantras', label: 'Yantras'},
  {key: 'autopay_requests', label: 'Auto Pay Requests'},
  {key: 'orders', label: 'Orders'},
  {key: 'nithya_homam', label: 'Nithya Homam'},
  {key: 'anna_santharpana', label: 'Anna Santharpana'},
  {key: 'rewards', label: 'Rewards'},
  {key: 'notifications', label: 'Notifications'},
  {key: 'other', label: 'Other'},
] as const;

export type TodoCategoryKey = (typeof TODO_CATEGORIES)[number]['key'];

export type AdminTodo = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  description: string;
  mobile: string;
  audioUrl: string;
  createdAt: string;
  updatedAt: string;
};

let tableReady = false;

const categoryLabel = (key: string) =>
  TODO_CATEGORIES.find(item => item.key === key)?.label || key;

const isCategoryKey = (key: string): key is TodoCategoryKey =>
  TODO_CATEGORIES.some(item => item.key === key);

const ensureAudioColumn = async () => {
  try {
    await mysql.query(
      `ALTER TABLE admin_todos ADD COLUMN audio_url TEXT NULL`,
    );
  } catch {
    // Column already exists.
  }
};

const ensureTable = async () => {
  if (tableReady) {
    return;
  }
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS admin_todos (
        id VARCHAR(40) PRIMARY KEY,
        category VARCHAR(40) NOT NULL,
        title TEXT NULL,
        description TEXT NULL,
        mobile VARCHAR(40) NULL,
        audio_url TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS admin_todos (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        title TEXT,
        description TEXT,
        mobile TEXT,
        audio_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }
  await ensureAudioColumn();
  tableReady = true;
};

const nowIso = () => new Date().toISOString();

const newId = () =>
  `todo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const mapRow = (row: any): AdminTodo => {
  const category = String(row.category || 'other');
  return {
    id: String(row.id),
    category,
    categoryLabel: categoryLabel(category),
    title: String(row.title || '').trim(),
    description: String(row.description || '').trim(),
    mobile: String(row.mobile || '').trim(),
    audioUrl: String(row.audio_url || row.audioUrl || '').trim(),
    createdAt: String(row.created_at || row.createdAt || ''),
    updatedAt: String(row.updated_at || row.updatedAt || ''),
  };
};

const SELECT_COLS =
  'id, category, title, description, mobile, audio_url, created_at, updated_at';

/** Delete a local /uploads/todos/... file when present. Remote URLs are ignored. */
export const deleteTodoAudioFileQuietly = (audioUrl?: string | null) => {
  const raw = String(audioUrl || '').trim();
  if (!raw) {
    return;
  }
  try {
    let relative = raw;
    if (/^https?:\/\//i.test(raw)) {
      const match = raw.match(/\/uploads\/todos\/[^?#]+/i);
      if (!match) {
        return;
      }
      relative = match[0];
    }
    if (!relative.startsWith('/uploads/todos/')) {
      return;
    }
    const filename = path.basename(relative);
    if (!filename || filename.includes('..')) {
      return;
    }
    const full = path.join(uploadsRoot, 'todos', filename);
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  } catch (error) {
    console.warn('Could not delete todo audio file:', error);
  }
};

export const listTodoCategories = () => TODO_CATEGORIES.map(item => ({...item}));

export const listAdminTodos = async (category?: string): Promise<AdminTodo[]> => {
  await ensureTable();
  const cat = String(category || 'all').trim().toLowerCase();
  const rows =
    cat && cat !== 'all'
      ? await mysql.query<any[]>(
          `
          SELECT ${SELECT_COLS}
          FROM admin_todos
          WHERE category = ?
          ORDER BY updated_at DESC, id DESC
          `,
          [cat],
        )
      : await mysql.query<any[]>(
          `
          SELECT ${SELECT_COLS}
          FROM admin_todos
          ORDER BY updated_at DESC, id DESC
          `,
        );
  return (rows || []).map(mapRow);
};

export const getAdminTodo = async (idInput: string): Promise<AdminTodo | null> => {
  await ensureTable();
  const id = String(idInput || '').trim();
  if (!id) {
    return null;
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT ${SELECT_COLS}
    FROM admin_todos
    WHERE id = ?
    LIMIT 1
    `,
    [id],
  );
  return rows?.[0] ? mapRow(rows[0]) : null;
};

export const createAdminTodo = async (input: {
  category?: string;
  title?: string;
  description?: string;
  mobile?: string;
  audioUrl?: string;
}): Promise<AdminTodo> => {
  await ensureTable();
  let category = String(input.category || 'other').trim().toLowerCase();
  if (!category || category === 'all' || !isCategoryKey(category)) {
    category = 'other';
  }
  const id = newId();
  const stamp = nowIso();
  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  const mobile = String(input.mobile || '').trim();
  const audioUrl = String(input.audioUrl || '').trim();
  await mysql.query(
    `
    INSERT INTO admin_todos
      (id, category, title, description, mobile, audio_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [id, category, title, description, mobile, audioUrl || null, stamp, stamp],
  );
  return {
    id,
    category,
    categoryLabel: categoryLabel(category),
    title,
    description,
    mobile,
    audioUrl,
    createdAt: stamp,
    updatedAt: stamp,
  };
};

export const updateAdminTodo = async (
  idInput: string,
  input: {
    category?: string;
    title?: string;
    description?: string;
    mobile?: string;
    audioUrl?: string | null;
  },
): Promise<AdminTodo> => {
  await ensureTable();
  const id = String(idInput || '').trim();
  if (!id) {
    const err: any = new Error('Todo not found.');
    err.statusCode = 404;
    throw err;
  }
  const existing = await getAdminTodo(id);
  if (!existing) {
    const err: any = new Error('Todo not found.');
    err.statusCode = 404;
    throw err;
  }

  let category = String(
    input.category !== undefined ? input.category : existing.category,
  )
    .trim()
    .toLowerCase();
  if (!category || category === 'all' || !isCategoryKey(category)) {
    category = String(existing.category || 'other');
  }
  const title =
    input.title !== undefined
      ? String(input.title || '').trim()
      : existing.title;
  const description =
    input.description !== undefined
      ? String(input.description || '').trim()
      : existing.description;
  const mobile =
    input.mobile !== undefined
      ? String(input.mobile || '').trim()
      : existing.mobile;

  let audioUrl = existing.audioUrl;
  if (input.audioUrl !== undefined) {
    const next = String(input.audioUrl || '').trim();
    if (next !== existing.audioUrl) {
      deleteTodoAudioFileQuietly(existing.audioUrl);
    }
    audioUrl = next;
  }

  const stamp = nowIso();
  await mysql.query(
    `
    UPDATE admin_todos
    SET category = ?, title = ?, description = ?, mobile = ?, audio_url = ?, updated_at = ?
    WHERE id = ?
    `,
    [category, title, description, mobile, audioUrl || null, stamp, id],
  );

  return {
    id,
    category,
    categoryLabel: categoryLabel(category),
    title,
    description,
    mobile,
    audioUrl,
    createdAt: existing.createdAt,
    updatedAt: stamp,
  };
};

export const setAdminTodoAudio = async (
  idInput: string,
  audioUrl: string,
): Promise<AdminTodo> => {
  return updateAdminTodo(idInput, {audioUrl: String(audioUrl || '').trim()});
};

export const clearAdminTodoAudio = async (
  idInput: string,
): Promise<AdminTodo> => {
  return updateAdminTodo(idInput, {audioUrl: ''});
};

export const deleteAdminTodo = async (idInput: string): Promise<void> => {
  await ensureTable();
  const id = String(idInput || '').trim();
  if (!id) {
    const err: any = new Error('Todo not found.');
    err.statusCode = 404;
    throw err;
  }
  const existing = await getAdminTodo(id);
  if (!existing) {
    const err: any = new Error('Todo not found.');
    err.statusCode = 404;
    throw err;
  }

  deleteTodoAudioFileQuietly(existing.audioUrl);

  const result: any = await mysql.query(
    `DELETE FROM admin_todos WHERE id = ?`,
    [id],
  );
  const affected =
    Number(result?.affectedRows ?? result?.rowCount ?? result?.changes ?? 0) ||
    0;
  if (!affected) {
    const left = await mysql.query<any[]>(
      `SELECT id FROM admin_todos WHERE id = ? LIMIT 1`,
      [id],
    );
    if (left?.[0]) {
      const err: any = new Error('Todo not found.');
      err.statusCode = 404;
      throw err;
    }
  }
};
