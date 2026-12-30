/**
 * Order ↔ DTDC consignment lifecycle:
 * admin SHIPPED → book AWB → poll track → update user-facing status / Delivered.
 */
import mysql from '../../database/mysql';
import {
  bookConsignment,
  buildDtdcPublicTrackUrl,
  cancelConsignments,
  isDtdcConfigured,
  isDtdcTrackingConfigured,
  mapDtdcTrackToCourierStatus,
  trackConsignment,
  type DtdcCourierStatus,
} from '../../services/dtdc.service';
import {ALTERNATE_MOBILE_LABEL} from '../../utils/alternateMobile';
import orderRepository from './order.repository';

const clean = (value: unknown) => String(value ?? '').trim();

/**
 * DTDC refused the PIN / destination (ODA, not enabled, not serviceable).
 * Our own missing-PIN / missing-phone checks are not this case.
 */
export const isDtdcLocationNotServiceable = (raw: unknown): boolean => {
  const text = clean(raw).toLowerCase();
  if (!text) {
    return false;
  }
  if (text.includes('missing or invalid for dtdc')) {
    return false;
  }
  const needles = [
    'not serviceable',
    'not servicable',
    'non serviceable',
    'nonserviceable',
    'unserviceable',
    'serviceability',
    'special destination',
    'destination not enabled',
    'destination not serv',
    'pincode not',
    'pin code not',
    'pin not service',
    'location not',
    'not covered',
    'out of delivery',
    'out of service',
    'oda',
    'embargo',
    'not deliverable',
    'cannot deliver',
    'no service available',
  ];
  return needles.some(item => text.includes(item));
};

export type DtdcBookErrorKind = 'missing' | 'not_deliverable' | 'other';

/** Clear admin text: missing field, not deliverable address, or other DTDC error. */
export const describeDtdcBookError = (
  raw: unknown,
): {
  kind: DtdcBookErrorKind;
  message: string;
  locationNotServiceable: boolean;
} => {
  const original = clean(raw) || 'DTDC booking failed';
  const text = original.toLowerCase();

  if (
    text.includes('api key') ||
    text.includes('dtdc_api_key') ||
    text.includes('customer_code') ||
    text.includes('dtdc api keys')
  ) {
    return {
      kind: 'missing',
      message: 'DTDC API keys are missing.',
      locationNotServiceable: false,
    };
  }
  if (text.includes('dtdc_origin_phone') || text.includes('origin phone')) {
    return {
      kind: 'missing',
      message: 'DTDC origin phone is missing on the server.',
      locationNotServiceable: false,
    };
  }
  if (
    (text.includes('mobile') || text.includes('phone')) &&
    (text.includes('missing') || text.includes('invalid'))
  ) {
    return {
      kind: 'missing',
      message: 'Delivery mobile number is missing.',
      locationNotServiceable: false,
    };
  }
  if (
    (text.includes('pin') || text.includes('pincode')) &&
    (text.includes('missing') ||
      text.includes('invalid for dtdc') ||
      text.includes('invalid pin'))
  ) {
    return {
      kind: 'missing',
      message: 'Delivery PIN code is missing.',
      locationNotServiceable: false,
    };
  }
  if (
    (text.includes('city') || text.includes('state')) &&
    text.includes('missing')
  ) {
    return {
      kind: 'missing',
      message: 'Delivery city / state is missing.',
      locationNotServiceable: false,
    };
  }
  if (text.includes('address') && text.includes('missing')) {
    return {
      kind: 'missing',
      message: 'Delivery address is missing.',
      locationNotServiceable: false,
    };
  }

  if (isDtdcLocationNotServiceable(original)) {
    const extra =
      original &&
      !/^this address is not deliverable by dtdc/i.test(original)
        ? `\nDTDC: ${original}`
        : '';
    return {
      kind: 'not_deliverable',
      message: `This address is not deliverable by DTDC.${extra}`,
      locationNotServiceable: true,
    };
  }

  return {
    kind: 'other',
    message: original,
    locationNotServiceable: false,
  };
};

const digitsPhone = (value: unknown) => {
  let digits = clean(value).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(-10);
};

/** Real Indian mobile only — rejects placeholders like 0000000000 / 9999999999. */
const usableMobile = (value: unknown) => {
  const digits = digitsPhone(value);
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return '';
  }
  if (/^(\d)\1{9}$/.test(digits)) {
    return '';
  }
  return digits;
};

