import mysql from '../../database/mysql';

/**
 * Unique Nitya Homam devotees.
 * One row per app user, or per phone / out-of-app record when there is no account.
 * Repeat payments only update last_paid / count.
 */

let tableReady = false;

const HOMAM_DONATION_WHERE = `
  UPPER(IFNULL(d.payment_status, 'SUCCESS')) = 'SUCCESS'
  AND (
    UPPER(IFNULL(d.donation_type, '')) = 'NITHYA_HOMAM'
    OR LOWER(IFNULL(d.remarks, '')) LIKE '%homam%'
  )
`;

const last10 = (phone: unknown) => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};

const last10Sql = (expr: string) => {
  const digits = `replace(replace(replace(replace(IFNULL(${expr}, ''), ' ', ''), '-', ''), '+', ''), '.', '')`;
  return mysql.getEngineName() === 'sqlite'
    ? `substr(${digits}, -10)`
    : `right(${digits}, 10)`;
};

const formatPhoneWithCountry = (countryCode: unknown, raw: unknown) => {
  const cc = String(countryCode || '').replace(/\D/g, '');
  const text = String(raw || '').trim();
  const num = text.replace(/\D/g, '');
  if (!num) {
    return '';
  }
  if (text.startsWith('+')) {
    if (cc && num.startsWith(cc) && num.length > cc.length) {
      return `+${cc} ${num.slice(cc.length)}`;
    }
    return `+${num}`;
  }
  if (cc && num.startsWith(cc) && num.length > cc.length + 6) {
    return `+${cc} ${num.slice(cc.length)}`;
  }
  if (cc) {
    return `+${cc} ${num}`;
  }
  if (num.length === 10) {
    return `+91 ${num}`;
  }
  return num.startsWith('0') ? num : `+${num}`;
};

const dialPhone = (countryCode: unknown, raw: unknown) => {
  const cc = String(countryCode || '').replace(/\D/g, '');
  let num = String(raw || '').replace(/\D/g, '');
  if (!num) {
    return '';
  }
  if (cc && num.startsWith('0')) {
    num = num.replace(/^0+/, '');
  }
  if (cc && num.startsWith(cc) && num.length > cc.length) {
    return num;
  }
  if (num.length > 10) {
    return num;
  }
  return `${cc || '91'}${num}`;
};

const phoneFromRemarks = (remarks: unknown) => {
  const match = String(remarks || '').match(/Phone:\s*([+\d\s-]+)/i);
  return match ? match[1] : '';
};

const cleanName = (value: unknown) =>
  String(value || '')
    .replace(/^\s*name\s*:\s*/i, '')
    .trim();

const fieldFromRemarks = (remarks: unknown, label: string) => {
  const match = String(remarks || '').match(
    new RegExp(`${label}\\s*[:\\-]\\s*([^|\\n]+)`, 'i'),
  );
  return match ? String(match[1] || '').trim() : '';
};

const nakshatramFromText = (value: unknown) => {
  const text = String(value || '');
  const labeled = text.match(/nakshatram\s*[:\-]\s*([^\n|]+)/i);
  return labeled ? String(labeled[1] || '').trim() : '';
};

const addColumn = async (sql: string) => {
  try {
    await mysql.query(sql);
  } catch {
    // Column already exists.
  }
};

const formatPhone = (countryCode: unknown, number: unknown, fallback = '') => {
  const cc = String(countryCode || '').replace(/\D/g, '');
  let num = String(number || '').replace(/\D/g, '');
  if (!num) {
    num = String(fallback || '').replace(/\D/g, '');
  }
  if (!num) {
    return {mobile: '', mobileNumber: ''};
  }
  if (cc && num.startsWith('0')) {
    num = num.replace(/^0+/, '');
  }
  if (cc && num.startsWith(cc) && num.length > cc.length + 6) {
    return {mobile: `+${num}`, mobileNumber: num};
  }
  if (num.length > 10) {
    return {mobile: `+${num}`, mobileNumber: num};
  }
  const dialCc = cc || '91';
  return {mobile: `+${dialCc}${num}`, mobileNumber: `${dialCc}${num}`};
};

