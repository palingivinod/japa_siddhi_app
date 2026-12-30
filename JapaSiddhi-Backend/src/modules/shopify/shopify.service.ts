/**
 * One-way sync: Japa Siddhi app orders -> Shopify (never the other way).
 *
 * Safety rules (production):
 * - Does nothing unless SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_TOKEN are set.
 * - Never touches the order create / payment flow. A background sweeper picks up
 *   finished orders a short while after they are saved, so the address rows
 *   (written just after the order row) are already there.
 * - Every failure is caught and stored on the order. It can never throw into a
 *   user request.
 * - Only orders created after Shopify was first switched on are sent
 *   (no back-fill of old orders).
 * - Nithya Homam and Annadanam rows are not orders and are never sent.
 */
import mysql from '../../database/mysql';
import environment from '../../config/environment';
import {parseOrderCreatedMs} from '../../utils/orderCreatedMs';

const EXCLUDED_ORDER_TYPES = new Set(['NITHYA_HOMAM', 'ANNADANAM']);
const SWEEP_INTERVAL_MS = 2 * 60 * 1000;
const MIN_ORDER_AGE_MS = 90 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_PER_SWEEP = 8;
const GAP_BETWEEN_CALLS_MS = 700;
const REQUEST_TIMEOUT_MS = 20_000;

export type ShopifyInfo = {
  enabled: boolean;
  status: string; // '', SENT, FAILED, UNKNOWN, SKIPPED
  shopifyOrderId: string;
  shopifyOrderName: string;
  error: string;
  syncedAt: string;
  attempts: number;
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const shopDomain = (): string => {
  let domain = String(environment.SHOPIFY_STORE_DOMAIN || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
  if (domain && !domain.includes('.')) {
    domain = `${domain}.myshopify.com`;
  }
  return domain;
};

export const isShopifyEnabled = (): boolean =>
  Boolean(shopDomain() && environment.SHOPIFY_ADMIN_TOKEN);

let columnsReady = false;
let cutoffOrderId: number | null = null;
let sweeping = false;
const inFlight = new Set<number>();

const ensureShopifyColumns = async (): Promise<void> => {
  if (columnsReady) {
    return;
  }
  const alters = [
    'ALTER TABLE orders ADD COLUMN shopify_order_id TEXT NULL',
    'ALTER TABLE orders ADD COLUMN shopify_order_name TEXT NULL',
    'ALTER TABLE orders ADD COLUMN shopify_sync_status TEXT NULL',
    'ALTER TABLE orders ADD COLUMN shopify_sync_error TEXT NULL',
    'ALTER TABLE orders ADD COLUMN shopify_synced_at TEXT NULL',
    'ALTER TABLE orders ADD COLUMN shopify_attempted_at TEXT NULL',
    'ALTER TABLE orders ADD COLUMN shopify_attempts INTEGER DEFAULT 0',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
    } catch {
      // Column already exists.
    }
  }
  await mysql.query(
    `CREATE TABLE IF NOT EXISTS shopify_sync_state (
      state_key VARCHAR(64) PRIMARY KEY,
      state_value TEXT
    )`,
  );
  columnsReady = true;
};

const istNow = (): string =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());

/** Orders with id above this are eligible. Set once, the first time Shopify is on. */
const getCutoffOrderId = async (): Promise<number> => {
  if (cutoffOrderId !== null) {
    return cutoffOrderId;
  }
  const fromEnv = Number(environment.SHOPIFY_SYNC_FROM_ORDER_ID);
  if (environment.SHOPIFY_SYNC_FROM_ORDER_ID && Number.isFinite(fromEnv)) {
    cutoffOrderId = fromEnv;
    return cutoffOrderId;
  }
  const saved = await mysql.query<any[]>(
    `SELECT state_value AS value FROM shopify_sync_state WHERE state_key = 'cutoff_order_id' LIMIT 1`,
  );
  if (saved?.length && Number.isFinite(Number(saved[0].value))) {
    cutoffOrderId = Number(saved[0].value);
    return cutoffOrderId;
  }
  const max = await mysql.query<any[]>(
    `SELECT COALESCE(MAX(id), 0) AS maxId FROM orders`,
  );
  const value = Number(max?.[0]?.maxId || 0);
  await mysql.query(
    `INSERT INTO shopify_sync_state (state_key, state_value) VALUES ('cutoff_order_id', ?)`,
    [String(value)],
  );
  cutoffOrderId = value;
  console.log(`[shopify] Sync starts after order id ${value}.`);
  return value;
};

