import mysql from '../../database/mysql';

let tableReady = false;

const ensureExtraColumns = async () => {
  const add = async (sql: string) => {
    try {
      await mysql.query(sql);
    } catch {
      // Column already exists.
    }
  };
  await add(`ALTER TABLE autopay_requests ADD COLUMN preferred_date TEXT`);
  await add(
    `ALTER TABLE autopay_requests ADD COLUMN preferred_date VARCHAR(20) NULL`,
  );
  // Optional phone linked to PhonePe / GPay / Paytm / UPI (may differ from profile).
  await add(`ALTER TABLE autopay_requests ADD COLUMN upi_mobile TEXT`);
  await add(
    `ALTER TABLE autopay_requests ADD COLUMN upi_mobile VARCHAR(30) NULL`,
  );
};

export const ensureAutopayTable = async () => {
  if (tableReady) return;
  const engine = mysql.getEngineName();
  try {
    if (engine === 'postgres') {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS autopay_requests (
          id SERIAL PRIMARY KEY,
          user_id INTEGER,
          full_name TEXT NOT NULL,
          mobile TEXT NOT NULL,
          amount NUMERIC(10, 2),
          status TEXT NOT NULL DEFAULT 'Pending',
          notes TEXT,
          preferred_date TEXT,
          upi_mobile TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::TEXT,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP::TEXT
        )
      `);
    } else if (engine === 'sqlite') {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS autopay_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          full_name TEXT NOT NULL,
          mobile TEXT NOT NULL,
          amount REAL,
          status TEXT NOT NULL DEFAULT 'Pending',
          notes TEXT,
          preferred_date TEXT,
          upi_mobile TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);
    } else {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS autopay_requests (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NULL,
          full_name VARCHAR(150) NOT NULL,
          mobile VARCHAR(30) NOT NULL,
          amount DECIMAL(10, 2) NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Pending',
          notes TEXT NULL,
          preferred_date VARCHAR(20) NULL,
          upi_mobile VARCHAR(30) NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);
    }
    await ensureExtraColumns();
    tableReady = true;
  } catch (error) {
    console.error('Could not ensure autopay_requests table:', error);
  }
};

/** Day of month 1–30 for monthly debit. */
export const normalizePreferredDay = (raw: unknown) => {
  const day = Math.floor(Number(raw));
  if (!Number.isFinite(day) || day < 1 || day > 30) {
    return null;
  }
  return day;
};

export interface CreateAutopayInput {
  userId?: number | null;
  fullName: string;
  mobile: string;
  amount?: number | null;
  notes?: string | null;
  preferredDate?: string | number | null;
  /** Optional phone linked to UPI / PhonePe / GPay / Paytm. */
  upiMobile?: string | null;
}

const normalizeMobile = (raw: string) =>
  String(raw || '')
    .replace(/[^\d]/g, '')
    .slice(-10);

/** Active = still open with the team (not Completed / deleted). */
export const findActiveAutopayRequest = async (opts: {
  userId?: number | null;
  mobile?: string | null;
}) => {
  await ensureAutopayTable();
  const userId = opts.userId ? Number(opts.userId) : null;
  const mobile = normalizeMobile(String(opts.mobile || ''));

  if (userId && Number.isFinite(userId) && userId > 0) {
    const byUser = await mysql.query<any[]>(
      `
      SELECT id, user_id AS userId, full_name AS fullName, mobile, amount, status, notes,
             preferred_date AS preferredDate, upi_mobile AS upiMobile, created_at AS createdAt
      FROM autopay_requests
      WHERE user_id = ?
        AND LOWER(TRIM(status)) IN ('pending', 'contacted')
      ORDER BY id DESC
      LIMIT 1
      `,
      [userId],
    );
    if (byUser?.[0]) {
      return byUser[0];
    }
  }

  if (mobile.length >= 10) {
    const byMobile = await mysql.query<any[]>(
      `
      SELECT id, user_id AS userId, full_name AS fullName, mobile, amount, status, notes,
             preferred_date AS preferredDate, upi_mobile AS upiMobile, created_at AS createdAt
      FROM autopay_requests
      WHERE LOWER(TRIM(status)) IN ('pending', 'contacted')
      ORDER BY id DESC
      LIMIT 40
      `,
    );
    const match = (byMobile || []).find(row => {
      const rowMobile = normalizeMobile(String(row.mobile || ''));
      return rowMobile.length >= 10 && rowMobile === mobile;
    });
    if (match) {
      return match;
    }
  }

  return null;
};

export const getAutopayStatusForUser = async (opts: {
  userId?: number | null;
  mobile?: string | null;
}) => {
  const existing = await findActiveAutopayRequest(opts);
  if (!existing) {
    return {submitted: false as const};
  }
  return {
    submitted: true as const,
    id: String(existing.id),
    status: String(existing.status || 'Pending'),
    amount: existing.amount != null ? Number(existing.amount) : null,
    createdAt: String(existing.createdAt || ''),
  };
};

export const createAutopayRequest = async (input: CreateAutopayInput) => {
  await ensureAutopayTable();
  const name = String(input.fullName || 'Devotee').trim().slice(0, 150);
  const mobile = String(input.mobile || '').replace(/[^\d+]/g, '').slice(0, 30);
  const amount = Number(input.amount) > 0 ? Number(input.amount) : null;
  const preferredDay = normalizePreferredDay(input.preferredDate);
  if (!preferredDay) {
    throw new Error('Please select your preferred date (day 1–30) for monthly support.');
  }
  const preferredDate = String(preferredDay);
  const upiMobile = String(input.upiMobile || '')
    .replace(/[^\d+]/g, '')
    .slice(0, 30);
  const baseNotes = input.notes ? String(input.notes).slice(0, 400) : '';
  const notes = `${baseNotes}${baseNotes ? ' · ' : ''}Preferred date: Day ${preferredDay} every month`.slice(
    0,
    500,
  );
  const userId = input.userId ? Number(input.userId) : null;

  const existing = await findActiveAutopayRequest({userId, mobile});
  if (existing) {
    return {
      id: existing.id,
      fullName: String(existing.fullName || name),
      mobile: String(existing.mobile || mobile),
      amount:
        existing.amount != null ? Number(existing.amount) : amount,
      status: String(existing.status || 'Pending'),
      preferredDate: existing.preferredDate
        ? String(existing.preferredDate)
        : null,
      upiMobile: existing.upiMobile ? String(existing.upiMobile) : '',
      alreadySubmitted: true as const,
    };
  }

  const result: any = await mysql.query(
    `INSERT INTO autopay_requests
       (user_id, full_name, mobile, amount, status, notes, preferred_date, upi_mobile)
     VALUES (?, ?, ?, ?, 'Pending', ?, ?, ?)`,
    [userId, name, mobile, amount, notes, preferredDate, upiMobile || null],
  );

  return {
    id: result?.insertId || result?.rows?.[0]?.id || 1,
    fullName: name,
    mobile,
    amount,
    status: 'Pending',
    preferredDate,
    upiMobile,
    alreadySubmitted: false as const,
  };
};

export const getAutopayRequests = async () => {
  await ensureAutopayTable();
  const rows = await mysql.query<any[]>(
    `SELECT a.id, a.user_id AS userId, a.full_name AS fullName, a.mobile, a.amount, a.status, a.notes,
            a.preferred_date AS preferredDate, a.upi_mobile AS upiMobile, a.created_at AS createdAt,
            u.email AS email
     FROM autopay_requests a
     LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC`,
  );
  const list = rows || [];

  // Older requests may have no user_id; match those by mobile number.
  const unlinked = Array.from(
    new Set(
      list
        .filter(r => !r.userId)
        .map(r => normalizeMobile(String(r.mobile || '')))
        .filter(m => m.length === 10),
    ),
  );
  const emailByMobile = new Map<string, string>();
  if (unlinked.length) {
    const users = await mysql.query<any[]>(
      `SELECT mobile_number AS mobileNumber, email FROM users
       WHERE mobile_number IN (${unlinked.map(() => '?').join(',')})`,
      unlinked,
    );
    for (const user of users || []) {
      const email = String(user.email || '').trim();
      if (email) {
        emailByMobile.set(normalizeMobile(String(user.mobileNumber || '')), email);
      }
    }
  }

  return list.map(r => ({
    id: String(r.id),
    userId: r.userId ? Number(r.userId) : null,
    fullName: String(r.fullName || r.full_name || 'Devotee'),
    mobile: String(r.mobile || ''),
    email: r.userId
      ? String(r.email || '').trim()
      : emailByMobile.get(normalizeMobile(String(r.mobile || ''))) || '',
    amount: r.amount ? Number(r.amount) : null,
    status: String(r.status || 'Pending'),
    notes: r.notes ? String(r.notes) : '',
    preferredDate: r.preferredDate ? String(r.preferredDate) : '',
    upiMobile: r.upiMobile ? String(r.upiMobile) : '',
    createdAt: String(r.createdAt || r.created_at || new Date().toISOString()),
  }));
};

export const updateAutopayStatus = async (id: string | number, status: string) => {
  await ensureAutopayTable();
  const cleanStatus = String(status || 'Pending').trim();
  await mysql.query(
    `UPDATE autopay_requests SET status = ? WHERE id = ?`,
    [cleanStatus, Number(id)],
  );
  return {success: true, id, status: cleanStatus};
};

export const deleteAutopayRequest = async (id: string | number) => {
  await ensureAutopayTable();
  const requestId = Number(id);
  if (!Number.isFinite(requestId) || requestId < 1) {
    throw new Error('Invalid autopay request id.');
  }
  await mysql.query(`DELETE FROM autopay_requests WHERE id = ?`, [requestId]);
  return {success: true, id: String(requestId)};
};