export const ensureHomamMasterListTable = async () => {
  if (tableReady) {
    return;
  }
  await mysql.query('SELECT 1');
  const engine = mysql.getEngineName();
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS homam_master_list (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NULL,
        phone VARCHAR(20) NULL,
        display_phone VARCHAR(32) NULL,
        full_name VARCHAR(160) NULL,
        recorded_name VARCHAR(160) NULL,
        gothram VARCHAR(160) NULL,
        nakshatram VARCHAR(160) NULL,
        out_of_app_name VARCHAR(160) NULL,
        source_key VARCHAR(40) NULL,
        first_paid_at VARCHAR(40) NOT NULL,
        last_paid_at VARCHAR(40) NULL,
        payment_count INT NOT NULL DEFAULT 0,
        last_amount DECIMAL(12, 2) NULL,
        created_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uniq_homam_master_user (user_id)
      )
    `);
    await addColumn(
      'ALTER TABLE homam_master_list MODIFY user_id INT NULL',
    );
  } else if (engine === 'postgres') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS homam_master_list (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE,
        phone TEXT,
        display_phone TEXT,
        full_name TEXT,
        recorded_name TEXT,
        gothram TEXT,
        nakshatram TEXT,
        out_of_app_name TEXT,
        source_key TEXT,
        first_paid_at TEXT NOT NULL,
        last_paid_at TEXT,
        payment_count INTEGER NOT NULL DEFAULT 0,
        last_amount REAL,
        created_at TEXT NOT NULL
      )
    `);
    await addColumn(
      'ALTER TABLE homam_master_list ALTER COLUMN user_id DROP NOT NULL',
    );
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS homam_master_list (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER UNIQUE,
        phone TEXT,
        display_phone TEXT,
        full_name TEXT,
        recorded_name TEXT,
        gothram TEXT,
        nakshatram TEXT,
        out_of_app_name TEXT,
        source_key TEXT,
        first_paid_at TEXT NOT NULL,
        last_paid_at TEXT,
        payment_count INTEGER NOT NULL DEFAULT 0,
        last_amount REAL,
        created_at TEXT NOT NULL
      )
    `);
  }
  await addColumn('ALTER TABLE homam_master_list ADD COLUMN phone TEXT NULL');
  await addColumn(
    'ALTER TABLE homam_master_list ADD COLUMN display_phone TEXT NULL',
  );
  await addColumn(
    'ALTER TABLE homam_master_list ADD COLUMN full_name TEXT NULL',
  );
  await addColumn(
    'ALTER TABLE homam_master_list ADD COLUMN recorded_name TEXT NULL',
  );
  await addColumn('ALTER TABLE homam_master_list ADD COLUMN gothram TEXT NULL');
  await addColumn(
    'ALTER TABLE homam_master_list ADD COLUMN nakshatram TEXT NULL',
  );
  await addColumn(
    'ALTER TABLE homam_master_list ADD COLUMN out_of_app_name TEXT NULL',
  );
  await addColumn(
    'ALTER TABLE homam_master_list ADD COLUMN source_key TEXT NULL',
  );
  tableReady = true;
};

const findUserIdByPhone = async (phone: string) => {
  const phone10 = last10(phone);
  if (!phone10) {
    return 0;
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT id
    FROM users
    WHERE deleted_at IS NULL
      AND ${last10Sql('mobile_number')} = ?
    ORDER BY id DESC
    LIMIT 1
    `,
    [phone10],
  );
  return Number(rows?.[0]?.id || 0);
};

const findMasterByUser = async (userId: number) => {
  const rows = await mysql.query<any[]>(
    `SELECT id, user_id AS userId, phone, payment_count AS paymentCount
     FROM homam_master_list WHERE user_id = ? LIMIT 1`,
    [userId],
  );
  return rows?.[0] || null;
};

const findMasterByPhone = async (phone: string) => {
  const phone10 = last10(phone);
  if (!phone10) {
    return null;
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT m.id, m.user_id AS userId, m.phone, m.payment_count AS paymentCount
    FROM homam_master_list m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE ${last10Sql('m.phone')} = ?
       OR ${last10Sql('m.display_phone')} = ?
       OR ${last10Sql('u.mobile_number')} = ?
    ORDER BY CASE WHEN m.user_id IS NULL THEN 1 ELSE 0 END, m.id
    LIMIT 1
    `,
    [phone10, phone10, phone10],
  );
  return rows?.[0] || null;
};

const findPhoneOnlyByPhone = async (phone: string) => {
  const phone10 = last10(phone);
  if (!phone10) {
    return null;
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT id, user_id AS userId, phone, payment_count AS paymentCount
    FROM homam_master_list
    WHERE user_id IS NULL
      AND (
        ${last10Sql('phone')} = ?
        OR ${last10Sql('display_phone')} = ?
      )
    ORDER BY id
    LIMIT 1
    `,
    [phone10, phone10],
  );
  return rows?.[0] || null;
};