const clean = (value: unknown): string => String(value ?? '').trim();

/** E.164 phone for Shopify, or '' if it cannot be made safely. */
const toE164 = (raw: unknown): string => {
  const text = clean(raw);
  if (!text) {
    return '';
  }
  const digits = text.replace(/\D/g, '');
  if (text.startsWith('+') && digits.length >= 8 && digits.length <= 15) {
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  return '';
};

const isValidEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const splitName = (full: string) => {
  const parts = clean(full).split(/\s+/).filter(Boolean);
  if (!parts.length) {
    return {first: 'Devotee', last: ''};
  }
  return {first: parts[0], last: parts.slice(1).join(' ')};
};

const orderLogLabel = (id: number) => `order ${id}`;

class ShopifyHttpError extends Error {
  status: number;
  body: string;
  retryAfterSec: number;
  constructor(status: number, body: string, retryAfterSec = 0) {
    super(`Shopify HTTP ${status}: ${body.slice(0, 400)}`);
    this.status = status;
    this.body = body;
    this.retryAfterSec = retryAfterSec;
  }
}

/** The request may have reached Shopify (timeout / dropped connection). */
class ShopifyAmbiguousError extends Error {}

const postOrder = async (payload: any) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = `https://${shopDomain()}/admin/api/${environment.SHOPIFY_API_VERSION}/orders.json`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': environment.SHOPIFY_ADMIN_TOKEN,
        },
        body: JSON.stringify({order: payload}),
        signal: controller.signal,
      });
    } catch (error: any) {
      throw new ShopifyAmbiguousError(
        error?.name === 'AbortError'
          ? 'Shopify did not answer in time'
          : `Network error: ${error?.message || error}`,
      );
    }
    const text = await response.text();
    if (!response.ok) {
      throw new ShopifyHttpError(
        response.status,
        text,
        Number(response.headers.get('retry-after') || 0),
      );
    }
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const created = json?.order;
    if (!created?.id) {
      throw new ShopifyAmbiguousError('Shopify reply had no order id');
    }
    return created as {id: number | string; name?: string};
  } finally {
    clearTimeout(timer);
  }
};

