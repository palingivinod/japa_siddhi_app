import mysql from '../../database/mysql';
import {sqlCompact} from '../../utils/adminSearch';

export type PreviousOrderRow = {
  id: string;
  orderNo: string;
  product: string;
  orderType: string;
  status: string;
  createdAt: string;
  userReceived: boolean;
  userReceivedAt: string;
};

const clean = (value: unknown) => String(value ?? '').trim();

const last10 = (value: unknown) => clean(value).replace(/\D/g, '').slice(-10);

const usablePhone = (value: unknown) => {
  const digits = last10(value);
  if (digits.length !== 10) {
    return '';
  }
  if (/^(\d)\1{9}$/.test(digits)) {
    return '';
  }
  return digits;
};

const normalizeEmail = (value: unknown) => {
  const email = clean(value).toLowerCase();
  if (!email.includes('@') || email.length < 5 || email === '-') {
    return '';
  }
  return email;
};

const remarkValue = (remarks: string, label: string) => {
  const matches = String(remarks || '')
    .split(/\r?\n|\s*\|\s*/)
    .map(line => line.trim())
    .filter(line => line.toLowerCase().startsWith(`${label.toLowerCase()}:`));
  if (!matches.length) {
    return '';
  }
  return matches[matches.length - 1].slice(label.length + 1).trim();
};

const cleanTimestamp = (value: unknown) => {
  const raw = clean(value);
  return raw || '';
};

const formatStatus = (value: unknown) =>
  String(value || 'Processing')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, c => c.toUpperCase());

const mapPreviousOrder = (row: any): PreviousOrderRow => {
  const rawNo = String(row.orderNumber || row.id || '');
  return {
    id: String(row.id),
    orderNo: rawNo.startsWith('#') ? rawNo : `#${rawNo}`,
    product: String(
      row.itemName ||
        (row.orderType ? String(row.orderType).replace(/_/g, ' ') : 'Order'),
    ),
    orderType: String(row.orderType || ''),
    status: formatStatus(row.orderStatus),
    createdAt: cleanTimestamp(row.createdAt) || '',
    userReceived: Boolean(Number(row.userReceived || 0)),
    userReceivedAt: cleanTimestamp(row.userReceivedAt) || '',
  };
};

const addPhone = (phones: Set<string>, value: unknown) => {
  const phone = usablePhone(value);
  if (phone) {
    phones.add(phone);
  }
};

const addEmail = (emails: Set<string>, value: unknown) => {
  const email = normalizeEmail(value);
  if (email) {
    emails.add(email);
  }
};

/** Phones and emails that identify the same devotee on this order. */
export const collectOrderPersonIdentity = (row: any, detail: any) => {
  const remarks = clean(row?.remarks || detail?.remarks);
  const phones = new Set<string>();
  const emails = new Set<string>();
  const userIds = new Set<number>();

  const userId = Number(row?.userId || detail?.userId || 0) || 0;
  if (userId > 0) {
    userIds.add(userId);
  }

  addPhone(phones, row?.customerMobile);
  addPhone(phones, row?.claimMobile);
  addPhone(phones, row?.banaMobile);
  addPhone(phones, detail?.customerMobile);
  addPhone(phones, detail?.mobileNumber);
  addPhone(phones, detail?.delivery?.mobile);
  addPhone(phones, detail?.delivery?.alternateMobile);
  addPhone(phones, remarkValue(remarks, 'Mobile'));
  addPhone(phones, remarkValue(remarks, 'Alternate Mobile'));
  addPhone(phones, remarkValue(remarks, 'Alternative Number'));
  addPhone(phones, remarkValue(remarks, 'Alternative Mobile'));
  addPhone(phones, remarkValue(remarks, 'Alternate Number'));

  addEmail(emails, row?.customerEmail);
  addEmail(emails, row?.banaEmail);
  addEmail(emails, detail?.customerEmail);
  addEmail(emails, detail?.delivery?.email);
  addEmail(emails, remarkValue(remarks, 'Email'));

  return {
    userIds: [...userIds],
    phones: [...phones],
    emails: [...emails],
  };
};