const parseRemarkLine = (remarks: string, label: string) => {
  // Last match wins so an admin edit replaces the checkout value DTDC reads.
  const matches = String(remarks || '')
    .split(/\r?\n|\s*\|\s*/)
    .map(line => line.trim())
    .filter(line => line.toLowerCase().startsWith(`${label.toLowerCase()}:`));
  if (!matches.length) {
    return '';
  }
  return matches[matches.length - 1].slice(label.length + 1).trim();
};

const parseAddressParts = (fullAddress: string) => {
  const raw = String(fullAddress || '').trim();
  const parts = raw
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
  const pinMatches = raw.match(/\b(\d{6})\b/g);
  const pinCode = pinMatches?.[pinMatches.length - 1] || '';
  if (parts.length >= 3 && /^\d{6}$/.test(parts[parts.length - 1])) {
    return {
      city: parts[parts.length - 3] || '',
      state: parts[parts.length - 2] || '',
      pinCode: parts[parts.length - 1],
    };
  }
  return {city: '', state: '', pinCode};
};

/** Prefer "Alternate Mobile" (app remarks); also accept "Alternative Number". */
const parseAlternateMobile = (remarks: string) =>
  parseRemarkLine(remarks, ALTERNATE_MOBILE_LABEL) ||
  parseRemarkLine(remarks, 'Alternative Number') ||
  parseRemarkLine(remarks, 'Alternative Mobile') ||
  parseRemarkLine(remarks, 'Alternate Number');

/**
 * DTDC "Customer Ref No" (max 12 chars) = app order number shown to user/admin
 * (e.g. SK260, HB313, RM147). Falls back to ORD{dbId} only if missing.
 */