const buildPayload = (detail: any, lean: boolean) => {
  const d = detail.delivery || {};
  const orderNo = clean(detail.orderNo).replace(/^#/, '');
  const name = splitName(d.fullName || detail.customer);
  const phone = toE164(d.mobile || detail.customerMobile);
  const email = isValidEmail(clean(d.email || detail.customerEmail))
    ? clean(d.email || detail.customerEmail)
    : '';
  const address1 = clean(d.address) || 'Address not provided';
  const province = clean(d.state);
  const zip = clean(d.pinCode);
  const city = clean(d.city) || clean(d.region);

  // Everything the admin sees is also kept as plain note attributes, so no detail
  // is lost even if Shopify rejects a structured address field.
  const attributes: Array<{name: string; value: string}> = [];
  const add = (label: string, value: unknown) => {
    const text = clean(value);
    if (text) {
      attributes.push({name: label, value: text.slice(0, 250)});
    }
  };
  add('App order id', detail.id);
  add('Order number', orderNo);
  add('User id', detail.userId);
  add('User code', detail.userCode);
  add('Order type', detail.orderType);
  add('Order source', detail.orderSource);
  add('Reward', detail.rewardName);
  add('Alternate mobile', d.alternateMobile);
  add('Mobile', d.mobile || detail.customerMobile);
  add('Region', d.region);
  add('City', d.city);
  add('State', d.state);
  add('PIN', d.pinCode);
  add('Gothram', d.gothram);
  add('Nakshatram', d.nakshatram);
  add('Status in app', detail.status);

  const tags = ['JapaSiddhi', clean(detail.orderType), clean(detail.orderSource)];
  if (clean(detail.orderSource) && clean(detail.orderSource) !== 'PURCHASE') {
    tags.push('Reward');
  }

  const shippingExtra = lean
    ? [province, zip].filter(Boolean).join(' ')
    : '';
  const shipping: any = {
    first_name: name.first,
    last_name: name.last,
    address1,
    city,
    country: 'India',
    country_code: 'IN',
  };
  if (lean) {
    if (shippingExtra) {
      shipping.address2 = shippingExtra;
    }
  } else {
    if (province) {
      shipping.province = province;
    }
    if (zip) {
      shipping.zip = zip;
    }
  }
  if (phone) {
    shipping.phone = phone;
  }

  const order: any = {
    line_items: [
      {
        title: clean(detail.product) || 'Japa Siddhi item',
        quantity: Math.max(1, Number(detail.quantity) || 1),
        price: '0.00',
        requires_shipping: true,
        taxable: false,
      },
    ],
    shipping_address: shipping,
    billing_address: shipping,
    // No payment is collected for these orders, so they are always "paid".
    financial_status: 'paid',
    send_receipt: false,
    send_fulfillment_receipt: false,
    source_name: 'japa_siddhi_app',
    note: [`Japa Siddhi order ${orderNo}`, clean(detail.remarks)]
      .filter(Boolean)
      .join('\n')
      .slice(0, 4900),
    note_attributes: attributes,
    tags: tags.filter(Boolean).join(', '),
  };
  if (!lean) {
    if (email) {
      order.email = email;
    }
    if (phone) {
      order.phone = phone;
    }
    order.customer = {
      first_name: name.first,
      last_name: name.last,
      ...(email ? {email} : {}),
      ...(phone ? {phone} : {}),
    };
  }
  return order;
};

const loadOrderDetail = async (orderId: number) => {
  const admin = await import('../admin/admin.routes');
  await admin.ensureOrderDetailJoins();
  await admin.ensureOrderCancelColumns();
  await admin.ensureOrderUserReceivedColumn();
  const rows = await mysql.query<any[]>(
    `
    ${admin.orderDetailSelect}
    WHERE o.id = ?
    LIMIT 1
    `,
    [orderId],
  );
  if (!rows?.length) {
    return null;
  }
  return admin.mapOrderDetail(rows[0]);
};

const saveResult = async (
  orderId: number,
  fields: {
    status: string;
    shopifyId?: string;
    shopifyName?: string;
    error?: string;
    attemptsInc?: boolean;
  },
) => {
  const now = istNow();
  await mysql.query(
    `
    UPDATE orders
    SET shopify_sync_status = ?,
        shopify_order_id = COALESCE(?, shopify_order_id),
        shopify_order_name = COALESCE(?, shopify_order_name),
        shopify_sync_error = ?,
        shopify_synced_at = COALESCE(?, shopify_synced_at),
        shopify_attempted_at = ?,
        shopify_attempts = COALESCE(shopify_attempts, 0) + CAST(? AS INTEGER)
    WHERE id = ?
    `,
    [
      fields.status,
      fields.shopifyId ?? null,
      fields.shopifyName ?? null,
      fields.error ? fields.error.slice(0, 900) : null,
      fields.status === 'SENT' ? now : null,
      now,
      fields.attemptsInc === false ? 0 : 1,
      orderId,
    ],
  );
};

export type PushResult = {ok: boolean; status: string; message: string};

/**
 * Sends one order. Never throws. `manual` (admin Re-send) ignores the retry cap
 * and the cutoff, but never sends an order twice.
 */
export const pushOrderToShopify = async (
  orderId: number,
  opts: {manual?: boolean} = {},
): Promise<PushResult> => {
  if (!isShopifyEnabled()) {
    return {ok: false, status: 'DISABLED', message: 'Shopify is not switched on.'};
  }
  if (inFlight.has(orderId)) {
    return {ok: false, status: 'BUSY', message: 'This order is already being sent.'};
  }
  inFlight.add(orderId);
  try {
    await ensureShopifyColumns();
    let detail: any = null;
    try {
      detail = await loadOrderDetail(orderId);
    } catch (error: any) {
      const message = `Could not read order: ${error?.message || error}`;
      await saveResult(orderId, {status: 'FAILED', error: message}).catch(() => {});
      return {ok: false, status: 'FAILED', message};
    }
    if (!detail) {
      return {ok: false, status: 'MISSING', message: 'Order not found.'};
    }
    const current = await mysql.query<any[]>(
      `SELECT shopify_order_id AS shopifyId, shopify_sync_status AS status FROM orders WHERE id = ? LIMIT 1`,
      [orderId],
    );
    if (current?.[0]?.shopifyId) {
      return {ok: true, status: 'SENT', message: 'Already sent to Shopify.'};
    }
    const type = clean(detail.orderType).toUpperCase();
    if (EXCLUDED_ORDER_TYPES.has(type)) {
      await saveResult(orderId, {status: 'SKIPPED', error: 'Not an order (seva)', attemptsInc: false});
      return {ok: false, status: 'SKIPPED', message: 'Seva rows are not sent to Shopify.'};
    }
    if (!opts.manual && /cancel/i.test(clean(detail.orderStatus))) {
      await saveResult(orderId, {status: 'SKIPPED', error: 'Cancelled before sending', attemptsInc: false});
      return {ok: false, status: 'SKIPPED', message: 'Order was cancelled.'};
    }

    let created: {id: number | string; name?: string} | null = null;
    try {
      try {
        created = await postOrder(buildPayload(detail, false));
      } catch (error) {
        // Shopify rejected a field (phone / email / state / PIN). Retry once
        // with only plain fields; the full details stay in the order note.
        if (error instanceof ShopifyHttpError && error.status === 422) {
          created = await postOrder(buildPayload(detail, true));
        } else {
          throw error;
        }
      }
    } catch (error: any) {
      if (error instanceof ShopifyAmbiguousError) {
        // Might already be in Shopify: do not auto-retry (no duplicates).
        await saveResult(orderId, {status: 'UNKNOWN', error: error.message});
        console.warn(`[shopify] ${orderLogLabel(orderId)} unknown result:`, error.message);
        return {
          ok: false,
          status: 'UNKNOWN',
          message: 'No clear answer from Shopify. Check Shopify, then use Re-send if it is missing.',
        };
      }
      const message = String(error?.message || error);
      await saveResult(orderId, {status: 'FAILED', error: message});
      console.warn(`[shopify] ${orderLogLabel(orderId)} failed:`, message);
      if (error instanceof ShopifyHttpError && error.status === 429) {
        throw error; // let the sweep stop and slow down
      }
      return {ok: false, status: 'FAILED', message};
    }

    await saveResult(orderId, {
      status: 'SENT',
      shopifyId: String(created.id),
      shopifyName: clean(created.name),
    });
    console.log(`[shopify] ${orderLogLabel(orderId)} sent as Shopify ${created.name || created.id}.`);
    return {ok: true, status: 'SENT', message: 'Sent to Shopify.'};
  } catch (error: any) {
    if (error instanceof ShopifyHttpError && error.status === 429) {
      throw error;
    }
    console.warn(`[shopify] ${orderLogLabel(orderId)} error:`, error?.message || error);
    return {ok: false, status: 'FAILED', message: String(error?.message || error)};
  } finally {
    inFlight.delete(orderId);
  }
};

/** Status shown in admin order details. Null when Shopify is off. Never throws. */
export const getShopifyInfo = async (orderId: number): Promise<ShopifyInfo | null> => {
  if (!isShopifyEnabled()) {
    return null;
  }
  try {
    await ensureShopifyColumns();
    const rows = await mysql.query<any[]>(
      `
      SELECT
        shopify_order_id AS shopifyOrderId,
        shopify_order_name AS shopifyOrderName,
        shopify_sync_status AS status,
        shopify_sync_error AS error,
        shopify_synced_at AS syncedAt,
        COALESCE(shopify_attempts, 0) AS attempts
      FROM orders WHERE id = ? LIMIT 1
      `,
      [orderId],
    );
    const row = rows?.[0] || {};
    return {
      enabled: true,
      status: clean(row.status),
      shopifyOrderId: clean(row.shopifyOrderId),
      shopifyOrderName: clean(row.shopifyOrderName),
      error: clean(row.error),
      syncedAt: clean(row.syncedAt),
      attempts: Number(row.attempts || 0),
    };
  } catch (error) {
    console.warn('[shopify] status lookup failed:', error);
    return null;
  }
};

/** created_at as epoch ms. A timestamp with no zone is UTC (CURRENT_TIMESTAMP). */
const createdAtMs = (raw: unknown): number => {
  if (raw instanceof Date) {
    return raw.getTime();
  }
  const text = clean(raw);
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(text)) {
    return Date.parse(`${text.replace(' ', 'T')}Z`);
  }
  return parseOrderCreatedMs(text);
};

