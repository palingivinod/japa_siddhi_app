/**
 * Admin-managed delivery platforms for Out of DTDC orders.
 * Each platform has a name and a tracking URL. Orders store the chosen
 * platform and the track ID the admin typed.
 */
import mysql from '../../database/mysql';

const clean = (value: unknown) => String(value ?? '').trim();

const POST_TRACKING_URL = 'https://www.indiapost.gov.in/';

const SEED_PLATFORMS = [
  {
    name: 'DTDC',
    trackingUrl: 'https://www.dtdc.com/track-your-shipment/?awb={id}',
  },
  {
    name: 'Post',
    trackingUrl: POST_TRACKING_URL,
  },
];

const isLegacyPostUrl = (url: string) =>
  url.toLowerCase().includes('trackconsignment.aspx');

let schemaReady = false;
let postUrlMigrated = false;

const tryAlters = async (statements: string[]) => {
  for (const sql of statements) {
    try {
      await mysql.query(sql);
    } catch {
      // Column or table already exists, or dialect differs.
    }
  }
};

export const buildPlatformTrackUrl = (
  trackingUrl: string,
  trackId: string,
): string => {
  const url = clean(trackingUrl);
  const id = clean(trackId);
  if (!url) {
    return '';
  }
  if (!id) {
    return url;
  }
  if (url.includes('{id}')) {
    return url.split('{id}').join(encodeURIComponent(id));
  }
  if (url.includes('{trackId}')) {
    return url.split('{trackId}').join(encodeURIComponent(id));
  }
  return url;
};

const normalizeTrackingUrl = (value: unknown): string => {
  const url = clean(value);
  if (!url) {
    throw Object.assign(new Error('Tracking URL is required.'), {statusCode: 400});
  }
  let parsed: URL;
  try {
    parsed = new URL(url.replace(/\{id\}/g, 'id').replace(/\{trackId\}/g, 'id'));
  } catch {
    throw Object.assign(new Error('Enter a valid tracking URL.'), {
      statusCode: 400,
    });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Tracking URL must start with http or https.'), {
      statusCode: 400,
    });
  }
  return url;
};

const normalizeName = (value: unknown): string => {
  const name = clean(value);
  if (!name) {
    throw Object.assign(new Error('Platform name is required.'), {
      statusCode: 400,
    });
  }
  if (name.length > 60) {
    throw Object.assign(new Error('Platform name is too long.'), {
      statusCode: 400,
    });
  }
  return name;
};

export const ensureDeliveryPlatformSchema = async (): Promise<void> => {
  if (schemaReady) {
    await migrateLegacyPostTrackingUrl();
    return;
  }
  await tryAlters([
    `CREATE TABLE IF NOT EXISTS delivery_platforms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      tracking_url TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS delivery_platforms (
      id SERIAL PRIMARY KEY,
      name VARCHAR(60) NOT NULL,
      tracking_url TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS delivery_platforms (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(60) NOT NULL,
      tracking_url TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
  ]);
  await tryAlters([
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS out_dtdc_platform_id INTEGER NULL',
    'ALTER TABLE orders ADD COLUMN out_dtdc_platform_id INTEGER NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS out_dtdc_platform_name TEXT NULL',
    'ALTER TABLE orders ADD COLUMN out_dtdc_platform_name TEXT NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS out_dtdc_track_id TEXT NULL',
    'ALTER TABLE orders ADD COLUMN out_dtdc_track_id TEXT NULL',
  ]);

  const existing = await mysql.query<any[]>(
    `SELECT id FROM delivery_platforms LIMIT 1`,
  );
  if (!existing?.length) {
    for (const platform of SEED_PLATFORMS) {
      await mysql.query(
        `
        INSERT INTO delivery_platforms (name, tracking_url)
        VALUES (?, ?)
        `,
        [platform.name, platform.trackingUrl],
      );
    }
  }
  schemaReady = true;
  await migrateLegacyPostTrackingUrl();
};

const migrateLegacyPostTrackingUrl = async (): Promise<void> => {
  if (postUrlMigrated) {
    return;
  }
  const posts = await mysql.query<any[]>(
    `
    SELECT id, name, tracking_url AS trackingUrl
    FROM delivery_platforms
    WHERE lower(name) = 'post'
    `,
  );
  for (const row of posts || []) {
    const current = clean(row.trackingUrl || row.tracking_url);
    if (current && !isLegacyPostUrl(current)) {
      continue;
    }
    await mysql.query(
      `
      UPDATE delivery_platforms
      SET tracking_url = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [POST_TRACKING_URL, Number(row.id)],
    );
    await refreshOrdersForPlatform(
      Number(row.id),
      clean(row.name) || 'Post',
      POST_TRACKING_URL,
    );
  }
  await mysql.query(
    `
    UPDATE orders
    SET courier_tracking_url = ?, updated_at = CURRENT_TIMESTAMP
    WHERE courier_tracking_url LIKE '%trackconsignment.aspx%'
    `,
    [POST_TRACKING_URL],
  );
  postUrlMigrated = true;
};

