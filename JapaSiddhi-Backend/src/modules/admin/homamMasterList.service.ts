import mysql from '../../database/mysql';

/**
 * Unique devotees who have paid for Nithya Homam in the app.
 * One row per user_id — repeat payments only update last_paid / count.
 */

let tableReady = false;

const HOMAM_DONATION_WHERE = `
  d.user_id IS NOT NULL
  AND d.user_id > 0
  AND UPPER(IFNULL(d.payment_status, 'SUCCESS')) = 'SUCCESS'
  AND (
    UPPER(IFNULL(d.donation_type, '')) = 'NITHYA_HOMAM'
    OR LOWER(IFNULL(d.remarks, '')) LIKE '%homam%'
  )
`;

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
        user_id INT NOT NULL,
        first_paid_at VARCHAR(40) NOT NULL,
        last_paid_at VARCHAR(40) NULL,
        payment_count INT NOT NULL DEFAULT 1,
        last_amount DECIMAL(12, 2) NULL,
        created_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uniq_homam_master_user (user_id)
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS homam_master_list (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL UNIQUE,
        first_paid_at TEXT NOT NULL,
        last_paid_at TEXT,
        payment_count INTEGER NOT NULL DEFAULT 1,
        last_amount REAL,
        created_at TEXT NOT NULL
      )
    `);
  }
  tableReady = true;
};

/** Add devotee on first Homam payment; later payments only refresh last_paid. */
export const upsertHomamMasterFromPayment = async (input: {
  userId: number;
  paidAt: string;
  amount: number;
}) => {
  const userId = Number(input.userId);
  if (!Number.isFinite(userId) || userId <= 0) {
    return {added: false};
  }
  await ensureHomamMasterListTable();
  const paidAt = String(input.paidAt || new Date().toISOString()).trim();
  const amount = Number(input.amount);
  const existing = await mysql.query<any[]>(
    `SELECT id, payment_count AS paymentCount FROM homam_master_list WHERE user_id = ? LIMIT 1`,
    [userId],
  );
  if (existing?.length) {
    await mysql.query(
      `
      UPDATE homam_master_list
      SET last_paid_at = ?,
          payment_count = IFNULL(payment_count, 1) + 1,
          last_amount = ?
      WHERE user_id = ?
      `,
      [paidAt, Number.isFinite(amount) ? amount : null, userId],
    );
    return {added: false};
  }
  await mysql.query(
    `
    INSERT INTO homam_master_list
      (user_id, first_paid_at, last_paid_at, payment_count, last_amount, created_at)
    VALUES (?, ?, ?, 1, ?, ?)
    `,
    [
      userId,
      paidAt,
      paidAt,
      Number.isFinite(amount) ? amount : null,
      new Date().toISOString(),
    ],
  );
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
  const existing = await mysql.query<any[]>(
    `SELECT id FROM homam_master_list WHERE user_id = ? LIMIT 1`,
    [uid],
  );
  if (existing?.length) {
    return {added: false};
  }
  const now = String(addedAt || new Date().toISOString()).trim();
  await mysql.query(
    `
    INSERT OR IGNORE INTO homam_master_list
      (user_id, first_paid_at, last_paid_at, payment_count, last_amount, created_at)
    VALUES (?, ?, ?, 1, NULL, ?)
    `,
    [uid, now, now, new Date().toISOString()],
  );
  return {added: true};
};

/** Match an out-of-app Homam phone number (last 10 digits) to app users and sync to master list. */
export const syncOutOfAppHomamPhoneToMaster = async (
  phone: string,
  addedAt?: string,
) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const last10 = digits.slice(-10);
  if (last10.length < 10) {
    return {synced: 0};
  }
  const users = await mysql.query<any[]>(
    `
    SELECT id, mobile_number AS mobileNumber
    FROM users
    WHERE deleted_at IS NULL
      AND (mobile_number = ? OR mobile_number LIKE ?)
    LIMIT 10
    `,
    [last10, `%${last10}`],
  );
  let synced = 0;
  for (const user of users || []) {
    const userLast10 = String(user.mobileNumber || '')
      .replace(/\D/g, '')
      .slice(-10);
    if (userLast10 !== last10) {
      continue;
    }
    const res = await ensureHomamMasterUser(Number(user.id), addedAt);
    if (res.added) {
      synced += 1;
    }
  }
  return {synced};
};

export const isUserInHomamMasterList = async (
  userId: number,
): Promise<{id: number; createdAt: string} | null> => {
  const uid = Number(userId);
  if (!Number.isFinite(uid) || uid <= 0) {
    return null;
  }
  await ensureHomamMasterListTable();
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
 * Fill master list from all historical successful Homam donations,
 * manually added Nithya Homam devotees, and out-of-app Homam devotees with app accounts.
 * Existing rows are left alone (UNIQUE user_id — no duplicates).
 */
export const backfillHomamMasterList = async () => {
  await ensureHomamMasterListTable();
  const before = await mysql.query<any[]>(
    `SELECT COUNT(*) AS total FROM homam_master_list`,
  );
  const beforeCount = Number(before?.[0]?.total || 0);
  const now = new Date().toISOString();

  // Insert only missing users (INSERT OR IGNORE → ON CONFLICT DO NOTHING on Postgres).
  await mysql.query(
    `
    INSERT OR IGNORE INTO homam_master_list
      (user_id, first_paid_at, last_paid_at, payment_count, last_amount, created_at)
    SELECT
      d.user_id,
      MIN(IFNULL(d.donated_at, d.created_at)),
      MAX(IFNULL(d.donated_at, d.created_at)),
      COUNT(*),
      NULL,
      ?
    FROM donations d
    WHERE ${HOMAM_DONATION_WHERE}
    GROUP BY d.user_id
    `,
    [now],
  );

  // Sync manually added Nithya Homam devotees (admin seva_message_recipients).
  try {
    await mysql.query(
      `
      INSERT OR IGNORE INTO homam_master_list
        (user_id, first_paid_at, last_paid_at, payment_count, last_amount, created_at)
      SELECT
        r.user_id,
        MIN(IFNULL(r.created_at, ?)),
        MAX(IFNULL(r.created_at, ?)),
        1,
        NULL,
        ?
      FROM seva_message_recipients r
      WHERE UPPER(IFNULL(r.seva_type, '')) = 'NITHYA_HOMAM'
        AND r.user_id IS NOT NULL
        AND r.user_id > 0
      GROUP BY r.user_id
      `,
      [now, now, now],
    );
  } catch {
    // Table may not exist yet on a fresh database.
  }

  // Sync out-of-app Homam devotees whose phone matches a registered app user.
  try {
    const outRows = await mysql.query<any[]>(
      `
      SELECT phone, created_at AS createdAt
      FROM out_of_app_devotees
      WHERE UPPER(IFNULL(seva_type, '')) = 'HOMAM'
      `,
    );
    for (const row of outRows || []) {
      await syncOutOfAppHomamPhoneToMaster(
        String(row.phone || ''),
        String(row.createdAt || now),
      );
    }
  } catch {
    // Table may not exist yet on a fresh database.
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
  userId: number;
  userCode: string;
  name: string;
  email: string;
  mobile: string;
  mobileNumber: string;
  cityName: string;
  gothram: string;
  nakshatram: string;
  firstPaidAt: string;
  lastPaidAt: string;
  paymentCount: number;
  lastAmount: number | null;
};

export const listHomamMaster = async (search = ''): Promise<HomamMasterRow[]> => {
  await ensureHomamMasterListTable();
  // Keep list complete for historical payers (safe: skips already-present users).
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
        OR lower(IFNULL(u.email, '')) LIKE ?
        OR lower(IFNULL(u.user_code, '')) LIKE ?
        OR IFNULL(u.mobile_number, '') LIKE ?
        ${/^\d+$/.test(q) ? 'OR u.id = ?' : ''}
      )
    `;
    params.push(like, like, like, digits.length >= 4 ? `%${digits}%` : like);
    if (/^\d+$/.test(q)) {
      params.push(Number(q));
    }
  }

  const rows = await mysql.query<any[]>(
    `
    SELECT
      m.user_id AS userId,
      IFNULL(u.user_code, '') AS userCode,
      IFNULL(u.full_name, 'Devotee') AS fullName,
      IFNULL(u.email, '') AS email,
      IFNULL(u.mobile_country_code, '91') AS mobileCountryCode,
      IFNULL(u.mobile_number, '') AS mobileNumber,
      IFNULL(u.gothram, '') AS gothram,
      IFNULL(u.nakshatram, '') AS nakshatram,
      IFNULL(ci.name, '') AS cityName,
      m.first_paid_at AS firstPaidAt,
      m.last_paid_at AS lastPaidAt,
      IFNULL(m.payment_count, 1) AS paymentCount,
      m.last_amount AS lastAmount
    FROM homam_master_list m
    JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
    LEFT JOIN cities ci ON ci.id = u.city_id
    WHERE 1 = 1
      ${searchSql}
    ORDER BY m.last_paid_at DESC, m.id DESC
    `,
    params,
  );

  return (rows || []).map(row => {
    const cc = String(row.mobileCountryCode || '91').replace(/\D/g, '') || '91';
    const num = String(row.mobileNumber || '').replace(/\D/g, '');
    const mobile = num ? (num.length === 10 ? `+${cc}${num}` : `+${num}`) : '';
    return {
      userId: Number(row.userId),
      userCode: String(row.userCode || ''),
      name: String(row.fullName || 'Devotee'),
      email: String(row.email || ''),
      mobile,
      mobileNumber: String(row.mobileNumber || ''),
      cityName: String(row.cityName || ''),
      gothram: String(row.gothram || ''),
      nakshatram: String(row.nakshatram || ''),
      firstPaidAt: String(row.firstPaidAt || ''),
      lastPaidAt: String(row.lastPaidAt || ''),
      paymentCount: Number(row.paymentCount) || 1,
      lastAmount:
        row.lastAmount != null && Number.isFinite(Number(row.lastAmount))
          ? Number(row.lastAmount)
          : null,
    };
  });
};
