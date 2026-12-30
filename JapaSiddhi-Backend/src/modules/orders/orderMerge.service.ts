import mysql from '../../database/mysql';

/**
 * Soft merge: several orders for one user share merge_group_id (= primary order id).
 * One DTDC booking for the primary; AWB + status steps copy to every member.
 */

const BLOCKED_STATUSES = new Set([
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'CANCELED',
]);

let mergeColumnsReady = false;

export const ensureOrderMergeColumns = async () => {
  if (mergeColumnsReady) {
    return;
  }
  const alters = [
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS merge_group_id INTEGER NULL',
    'ALTER TABLE orders ADD COLUMN merge_group_id INTEGER NULL',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or alternate syntax.
    }
  }
  mergeColumnsReady = true;
};

const clean = (value: unknown) => String(value ?? '').trim();

const parseRemarkLine = (remarks: string, label: string) => {
  const matches = String(remarks || '')
    .split(/\r?\n|\s*\|\s*/)
    .map(line => line.trim())
    .filter(line => line.toLowerCase().startsWith(`${label.toLowerCase()}:`));
  if (!matches.length) {
    return '';
  }
  return matches[matches.length - 1].slice(label.length + 1).trim();
};

const parsePinFromText = (raw: string) => {
  const matches = String(raw || '').match(/\b(\d{6})\b/g);
  return matches?.[matches.length - 1] || '';
};

/** Same PIN rules as admin order detail / DTDC destination. */
export const resolveOrderDeliveryPin = (row: any): string => {
  const remarks = clean(row.remarks);
  const address =
    clean(row.claimAddress) ||
    clean(row.banaAddress) ||
    parseRemarkLine(remarks, 'Address');
  const banaPin = clean(row.banaPostalCode).replace(/\D/g, '').slice(0, 6);
  const profilePin = clean(row.profilePostalCode).replace(/\D/g, '').slice(0, 6);
  return (
    clean(row.claimPinCode).replace(/\D/g, '').slice(0, 6) ||
    (banaPin && banaPin !== '000000' ? banaPin : '') ||
    parseRemarkLine(remarks, 'PIN').replace(/\D/g, '').slice(0, 6) ||
    parseRemarkLine(remarks, 'PIN Code').replace(/\D/g, '').slice(0, 6) ||
    parsePinFromText(address) ||
    (profilePin && profilePin !== '000000' ? profilePin : '') ||
    ''
  );
};

export const resolveOrderDeliveryAddressText = (row: any): string => {
  const remarks = clean(row.remarks);
  const address =
    clean(row.claimAddress) ||
    clean(row.banaAddress) ||
    parseRemarkLine(remarks, 'Address');
  const city =
    clean(row.claimCity) ||
    clean(row.banaCityName) ||
    parseRemarkLine(remarks, 'City');
  const state =
    clean(row.claimState) ||
    clean(row.banaStateName) ||
    parseRemarkLine(remarks, 'State');
  const pin = resolveOrderDeliveryPin(row);
  const region =
    parseRemarkLine(remarks, 'Region') || clean(row.profileRegion);
  return [address, region, city, state, pin].filter(Boolean).join(', ');
};

const orderShippingSelect = `
  SELECT
    o.id,
    o.user_id AS userId,
    o.order_number AS orderNumber,
    o.item_name AS itemName,
    o.quantity,
    o.order_status AS orderStatus,
    o.remarks,
    o.merge_group_id AS mergeGroupId,
    o.courier_awb AS courierAwb,
    IFNULL(u.full_name, 'Devotee') AS customerName,
    u.postal_code AS profilePostalCode,
    u.region AS profileRegion,
    s.name AS profileStateName,
    ci.name AS profileCityName,
    crc.full_name AS claimFullName,
    crc.mobile AS claimMobile,
    crc.address AS claimAddress,
    crc.city AS claimCity,
    crc.state AS claimState,
    crc.pin_code AS claimPinCode,
    bl.full_name AS banaFullName,
    bl.mobile AS banaMobile,
    bl.address AS banaAddress,
    bl.postal_code AS banaPostalCode,
    bci.name AS banaCityName,
    bst.name AS banaStateName
  FROM orders o
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN states s ON s.id = u.state_id
  LEFT JOIN cities ci ON ci.id = u.city_id
  LEFT JOIN challenge_reward_claims crc ON crc.order_id = o.id
  LEFT JOIN bana_lingam bl ON bl.order_id = o.id
  LEFT JOIN cities bci ON bci.id = bl.city_id
  LEFT JOIN states bst ON bst.id = bl.state_id
`;