export const runShopifySweepOnce = async () => {
  if (sweeping || !isShopifyEnabled()) {
    return;
  }
  sweeping = true;
  try {
    await ensureShopifyColumns();
    const cutoff = await getCutoffOrderId();
    const rows = await mysql.query<any[]>(
      `
      SELECT
        id,
        created_at AS createdAt,
        order_type AS orderType,
        shopify_sync_status AS status,
        COALESCE(shopify_attempts, 0) AS attempts,
        shopify_attempted_at AS attemptedAt
      FROM orders
      WHERE id > ?
        AND shopify_order_id IS NULL
        AND (shopify_sync_status IS NULL OR shopify_sync_status = 'FAILED')
      ORDER BY id ASC
      LIMIT 60
      `,
      [cutoff],
    );
    const now = Date.now();
    const due = (rows || []).filter(row => {
      if (EXCLUDED_ORDER_TYPES.has(clean(row.orderType).toUpperCase())) {
        return false;
      }
      const createdMs = createdAtMs(row.createdAt);
      if (createdMs && now - createdMs < MIN_ORDER_AGE_MS) {
        return false;
      }
      if (clean(row.status) === 'FAILED') {
        if (Number(row.attempts) >= MAX_ATTEMPTS) {
          return false;
        }
        const attemptedMs = Date.parse(
          `${clean(row.attemptedAt).replace(' ', 'T')}+05:30`,
        );
        if (Number.isFinite(attemptedMs) && now - attemptedMs < RETRY_AFTER_MS) {
          return false;
        }
      }
      return true;
    });

    for (const row of due.slice(0, MAX_PER_SWEEP)) {
      try {
        await pushOrderToShopify(Number(row.id));
      } catch (error) {
        console.warn('[shopify] Rate limited. Pausing until next sweep.');
        break;
      }
      await sleep(GAP_BETWEEN_CALLS_MS);
    }
  } catch (error: any) {
    console.warn('[shopify] Sweep failed:', error?.message || error);
  } finally {
    sweeping = false;
  }
};

let sweepTimer: NodeJS.Timeout | null = null;

export const startShopifySyncScheduler = () => {
  if (!isShopifyEnabled()) {
    console.log('[shopify] Off (no store domain / token set).');
    return;
  }
  if (sweepTimer) {
    return;
  }
  console.log(`[shopify] On for ${shopDomain()} (app -> Shopify only).`);
  const runIfLeader = () =>
    void import('../../database/minuteSchedulerLeader').then(
      ({isMinuteSchedulerLeader}) => {
        if (!isMinuteSchedulerLeader()) {
          return;
        }
        return runShopifySweepOnce();
      },
    );
  const boot = setTimeout(() => runIfLeader(), 45_000);
  boot.unref?.();
  sweepTimer = setInterval(() => runIfLeader(), SWEEP_INTERVAL_MS);
  sweepTimer.unref?.();
};