const findMasterBySource = async (sourceKey: string) => {
  const key = String(sourceKey || '').trim();
  if (!key) {
    return null;
  }
  const rows = await mysql.query<any[]>(
    `SELECT id, user_id AS userId, phone, payment_count AS paymentCount
     FROM homam_master_list WHERE source_key = ? LIMIT 1`,
    [key],
  );
  return rows?.[0] || null;
};

const userPhone = async (userId: number) => {
  const rows = await mysql.query<any[]>(
    `SELECT mobile_number AS mobileNumber, full_name AS fullName
     FROM users WHERE id = ? LIMIT 1`,
    [userId],
  );
  return {
    phone: last10(rows?.[0]?.mobileNumber),
    name: String(rows?.[0]?.fullName || '').trim(),
  };
};

const fillMasterIdentity = async (
  id: number,
  input: {
    name?: string;
    recordedName?: string;
    phone?: string;
    displayPhone?: string;
    gothram?: string;
    nakshatram?: string;
    sourceKey?: string;
  },
) => {
  if (!(id > 0)) {
    return;
  }
  await mysql.query(
    `
    UPDATE homam_master_list
    SET
      full_name = COALESCE(NULLIF(full_name, ''), ?),
      recorded_name = COALESCE(NULLIF(recorded_name, ''), ?),
      phone = COALESCE(NULLIF(phone, ''), ?),
      display_phone = COALESCE(NULLIF(display_phone, ''), ?),
      gothram = COALESCE(NULLIF(gothram, ''), ?),
      nakshatram = COALESCE(NULLIF(nakshatram, ''), ?),
      source_key = COALESCE(NULLIF(source_key, ''), ?)
    WHERE id = ?
    `,
    [
      cleanName(input.name) || null,
      cleanName(input.recordedName || input.name) || null,
      last10(input.phone) || null,
      String(input.displayPhone || input.phone || '').trim() || null,
      String(input.gothram || '').trim() || null,
      String(input.nakshatram || '').trim() || null,
      String(input.sourceKey || '').trim() || null,
      id,
    ],
  );
};

/** If this phone was stored before the person had an account, attach the account. */
const attachUserToPhoneRow = async (userId: number, phone: string) => {
  const phone10 = last10(phone);
  if (!phone10) {
    return;
  }
  const existingUser = await findMasterByUser(userId);
  const phoneRow = await findPhoneOnlyByPhone(phone10);
  if (!phoneRow) {
    return;
  }
  if (existingUser) {
    const phoneDetails = await mysql.query<any[]>(
      `
      SELECT full_name AS fullName, recorded_name AS recordedName,
             out_of_app_name AS outOfAppName, phone, display_phone AS displayPhone,
             gothram, nakshatram, source_key AS sourceKey
      FROM homam_master_list
      WHERE id = ?
      LIMIT 1
      `,
      [Number(phoneRow.id)],
    );
    const detail = phoneDetails?.[0];
    if (detail) {
      await fillMasterIdentity(Number(existingUser.id), {
        name: String(detail.fullName || ''),
        recordedName: String(detail.recordedName || ''),
        phone: String(detail.phone || ''),
        displayPhone: String(detail.displayPhone || detail.phone || ''),
        gothram: String(detail.gothram || ''),
        nakshatram: String(detail.nakshatram || ''),
        sourceKey: String(detail.sourceKey || ''),
      });
      const outName = String(detail.outOfAppName || '').trim();
      if (outName) {
        await mysql.query(
          `UPDATE homam_master_list SET out_of_app_name = COALESCE(NULLIF(out_of_app_name, ''), ?) WHERE id = ?`,
          [outName, Number(existingUser.id)],
        );
      }
      const otherPhone = String(detail.displayPhone || detail.phone || '').trim();
      if (otherPhone) {
        await mysql.query(
          `UPDATE homam_master_list SET display_phone = COALESCE(NULLIF(display_phone, ''), ?) WHERE id = ?`,
          [otherPhone, Number(existingUser.id)],
        );
      }
    }
    await mysql.query(`DELETE FROM homam_master_list WHERE id = ? AND user_id IS NULL`, [
      Number(phoneRow.id),
    ]);
    return;
  }
  await mysql.query(
    `UPDATE homam_master_list SET user_id = ?, phone = ? WHERE id = ? AND user_id IS NULL`,
    [userId, phone10, Number(phoneRow.id)],
  );
};