const mapCandidate = (row: any) => {
  const orderNo = clean(row.orderNumber);
  return {
    id: String(row.id),
    orderNo: orderNo
      ? orderNo.startsWith('#')
        ? orderNo
        : `#${orderNo}`
      : `#${row.id}`,
    product: clean(row.itemName) || 'Item',
    quantity: Number(row.quantity) || 1,
    status: clean(row.orderStatus).toUpperCase(),
    pinCode: resolveOrderDeliveryPin(row),
    address: resolveOrderDeliveryAddressText(row),
    mergeGroupId: row.mergeGroupId ? Number(row.mergeGroupId) : null,
    isPrimary: Number(row.mergeGroupId || 0) === Number(row.id),
  };
};

export const getMergeGroupIdForOrder = async (
  orderId: number,
): Promise<number | null> => {
  await ensureOrderMergeColumns();
  const rows = await mysql.query<any[]>(
    `SELECT merge_group_id AS mergeGroupId FROM orders WHERE id = ? LIMIT 1`,
    [orderId],
  );
  const gid = Number(rows?.[0]?.mergeGroupId || 0);
  return gid > 0 ? gid : null;
};

/** All order ids in the merge group (or just [orderId] if not merged). */
export const getMergeMemberIds = async (orderId: number): Promise<number[]> => {
  await ensureOrderMergeColumns();
  const gid = await getMergeGroupIdForOrder(orderId);
  if (!gid) {
    return [orderId];
  }
  const rows = await mysql.query<any[]>(
    `SELECT id FROM orders WHERE merge_group_id = ? ORDER BY id ASC`,
    [gid],
  );
  const ids = (rows || []).map(r => Number(r.id)).filter(n => n > 0);
  return ids.length ? ids : [orderId];
};

export const loadMergeMembers = async (groupId: number) => {
  await ensureOrderMergeColumns();
  if (!groupId) {
    return [];
  }
  const rows = await mysql.query<any[]>(
    `
    ${orderShippingSelect}
    WHERE o.merge_group_id = ?
    ORDER BY o.id ASC
    `,
    [groupId],
  );
  return (rows || []).map(mapCandidate);
};

/** Same-user orders that can still be merged (not shipped / delivered / cancelled). */
export const listMergeCandidates = async (
  userId: number,
  currentOrderId: number,
) => {
  await ensureOrderMergeColumns();
  if (!userId) {
    return [];
  }
  const rows = await mysql.query<any[]>(
    `
    ${orderShippingSelect}
    WHERE o.user_id = ?
      AND IFNULL(o.deleted_from_orders, 0) = 0
      AND UPPER(IFNULL(o.order_status, '')) NOT IN ('SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELED')
    ORDER BY o.id DESC
    `,
    [userId],
  );
  return (rows || [])
    .map(mapCandidate)
    .filter(item => {
      // Allow current order always; siblings must be unmerged or already in current's group.
      if (Number(item.id) === currentOrderId) {
        return true;
      }
      const gid = item.mergeGroupId;
      if (!gid) {
        return true;
      }
      // Already in another group — hide unless that group is this order's group.
      return false;
    });
};

/**
 * After filtering "other group", re-include siblings that share current merge group.
 */
export const listMergeCandidatesForOrder = async (orderId: number) => {
  await ensureOrderMergeColumns();
  const head = await mysql.query<any[]>(
    `
    SELECT id, user_id AS userId, merge_group_id AS mergeGroupId
    FROM orders WHERE id = ? LIMIT 1
    `,
    [orderId],
  );
  if (!head?.length) {
    return [];
  }
  const userId = Number(head[0].userId || 0);
  const currentGroup = Number(head[0].mergeGroupId || 0) || null;
  const rows = await mysql.query<any[]>(
    `
    ${orderShippingSelect}
    WHERE o.user_id = ?
      AND IFNULL(o.deleted_from_orders, 0) = 0
      AND UPPER(IFNULL(o.order_status, '')) NOT IN ('SHIPPED', 'DELIVERED', 'CANCELLED', 'CANCELED')
    ORDER BY o.id DESC
    `,
    [userId],
  );
  return (rows || [])
    .map(mapCandidate)
    .filter(item => {
      if (Number(item.id) === orderId) {
        return true;
      }
      if (!item.mergeGroupId) {
        return true;
      }
      return currentGroup != null && item.mergeGroupId === currentGroup;
    });
};

