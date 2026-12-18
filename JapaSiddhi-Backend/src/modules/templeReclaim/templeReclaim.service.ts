import mysql from '../../database/mysql';

let tablesEnsured = false;
let ensureTablesPromise: Promise<void> | null = null;

const ensureTablesInternal = async () => {
  await mysql.query('SELECT 1');
  if (mysql.getEngineName() === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_requests (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        temple_name VARCHAR(200) NOT NULL,
        description TEXT,
        address TEXT,
        target_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        collected_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'ONGOING',
        image_url TEXT,
        video_url TEXT,
        audio_url TEXT,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        completed_at VARCHAR(40) NULL,
        INDEX idx_temple_reclaim_status (status, id)
      )
    `);
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_donations (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        request_id INT NOT NULL,
        user_id INT NULL,
        donor_name VARCHAR(160) NOT NULL DEFAULT '',
        donor_city VARCHAR(160) NOT NULL DEFAULT '',
        donor_phone VARCHAR(30) NOT NULL DEFAULT '',
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        razorpay_order_id VARCHAR(120) NULL,
        razorpay_payment_id VARCHAR(120) NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_temple_donations_req (request_id, id),
        INDEX idx_temple_donations_pay (razorpay_payment_id)
      )
    `);
    try {
      await mysql.query(
        `CREATE UNIQUE INDEX uq_temple_donations_pay ON temple_reclaim_donations (razorpay_payment_id)`,
      );
    } catch {
      // Index already exists.
    }
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        temple_name TEXT NOT NULL,
        description TEXT,
        address TEXT,
        target_amount REAL NOT NULL DEFAULT 0,
        collected_amount REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ONGOING',
        image_url TEXT,
        video_url TEXT,
        audio_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT NULL
      )
    `);
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_temple_reclaim_status ON temple_reclaim_requests (status, id)`,
    );
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_donations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        user_id INTEGER NULL,
        donor_name TEXT NOT NULL DEFAULT '',
        donor_city TEXT NOT NULL DEFAULT '',
        donor_phone TEXT NOT NULL DEFAULT '',
        amount REAL NOT NULL DEFAULT 0,
        razorpay_order_id TEXT NULL,
        razorpay_payment_id TEXT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_temple_donations_req ON temple_reclaim_donations (request_id, id)`,
    );
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_temple_donations_pay ON temple_reclaim_donations (razorpay_payment_id)`,
    );
    try {
      await mysql.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS uq_temple_donations_pay ON temple_reclaim_donations (razorpay_payment_id)`,
      );
    } catch (err: any) {
      console.warn(
        'Temple donations unique payment index not created:',
        err?.message || err,
      );
    }
  }
  for (const col of ['location', 'image_urls', 'video_urls', 'audio_urls']) {
    try {
      await mysql.query(
        `ALTER TABLE temple_reclaim_requests ADD COLUMN ${col} TEXT NULL`,
      );
    } catch {
      // Column already exists.
    }
  }
  tablesEnsured = true;
};

/** Concurrent callers (startup warm-up + first requests) share one setup run. */
export const ensureTables = async (): Promise<void> => {
  if (tablesEnsured) {
    return;
  }
  if (!ensureTablesPromise) {
    ensureTablesPromise = ensureTablesInternal()
      .then(() => {
        tablesEnsured = true;
      })
      .catch(err => {
        ensureTablesPromise = null;
        throw err;
      });
  }
  return ensureTablesPromise;
};

export const normalizeMediaUrls = (
  list: unknown,
  singleFallback?: unknown,
): string[] => {
  const out: string[] = [];
  const push = (val: unknown) => {
    const s = String(val || '').trim();
    if (s && !out.includes(s)) {
      out.push(s);
    }
  };
  if (Array.isArray(list)) {
    for (const item of list) {
      push(item);
    }
  } else if (typeof list === 'string' && list.trim()) {
    try {
      const parsed = JSON.parse(list);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          push(item);
        }
      } else {
        push(list);
      }
    } catch {
      push(list);
    }
  }
  if (out.length === 0 && singleFallback) {
    push(singleFallback);
  }
  return out;
};

export const mapRequest = (row: any) => {
  const targetAmount = Math.max(
    0,
    Number(row.targetAmount ?? row.target_amount ?? 0),
  );
  const collectedAmount = Math.max(
    0,
    Number(row.collectedAmount ?? row.collected_amount ?? 0),
  );
  const remainingAmount = Math.max(
    0,
    Math.round((targetAmount - collectedAmount) * 100) / 100,
  );
  const status =
    String(row.status || '').toUpperCase() === 'COMPLETED' ||
    (targetAmount > 0 && collectedAmount >= targetAmount)
      ? 'COMPLETED'
      : 'ONGOING';
  const imageUrls = normalizeMediaUrls(
    row.imageUrls ?? row.image_urls,
    row.imageUrl ?? row.image_url,
  );
  const videoUrls = normalizeMediaUrls(
    row.videoUrls ?? row.video_urls,
    row.videoUrl ?? row.video_url,
  );
  const audioUrls = normalizeMediaUrls(
    row.audioUrls ?? row.audio_urls,
    row.audioUrl ?? row.audio_url,
  );
  return {
    id: Number(row.id),
    templeName: String(row.templeName ?? row.temple_name ?? ''),
    description: String(row.description ?? ''),
    address: String(row.address ?? ''),
    location: String(row.location ?? ''),
    targetAmount,
    collectedAmount,
    remainingAmount,
    status,
    imageUrl: imageUrls[0] || '',
    videoUrl: videoUrls[0] || '',
    audioUrl: audioUrls[0] || '',
    imageUrls,
    videoUrls,
    audioUrls,
    donorCount: Number(row.donorCount ?? row.donor_count ?? 0),
    createdAt: String(row.createdAt ?? row.created_at ?? ''),
    updatedAt: String(row.updatedAt ?? row.updated_at ?? ''),
    completedAt: row.completedAt ?? row.completed_at ?? null,
  };
};

export const getRequestWithDonorCount = async (requestId: number) => {
  const rows = await mysql.query<any[]>(
    `SELECT
      r.*,
      (SELECT COUNT(*) FROM temple_reclaim_donations d WHERE d.request_id = r.id) AS donorCount
     FROM temple_reclaim_requests r WHERE r.id = ? LIMIT 1`,
    [requestId],
  );
  return rows?.[0] ? mapRequest(rows[0]) : null;
};

const isPaymentCredited = async (paymentId: string) => {
  const rows = await mysql.query<any[]>(
    `SELECT id FROM temple_reclaim_donations WHERE razorpay_payment_id = ? LIMIT 1`,
    [paymentId],
  );
  return Boolean(rows && rows.length > 0);
};

/** Sums the request's donations into collected_amount and sets ONGOING/COMPLETED. */
const recomputeCollected = async (requestId: number) => {
  const reqRows = await mysql.query<any[]>(
    `SELECT target_amount, completed_at FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
    [requestId],
  );
  const reqRow = reqRows?.[0];
  if (!reqRow) {
    return;
  }
  const sumRows = await mysql.query<any[]>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM temple_reclaim_donations WHERE request_id = ?`,
    [requestId],
  );
  const now = new Date().toISOString();
  const newCollected = Math.round(Number(sumRows?.[0]?.total || 0) * 100) / 100;
  const targetAmount = Number(reqRow.target_amount || 0);
  const isCompleted = targetAmount > 0 && newCollected >= targetAmount;
  await mysql.query(
    `UPDATE temple_reclaim_requests
     SET collected_amount = ?, status = ?, completed_at = ?, updated_at = ?
     WHERE id = ?`,
    [
      newCollected,
      isCompleted ? 'COMPLETED' : 'ONGOING',
      isCompleted ? reqRow.completed_at || now : null,
      now,
      requestId,
    ],
  );
};

/**
 * Credits one Razorpay payment to a temple request. Each payment id is credited
 * at most once (checked here and enforced by a unique index), so the app call,
 * the verify/webhook hook and the backfill can all run safely.
 */
export const creditTempleDonation = async (input: {
  requestId: number;
  paymentId: string;
  orderId?: string;
  amount: number;
  userId?: number | null;
  donorName?: string;
  donorCity?: string;
  donorPhone?: string;
  createdAt?: string;
}): Promise<{credited: boolean; found: boolean}> => {
  await ensureTables();
  const paymentId = String(input.paymentId || '').trim().slice(0, 120);
  const amount = Math.round(Number(input.amount || 0) * 100) / 100;
  if (!paymentId || !Number.isFinite(amount) || amount <= 0) {
    return {credited: false, found: false};
  }
  const reqRows = await mysql.query<any[]>(
    `SELECT id FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
    [input.requestId],
  );
  if (!reqRows || reqRows.length === 0) {
    return {credited: false, found: false};
  }
  if (await isPaymentCredited(paymentId)) {
    return {credited: false, found: true};
  }

  const userId = Number(input.userId || 0) || null;
  let donorName = String(input.donorName || '').trim();
  let donorCity = String(input.donorCity || '').trim();
  let donorPhone = String(input.donorPhone || '').trim();
  if (userId) {
    try {
      const uRows = await mysql.query<any[]>(
        `SELECT u.full_name AS fullName, ci.name AS city, u.mobile_number AS mobileNumber
         FROM users u
         LEFT JOIN cities ci ON ci.id = u.city_id
         WHERE u.id = ? LIMIT 1`,
        [userId],
      );
      const u = uRows?.[0];
      if (u) {
        donorName = donorName || String(u.fullName || '').trim();
        donorCity = donorCity || String(u.city || '').trim();
        donorPhone = donorPhone || String(u.mobileNumber || '').trim();
      }
    } catch {
      // Never block crediting a verified payment if profile lookup fails.
    }
  }

  try {
    await mysql.query(
      `INSERT INTO temple_reclaim_donations
        (request_id, user_id, donor_name, donor_city, donor_phone, amount, razorpay_order_id, razorpay_payment_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.requestId,
        userId,
        (donorName || 'Devotee').slice(0, 160),
        donorCity.slice(0, 160),
        donorPhone.slice(0, 30),
        amount,
        String(input.orderId || '').trim().slice(0, 120) || null,
        paymentId,
        input.createdAt || new Date().toISOString(),
      ],
    );
  } catch (err) {
    // A parallel path credited the same payment first (unique index).
    if (await isPaymentCredited(paymentId)) {
      return {credited: false, found: true};
    }
    throw err;
  }
  await recomputeCollected(input.requestId);
  return {credited: true, found: true};
};

/**
 * Syncs an out-of-app Temple Reclaim devotee entry into temple_reclaim_donations
 * (keyed by razorpay_payment_id = 'out_of_app_<id>') and recomputes collected_amount
 * on the affected request(s).
 */
export const syncOutOfAppTempleDonation = async (input: {
  outOfAppId: number;
  requestId?: number | null;
  amount?: number | null;
  donorName?: string;
  donorPhone?: string;
  createdAt?: string;
}): Promise<void> => {
  await ensureTables();
  const paymentKey = `out_of_app_${input.outOfAppId}`;
  const existing = await mysql.query<any[]>(
    `SELECT id, request_id AS requestId FROM temple_reclaim_donations WHERE razorpay_payment_id = ? LIMIT 1`,
    [paymentKey],
  );
  const prevRequestId = Number(existing?.[0]?.requestId || 0);
  const nextRequestId = Number(input.requestId || 0);
  const amount = Math.round(Number(input.amount || 0) * 100) / 100;
  const shouldCredit =
    Number.isFinite(nextRequestId) &&
    nextRequestId > 0 &&
    Number.isFinite(amount) &&
    amount > 0;

  if (!shouldCredit) {
    if (existing && existing.length > 0) {
      await mysql.query(
        `DELETE FROM temple_reclaim_donations WHERE razorpay_payment_id = ?`,
        [paymentKey],
      );
      if (prevRequestId > 0) {
        await recomputeCollected(prevRequestId);
      }
    }
    return;
  }

  const reqRows = await mysql.query<any[]>(
    `SELECT id FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
    [nextRequestId],
  );
  if (!reqRows || reqRows.length === 0) {
    return;
  }

  const donorName = (String(input.donorName || '').trim() || 'Devotee').slice(0, 160);
  const donorPhone = String(input.donorPhone || '').trim().slice(0, 30);

  if (existing && existing.length > 0) {
    await mysql.query(
      `UPDATE temple_reclaim_donations
       SET request_id = ?, donor_name = ?, donor_phone = ?, amount = ?
       WHERE razorpay_payment_id = ?`,
      [nextRequestId, donorName, donorPhone, amount, paymentKey],
    );
  } else {
    await mysql.query(
      `INSERT INTO temple_reclaim_donations
        (request_id, user_id, donor_name, donor_city, donor_phone, amount, razorpay_order_id, razorpay_payment_id, created_at)
       VALUES (?, NULL, ?, '', ?, ?, 'OUT_OF_APP', ?, ?)`,
      [
        nextRequestId,
        donorName,
        donorPhone,
        amount,
        paymentKey,
        input.createdAt || new Date().toISOString(),
      ],
    );
  }

  await recomputeCollected(nextRequestId);
  if (prevRequestId > 0 && prevRequestId !== nextRequestId) {
    await recomputeCollected(prevRequestId);
  }
};

