import mysql from '../../database/mysql';
import AppError from '../../utils/appError';

export type OrderBlockedUser = {
  id: string;
  userId: number;
  userCode: string;
  name: string;
  email: string;
  mobile: string;
  orderName: string;
  orderId: string;
  blocked: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ActiveOrderBlock = {
  blocked: true;
  orderName: string;
  orderId: string;
  userId: number;
};

let tableReady = false;

const nowIso = () => new Date().toISOString();

const newId = () =>
  `obu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const ensureTable = async () => {
  if (tableReady) {
    return;
  }
  const engine = mysql.getEngineName() || 'sqlite';
  if (engine === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS order_blocked_users (
        id VARCHAR(40) PRIMARY KEY,
        user_id INT NOT NULL,
        order_name VARCHAR(255) NULL,
        order_id_text VARCHAR(120) NULL,
        is_blocked TINYINT(1) NOT NULL DEFAULT 1,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uniq_order_blocked_user (user_id)
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS order_blocked_users (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE,
        order_name TEXT,
        order_id_text TEXT,
        is_blocked INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }
  tableReady = true;
};

const mapJoinedRow = (row: any): OrderBlockedUser => {
  const country = String(row.mobileCountryCode || row.mobile_country_code || '').trim();
  const number = String(row.mobileNumber || row.mobile_number || '').trim();
  const mobile =
    String(row.mobile || '').trim() ||
    [country, number].filter(Boolean).join(' ').trim() ||
    number;
  return {
    id: String(row.id),
    userId: Number(row.user_id || row.userId || 0),
    userCode: String(row.userCode || row.user_code || '').trim(),
    name: String(row.fullName || row.full_name || row.name || '').trim(),
    email: String(row.email || '').trim(),
    mobile,
    orderName: String(row.order_name || row.orderName || '').trim(),
    orderId: String(row.order_id_text || row.orderId || '').trim(),
    blocked: Number(row.is_blocked ?? row.blocked ?? 0) === 1,
    createdAt: String(row.created_at || row.createdAt || ''),
    updatedAt: String(row.updated_at || row.updatedAt || ''),
  };
};

const SELECT_JOIN = `
  SELECT
    b.id,
    b.user_id,
    b.order_name,
    b.order_id_text,
    b.is_blocked,
    b.created_at,
    b.updated_at,
    u.user_code AS userCode,
    u.full_name AS fullName,
    u.email AS email,
    u.mobile_country_code AS mobileCountryCode,
    u.mobile_number AS mobileNumber
  FROM order_blocked_users b
  LEFT JOIN users u ON u.id = b.user_id
`;

export const listOrderBlockedUsers = async (): Promise<OrderBlockedUser[]> => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `
    ${SELECT_JOIN}
    ORDER BY b.updated_at DESC, b.id DESC
    `,
  );
  return (rows || []).map(mapJoinedRow);
};

export const getOrderBlockedUserById = async (
  id: string,
): Promise<OrderBlockedUser | null> => {
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `
    ${SELECT_JOIN}
    WHERE b.id = ?
    LIMIT 1
    `,
    [String(id || '').trim()],
  );
  if (!rows?.length) {
    return null;
  }
  return mapJoinedRow(rows[0]);
};

export const getActiveOrderBlockForUser = async (
  userId: number,
): Promise<ActiveOrderBlock | null> => {
  const id = Number(userId || 0);
  if (!id) {
    return null;
  }
  await ensureTable();
  const rows = await mysql.query<any[]>(
    `
    SELECT user_id, order_name, order_id_text, is_blocked
    FROM order_blocked_users
    WHERE user_id = ?
      AND is_blocked = 1
    LIMIT 1
    `,
    [id],
  );
  if (!rows?.length) {
    return null;
  }
  const row = rows[0];
  return {
    blocked: true,
    userId: Number(row.user_id || id),
    orderName: String(row.order_name || '').trim() || 'your order',
    orderId: String(row.order_id_text || '').trim() || '—',
  };
};

export const createOrderBlockedUser = async (input: {
  userId: number;
  orderName?: string | null;
  orderId?: string | null;
  blocked?: boolean;
}): Promise<OrderBlockedUser> => {
  await ensureTable();
  const userId = Number(input.userId || 0);
  if (!userId) {
    throw new AppError('User id is required.', 400);
  }

  const users = await mysql.query<any[]>(
    `SELECT id FROM users WHERE id = ? LIMIT 1`,
    [userId],
  );
  if (!users?.length) {
    throw new AppError('User not found.', 404);
  }

  const existing = await mysql.query<any[]>(
    `SELECT id FROM order_blocked_users WHERE user_id = ? LIMIT 1`,
    [userId],
  );
  if (existing?.length) {
    throw new AppError('This user is already in Order Blocked Users.', 400);
  }

  const id = newId();
  const now = nowIso();
  const orderName = String(input.orderName || '').trim();
  const orderId = String(input.orderId || '').trim();
  const blocked = input.blocked === false ? 0 : 1;

  await mysql.query(
    `
    INSERT INTO order_blocked_users (
      id, user_id, order_name, order_id_text, is_blocked, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    [id, userId, orderName || null, orderId || null, blocked, now, now],
  );

  const created = await getOrderBlockedUserById(id);
  if (!created) {
    throw new AppError('Could not create blocked user card.', 500);
  }
  return created;
};

export const updateOrderBlockedUser = async (
  id: string,
  input: {
    orderName?: string | null;
    orderId?: string | null;
    blocked?: boolean;
  },
): Promise<OrderBlockedUser> => {
  await ensureTable();
  const cardId = String(id || '').trim();
  const current = await getOrderBlockedUserById(cardId);
  if (!current) {
    throw new AppError('Blocked user card not found.', 404);
  }

  const orderName =
    input.orderName !== undefined
      ? String(input.orderName || '').trim()
      : current.orderName;
  const orderId =
    input.orderId !== undefined
      ? String(input.orderId || '').trim()
      : current.orderId;
  const blocked =
    input.blocked !== undefined ? (input.blocked ? 1 : 0) : current.blocked ? 1 : 0;
  const now = nowIso();

  await mysql.query(
    `
    UPDATE order_blocked_users
    SET order_name = ?, order_id_text = ?, is_blocked = ?, updated_at = ?
    WHERE id = ?
    `,
    [orderName || null, orderId || null, blocked, now, cardId],
  );

  const updated = await getOrderBlockedUserById(cardId);
  if (!updated) {
    throw new AppError('Could not update blocked user card.', 500);
  }
  return updated;
};

export const deleteOrderBlockedUser = async (id: string): Promise<void> => {
  await ensureTable();
  const cardId = String(id || '').trim();
  if (!cardId) {
    throw new AppError('Card id is required.', 400);
  }
  const current = await getOrderBlockedUserById(cardId);
  if (!current) {
    throw new AppError('Blocked user card not found.', 404);
  }
  await mysql.query(`DELETE FROM order_blocked_users WHERE id = ?`, [cardId]);
};

export const adminOrderBlockMessage = (block: {
  orderName?: string;
  orderId?: string;
}) => {
  const orderName = String(block.orderName || 'your order').trim() || 'your order';
  const orderId = String(block.orderId || '—').trim() || '—';
  return `You haven't received the order ${orderName} (${orderId}) from delivery. It returned to Trust, so you won't be able to order again. For further access, connect with admin.`;
};