export const buildMergePayload = async (orderId: number) => {
  await ensureOrderMergeColumns();
  const candidates = await listMergeCandidatesForOrder(orderId);
  const groupId = await getMergeGroupIdForOrder(orderId);
  const members = groupId ? await loadMergeMembers(groupId) : [];
  const primaryId = groupId || orderId;

  let primaryRow: any = null;
  const primaryRows = await mysql.query<any[]>(
    `${orderShippingSelect} WHERE o.id = ? LIMIT 1`,
    [primaryId],
  );
  primaryRow = primaryRows?.[0] || null;

  const memberRows =
    groupId != null
      ? await mysql.query<any[]>(
          `${orderShippingSelect} WHERE o.merge_group_id = ? ORDER BY o.id ASC`,
          [groupId],
        )
      : primaryRow
        ? [primaryRow]
        : [];

  const itemsSummary = (memberRows || [])
    .map(r => clean(r.itemName) || 'Item')
    .filter(Boolean)
    .join(' + ');

  const hasAwb = (memberRows || []).some(r => clean(r.courierAwb));
  const anyShipped = (memberRows || []).some(r =>
    BLOCKED_STATUSES.has(clean(r.orderStatus).toUpperCase()),
  );

  return {
    groupId: groupId ? String(groupId) : null,
    primaryOrderId: String(primaryId),
    isMerged: Boolean(groupId && members.length > 1),
    canUndo: Boolean(groupId && members.length > 1 && !hasAwb && !anyShipped),
    itemsSummary,
    dtdcAddress: primaryRow
      ? {
          fullName:
            parseRemarkLine(clean(primaryRow.remarks), 'Name') ||
            clean(primaryRow.claimFullName) ||
            clean(primaryRow.banaFullName) ||
            clean(primaryRow.customerName) ||
            'Devotee',
          address: resolveOrderDeliveryAddressText(primaryRow),
          pinCode: resolveOrderDeliveryPin(primaryRow),
        }
      : null,
    members,
    candidates,
  };
};