export const removeOutOfAppTempleDonation = async (
  outOfAppId: number,
): Promise<void> => {
  await syncOutOfAppTempleDonation({
    outOfAppId,
    requestId: null,
    amount: 0,
  });
};

const TEMPLE_NOTE_RE = /^\s*temple reclaim:\s*(.+?)\s*$/i;

/** Finds the temple request named in a payment note ("Temple Reclaim: <name>"). */
const findRequestIdForNote = async (note: string): Promise<number | null> => {
  const match = String(note || '').match(TEMPLE_NOTE_RE);
  const title = match?.[1]?.trim();
  if (!title) {
    return null;
  }
  const exact = await mysql.query<any[]>(
    `SELECT id, status FROM temple_reclaim_requests
     WHERE LOWER(TRIM(temple_name)) = LOWER(?)
     ORDER BY id DESC`,
    [title],
  );
  if (exact && exact.length > 0) {
    const ongoing = exact.find(
      row => String(row.status || '').toUpperCase() === 'ONGOING',
    );
    return Number((ongoing || exact[0]).id);
  }
  // Notes are clipped to 80 characters, so a long name may arrive truncated.
  if (title.length >= 50) {
    const prefixRows = await mysql.query<any[]>(
      `SELECT id FROM temple_reclaim_requests WHERE LOWER(temple_name) LIKE LOWER(?)`,
      [`${title.replace(/[%_]/g, '')}%`],
    );
    if (prefixRows && prefixRows.length === 1) {
      return Number(prefixRows[0].id);
    }
  }
  return null;
};