const insertMasterRow = async (input: {
  userId: number | null;
  phone: string;
  displayPhone?: string;
  name: string;
  recordedName?: string;
  gothram?: string;
  nakshatram?: string;
  sourceKey?: string;
  paidAt: string;
  amount: number | null;
  paymentCount: number;
}) => {
  await mysql.query(
    `
    INSERT INTO homam_master_list
      (user_id, phone, display_phone, full_name, recorded_name, gothram, nakshatram, source_key,
       first_paid_at, last_paid_at, payment_count, last_amount, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      input.userId,
      input.phone || null,
      String(input.displayPhone || input.phone || '').trim() || null,
      cleanName(input.name) || null,
      cleanName(input.recordedName || input.name) || null,
      String(input.gothram || '').trim() || null,
      String(input.nakshatram || '').trim() || null,
      String(input.sourceKey || '').trim() || null,
      input.paidAt,
      input.paidAt,
      input.paymentCount,
      input.amount,
      new Date().toISOString(),
    ],
  );
};

/** Add devotee on first Homam payment; later payments only refresh last_paid. */
export const upsertHomamMasterFromPayment = async (input: {
  userId?: number | null;
  phone?: string;
  name?: string;
  gothram?: string;
  nakshatram?: string;
  paidAt: string;
  amount: number;
}) => {
  await ensureHomamMasterListTable();
  const paidAt = String(input.paidAt || new Date().toISOString()).trim();
  const amount = Number(input.amount);
  let userId = Number(input.userId || 0);
  const phone10 = last10(input.phone);
  if ((!Number.isFinite(userId) || userId <= 0) && phone10) {
    userId = await findUserIdByPhone(phone10);
  }
  const identity = {
    name: cleanName(input.name),
    recordedName: cleanName(input.name),
    phone: phone10,
    displayPhone: String(input.phone || '').trim(),
    gothram: String(input.gothram || '').trim(),
    nakshatram: String(input.nakshatram || '').trim(),
  };
  if (userId > 0) {
    const profile = await userPhone(userId);
    await attachUserToPhoneRow(userId, profile.phone || phone10);
    const existing = await findMasterByUser(userId);
    if (existing) {
      await mysql.query(
        `
        UPDATE homam_master_list
        SET last_paid_at = ?,
            payment_count = CASE
              WHEN IFNULL(payment_count, 0) < 1 THEN 1
              ELSE payment_count + 1
            END,
            last_amount = ?,
            phone = COALESCE(NULLIF(phone, ''), ?)
        WHERE user_id = ?
        `,
        [
          paidAt,
          Number.isFinite(amount) ? amount : null,
          profile.phone || phone10 || null,
          userId,
        ],
      );
      await fillMasterIdentity(Number(existing.id), identity);
      return {added: false};
    }
    await insertMasterRow({
      userId,
      phone: profile.phone || phone10,
      displayPhone: identity.displayPhone || profile.phone,
      name: identity.name || profile.name,
      recordedName: identity.recordedName,
      gothram: identity.gothram,
      nakshatram: identity.nakshatram,
      paidAt,
      amount: Number.isFinite(amount) ? amount : null,
      paymentCount: 1,
    });
    return {added: true};
  }

  if (!phone10 && !identity.name) {
    return {added: false};
  }
  const existingPhone = phone10 ? await findMasterByPhone(phone10) : null;
  if (existingPhone) {
    await mysql.query(
      `
      UPDATE homam_master_list
      SET last_paid_at = ?,
          payment_count = CASE
            WHEN IFNULL(payment_count, 0) < 1 THEN 1
            ELSE payment_count + 1
          END,
          last_amount = ?
      WHERE id = ?
      `,
      [
        paidAt,
        Number.isFinite(amount) ? amount : null,
        Number(existingPhone.id),
      ],
    );
    await fillMasterIdentity(Number(existingPhone.id), identity);
    return {added: false};
  }
  await insertMasterRow({
    userId: null,
    phone: phone10,
    displayPhone: identity.displayPhone,
    name: identity.name,
    recordedName: identity.recordedName,
    gothram: identity.gothram,
    nakshatram: identity.nakshatram,
    paidAt,
    amount: Number.isFinite(amount) ? amount : null,
    paymentCount: 1,
  });
  return {added: true};
};

/** Ensure a devotee is in the master list without duplicating or bumping payment_count. */
export const ensureHomamMasterUser = async (
  userId: number,
  addedAt?: string,
) => {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) {
    return {added: false};
  }
  await ensureHomamMasterListTable();
  const profile = await userPhone(uid);
  await attachUserToPhoneRow(uid, profile.phone);
  const existing = await findMasterByUser(uid);
  if (existing) {
    return {added: false};
  }
  const byPhone = profile.phone ? await findMasterByPhone(profile.phone) : null;
  if (byPhone) {
    if (!(Number(byPhone.userId) > 0)) {
      await attachUserToPhoneRow(uid, profile.phone);
    }
    return {added: false};
  }
  const now = String(addedAt || new Date().toISOString()).trim();
  await insertMasterRow({
    userId: uid,
    phone: profile.phone,
    displayPhone: profile.phone,
    name: profile.name,
    paidAt: now,
    amount: null,
    paymentCount: 0,
  });
  return {added: true};
};

const ensureHomamMasterPhone = async (input: {
  phone?: string;
  name?: string;
  gothram?: string;
  nakshatram?: string;
  addedAt?: string;
  sourceKey?: string;
}) => {
  const phone10 = last10(input.phone);
  const name = cleanName(input.name);
  const sourceKey = String(input.sourceKey || '').trim();
  if (!phone10 && !name && !sourceKey) {
    return {added: false};
  }
  await ensureHomamMasterListTable();
  const identity = {
    name,
    recordedName: name,
    phone: phone10,
    displayPhone: String(input.phone || '').trim(),
    gothram: String(input.gothram || '').trim(),
    nakshatram: String(input.nakshatram || '').trim(),
    sourceKey,
  };
  const userId = phone10 ? await findUserIdByPhone(phone10) : 0;
  if (userId > 0) {
    await ensureHomamMasterUser(userId, input.addedAt);
    const existingUser = await findMasterByUser(userId);
    if (existingUser) {
      await fillMasterIdentity(Number(existingUser.id), identity);
      if (name) {
        await mysql.query(
          `UPDATE homam_master_list SET out_of_app_name = COALESCE(NULLIF(out_of_app_name, ''), ?) WHERE id = ?`,
          [name, Number(existingUser.id)],
        );
      }
    }
    return {added: false};
  }
  const existing =
    (phone10 ? await findMasterByPhone(phone10) : null) ||
    (sourceKey ? await findMasterBySource(sourceKey) : null);
  if (existing) {
    await fillMasterIdentity(Number(existing.id), identity);
    if (name) {
      await mysql.query(
        `UPDATE homam_master_list SET out_of_app_name = COALESCE(NULLIF(out_of_app_name, ''), ?) WHERE id = ?`,
        [name, Number(existing.id)],
      );
    }
    return {added: false};
  }
  const now = String(input.addedAt || new Date().toISOString()).trim();
  await insertMasterRow({
    userId: null,
    phone: phone10,
    displayPhone: identity.displayPhone,
    name,
    recordedName: name,
    gothram: identity.gothram,
    nakshatram: identity.nakshatram,
    sourceKey,
    paidAt: now,
    amount: null,
    paymentCount: 0,
  });
  if (name) {
    const inserted =
      (phone10 ? await findMasterByPhone(phone10) : null) ||
      (sourceKey ? await findMasterBySource(sourceKey) : null);
    if (inserted) {
      await mysql.query(
        `UPDATE homam_master_list SET out_of_app_name = ? WHERE id = ?`,
        [name, Number(inserted.id)],
      );
    }
  }
  return {added: true};
};

/** Match an out-of-app Homam person to an app user, or keep the out-of-app identity. */
export const syncOutOfAppHomamPhoneToMaster = async (
  phone: string,
  addedAt?: string,
  name?: string,
  extra?: {
    id?: number;
    gothram?: string;
    nakshatram?: string;
    message?: string;
  },
) => {
  const result = await ensureHomamMasterPhone({
    phone,
    name: String(name || '').trim(),
    gothram: String(extra?.gothram || '').trim(),
    nakshatram:
      String(extra?.nakshatram || '').trim() ||
      nakshatramFromText(extra?.message),
    addedAt,
    sourceKey: extra?.id ? `oa:${Number(extra.id)}` : '',
  });
  return {synced: result.added ? 1 : 0};
};

export const isUserInHomamMasterList = async (
  userId: number,
): Promise<{id: number; createdAt: string} | null> => {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) {
    return null;
  }
  await ensureHomamMasterListTable();
  const profile = await userPhone(uid);
  if (profile.phone) {
    await attachUserToPhoneRow(uid, profile.phone);
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT id, IFNULL(first_paid_at, created_at) AS createdAt
    FROM homam_master_list
    WHERE user_id = ?
    LIMIT 1
    `,
    [uid],
  );
  const row = rows?.[0];
  if (!row) {
    return null;
  }
  return {
    id: Number(row.id),
    createdAt: String(row.createdAt || ''),
  };
};