export const mergeOrders = async (
  primaryOrderId: number,
  selectedIds: number[],
) => {
  await ensureOrderMergeColumns();
  const uniqueIds = Array.from(
    new Set(
      [...selectedIds, primaryOrderId]
        .map(n => Number(n))
        .filter(n => Number.isFinite(n) && n > 0),
    ),
  );
  if (uniqueIds.length < 2) {
    const error: any = new Error('Select at least two orders to merge.');
    error.statusCode = 400;
    throw error;
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const rows = await mysql.query<any[]>(
    `
    ${orderShippingSelect}
    WHERE o.id IN (${placeholders})
    `,
    uniqueIds,
  );
  if (!rows || rows.length !== uniqueIds.length) {
    const error: any = new Error('One or more selected orders were not found.');
    error.statusCode = 404;
    throw error;
  }

  const userIds = new Set(rows.map(r => Number(r.userId || 0)));
  if (userIds.size !== 1 || ![...userIds][0]) {
    const error: any = new Error('All merged orders must belong to the same devotee.');
    error.statusCode = 400;
    throw error;
  }

  for (const row of rows) {
    const status = clean(row.orderStatus).toUpperCase();
    if (BLOCKED_STATUSES.has(status)) {
      const error: any = new Error(
        `Order #${clean(row.orderNumber) || row.id} is ${status} and cannot be merged.`,
      );
      error.statusCode = 400;
      throw error;
    }
    const gid = Number(row.mergeGroupId || 0);
    if (gid && gid !== primaryOrderId) {
      const error: any = new Error(
        `Order #${clean(row.orderNumber) || row.id} is already in another merge. Undo that merge first.`,
      );
      error.statusCode = 400;
      throw error;
    }
  }

  const pins = rows.map(r => ({
    id: Number(r.id),
    orderNo: clean(r.orderNumber) || `#${r.id}`,
    pin: resolveOrderDeliveryPin(r),
  }));
  const missingPin = pins.find(p => !/^\d{6}$/.test(p.pin));
  if (missingPin) {
    const error: any = new Error(
      `Order ${missingPin.orderNo} has no valid 6-digit PIN. Edit that order address, then try again.`,
    );
    error.statusCode = 400;
    throw error;
  }
  const basePin = pins[0].pin;
  const mismatch = pins.find(p => p.pin !== basePin);
  if (mismatch) {
    const error: any = new Error(
      `Order ${mismatch.orderNo} has PIN ${mismatch.pin}, different from the other selected orders (${basePin}). Uncheck it, or edit/verify the address, then merge again.`,
    );
    error.statusCode = 400;
    throw error;
  }

  // Clear any prior partial group on primary, then set all to primary id.
  await mysql.query(
    `
    UPDATE orders
    SET merge_group_id = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id IN (${placeholders})
    `,
    [primaryOrderId, ...uniqueIds],
  );

  return buildMergePayload(primaryOrderId);
};

export const undoMerge = async (orderId: number) => {
  await ensureOrderMergeColumns();
  const groupId = await getMergeGroupIdForOrder(orderId);
  if (!groupId) {
    const error: any = new Error('This order is not part of a merge.');
    error.statusCode = 400;
    throw error;
  }

  const members = await mysql.query<any[]>(
    `
    SELECT id, order_number AS orderNumber, order_status AS orderStatus,
           courier_awb AS courierAwb
    FROM orders
    WHERE merge_group_id = ?
    `,
    [groupId],
  );
  for (const row of members || []) {
    const status = clean(row.orderStatus).toUpperCase();
    if (BLOCKED_STATUSES.has(status) || clean(row.courierAwb)) {
      const error: any = new Error(
        `Cannot undo merge: order #${clean(row.orderNumber) || row.id} is already ${status || 'booked with DTDC'}.`,
      );
      error.statusCode = 400;
      throw error;
    }
  }

  await mysql.query(
    `
    UPDATE orders
    SET merge_group_id = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE merge_group_id = ?
    `,
    [groupId],
  );

  return buildMergePayload(orderId);
};

/** Copy courier fields from primary onto every merge member. */
export const syncCourierFieldsToMergeGroup = async (
  primaryOrderId: number,
) => {
  await ensureOrderMergeColumns();
  const groupId =
    (await getMergeGroupIdForOrder(primaryOrderId)) || primaryOrderId;
  const primary = await mysql.query<any[]>(
    `
    SELECT
      courier_awb AS courierAwb,
      courier_name AS courierName,
      courier_status AS courierStatus,
      courier_tracking_url AS courierTrackingUrl,
      courier_booked_at AS courierBookedAt,
      courier_last_synced_at AS courierLastSyncedAt,
      courier_error AS courierError,
      courier_raw_status AS courierRawStatus,
      shipping_channel AS shippingChannel
    FROM orders WHERE id = ? LIMIT 1
    `,
    [primaryOrderId],
  );
  const row = primary?.[0];
  if (!row || !clean(row.courierAwb)) {
    return;
  }
  await mysql.query(
    `
    UPDATE orders
    SET
      courier_awb = ?,
      courier_name = ?,
      courier_status = ?,
      courier_tracking_url = ?,
      courier_booked_at = ?,
      courier_last_synced_at = ?,
      courier_error = ?,
      courier_raw_status = ?,
      shipping_channel = COALESCE(?, shipping_channel, 'DTDC'),
      updated_at = CURRENT_TIMESTAMP
    WHERE merge_group_id = ? OR id = ?
    `,
    [
      row.courierAwb,
      row.courierName,
      row.courierStatus,
      row.courierTrackingUrl,
      row.courierBookedAt,
      row.courierLastSyncedAt,
      row.courierError,
      row.courierRawStatus,
      row.shippingChannel || 'DTDC',
      groupId,
      primaryOrderId,
    ],
  );
};

export const getMergeItemsDescription = async (
  orderId: number,
): Promise<string> => {
  const ids = await getMergeMemberIds(orderId);
  if (ids.length <= 1) {
    return '';
  }
  const placeholders = ids.map(() => '?').join(',');
  const rows = await mysql.query<any[]>(
    `
    SELECT item_name AS itemName
    FROM orders
    WHERE id IN (${placeholders})
    ORDER BY id ASC
    `,
    ids,
  );
  return (rows || [])
    .map(r => clean(r.itemName))
    .filter(Boolean)
    .join(' + ')
    .slice(0, 200);
};