const expandUserIds = async (
  userIds: number[],
  phones: string[],
  emails: string[],
) => {
  const ids = new Set(userIds.filter(id => id > 0));
  if (!phones.length && !emails.length) {
    return [...ids];
  }
  const clauses: string[] = [];
  const params: string[] = [];
  for (const phone of phones) {
    clauses.push(`${sqlCompact('u.mobile_number')} LIKE ?`);
    params.push(`%${phone}%`);
    clauses.push(
      `${sqlCompact("IFNULL(u.mobile_country_code, '') || IFNULL(u.mobile_number, '')")} LIKE ?`,
    );
    params.push(`%${phone}%`);
  }
  for (const email of emails) {
    clauses.push(`LOWER(IFNULL(u.email, '')) = ?`);
    params.push(email);
  }
  try {
    const rows = await mysql.query<any[]>(
      `
      SELECT u.id
      FROM users u
      WHERE ${clauses.join(' OR ')}
      LIMIT 40
      `,
      params,
    );
    for (const row of rows || []) {
      const id = Number(row.id || 0) || 0;
      if (id > 0) {
        ids.add(id);
      }
    }
  } catch {
    // Keep the current order user id if the wider user search fails.
  }
  return [...ids];
};

const previousOrderSelect = (withMilestone: boolean) => `
  SELECT
    o.id,
    o.order_number AS orderNumber,
    o.item_name AS itemName,
    o.order_type AS orderType,
    o.order_status AS orderStatus,
    o.created_at AS createdAt,
    COALESCE(o.user_received, 0) AS userReceived,
    o.user_received_at AS userReceivedAt
  FROM orders o
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN challenge_reward_claims crc ON crc.order_id = o.id
  LEFT JOIN bana_lingam bl ON bl.order_id = o.id
  ${withMilestone ? 'LEFT JOIN milestone_reward_claims mrc ON mrc.order_id = o.id' : ''}
`;

/**
 * Other orders for the same person: same user id, or the same phone / email
 * on the profile, claim, bana, milestone, or order remarks.
 */
export const loadPreviousOrdersForPerson = async (
  orderId: number,
  row: any,
  detail: any,
): Promise<PreviousOrderRow[]> => {
  const identity = collectOrderPersonIdentity(row, detail);
  const userIds = await expandUserIds(
    identity.userIds,
    identity.phones,
    identity.emails,
  );
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (userIds.length) {
    clauses.push(`o.user_id IN (${userIds.map(() => '?').join(',')})`);
    params.push(...userIds);
  }
  for (const phone of identity.phones) {
    const like = `%${phone}%`;
    clauses.push(`${sqlCompact('u.mobile_number')} LIKE ?`);
    params.push(like);
    clauses.push(`IFNULL(o.remarks, '') LIKE ?`);
    params.push(like);
    clauses.push(`IFNULL(crc.mobile, '') LIKE ?`);
    params.push(like);
    clauses.push(`IFNULL(bl.mobile, '') LIKE ?`);
    params.push(like);
  }
  for (const email of identity.emails) {
    clauses.push(`LOWER(IFNULL(u.email, '')) = ?`);
    params.push(email);
    clauses.push(`LOWER(IFNULL(bl.email, '')) = ?`);
    params.push(email);
    clauses.push(`LOWER(IFNULL(o.remarks, '')) LIKE ?`);
    params.push(`%${email}%`);
  }

  if (!clauses.length) {
    return [];
  }

  const run = async (withMilestone: boolean) => {
    const milestoneClauses = [...clauses];
    const milestoneParams = [...params];
    if (withMilestone) {
      for (const phone of identity.phones) {
        milestoneClauses.push(`IFNULL(mrc.mobile, '') LIKE ?`);
        milestoneParams.push(`%${phone}%`);
      }
    }
    return mysql.query<any[]>(
      `
      ${previousOrderSelect(withMilestone)}
      WHERE o.id <> ?
        AND (${milestoneClauses.join(' OR ')})
      ORDER BY o.id DESC
      LIMIT 50
      `,
      [orderId, ...milestoneParams],
    );
  };

  let rows: any[] = [];
  try {
    rows = await run(true);
  } catch {
    try {
      rows = await run(false);
    } catch {
      if (!userIds.length) {
        return [];
      }
      rows = await mysql.query<any[]>(
        `
        SELECT
          o.id,
          o.order_number AS orderNumber,
          o.item_name AS itemName,
          o.order_type AS orderType,
          o.order_status AS orderStatus,
          o.created_at AS createdAt,
          COALESCE(o.user_received, 0) AS userReceived,
          o.user_received_at AS userReceivedAt
        FROM orders o
        WHERE o.user_id IN (${userIds.map(() => '?').join(',')})
          AND o.id <> ?
        ORDER BY o.id DESC
        LIMIT 50
        `,
        [...userIds, orderId],
      );
    }
  }

  const seen = new Set<string>();
  const out: PreviousOrderRow[] = [];
  for (const item of rows || []) {
    const id = String(item.id || '');
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(mapPreviousOrder(item));
  }
  return out;
};