const mapPlatform = (row: any) => ({
  id: Number(row.id),
  name: clean(row.name),
  trackingUrl: clean(row.trackingUrl || row.tracking_url),
  createdAt: clean(row.createdAt || row.created_at),
  updatedAt: clean(row.updatedAt || row.updated_at),
});

export const listDeliveryPlatforms = async () => {
  await ensureDeliveryPlatformSchema();
  await migrateLegacyPostTrackingUrl();
  const rows = await mysql.query<any[]>(
    `
    SELECT
      id,
      name,
      tracking_url AS trackingUrl,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM delivery_platforms
    ORDER BY id ASC
    `,
  );
  return (rows || []).map(mapPlatform);
};

const findPlatformByName = async (name: string, exceptId?: number) => {
  const rows = await mysql.query<any[]>(
    `
    SELECT id
    FROM delivery_platforms
    WHERE lower(name) = lower(?)
    LIMIT 1
    `,
    [name],
  );
  const found = Number(rows?.[0]?.id || 0);
  if (found && exceptId && found === exceptId) {
    return 0;
  }
  return found;
};

export const createDeliveryPlatform = async (input: {
  name?: unknown;
  trackingUrl?: unknown;
}) => {
  await ensureDeliveryPlatformSchema();
  const name = normalizeName(input.name);
  const trackingUrl = normalizeTrackingUrl(input.trackingUrl);
  if (await findPlatformByName(name)) {
    throw Object.assign(new Error('That platform name is already added.'), {
      statusCode: 400,
    });
  }
  await mysql.query(
    `
    INSERT INTO delivery_platforms (name, tracking_url)
    VALUES (?, ?)
    `,
    [name, trackingUrl],
  );
  const rows = await mysql.query<any[]>(
    `
    SELECT
      id,
      name,
      tracking_url AS trackingUrl,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM delivery_platforms
    WHERE lower(name) = lower(?)
    ORDER BY id DESC
    LIMIT 1
    `,
    [name],
  );
  return mapPlatform(rows[0]);
};