/** Hook for saved Razorpay payments: credits a "Temple Reclaim: <name>" payment. */
export const creditTempleDonationFromRazorpay = async (input: {
  note: string;
  paymentId: string;
  orderId?: string;
  amount: number;
  userId?: number | null;
  donorName?: string;
  donorPhone?: string;
  createdAt?: string;
}) => {
  if (!TEMPLE_NOTE_RE.test(String(input.note || ''))) {
    return false;
  }
  await ensureTables();
  const requestId = await findRequestIdForNote(input.note);
  if (!requestId) {
    console.warn(
      'Temple payment not credited: no temple matches note',
      JSON.stringify(input.note),
      input.paymentId,
    );
    return false;
  }
  const result = await creditTempleDonation({...input, requestId});
  return result.credited;
};

let backfillRunning = false;
let backfillLastRunAt = 0;

/**
 * Credits temple payments that were saved as donations but never reached the
 * temple totals. Throttled; safe to repeat because crediting is idempotent.
 */
export const backfillTempleDonations = async (minGapMs = 2 * 60 * 1000) => {
  if (backfillRunning || Date.now() - backfillLastRunAt < minGapMs) {
    return;
  }
  backfillRunning = true;
  backfillLastRunAt = Date.now();
  try {
    await ensureTables();
    const rows = await mysql.query<any[]>(
      `SELECT d.id, d.user_id AS userId, d.amount, d.transaction_id AS transactionId, d.remarks,
              d.donor_name AS donorName, d.donor_phone AS donorPhone
       FROM donations d
       WHERE d.remarks LIKE 'Seva: Temple Reclaim:%'
         AND UPPER(COALESCE(d.payment_method, '')) = 'RAZORPAY'
         AND UPPER(COALESCE(d.payment_status, '')) = 'SUCCESS'
         AND d.transaction_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM temple_reclaim_donations t
           WHERE t.razorpay_payment_id = d.transaction_id
         )
       ORDER BY d.id ASC
       LIMIT 200`,
    );
    for (const row of rows || []) {
      try {
        const remarks = String(row.remarks || '');
        const note = remarks.split(' | ')[0].replace(/^Seva:\s*/i, '').trim();
        await creditTempleDonationFromRazorpay({
          note,
          paymentId: String(row.transactionId || ''),
          amount: Number(row.amount || 0),
          userId: Number(row.userId || 0) || null,
          donorName: String(row.donorName || ''),
          donorPhone: String(row.donorPhone || ''),
        });
      } catch (err: any) {
        console.error(
          'Temple backfill: could not credit donation',
          row?.id,
          err?.message || err,
        );
      }
    }
  } catch (err: any) {
    console.error('Temple backfill failed:', err?.message || err);
  } finally {
    backfillRunning = false;
  }
};