const customerRefFromOrderNumber = (orderNumber: string, orderId: number) => {
  const compact = clean(orderNumber)
    .replace(/^#/, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
  return (compact || `ORD${orderId}`).slice(0, 12);
};

const invoiceFromOrderNumber = (orderNumber: string, orderId: number) => {
  const compact = clean(orderNumber)
    .replace(/^#/, '')
    .replace(/[^A-Za-z0-9-]/g, '')
    .toUpperCase();
  return (compact || `ORD${orderId}`).slice(0, 30);
};

let courierColumnsReady = false;

export const ensureOrderCourierColumns = async (): Promise<void> => {
  if (courierColumnsReady) {
    try {
      const {ensureDeliveryPlatformSchema} = await import(
        '../admin/deliveryPlatform.service'
      );
      await ensureDeliveryPlatformSchema();
    } catch {
      // Out of DTDC tracking columns are best-effort here.
    }
    return;
  }
  const alters = [
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_awb VARCHAR(64) NULL',
    'ALTER TABLE orders ADD COLUMN courier_awb VARCHAR(64) NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_name VARCHAR(32) NULL',
    'ALTER TABLE orders ADD COLUMN courier_name VARCHAR(32) NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_status VARCHAR(64) NULL',
    'ALTER TABLE orders ADD COLUMN courier_status VARCHAR(64) NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_tracking_url TEXT NULL',
    'ALTER TABLE orders ADD COLUMN courier_tracking_url TEXT NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_booked_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN courier_booked_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_last_synced_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN courier_last_synced_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_error TEXT NULL',
    'ALTER TABLE orders ADD COLUMN courier_error TEXT NULL',
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_raw_status TEXT NULL',
    'ALTER TABLE orders ADD COLUMN courier_raw_status TEXT NULL',
    // DTDC vs manual / out-of-DTDC after Shipped (NULL = not chosen yet).
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_channel VARCHAR(20) NULL',
    'ALTER TABLE orders ADD COLUMN shipping_channel VARCHAR(20) NULL',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
    } catch {
      // Column already exists / engine dialect difference.
    }
  }
  try {
    const {ensureDeliveryPlatformSchema} = await import(
      '../admin/deliveryPlatform.service'
    );
    await ensureDeliveryPlatformSchema();
  } catch {
    // Out of DTDC tracking columns are best-effort here.
  }
  courierColumnsReady = true;
};

export type ShippingChannel = 'DTDC' | 'OUT_OF_DTDC' | '';

export const normalizeShippingChannel = (value: unknown): ShippingChannel => {
  const raw = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (raw === 'DTDC') {
    return 'DTDC';
  }
  if (raw === 'OUT_OF_DTDC' || raw === 'OUTSIDE_DTDC' || raw === 'NON_DTDC') {
    return 'OUT_OF_DTDC';
  }
  return '';
};

export type OrderCourierFields = {
  courierAwb: string;
  courierName: string;
  courierStatus: string;
  courierTrackingUrl: string;
  courierBookedAt: string | null;
  courierLastSyncedAt: string | null;
  courierError: string;
  courierRawStatus: string;
};

export const blankCourierFields = (): OrderCourierFields => ({
  courierAwb: '',
  courierName: '',
  courierStatus: '',
  courierTrackingUrl: '',
  courierBookedAt: null,
  courierLastSyncedAt: null,
  courierError: '',
  courierRawStatus: '',
});

export const mapCourierRow = (row: any): OrderCourierFields => {
  const awb = clean(row?.courierAwb || row?.courier_awb);
  return {
    courierAwb: awb,
    courierName: clean(row?.courierName || row?.courier_name) || (awb ? 'DTDC' : ''),
    courierStatus: clean(row?.courierStatus || row?.courier_status),
    courierTrackingUrl:
      clean(row?.courierTrackingUrl || row?.courier_tracking_url) ||
      (awb ? buildDtdcPublicTrackUrl(awb) : ''),
    courierBookedAt: row?.courierBookedAt || row?.courier_booked_at || null,
    courierLastSyncedAt:
      row?.courierLastSyncedAt || row?.courier_last_synced_at || null,
    courierError: clean(row?.courierError || row?.courier_error),
    courierRawStatus: clean(row?.courierRawStatus || row?.courier_raw_status),
  };
};

const loadOrderForShipping = async (orderId: number) => {
  await ensureOrderCourierColumns();
  const rows = await mysql.query<any[]>(
    `
    SELECT
      o.id,
      o.user_id AS userId,
      o.order_number AS orderNumber,
      o.order_type AS orderType,
      o.item_name AS itemName,
      o.quantity,
      o.order_status AS orderStatus,
      o.remarks,
      COALESCE(o.user_received, 0) AS userReceived,
      o.courier_awb AS courierAwb,
      o.courier_name AS courierName,
      o.courier_status AS courierStatus,
      o.courier_tracking_url AS courierTrackingUrl,
      o.courier_booked_at AS courierBookedAt,
      o.courier_last_synced_at AS courierLastSyncedAt,
      o.courier_error AS courierError,
      o.courier_raw_status AS courierRawStatus,
      IFNULL(u.full_name, 'Devotee') AS customerName,
      u.email AS customerEmail,
      u.mobile_country_code AS customerMobileCode,
      u.mobile_number AS customerMobile,
      u.postal_code AS profilePostalCode,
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
      bl.email AS banaEmail,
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
    WHERE o.id = ?
    LIMIT 1
    `,
    [orderId],
  );
  return rows?.[0] || null;
};

const resolveDestination = (row: any) => {
  const remarks = clean(row.remarks);
  const fromAddress = parseAddressParts(
    parseRemarkLine(remarks, 'Address') ||
      clean(row.claimAddress) ||
      clean(row.banaAddress),
  );
  const name =
    parseRemarkLine(remarks, 'Name') ||
    clean(row.claimFullName) ||
    clean(row.banaFullName) ||
    clean(row.customerName) ||
    'Devotee';
  const alternatePhone = usableMobile(parseAlternateMobile(remarks));
  // Skip placeholder profile mobiles (0000000000) so DTDC Phone is never zeros.
  // Prefer the latest saved order mobile, then claim/bana/profile, then alternate.
  const primaryPhone =
    usableMobile(parseRemarkLine(remarks, 'Mobile')) ||
    usableMobile(row.claimMobile) ||
    usableMobile(row.banaMobile) ||
    usableMobile(
      `${clean(row.customerMobileCode)}${clean(row.customerMobile)}`,
    ) ||
    '';
  // DTDC label "Phone" must never be empty/zeros — use alternate if primary missing.
  const phone = primaryPhone || alternatePhone || '';
  const addressLine1 =
    parseRemarkLine(remarks, 'Address') ||
    clean(row.claimAddress) ||
    clean(row.banaAddress) ||
    'Address not provided';
  const landmark =
    parseRemarkLine(remarks, 'Landmark') ||
    parseRemarkLine(remarks, 'Area') ||
    parseRemarkLine(remarks, 'Region');
  // Printed on the courier label with this exact wording (only if different from Phone).
  const altForLabel =
    alternatePhone && alternatePhone !== phone
      ? alternatePhone
      : primaryPhone && alternatePhone && primaryPhone !== alternatePhone
        ? alternatePhone
        : '';
  const altLabelLine = altForLabel
    ? `Alternative number: ${altForLabel}`
    : '';
  const addressLine2 = [landmark, altLabelLine].filter(Boolean).join(' | ');
  const banaPin = clean(row.banaPostalCode).replace(/\D/g, '').slice(0, 6);
  const profilePin = clean(row.profilePostalCode)
    .replace(/\D/g, '')
    .slice(0, 6);
  const pincode =
    parseRemarkLine(remarks, 'PIN').replace(/\D/g, '').slice(0, 6) ||
    parseRemarkLine(remarks, 'PIN Code').replace(/\D/g, '').slice(0, 6) ||
    clean(row.claimPinCode).replace(/\D/g, '').slice(0, 6) ||
    (banaPin && banaPin !== '000000' ? banaPin : '') ||
    fromAddress.pinCode ||
    (profilePin && profilePin !== '000000' ? profilePin : '');
  const city =
    parseRemarkLine(remarks, 'City') ||
    clean(row.claimCity) ||
    clean(row.banaCityName) ||
    fromAddress.city ||
    clean(row.profileCityName);
  const state =
    parseRemarkLine(remarks, 'State') ||
    clean(row.claimState) ||
    clean(row.banaStateName) ||
    fromAddress.state ||
    clean(row.profileStateName);

  return {
    name,
    phone,
    // Keep a second number for DTDC alternate_phone when available.
    alternatePhone:
      alternatePhone && alternatePhone !== phone
        ? alternatePhone
        : phone,
    addressLine1: addressLine1.slice(0, 200),
    addressLine2: addressLine2.slice(0, 200),
    pincode,
    city,
    state,
    email:
      parseRemarkLine(remarks, 'Email') ||
      clean(row.banaEmail) ||
      clean(row.customerEmail),
  };
};

export type BookOrderResult = {
  ok: boolean;
  skipped?: boolean;
  awb: string;
  trackingUrl: string;
  error?: string;
  errorKind?: DtdcBookErrorKind;
  locationNotServiceable?: boolean;
};

/**
 * Book DTDC consignment for an order that was just marked SHIPPED.
 * Idempotent when courier_awb already exists.
 */
export const bookOrderShipment = async (
  orderId: number,
): Promise<BookOrderResult> => {
  await ensureOrderCourierColumns();

  // Merged parcel: always book against the primary order (address + customer ref).
  let bookOrderId = orderId;
  try {
    const {getMergeGroupIdForOrder, ensureOrderMergeColumns} = await import(
      './orderMerge.service'
    );
    await ensureOrderMergeColumns();
    const groupId = await getMergeGroupIdForOrder(orderId);
    if (groupId) {
      bookOrderId = groupId;
    }
  } catch {
    // Single-order booking still works without merge helpers.
  }

  const row = await loadOrderForShipping(bookOrderId);
  if (!row) {
    return {ok: false, awb: '', trackingUrl: '', error: 'Order not found'};
  }

  const existingAwb = clean(row.courierAwb);
  if (existingAwb) {
    const trackingUrl =
      clean(row.courierTrackingUrl) || buildDtdcPublicTrackUrl(existingAwb);
    try {
      const {syncCourierFieldsToMergeGroup} = await import(
        './orderMerge.service'
      );
      await syncCourierFieldsToMergeGroup(bookOrderId);
    } catch {
      // Ignore.
    }
    return {ok: true, skipped: true, awb: existingAwb, trackingUrl};
  }

  const failBook = async (raw: string) => {
    const described = describeDtdcBookError(raw);
    await mysql.query(
      `
      UPDATE orders
      SET courier_error = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [described.message, bookOrderId],
    );
    return {
      ok: false as const,
      awb: '',
      trackingUrl: '',
      error: described.message,
      errorKind: described.kind,
      locationNotServiceable: described.locationNotServiceable,
    };
  };

  if (!isDtdcConfigured()) {
    return failBook('DTDC API keys are not configured');
  }

  let description = clean(row.itemName) || 'Japa Siddhi order';
  try {
    const {getMergeItemsDescription} = await import('./orderMerge.service');
    const mergedDesc = await getMergeItemsDescription(bookOrderId);
    if (mergedDesc) {
      description = mergedDesc;
    }
  } catch {
    // Keep single-item description.
  }

  const dest = resolveDestination(row);
  if (!dest.phone || dest.phone.length < 10) {
    return failBook('Delivery mobile number is missing');
  }
  if (!/^\d{6}$/.test(dest.pincode)) {
    return failBook('Delivery PIN code is missing');
  }
  if (!dest.city || !dest.state) {
    return failBook('Delivery city/state is missing');
  }
  if (!clean(dest.addressLine1)) {
    return failBook('Delivery address is missing');
  }

  const booked = await bookConsignment({
    // Label "Customer Ref No" = primary app order number (SK260 / HB313 / …).
    customerReferenceNumber: customerRefFromOrderNumber(
      row.orderNumber,
      bookOrderId,
    ),
    invoiceNumber: invoiceFromOrderNumber(row.orderNumber, bookOrderId),
    description,
    declaredValue: 1,
    destination: {
      name: dest.name,
      phone: dest.phone,
      // DTDC API field alternate_phone + address line "Alternative number: …".
      alternatePhone: dest.alternatePhone || dest.phone,
      addressLine1: dest.addressLine1,
      addressLine2: dest.addressLine2,
      pincode: dest.pincode,
      city: dest.city,
      state: dest.state,
      email: dest.email,
    },
  });

  if (!booked.ok || !booked.awb) {
    return failBook(booked.error || 'DTDC booking failed');
  }

  const trackingUrl = buildDtdcPublicTrackUrl(booked.awb);
  await mysql.query(
    `
    UPDATE orders
    SET
      courier_awb = ?,
      courier_name = 'DTDC',
      courier_status = 'SHIPPED',
      courier_tracking_url = ?,
      courier_booked_at = CURRENT_TIMESTAMP,
      courier_last_synced_at = CURRENT_TIMESTAMP,
      courier_error = NULL,
      courier_raw_status = 'Booked',
      shipping_channel = 'DTDC',
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
    `,
    [booked.awb, trackingUrl, bookOrderId],
  );

  try {
    const {syncCourierFieldsToMergeGroup} = await import(
      './orderMerge.service'
    );
    await syncCourierFieldsToMergeGroup(bookOrderId);
  } catch {
    // Single order already has AWB.
  }

  return {ok: true, awb: booked.awb, trackingUrl};
};

export type SyncTrackResult = {
  ok: boolean;
  orderId: number;
  awb: string;
  courierStatus: DtdcCourierStatus | string;
  orderStatus?: string;
  statusChanged: boolean;
  error?: string;
};

/**
 * Pull DTDC tracking for one order and update courier_status / order_status.
 */
export const syncOrderCourierTracking = async (
  orderId: number,
  opts?: {notifyOnDelivered?: boolean},
): Promise<SyncTrackResult> => {
  await ensureOrderCourierColumns();
  const row = await loadOrderForShipping(orderId);
  if (!row) {
    return {
      ok: false,
      orderId,
      awb: '',
      courierStatus: '',
      statusChanged: false,
      error: 'Order not found',
    };
  }

  const awb = clean(row.courierAwb);
  if (!awb) {
    return {
      ok: false,
      orderId,
      awb: '',
      courierStatus: clean(row.courierStatus),
      statusChanged: false,
      error: 'No AWB on order',
    };
  }

  if (!isDtdcTrackingConfigured()) {
    return {
      ok: false,
      orderId,
      awb,
      courierStatus: clean(row.courierStatus),
      statusChanged: false,
      error: 'DTDC tracking not configured',
    };
  }

  const tracked = await trackConsignment({number: awb, type: 'cnno'});
  if (!tracked.ok) {
    await mysql.query(
      `
      UPDATE orders
      SET courier_error = ?, courier_last_synced_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [tracked.error || 'Tracking failed', orderId],
    );
    return {
      ok: false,
      orderId,
      awb,
      courierStatus: clean(row.courierStatus),
      statusChanged: false,
      error: tracked.error,
    };
  }

  const mapped = mapDtdcTrackToCourierStatus(tracked);
  const prevOrderStatus = clean(row.orderStatus).toUpperCase();
  let nextOrderStatus = prevOrderStatus;
  let statusChanged = false;

  if (
    mapped.courierStatus === 'DELIVERED' &&
    prevOrderStatus !== 'DELIVERED' &&
    prevOrderStatus !== 'CANCELLED' &&
    prevOrderStatus !== 'CANCELED'
  ) {
    nextOrderStatus = 'DELIVERED';
    // Do not auto-confirm receipt — devotees must tap "YES, I RECEIVED MY ORDER".
    await mysql.query(
      `
      UPDATE orders
      SET
        order_status = 'DELIVERED',
        courier_status = ?,
        courier_raw_status = ?,
        courier_tracking_url = ?,
        courier_last_synced_at = CURRENT_TIMESTAMP,
        courier_error = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        mapped.courierStatus,
        mapped.rawStatus.slice(0, 250),
        buildDtdcPublicTrackUrl(awb),
        orderId,
      ],
    );
    try {
      await orderRepository.recordStatusEvent(orderId, 'DELIVERED');
    } catch {
      // Timeline best-effort.
    }
    statusChanged = true;

    if (opts?.notifyOnDelivered !== false) {
      try {
        await notifyDeliveredFromCourier({
          orderId,
          userId: Number(row.userId || 0),
          orderNo: clean(row.orderNumber) || `#${orderId}`,
          product: clean(row.itemName) || 'your order',
        });
      } catch (err) {
        console.warn('[dtdc] deliver notify failed', orderId, err);
      }
    }
  } else if (
    mapped.courierStatus === 'DELIVERED' &&
    prevOrderStatus === 'DELIVERED' &&
    !Number(row.userReceived || row.user_received || 0)
  ) {
    // Keep user_received = 0 until devotee confirms receipt; only refresh courier fields.
    await mysql.query(
      `
      UPDATE orders
      SET
        courier_status = ?,
        courier_raw_status = ?,
        courier_tracking_url = ?,
        courier_last_synced_at = CURRENT_TIMESTAMP,
        courier_error = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        mapped.courierStatus,
        mapped.rawStatus.slice(0, 250),
        buildDtdcPublicTrackUrl(awb),
        orderId,
      ],
    );
  } else if (
    mapped.courierStatus === 'CANCELLED' &&
    prevOrderStatus !== 'CANCELLED' &&
    prevOrderStatus !== 'CANCELED' &&
    prevOrderStatus !== 'DELIVERED'
  ) {
    // DTDC cancelled the AWB (admin portal or courier) — mirror into app order status.
    nextOrderStatus = 'CANCELLED';
    await mysql.query(
      `
      UPDATE orders
      SET
        order_status = 'CANCELLED',
        courier_status = 'CANCELLED',
        courier_raw_status = ?,
        courier_tracking_url = ?,
        courier_last_synced_at = CURRENT_TIMESTAMP,
        courier_error = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [mapped.rawStatus.slice(0, 250), buildDtdcPublicTrackUrl(awb), orderId],
    );
    try {
      await orderRepository.recordStatusEvent(orderId, 'CANCELLED');
    } catch {
      // Timeline best-effort.
    }
    statusChanged = true;
    try {
      await notifyCancelledFromCourier({
        orderId,
        userId: Number(row.userId || 0),
        orderNo: clean(row.orderNumber) || `#${orderId}`,
        product: clean(row.itemName) || 'your order',
      });
    } catch (err) {
      console.warn('[dtdc] cancel notify failed', orderId, err);
    }
  } else {
    await mysql.query(
      `
      UPDATE orders
      SET
        courier_status = ?,
        courier_raw_status = ?,
        courier_tracking_url = ?,
        courier_last_synced_at = CURRENT_TIMESTAMP,
        courier_error = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        mapped.courierStatus,
        mapped.rawStatus.slice(0, 250),
        buildDtdcPublicTrackUrl(awb),
        orderId,
      ],
    );
  }

  // Merged orders share the same AWB — mirror courier + status onto the group.
  try {
    const {
      getMergeGroupIdForOrder,
      getMergeMemberIds,
      syncCourierFieldsToMergeGroup,
      ensureOrderMergeColumns,
    } = await import('./orderMerge.service');
    await ensureOrderMergeColumns();
    const groupId = await getMergeGroupIdForOrder(orderId);
    if (groupId) {
      const primaryId = groupId;
      // Prefer primary row as source of courier fields.
      const sourceId = orderId === primaryId ? orderId : primaryId;
      if (sourceId !== orderId && statusChanged && nextOrderStatus) {
        // If a non-primary was synced somehow, still push status from this update.
      }
      await syncCourierFieldsToMergeGroup(primaryId);
      if (statusChanged && nextOrderStatus) {
        const memberIds = await getMergeMemberIds(orderId);
        const placeholders = memberIds.map(() => '?').join(',');
        await mysql.query(
          `
          UPDATE orders
          SET order_status = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id IN (${placeholders})
          `,
          [nextOrderStatus, ...memberIds],
        );
        for (const memberId of memberIds) {
          if (memberId === orderId) {
            continue;
          }
          try {
            await orderRepository.recordStatusEvent(memberId, nextOrderStatus);
          } catch {
            // Best-effort.
          }
        }
      }
    }
  } catch {
    // Single-order path unchanged.
  }

  return {
    ok: true,
    orderId,
    awb,
    courierStatus: mapped.courierStatus,
    orderStatus: nextOrderStatus,
    statusChanged,
  };
};

/**
 * Cancel DTDC AWB when admin undoes Shipped or cancels the order.
 */
export const cancelOrderShipment = async (
  orderId: number,
): Promise<{ok: boolean; error?: string}> => {
  await ensureOrderCourierColumns();
  const row = await loadOrderForShipping(orderId);
  if (!row) {
    return {ok: false, error: 'Order not found'};
  }
  const awb = clean(row.courierAwb);
  if (!awb) {
    return {ok: true};
  }
  if (!isDtdcConfigured()) {
    return {ok: false, error: 'DTDC not configured'};
  }
  const cancelled = await cancelConsignments([awb]);
  await mysql.query(
    `
    UPDATE orders
    SET
      courier_status = 'CANCELLED',
      courier_error = ?,
      courier_last_synced_at = CURRENT_TIMESTAMP,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
    `,
    [cancelled.ok ? null : cancelled.error || 'Cancel failed', orderId],
  );
  return {ok: cancelled.ok, error: cancelled.error};
};

const notifyDeliveredFromCourier = async (input: {
  orderId: number;
  userId: number;
  orderNo: string;
  product: string;
}) => {
  const userId = Number(input.userId || 0);
  if (!userId) {
    return;
  }
  const orderNo = clean(input.orderNo) || `#${input.orderId}`;
  const product = clean(input.product) || 'your order';
  const title = `Order ${orderNo} update`;
  const message = `Your order ${orderNo} (${product}) is now: Delivered.`;
  const {deliverAdminNotification, nowIstStamp} = await import(
    '../admin/adminNotification.service'
  );
  const now = nowIstStamp();
  let queueId = 0;
  try {
    const q = await mysql.query<any>(
      `INSERT INTO admin_notification_queue (
        title, message, target_group, category, action_type, send_at, status, recipient_count, created_at
      ) VALUES (?, ?, 'selected_users', 'specific', 'ORDER_STATUS', ?, 'SENDING', 1, ?)`,
      [title, message, now, now],
    );
    queueId = Number((q as any)?.insertId ?? (q as any)?.id ?? 0);
  } catch {
    // Queue table may be unavailable; still push notification.
  }
  const delivered = await deliverAdminNotification({
    title,
    message,
    target: 'selected_users',
    userIds: [userId],
    actionType: 'ORDER_STATUS',
    actionId: input.orderId > 0 ? input.orderId : null,
    extraData: {
      screen: 'OrderDetails',
      orderId: input.orderId > 0 ? input.orderId : undefined,
      orderStatus: 'DELIVERED',
      ...(queueId ? {broadcastId: queueId, queuedId: queueId} : {}),
    },
    bypassHours: true,
  });
  if (queueId) {
    await mysql
      .query(
        `UPDATE admin_notification_queue SET status = 'SENT', recipient_count = ?, processed_at = ? WHERE id = ?`,
        [delivered.recipientCount || 1, now, queueId],
      )
      .catch(() => {});
  }
};

const notifyCancelledFromCourier = async (input: {
  orderId: number;
  userId: number;
  orderNo: string;
  product: string;
}) => {
  const userId = Number(input.userId || 0);
  if (!userId) {
    return;
  }
  const orderNo = clean(input.orderNo) || `#${input.orderId}`;
  const product = clean(input.product) || 'your order';
  const title = `Order ${orderNo} update`;
  const message = `Your order ${orderNo} (${product}) is now: Cancelled.`;
  const {deliverAdminNotification, nowIstStamp} = await import(
    '../admin/adminNotification.service'
  );
  const now = nowIstStamp();
  let queueId = 0;
  try {
    const q = await mysql.query<any>(
      `INSERT INTO admin_notification_queue (
        title, message, target_group, category, action_type, send_at, status, recipient_count, created_at
      ) VALUES (?, ?, 'selected_users', 'specific', 'ORDER_STATUS', ?, 'SENDING', 1, ?)`,
      [title, message, now, now],
    );
    queueId = Number((q as any)?.insertId ?? (q as any)?.id ?? 0);
  } catch {
    // Queue table may be unavailable; still push notification.
  }
  const delivered = await deliverAdminNotification({
    title,
    message,
    target: 'selected_users',
    userIds: [userId],
    actionType: 'ORDER_STATUS',
    actionId: input.orderId > 0 ? input.orderId : null,
    extraData: {
      screen: 'OrderDetails',
      orderId: input.orderId > 0 ? input.orderId : undefined,
      orderStatus: 'CANCELLED',
      ...(queueId ? {broadcastId: queueId, queuedId: queueId} : {}),
    },
    bypassHours: true,
  });
  if (queueId) {
    await mysql
      .query(
        `UPDATE admin_notification_queue SET status = 'SENT', recipient_count = ?, processed_at = ? WHERE id = ?`,
        [delivered.recipientCount || 1, now, queueId],
      )
      .catch(() => {});
  }
};

export const userFacingCourierLabel = (
  orderStatus: string,
  courierStatus?: string,
  courierRawStatus?: string,
): string => {
  const order = clean(orderStatus).toUpperCase().replace(/[-\s]+/g, '_');
  const courier = clean(courierStatus).toUpperCase().replace(/[-\s]+/g, '_');
  if (order === 'DELIVERED' || courier === 'DELIVERED') {
    return 'Delivered';
  }
  if (courier === 'OUT_FOR_DELIVERY') {
    return 'Out for delivery';
  }
  if (courier === 'IN_TRANSIT') {
    return 'In transit';
  }
  if (courier === 'PICKUP_SCHEDULED') {
    return 'Pickup scheduled';
  }
  if (courier === 'PICKED_UP') {
    return 'Picked up';
  }
  if (courier === 'DISPATCHED') {
    return 'Dispatched';
  }
  if (courier === 'BOOKED') {
    return 'Booked with courier';
  }
  if (order === 'CANCELLED' || order === 'CANCELED' || courier === 'CANCELLED') {
    return 'Cancelled';
  }
  if (order === 'SHIPPED' || courier === 'SHIPPED') {
    // Prefer DTDC raw text when we have not classified finer yet.
    const raw = clean(courierRawStatus);
    if (raw) {
      return raw;
    }
    return 'Shipped';
  }
  return '';
};

/**
 * Sweep open DTDC consignments (SHIPPED with AWB).
 */
export const syncOpenCourierShipments = async (limit = 40) => {
  await ensureOrderCourierColumns();
  if (!isDtdcTrackingConfigured()) {
    return {scanned: 0, updated: 0, delivered: 0, failed: 0};
  }
  // Postgres: created_at is TEXT, courier_*_at is TIMESTAMP — COALESCE needs one type.
  // CAST(... AS TEXT) works on Postgres and SQLite; ISO stamps still sort ASC.
  const rows = await mysql.query<any[]>(
    `
    SELECT id
    FROM orders
    WHERE IFNULL(courier_awb, '') <> ''
      AND UPPER(REPLACE(REPLACE(IFNULL(order_status, ''), '-', '_'), ' ', '_'))
          NOT IN ('CANCELLED', 'CANCELED')
      AND NOT (
        UPPER(REPLACE(REPLACE(IFNULL(order_status, ''), '-', '_'), ' ', '_')) = 'DELIVERED'
        AND COALESCE(user_received, 0) = 1
      )
    ORDER BY COALESCE(
      CAST(courier_last_synced_at AS TEXT),
      CAST(created_at AS TEXT)
    ) ASC
    LIMIT ${Math.min(100, Math.max(1, limit))}
    `,
  );
  let updated = 0;
  let delivered = 0;
  let failed = 0;
  for (const row of rows || []) {
    const id = Number(row.id || 0);
    if (!id) {
      continue;
    }
    try {
      const result = await syncOrderCourierTracking(id);
      if (!result.ok) {
        failed += 1;
        continue;
      }
      updated += 1;
      if (result.statusChanged && result.orderStatus === 'DELIVERED') {
        delivered += 1;
      }
    } catch (err) {
      failed += 1;
      console.warn('[dtdc] sync order failed', id, err);
    }
  }
  return {
    scanned: (rows || []).length,
    updated,
    delivered,
    failed,
  };
};

let trackingTimer: ReturnType<typeof setInterval> | null = null;
const TRACK_INTERVAL_MS = 15 * 60 * 1000;

export const startDtdcTrackingScheduler = () => {
  if (trackingTimer) {
    return;
  }
  const tick = () => {
    void import('../../database/minuteSchedulerLeader')
      .then(({isMinuteSchedulerLeader}) => {
        if (!isMinuteSchedulerLeader()) {
          return;
        }
        return syncOpenCourierShipments();
      })
      .then(summary => {
        if (summary && summary.scanned > 0) {
          console.log(
            `[dtdc] track sweep scanned=${summary.scanned} updated=${summary.updated} delivered=${summary.delivered} failed=${summary.failed}`,
          );
        }
      })
      .catch(err => {
        // Never let a sweep error take down the Render process.
        console.warn('[dtdc] track sweep failed', err);
      });
  };
  // First run shortly after boot so shipped orders catch up.
  setTimeout(tick, 45_000);
  trackingTimer = setInterval(tick, TRACK_INTERVAL_MS);
  if (typeof trackingTimer.unref === 'function') {
    trackingTimer.unref();
  }
  console.log('[dtdc] tracking scheduler started (every 15m)');
};
