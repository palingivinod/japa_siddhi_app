import { Router, Request, Response } from 'express';

import mysql from '../../database/mysql';

/**
 * "Homam out of app" and "Anna Santharpana out of app" devotee lists.
 *
 * Plain records the admin keeps by hand for devotees who do not use the app.
 * Nothing here sends a notification, and it does not touch donations or any
 * other seva table. Mounted at /api/v1/admin/out-of-app.
 */
const router = Router();

const TYPES = ['HOMAM', 'ANNADANAM', 'TEMPLE_RECLAIM'];
const LIST_LIMIT = 500;

let tableEnsured = false;
const ensureTable = async () => {
  if (tableEnsured) {
    return;
  }
  await mysql.query('SELECT 1');
  if (mysql.getEngineName() === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS out_of_app_devotees (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        seva_type VARCHAR(20) NOT NULL,
        name VARCHAR(160) NOT NULL,
        phone VARCHAR(24) NOT NULL,
        gothram VARCHAR(160) NOT NULL DEFAULT '',
        message TEXT,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_out_of_app_type_id (seva_type, id)
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS out_of_app_devotees (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seva_type TEXT NOT NULL,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        gothram TEXT NOT NULL DEFAULT '',
        message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_out_of_app_type_id ON out_of_app_devotees (seva_type, id)`,
    );
  }
  // Optional prefer date (YYYY-MM-DD), used by Anna Santharpana. Additive and
  // nullable, so existing rows are untouched.
  for (const sql of [
    'ALTER TABLE out_of_app_devotees ADD COLUMN IF NOT EXISTS prefer_date TEXT NULL',
    'ALTER TABLE out_of_app_devotees ADD COLUMN prefer_date TEXT NULL',
  ]) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or this engine uses different syntax.
    }
  }
  // Optional amount (rupees), used by Temple Reclaim/Rejuvenate.
  for (const sql of [
    'ALTER TABLE out_of_app_devotees ADD COLUMN IF NOT EXISTS amount TEXT NULL',
    'ALTER TABLE out_of_app_devotees ADD COLUMN amount TEXT NULL',
  ]) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or this engine uses different syntax.
    }
  }
  // Optional linked temple_reclaim_requests.id, used by Temple Reclaim/Rejuvenate.
  for (const sql of [
    'ALTER TABLE out_of_app_devotees ADD COLUMN IF NOT EXISTS temple_request_id INTEGER NULL',
    'ALTER TABLE out_of_app_devotees ADD COLUMN temple_request_id INTEGER NULL',
  ]) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or this engine uses different syntax.
    }
  }
  tableEnsured = true;
};

/** Valid YYYY-MM-DD, or '' when empty/invalid. The date is optional, so it never blocks saving. */
const cleanPreferDate = (raw: unknown): string => {
  const value = String(raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return '';
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : '';
};

const parseType = (raw: unknown) => {
  const type = String(raw || '')
    .trim()
    .toUpperCase();
  return TYPES.includes(type) ? type : '';
};

/** Keeps digits and a leading +, e.g. "+91 98765-43210" -> "+919876543210". */
const cleanPhone = (raw: unknown) => {
  const text = String(raw || '').trim();
  const digits = text.replace(/\D/g, '');
  return text.startsWith('+') ? `+${digits}` : digits;
};

type Fields = {
  name: string;
  phone: string;
  gothram: string;
  message: string;
  /** undefined = not sent (keep the saved date), '' = no date. */
  preferDate?: string;
  /** undefined = not sent (keep the saved amount), '' = no amount. */
  amount?: string;
  /** undefined = not sent (keep saved), null = cleared, >0 = linked temple request id. */
  templeRequestId?: number | null;
};

/** Whole or decimal rupees as text, or '' when empty/invalid. */
const cleanAmount = (raw: unknown): string => {
  const value = String(raw ?? '').replace(/[^\d.]/g, '');
  const num = Number(value);
  return value && Number.isFinite(num) && num > 0
    ? String(Math.round(num * 100) / 100)
    : '';
};

/** Returns the cleaned fields, or an error message for the admin. */
const readFields = (
  body: any,
  optionalAll = false,
): { fields?: Fields; error?: string } => {
  const name = String(body?.name || '').trim();
  const phone = cleanPhone(body?.phone);
  const gothram = String(body?.gothram || '').trim();
  const message = String(body?.message || '').trim();
  const phoneDigits = phone.replace(/\D/g, '');

  if (!optionalAll && !name) {
    return { error: 'Enter the devotee name.' };
  }
  if (name.length > 160) {
    return { error: 'Name is too long.' };
  }
  if (!optionalAll && (phoneDigits.length < 10 || phoneDigits.length > 15)) {
    return { error: 'Enter a valid phone number (10 to 15 digits).' };
  }
  if (
    optionalAll &&
    phoneDigits.length > 0 &&
    (phoneDigits.length < 7 || phoneDigits.length > 15)
  ) {
    return { error: 'Enter a valid phone number.' };
  }
  if (gothram.length > 160) {
    return { error: 'Gothram is too long.' };
  }
  if (message.length > 2000) {
    return { error: 'Message is too long (max 2000 characters).' };
  }
  const preferDate =
    body && Object.prototype.hasOwnProperty.call(body, 'preferDate')
      ? cleanPreferDate(body.preferDate)
      : undefined;
  const amount =
    body && Object.prototype.hasOwnProperty.call(body, 'amount')
      ? cleanAmount(body.amount)
      : undefined;
  const rawReqId =
    body && Object.prototype.hasOwnProperty.call(body, 'templeRequestId')
      ? Number(body.templeRequestId)
      : undefined;
  const templeRequestId =
    rawReqId === undefined
      ? undefined
      : Number.isFinite(rawReqId) && rawReqId > 0
      ? Math.trunc(rawReqId)
      : null;
  return {
    fields: { name, phone, gothram, message, preferDate, amount, templeRequestId },
  };
};

const SELECT_COLUMNS = `
  id,
  seva_type AS sevaType,
  name,
  phone,
  gothram,
  message,
  prefer_date AS preferDate,
  amount,
  temple_request_id AS templeRequestId,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

const mapRow = (row: any) => ({
  id: Number(row.id),
  sevaType: String(row.sevaType || ''),
  name: String(row.name || ''),
  phone: String(row.phone || ''),
  gothram: String(row.gothram || ''),
  message: String(row.message || ''),
  preferDate: row.preferDate ? String(row.preferDate).slice(0, 10) : '',
  amount: row.amount ? String(row.amount) : '',
  templeRequestId:
    row.templeRequestId && Number(row.templeRequestId) > 0
      ? Number(row.templeRequestId)
      : null,
  createdAt: String(row.createdAt || ''),
  updatedAt: String(row.updatedAt || ''),
});

/** List one tab, newest first. One simple query, no joins. */
router.get('/', async (req: Request, res: Response) => {
  try {
    const type = parseType(req.query.type);
    if (!type) {
      return res.status(400).json({ success: false, message: 'Invalid type.' });
    }
    await ensureTable();
    const rows = await mysql.query<any[]>(
      `SELECT ${SELECT_COLUMNS}
       FROM out_of_app_devotees
       WHERE seva_type = ?
       ORDER BY id DESC
       LIMIT ${LIST_LIMIT}`,
      [type],
    );
    return res.json({
      success: true,
      data: { items: (rows || []).map(mapRow) },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load devotees.',
    });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const type = parseType(req.body?.type);
    if (!type) {
      return res.status(400).json({ success: false, message: 'Invalid type.' });
    }
    const { fields, error } = readFields(req.body, type === 'TEMPLE_RECLAIM');
    if (!fields) {
      return res.status(400).json({ success: false, message: error });
    }
    await ensureTable();

    const now = new Date().toISOString();
    const result = await mysql.query<any>(
      `INSERT INTO out_of_app_devotees
         (seva_type, name, phone, gothram, message, prefer_date, amount, temple_request_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        type,
        fields.name,
        fields.phone,
        fields.gothram,
        fields.message,
        type === 'ANNADANAM' ? fields.preferDate || null : null,
        type === 'TEMPLE_RECLAIM' ? fields.amount || null : null,
        type === 'TEMPLE_RECLAIM' ? fields.templeRequestId || null : null,
        now,
        now,
      ],
    );

    let id = Number((result as any)?.insertId ?? (result as any)?.id ?? 0);
    if (!id) {
      const last = await mysql.query<any[]>(
        `SELECT id FROM out_of_app_devotees WHERE seva_type = ? ORDER BY id DESC LIMIT 1`,
        [type],
      );
      id = Number(last?.[0]?.id || 0);
    }

    if (type === 'HOMAM') {
      try {
        const { syncOutOfAppHomamPhoneToMaster } = await import(
          './homamMasterList.service'
        );
        await syncOutOfAppHomamPhoneToMaster(fields.phone, now, fields.name, {
          id,
          gothram: fields.gothram,
          message: fields.message,
        });
      } catch {
        // Non-blocking: out-of-app record is already saved.
      }
    }

    if (type === 'TEMPLE_RECLAIM' && id > 0) {
      try {
        const { syncOutOfAppTempleDonation } = await import(
          '../templeReclaim/templeReclaim.service'
        );
        await syncOutOfAppTempleDonation({
          outOfAppId: id,
          requestId: fields.templeRequestId || null,
          amount: Number(fields.amount || 0),
          donorName: fields.name,
          donorPhone: fields.phone,
          createdAt: now,
        });
      } catch {
        // Non-blocking: out-of-app record is already saved.
      }
    }

    return res.json({
      success: true,
      message: 'Devotee saved.',
      data: {
        item: {
          id,
          sevaType: type,
          name: fields.name,
          phone: fields.phone,
          gothram: fields.gothram,
          message: fields.message,
          preferDate: type === 'ANNADANAM' ? fields.preferDate || '' : '',
          amount: type === 'TEMPLE_RECLAIM' ? fields.amount || '' : '',
          templeRequestId:
            type === 'TEMPLE_RECLAIM' ? fields.templeRequestId || null : null,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to save devotee.',
    });
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res
        .status(400)
        .json({ success: false, message: 'Invalid devotee.' });
    }
    const { fields, error } = readFields(
      req.body,
      String(req.body?.type || '').toUpperCase() === 'TEMPLE_RECLAIM',
    );
    if (!fields) {
      return res.status(400).json({ success: false, message: error });
    }
    await ensureTable();

    const now = new Date().toISOString();
    await mysql.query(
      `UPDATE out_of_app_devotees
       SET name = ?, phone = ?, gothram = ?, message = ?, updated_at = ?
       WHERE id = ?`,
      [fields.name, fields.phone, fields.gothram, fields.message, now, id],
    );
    // Only touch the prefer date when the app sent it, so older app builds
    // never wipe a saved date. Empty clears it.
    if (fields.preferDate !== undefined) {
      await mysql.query(
        `UPDATE out_of_app_devotees SET prefer_date = ? WHERE id = ? AND seva_type = 'ANNADANAM'`,
        [fields.preferDate || null, id],
      );
    }
    if (fields.amount !== undefined) {
      await mysql.query(
        `UPDATE out_of_app_devotees SET amount = ? WHERE id = ? AND seva_type = 'TEMPLE_RECLAIM'`,
        [fields.amount || null, id],
      );
    }
    if (fields.templeRequestId !== undefined) {
      await mysql.query(
        `UPDATE out_of_app_devotees SET temple_request_id = ? WHERE id = ? AND seva_type = 'TEMPLE_RECLAIM'`,
        [fields.templeRequestId || null, id],
      );
    }

    const rows = await mysql.query<any[]>(
      `SELECT ${SELECT_COLUMNS} FROM out_of_app_devotees WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!rows || rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: 'Devotee not found.' });
    }
    const updatedItem = mapRow(rows[0]);
    if (updatedItem.sevaType === 'HOMAM') {
      try {
        const { syncOutOfAppHomamPhoneToMaster } = await import(
          './homamMasterList.service'
        );
        await syncOutOfAppHomamPhoneToMaster(fields.phone, now, fields.name, {
          id,
          gothram: fields.gothram,
          message: fields.message,
        });
      } catch {
        // Non-blocking: out-of-app record is already updated.
      }
    }
    if (updatedItem.sevaType === 'TEMPLE_RECLAIM') {
      try {
        const { syncOutOfAppTempleDonation } = await import(
          '../templeReclaim/templeReclaim.service'
        );
        await syncOutOfAppTempleDonation({
          outOfAppId: updatedItem.id,
          requestId: updatedItem.templeRequestId,
          amount: Number(updatedItem.amount || 0),
          donorName: updatedItem.name,
          donorPhone: updatedItem.phone,
          createdAt: updatedItem.createdAt || now,
        });
      } catch {
        // Non-blocking: out-of-app record is already updated.
      }
    }
    return res.json({
      success: true,
      message: 'Devotee updated.',
      data: { item: updatedItem },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update devotee.',
    });
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res
        .status(400)
        .json({ success: false, message: 'Invalid devotee.' });
    }
    await ensureTable();
    await mysql.query(`DELETE FROM out_of_app_devotees WHERE id = ?`, [id]);
    try {
      const { removeOutOfAppTempleDonation } = await import(
        '../templeReclaim/templeReclaim.service'
      );
      await removeOutOfAppTempleDonation(id);
    } catch {
      // Non-blocking: out-of-app record is already deleted.
    }
    return res.json({ success: true, message: 'Devotee deleted.' });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete devotee.',
    });
  }
});

export default router;