/**
 * Fill master list from successful Homam donations, manually added devotees,
 * and out-of-app Homam devotees. Existing people are left alone, then missing
 * name, phone, gothram, and nakshatram are filled from those records.
 */
export const backfillHomamMasterList = async () => {
  await ensureHomamMasterListTable();
  const before = await mysql.query<any[]>(
    `SELECT COUNT(*) AS total FROM homam_master_list`,
  );
  const beforeCount = Number(before?.[0]?.total || 0);
  const now = new Date().toISOString();

  const donations = await mysql.query<any[]>(
    `
    SELECT
      d.id AS id,
      d.user_id AS userId,
      d.donor_name AS donorName,
      d.donor_phone AS donorPhone,
      d.remarks,
      IFNULL(d.donated_at, d.created_at) AS paidAt,
      d.amount
    FROM donations d
    WHERE ${HOMAM_DONATION_WHERE}
    ORDER BY d.id
    `,
  );

  type PersonBucket = {
    userId: number;
    phone: string;
    displayPhone: string;
    name: string;
    gothram: string;
    nakshatram: string;
    sourceKey: string;
    firstPaidAt: string;
    lastPaidAt: string;
    paymentCount: number;
    lastAmount: number | null;
  };
  const people = new Map<string, PersonBucket>();
  const paidUserIds = new Set<number>();
  const paidPhones = new Set<string>();

  for (const row of donations || []) {
    let userId = Number(row.userId || 0);
    const displayPhone =
      String(row.donorPhone || '').trim() || phoneFromRemarks(row.remarks);
    const phone = last10(displayPhone);
    if (userId <= 0 && phone) {
      userId = await findUserIdByPhone(phone);
    }
    const key =
      userId > 0
        ? `u:${userId}`
        : phone
          ? `p:${phone}`
          : `d:${Number(row.id)}`;
    const paidAt = String(row.paidAt || now);
    const amount = Number(row.amount);
    const name = cleanName(row.donorName) || cleanName(fieldFromRemarks(row.remarks, 'Name'));
    const gothram = fieldFromRemarks(row.remarks, 'Gothram');
    const nakshatram = fieldFromRemarks(row.remarks, 'Nakshatram');
    if (userId > 0) {
      paidUserIds.add(userId);
    }
    if (phone) {
      paidPhones.add(phone);
    }
    const current = people.get(key);
    if (!current) {
      people.set(key, {
        userId,
        phone,
        displayPhone,
        name,
        gothram,
        nakshatram,
        sourceKey: userId > 0 || phone ? '' : `don:${Number(row.id)}`,
        firstPaidAt: paidAt,
        lastPaidAt: paidAt,
        paymentCount: 1,
        lastAmount: Number.isFinite(amount) ? amount : null,
      });
    } else {
      current.paymentCount += 1;
      current.lastPaidAt = paidAt;
      if (Number.isFinite(amount)) {
        current.lastAmount = amount;
      }
      if (!current.name && name) {
        current.name = name;
      }
      if (!current.gothram && gothram) {
        current.gothram = gothram;
      }
      if (!current.nakshatram && nakshatram) {
        current.nakshatram = nakshatram;
      }
    }
  }

  for (const person of people.values()) {
    if (person.userId > 0) {
      const added = await ensureHomamMasterUser(person.userId, person.firstPaidAt);
      const existing = await findMasterByUser(person.userId);
      if (existing) {
        await fillMasterIdentity(Number(existing.id), person);
      }
      if (added.added && existing) {
        await mysql.query(
          `
          UPDATE homam_master_list
          SET first_paid_at = ?, last_paid_at = ?, payment_count = ?, last_amount = ?
          WHERE user_id = ?
          `,
          [
            person.firstPaidAt,
            person.lastPaidAt,
            person.paymentCount,
            person.lastAmount,
            person.userId,
          ],
        );
      } else if (existing && Number(existing.paymentCount || 0) < 1) {
        await mysql.query(
          `
          UPDATE homam_master_list
          SET first_paid_at = ?, last_paid_at = ?, payment_count = ?, last_amount = ?
          WHERE id = ?
          `,
          [
            person.firstPaidAt,
            person.lastPaidAt,
            person.paymentCount,
            person.lastAmount,
            Number(existing.id),
          ],
        );
      }
      continue;
    }
    const existing =
      (person.phone ? await findMasterByPhone(person.phone) : null) ||
      (person.sourceKey ? await findMasterBySource(person.sourceKey) : null);
    if (existing) {
      await fillMasterIdentity(Number(existing.id), person);
      if (Number(existing.paymentCount || 0) < 1) {
        await mysql.query(
          `
          UPDATE homam_master_list
          SET first_paid_at = ?, last_paid_at = ?, payment_count = ?, last_amount = ?
          WHERE id = ?
          `,
          [
            person.firstPaidAt,
            person.lastPaidAt,
            person.paymentCount,
            person.lastAmount,
            Number(existing.id),
          ],
        );
      }
      continue;
    }
    await insertMasterRow({
      userId: null,
      phone: person.phone,
      displayPhone: person.displayPhone,
      name: person.name,
      recordedName: person.name,
      gothram: person.gothram,
      nakshatram: person.nakshatram,
      sourceKey: person.sourceKey,
      paidAt: person.firstPaidAt,
      amount: person.lastAmount,
      paymentCount: person.paymentCount,
    });
    if (person.lastPaidAt !== person.firstPaidAt) {
      await mysql.query(
        `UPDATE homam_master_list SET last_paid_at = ? WHERE user_id IS NULL AND phone = ?`,
        [person.lastPaidAt, person.phone],
      );
    }
  }

  try {
    const manual = await mysql.query<any[]>(
      `
      SELECT user_id AS userId, MIN(IFNULL(created_at, ?)) AS addedAt
      FROM seva_message_recipients
      WHERE UPPER(IFNULL(seva_type, '')) = 'NITHYA_HOMAM'
        AND user_id IS NOT NULL
        AND user_id > 0
      GROUP BY user_id
      `,
      [now],
    );
    for (const row of manual || []) {
      await ensureHomamMasterUser(Number(row.userId), String(row.addedAt || now));
    }
  } catch {
    // Table may not exist yet on a fresh database.
  }

  try {
    const outRows = await mysql.query<any[]>(
      `
      SELECT id, name, phone, gothram, message, created_at AS createdAt
      FROM out_of_app_devotees
      WHERE UPPER(IFNULL(seva_type, '')) = 'HOMAM'
      `,
    );
    for (const row of outRows || []) {
      await ensureHomamMasterPhone({
        phone: String(row.phone || ''),
        name: String(row.name || ''),
        gothram: String(row.gothram || ''),
        nakshatram: nakshatramFromText(row.message),
        addedAt: String(row.createdAt || now),
        sourceKey: `oa:${Number(row.id)}`,
      });
    }
  } catch {
    // Table may not exist yet on a fresh database.
  }

  const phoneOnlyRows = await mysql.query<any[]>(
    `SELECT id, phone, display_phone AS displayPhone
     FROM homam_master_list
     WHERE user_id IS NULL`,
  );
  for (const row of phoneOnlyRows || []) {
    const phone = String(row.displayPhone || row.phone || '');
    const userId = await findUserIdByPhone(phone);
    if (userId > 0) {
      const profile = await userPhone(userId);
      await ensureHomamMasterUser(userId);
      await attachUserToPhoneRow(userId, profile.phone || phone);
    }
  }

  const masterRows = await mysql.query<any[]>(
    `SELECT id, user_id AS userId, phone, display_phone AS displayPhone, payment_count AS paymentCount
     FROM homam_master_list`,
  );
  for (const row of masterRows || []) {
    const userId = Number(row.userId || 0);
    const phone = last10(row.phone) || last10(row.displayPhone);
    const paid =
      (userId > 0 && paidUserIds.has(userId)) ||
      (phone ? paidPhones.has(phone) : false);
    if (!paid && Number(row.paymentCount || 0) > 0) {
      await mysql.query(
        `UPDATE homam_master_list SET payment_count = 0, last_amount = NULL WHERE id = ?`,
        [Number(row.id)],
      );
    }
  }

  const after = await mysql.query<any[]>(
    `SELECT COUNT(*) AS total FROM homam_master_list`,
  );
  const afterCount = Number(after?.[0]?.total || 0);
  return {
    inserted: Math.max(0, afterCount - beforeCount),
    scanned: afterCount,
  };
};