const refreshOrdersForPlatform = async (
  platformId: number,
  name: string,
  trackingUrl: string,
) => {
  const rows = await mysql.query<any[]>(
    `
    SELECT id, out_dtdc_track_id AS trackId
    FROM orders
    WHERE out_dtdc_platform_id = ?
    `,
    [platformId],
  );
  for (const row of rows || []) {
    const trackId = clean(row.trackId);
    const built = buildPlatformTrackUrl(trackingUrl, trackId);
    await mysql.query(
      `
      UPDATE orders
      SET
        out_dtdc_platform_name = ?,
        courier_tracking_url = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [name, built || null, Number(row.id)],
    );
  }
};

export const updateDeliveryPlatform = async (
  id: number,
  input: {name?: unknown; trackingUrl?: unknown},
) => {
  await ensureDeliveryPlatformSchema();
  const existing = await mysql.query<any[]>(
    `SELECT id FROM delivery_platforms WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!existing?.length) {
    throw Object.assign(new Error('Platform not found.'), {statusCode: 404});
  }
  const name = normalizeName(input.name);
  const trackingUrl = normalizeTrackingUrl(input.trackingUrl);
  if (await findPlatformByName(name, id)) {
    throw Object.assign(new Error('That platform name is already added.'), {
      statusCode: 400,
    });
  }
  await mysql.query(
    `
    UPDATE delivery_platforms
    SET name = ?, tracking_url = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
    `,
    [name, trackingUrl, id],
  );
  await refreshOrdersForPlatform(id, name, trackingUrl);
  const rows = await mysql.query<any[]>(
    `
    SELECT
      id,
      name,
      tracking_url AS trackingUrl,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM delivery_platforms
    WHERE id = ?
    LIMIT 1
    `,
    [id],
  );
  return mapPlatform(rows[0]);
};

export const deleteDeliveryPlatform = async (id: number) => {
  await ensureDeliveryPlatformSchema();
  const existing = await mysql.query<any[]>(
    `SELECT id FROM delivery_platforms WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!existing?.length) {
    throw Object.assign(new Error('Platform not found.'), {statusCode: 404});
  }
  await mysql.query(`DELETE FROM delivery_platforms WHERE id = ?`, [id]);
  return {id};
};

export type PreviousOutOfDtdcTrackId = {
  orderId: number;
  trackId: string;
  platformId: number | null;
};

/** Recent saved Out of DTDC track IDs, newest first. The admin UI shows only one. */
export const listPreviousOutOfDtdcTrackIds = async (): Promise<
  PreviousOutOfDtdcTrackId[]
> => {
  await ensureDeliveryPlatformSchema();
  const selectSql = (excludeDeleted: boolean) => `
    SELECT
      id AS orderId,
      out_dtdc_track_id AS trackId,
      out_dtdc_platform_id AS platformId
    FROM orders
    WHERE UPPER(IFNULL(shipping_channel, '')) = 'OUT_OF_DTDC'
      AND TRIM(IFNULL(out_dtdc_track_id, '')) <> ''
      ${excludeDeleted ? 'AND IFNULL(deleted_from_orders, 0) = 0' : ''}
    ORDER BY updated_at DESC, id DESC
    LIMIT 40
  `;
  let rows: any[] = [];
  try {
    rows = await mysql.query<any[]>(selectSql(true));
  } catch {
    rows = await mysql.query<any[]>(selectSql(false));
  }
  const seen = new Set<string>();
  const recent: PreviousOutOfDtdcTrackId[] = [];
  for (const row of rows || []) {
    const trackId = clean(row.trackId);
    const orderId = Number(row.orderId || row.id || 0);
    if (!trackId || !orderId || seen.has(`${orderId}:${trackId}`)) {
      continue;
    }
    seen.add(`${orderId}:${trackId}`);
    recent.push({
      orderId,
      trackId,
      platformId: Number(row.platformId || 0) || null,
    });
  }
  return recent;
};

export const saveOutOfDtdcTracking = async (input: {
  orderId: number;
  platformId?: unknown;
  trackId?: unknown;
}) => {
  await ensureDeliveryPlatformSchema();
  const orderId = Number(input.orderId);
  const platformId = Number(input.platformId);
  const trackId = clean(input.trackId);
  if (!orderId) {
    throw Object.assign(new Error('Invalid order id.'), {statusCode: 400});
  }
  if (!platformId) {
    throw Object.assign(new Error('Select a delivery platform.'), {
      statusCode: 400,
    });
  }
  if (!trackId) {
    throw Object.assign(new Error('Enter the track ID.'), {statusCode: 400});
  }
  if (trackId.length > 80) {
    throw Object.assign(new Error('Track ID is too long.'), {statusCode: 400});
  }

  const orders = await mysql.query<any[]>(
    `
    SELECT
      id,
      order_status AS orderStatus,
      shipping_channel AS shippingChannel
    FROM orders
    WHERE id = ?
    LIMIT 1
    `,
    [orderId],
  );
  if (!orders?.length) {
    throw Object.assign(new Error('Order not found.'), {statusCode: 404});
  }
  const channel = clean(orders[0].shippingChannel).toUpperCase();
  if (channel !== 'OUT_OF_DTDC') {
    throw Object.assign(
      new Error('Tracking can be saved only for Out of DTDC orders.'),
      {statusCode: 400},
    );
  }

  const platforms = await mysql.query<any[]>(
    `
    SELECT id, name, tracking_url AS trackingUrl
    FROM delivery_platforms
    WHERE id = ?
    LIMIT 1
    `,
    [platformId],
  );
  if (!platforms?.length) {
    throw Object.assign(new Error('Select a delivery platform.'), {
      statusCode: 400,
    });
  }
  const platform = platforms[0];
  const trackingUrl = buildPlatformTrackUrl(
    clean(platform.trackingUrl),
    trackId,
  );

  let memberIds = [orderId];
  try {
    const {getMergeMemberIds, ensureOrderMergeColumns} = await import(
      '../orders/orderMerge.service'
    );
    await ensureOrderMergeColumns();
    memberIds = await getMergeMemberIds(orderId);
  } catch {
    memberIds = [orderId];
  }
  const placeholders = memberIds.map(() => '?').join(',');
  await mysql.query(
    `
    UPDATE orders
    SET
      out_dtdc_platform_id = ?,
      out_dtdc_platform_name = ?,
      out_dtdc_track_id = ?,
      courier_tracking_url = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id IN (${placeholders})
    `,
    [platformId, clean(platform.name), trackId, trackingUrl || null, ...memberIds],
  );

  return {
    orderId,
    platformId,
    platformName: clean(platform.name),
    trackId,
    trackingUrl,
  };
};
