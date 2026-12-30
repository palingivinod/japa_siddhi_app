import mysql from '../../database/mysql';

export type UserDonationRow = {
  id: string;
  date: string;
  amount: number;
  purpose: string;
};

export type UserAutopayRow = {
  id: string;
  date: string;
  amount: number;
  status: string;
  purpose: string;
};

const clean = (value: unknown) => String(value ?? '').trim();

const last10 = (value: unknown) => clean(value).replace(/\D/g, '').slice(-10);

const remarkField = (remarks: string, label: string) => {
  const match = String(remarks || '').match(
    new RegExp(`${label}:\\s*([^|]+)`, 'i'),
  );
  return match ? match[1].trim() : '';
};

const purposeOf = (row: {
  donationType?: unknown;
  occasion?: unknown;
  remarks?: unknown;
}) => {
  const remarks = clean(row.remarks);
  const occasion =
    clean(row.occasion) || remarkField(remarks, 'Occasion') || '';
  if (occasion) {
    return occasion;
  }
  const purpose = remarkField(remarks, 'Purpose') || remarkField(remarks, 'Seva');
  if (purpose) {
    return purpose;
  }
  const type = clean(row.donationType).toUpperCase();
  if (type === 'NITHYA_HOMAM') {
    return 'Nithya Homam';
  }
  if (type === 'ANNADANAM') {
    return 'Anna Santharpana';
  }
  if (type.includes('MONTHLY')) {
    return 'Monthly Support';
  }
  if (remarks && !remarks.includes('|') && remarks.length <= 80) {
    return remarks;
  }
  return 'Donation';
};

const isPaid = (status: unknown) => {
  const value = clean(status).toUpperCase();
  return !value || value === 'SUCCESS' || value === 'PAID' || value === 'COMPLETED';
};

const phoneMatches = (stored: unknown, mobile: string) => {
  const digits = last10(stored);
  return mobile.length === 10 && digits === mobile;
};

export const loadUserGivingHistory = async (
  userId: number,
  mobileRaw: string,
): Promise<{donations: UserDonationRow[]; autopayRequests: UserAutopayRow[]}> => {
  const mobile = last10(mobileRaw);
  const donations: UserDonationRow[] = [];
  const autopayRequests: UserAutopayRow[] = [];

  try {
    const {ensureDonationColumns} = await import('../payments/razorpay.service');
    await ensureDonationColumns();
  } catch {
    // Donation columns are best-effort.
  }

  try {
    let rows: any[] = [];
    try {
      rows = await mysql.query<any[]>(
        `
        SELECT
          id,
          user_id AS userId,
          amount,
          donation_type AS donationType,
          remarks,
          occasion,
          donor_phone AS donorPhone,
          payment_status AS paymentStatus,
          IFNULL(donated_at, created_at) AS donatedAt
        FROM donations
        WHERE (? > 0 AND user_id = ?)
           OR (? <> '' AND IFNULL(donor_phone, '') LIKE ?)
        ORDER BY id DESC
        LIMIT 100
        `,
        [userId, userId, mobile, mobile ? `%${mobile}` : ''],
      );
    } catch {
      rows = await mysql.query<any[]>(
        `
        SELECT
          id,
          user_id AS userId,
          amount,
          donation_type AS donationType,
          remarks,
          payment_status AS paymentStatus,
          IFNULL(donated_at, created_at) AS donatedAt
        FROM donations
        WHERE ? > 0 AND user_id = ?
        ORDER BY id DESC
        LIMIT 100
        `,
        [userId, userId],
      );
    }
    const seen = new Set<string>();
    for (const row of rows || []) {
      const id = String(row.id || '');
      const sameUser = userId > 0 && Number(row.userId || 0) === userId;
      if (!id || seen.has(id) || (!sameUser && !phoneMatches(row.donorPhone, mobile))) {
        continue;
      }
      if (!isPaid(row.paymentStatus)) {
        continue;
      }
      seen.add(id);
      donations.push({
        id,
        date: clean(row.donatedAt),
        amount: Number(row.amount || 0) || 0,
        purpose: purposeOf(row),
      });
    }
  } catch {
    // Keep order details available if donation history cannot load.
  }

  try {
    const {ensureAutopayTable} = await import('../donation/autopay.service');
    await ensureAutopayTable();
    const rows = await mysql.query<any[]>(
      `
      SELECT
        id,
        user_id AS userId,
        mobile,
        amount,
        status,
        created_at AS createdAt
      FROM autopay_requests
      WHERE (? > 0 AND user_id = ?)
         OR (? <> '' AND IFNULL(mobile, '') LIKE ?)
      ORDER BY id DESC
      LIMIT 40
      `,
      [userId, userId, mobile, mobile ? `%${mobile}` : ''],
    );
    const seen = new Set<string>();
    for (const row of rows || []) {
      const id = String(row.id || '');
      const sameUser = userId > 0 && Number(row.userId || 0) === userId;
      if (!id || seen.has(id) || (!sameUser && !phoneMatches(row.mobile, mobile))) {
        continue;
      }
      seen.add(id);
      autopayRequests.push({
        id,
        date: clean(row.createdAt),
        amount: Number(row.amount || 0) || 0,
        status: clean(row.status) || 'Pending',
        purpose: 'Auto Pay request',
      });
    }
  } catch {
    // Keep order details available if autopay history cannot load.
  }

  return {donations, autopayRequests};
};