export type HomamMasterRow = {
  id: number;
  userId: number;
  userCode: string;
  name: string;
  recordedName: string;
  email: string;
  mobile: string;
  mobileNumber: string;
  phones: string[];
  cityName: string;
  gothram: string;
  nakshatram: string;
  firstPaidAt: string;
  lastPaidAt: string;
  paymentCount: number;
  lastAmount: number | null;
  hasAppAccount: boolean;
};

export const listHomamMaster = async (search = ''): Promise<HomamMasterRow[]> => {
  await ensureHomamMasterListTable();
  await backfillHomamMasterList();

  const q = String(search || '').trim().toLowerCase();
  const params: any[] = [];
  let searchSql = '';
  if (q.length >= 1) {
    const like = `%${q}%`;
    const digits = q.replace(/\D/g, '');
    searchSql = `
      AND (
        lower(IFNULL(u.full_name, '')) LIKE ?
        OR lower(IFNULL(m.full_name, '')) LIKE ?
        OR lower(IFNULL(m.recorded_name, '')) LIKE ?
        OR lower(IFNULL(m.out_of_app_name, '')) LIKE ?
        OR lower(IFNULL(u.email, '')) LIKE ?
        OR lower(IFNULL(u.user_code, '')) LIKE ?
        OR lower(IFNULL(u.gothram, IFNULL(m.gothram, ''))) LIKE ?
        OR IFNULL(u.mobile_number, '') LIKE ?
        OR IFNULL(m.phone, '') LIKE ?
        OR IFNULL(m.display_phone, '') LIKE ?
        ${/^\d+$/.test(q) ? 'OR u.id = ? OR m.id = ?' : ''}
      )
    `;
    params.push(
      like,
      like,
      like,
      like,
      like,
      like,
      like,
      digits.length >= 4 ? `%${digits}%` : like,
      digits.length >= 4 ? `%${digits}%` : like,
      digits.length >= 4 ? `%${digits}%` : like,
    );
    if (/^\d+$/.test(q)) {
      params.push(Number(q), Number(q));
    }
  }

  const rows = await mysql.query<any[]>(
    `
    SELECT
      m.id AS id,
      m.user_id AS userId,
      u.id AS linkedUserId,
      IFNULL(u.user_code, '') AS userCode,
      IFNULL(NULLIF(u.full_name, ''), IFNULL(NULLIF(m.full_name, ''), IFNULL(NULLIF(m.out_of_app_name, ''), IFNULL(m.recorded_name, '')))) AS fullName,
      IFNULL(m.out_of_app_name, '') AS recordedName,
      IFNULL(u.email, '') AS email,
      IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
      IFNULL(u.mobile_number, '') AS userMobile,
      IFNULL(m.phone, '') AS storedPhone,
      IFNULL(m.display_phone, '') AS displayPhone,
      IFNULL(NULLIF(u.gothram, ''), IFNULL(m.gothram, '')) AS gothram,
      IFNULL(NULLIF(u.nakshatram, ''), IFNULL(m.nakshatram, '')) AS nakshatram,
      IFNULL(ci.name, '') AS cityName,
      m.first_paid_at AS firstPaidAt,
      m.last_paid_at AS lastPaidAt,
      IFNULL(m.payment_count, 0) AS paymentCount,
      m.last_amount AS lastAmount
    FROM homam_master_list m
    LEFT JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
    LEFT JOIN cities ci ON ci.id = u.city_id
    ${searchSql ? `WHERE 1=1 ${searchSql}` : ''}
    ORDER BY m.last_paid_at DESC, m.id DESC
    `,
    params,
  );

  return (rows || []).map(row => {
    const userId = Number(row.linkedUserId || 0);
    const phone = formatPhone(
      row.mobileCountryCode,
      row.userMobile,
      row.displayPhone || row.storedPhone,
    );
    const phones = [
      formatPhoneWithCountry(row.mobileCountryCode, row.userMobile),
      formatPhoneWithCountry(row.mobileCountryCode, row.displayPhone),
      formatPhoneWithCountry(row.mobileCountryCode, row.storedPhone),
    ].filter((value, index, all) => value && all.indexOf(value) === index);
    const dialSource = row.userMobile || row.displayPhone || row.storedPhone;
    const name =
      cleanName(row.fullName) ||
      cleanName(row.recordedName) ||
      phone.mobile ||
      'Name not recorded';
    const recordedName = cleanName(row.recordedName);
    return {
      id: Number(row.id),
      userId,
      userCode: String(row.userCode || ''),
      name,
      recordedName:
        recordedName && recordedName.toLowerCase() !== name.toLowerCase()
          ? recordedName
          : '',
      email: String(row.email || ''),
      mobile: phones[0] || phone.mobile,
      mobileNumber: dialPhone(row.mobileCountryCode, dialSource) || phone.mobileNumber,
      phones,
      cityName: String(row.cityName || ''),
      gothram: String(row.gothram || ''),
      nakshatram: String(row.nakshatram || ''),
      firstPaidAt: String(row.firstPaidAt || ''),
      lastPaidAt: String(row.lastPaidAt || ''),
      paymentCount: Number.isFinite(Number(row.paymentCount))
        ? Number(row.paymentCount)
        : 0,
      lastAmount:
        row.lastAmount != null && Number.isFinite(Number(row.lastAmount))
          ? Number(row.lastAmount)
          : null,
      hasAppAccount: userId > 0,
    };
  });
};
