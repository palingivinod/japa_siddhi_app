/**
 * DTDC courier integration (Order Upload / Label / Cancel / Tracking).
 *
 * Docs (local PDFs):
 * - Order Upload: alphademodashboardapi.shipsy.io …/softdata (staging)
 * - Label / Cancel: same Shipsy base
 * - Tracking: dtdcstagingapi.dtdc.com (staging) with x-access-token
 *
 * Credentials stay in env only. Leave DTDC_ENV=test until go-live.
 */
import environment from '../config/environment';

const REQUEST_TIMEOUT_MS = 30_000;

export type DtdcAddress = {
  name: string;
  phone: string;
  alternatePhone?: string;
  addressLine1: string;
  addressLine2?: string;
  pincode: string;
  city: string;
  state: string;
  email?: string;
  latitude?: string;
  longitude?: string;
};

export type DtdcBookInput = {
  /** App order number / customer reference (shown on AWB). */
  customerReferenceNumber: string;
  description?: string;
  declaredValue?: number | string;
  weightKg?: number | string;
  lengthCm?: number | string;
  widthCm?: number | string;
  heightCm?: number | string;
  numPieces?: number | string;
  serviceTypeId?: string;
  loadType?: string;
  commodityId?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  /** Pass blank to let DTDC assign AWB; pass existing AWB only when regenerating. */
  referenceNumber?: string;
  destination: DtdcAddress;
  origin?: Partial<DtdcAddress>;
  returnAddress?: Partial<DtdcAddress> & {
    cityName?: string;
    stateName?: string;
  };
};

export type DtdcBookResult = {
  ok: boolean;
  awb: string;
  customerReferenceNumber: string;
  raw: any;
  error?: string;
};

export type DtdcCancelResult = {
  ok: boolean;
  raw: any;
  error?: string;
};

export type DtdcTrackResult = {
  ok: boolean;
  status: string;
  header: any;
  details: any[];
  raw: any;
  error?: string;
};

const clean = (value: unknown) => String(value ?? '').trim();

const digitsPhone = (value: unknown) => {
  let digits = clean(value).replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('91')) {
    digits = digits.slice(-10);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else {
    digits = digits.slice(-10);
  }
  // Never send all-zero placeholders to Shipsy/DTDC labels.
  if (!digits || /^0+$/.test(digits)) {
    return '';
  }
  return digits;
};

export const isDtdcConfigured = (): boolean =>
  Boolean(
    clean(environment.DTDC_API_KEY) && clean(environment.DTDC_CUSTOMER_CODE),
  );

export const isDtdcTrackingConfigured = (): boolean =>
  Boolean(
    clean(environment.DTDC_TRACKING_TOKEN) ||
      (clean(environment.DTDC_TRACKING_USERNAME) &&
        clean(environment.DTDC_TRACKING_PASSWORD)),
  );

const shipsyBase = (): string => {
  const env = clean(environment.DTDC_ENV).toLowerCase() || 'test';
  if (env === 'live' || env === 'prod' || env === 'production') {
    return 'https://pxapi.dtdc.in';
  }
  return 'https://alphademodashboardapi.shipsy.io';
};

const trackingBase = (): string => {
  const env = clean(environment.DTDC_ENV).toLowerCase() || 'test';
  if (env === 'live' || env === 'prod' || env === 'production') {
    return 'https://blktracksvc.dtdc.com';
  }
  return 'https://dtdcstagingapi.dtdc.com';
};

/** Prefer a real 10-digit Indian mobile; never return all-zeros. */
const requirePhone = (...candidates: unknown[]) => {
  for (const cand of candidates) {
    const digits = digitsPhone(cand);
    if (digits && /^[6-9]\d{9}$/.test(digits) && !/^(\d)\1{9}$/.test(digits)) {
      return digits;
    }
  }
  return '';
};

const defaultOrigin = (): DtdcAddress => {
  const phone =
    requirePhone(
      environment.DTDC_ORIGIN_PHONE,
      environment.DTDC_ORIGIN_ALT_PHONE,
    ) || '';
  if (!phone) {
    console.warn(
      '[dtdc] DTDC_ORIGIN_PHONE is missing/invalid — set it on Render (10-digit mobile).',
    );
  }
  return {
    name: clean(environment.DTDC_ORIGIN_NAME) || 'Bilva Patra Trust',
    phone,
    alternatePhone:
      requirePhone(environment.DTDC_ORIGIN_ALT_PHONE) || phone,
    addressLine1:
      clean(environment.DTDC_ORIGIN_ADDRESS1) || 'Bilva Patra Trust',
    addressLine2: clean(environment.DTDC_ORIGIN_ADDRESS2),
    pincode: clean(environment.DTDC_ORIGIN_PINCODE) || '530016',
    city: clean(environment.DTDC_ORIGIN_CITY) || 'Visakhapatnam',
    state: clean(environment.DTDC_ORIGIN_STATE) || 'Andhra Pradesh',
    email: clean(environment.DTDC_ORIGIN_EMAIL),
  };
};

const withTimeout = async <T>(
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await work(controller.signal);
  } finally {
    clearTimeout(timer);
  }
};

const apiKeyHeaders = (): Record<string, string> => {
  const key = clean(environment.DTDC_API_KEY);
  if (!key) {
    throw new Error('DTDC_API_KEY is not configured');
  }
  return {
    'Content-Type': 'application/json',
    'api-key': key,
  };
};

const readJsonSafe = async (response: Response): Promise<any> => {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return {rawText: text.slice(0, 2000)};
  }
};

/**
 * Create a forward consignment (soft data / order upload).
 * Staging: alphademodashboardapi.shipsy.io …/softdata
 */
export const bookConsignment = async (
  input: DtdcBookInput,
): Promise<DtdcBookResult> => {
  if (!isDtdcConfigured()) {
    return {
      ok: false,
      awb: '',
      customerReferenceNumber: clean(input.customerReferenceNumber),
      raw: null,
      error: 'DTDC_API_KEY / DTDC_CUSTOMER_CODE not configured',
    };
  }

  const origin = {...defaultOrigin(), ...(input.origin || {})};
  const dest = input.destination;
  const ret = input.returnAddress || {};

  // Never send blank/0000000000 — DTDC prints zeros when phone is empty.
  const originPhone = requirePhone(
    origin.phone,
    environment.DTDC_ORIGIN_PHONE,
    environment.DTDC_ORIGIN_ALT_PHONE,
  );
  const originAlt =
    requirePhone(origin.alternatePhone, environment.DTDC_ORIGIN_ALT_PHONE) ||
    originPhone;
  const destPhone = requirePhone(dest.phone, dest.alternatePhone);
  const destAlt = requirePhone(dest.alternatePhone, dest.phone) || destPhone;

  if (!originPhone) {
    return {
      ok: false,
      awb: '',
      customerReferenceNumber: clean(input.customerReferenceNumber),
      raw: null,
      error:
        'DTDC_ORIGIN_PHONE is missing or invalid on server. Set a 10-digit mobile in Render env and redeploy.',
    };
  }
  if (!destPhone) {
    return {
      ok: false,
      awb: '',
      customerReferenceNumber: clean(input.customerReferenceNumber),
      raw: null,
      error: 'Destination mobile number is missing or invalid for DTDC booking',
    };
  }

  const consignment: Record<string, any> = {
    customer_code: clean(environment.DTDC_CUSTOMER_CODE),
    service_type_id:
      clean(input.serviceTypeId) ||
      clean(environment.DTDC_SERVICE_TYPE_ID) ||
      'B2C PRIORITY',
    load_type: clean(input.loadType) || 'NON-DOCUMENT',
    consignment_type: 'Forward',
    description: clean(input.description) || 'Japa Siddhi order',
    dimension_unit: 'cm',
    length: String(input.lengthCm ?? environment.DTDC_DEFAULT_LENGTH_CM ?? '10'),
    width: String(input.widthCm ?? environment.DTDC_DEFAULT_WIDTH_CM ?? '10'),
    height: String(input.heightCm ?? environment.DTDC_DEFAULT_HEIGHT_CM ?? '5'),
    weight_unit: 'kg',
    weight: String(input.weightKg ?? environment.DTDC_DEFAULT_WEIGHT_KG ?? '0.5'),
    declared_value: String(input.declaredValue ?? '1'),
    num_pieces: String(input.numPieces ?? '1'),
    origin_details: {
      name: clean(origin.name),
      phone: originPhone,
      alternate_phone: originAlt || originPhone,
      address_line_1: clean(origin.addressLine1),
      address_line_2: clean(origin.addressLine2),
      pincode: clean(origin.pincode),
      city: clean(origin.city),
      state: clean(origin.state),
      email: clean(origin.email),
      latitude: clean(origin.latitude),
      longitude: clean(origin.longitude),
    },
    destination_details: {
      name: clean(dest.name),
      phone: destPhone,
      alternate_phone: destAlt || destPhone,
      address_line_1: clean(dest.addressLine1),
      address_line_2: clean(dest.addressLine2),
      pincode: clean(dest.pincode),
      city: clean(dest.city),
      state: clean(dest.state),
      email: clean(dest.email),
      latitude: clean(dest.latitude),
      longitude: clean(dest.longitude),
    },
    return_details: {
      name: clean(ret.name || origin.name),
      phone: requirePhone(ret.phone, originPhone) || originPhone,
      alternate_phone:
        requirePhone(ret.alternatePhone, ret.phone, originAlt, originPhone) ||
        originPhone,
      address_line_1: clean(ret.addressLine1 || origin.addressLine1),
      address_line_2: clean(ret.addressLine2 || origin.addressLine2),
      city_name: clean(ret.cityName || ret.city || origin.city),
      state_name: clean(ret.stateName || ret.state || origin.state),
      pincode: clean(ret.pincode || origin.pincode),
      email: clean(ret.email || origin.email),
      latitude: '',
      longitude: '',
    },
    customer_reference_number: clean(input.customerReferenceNumber).slice(
      0,
      12,
    ),
    commodity_id:
      clean(input.commodityId) ||
      clean(environment.DTDC_COMMODITY_ID) ||
      'Others',
    is_risk_surcharge_applicable: false,
    invoice_number: clean(input.invoiceNumber),
    invoice_date: clean(input.invoiceDate),
    reference_number: clean(input.referenceNumber),
    cod_collection_mode: '',
    cod_amount: '',
  };

  const url = `${shipsyBase()}/api/customer/integration/consignment/softdata`;
  try {
    const json = await withTimeout(async signal => {
      const response = await fetch(url, {
        method: 'POST',
        headers: apiKeyHeaders(),
        body: JSON.stringify({consignments: [consignment]}),
        signal,
      });
      const body = await readJsonSafe(response);
      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status}: ${JSON.stringify(body).slice(0, 500)}`,
        );
      }
      return body;
    });

    const row = Array.isArray(json?.data) ? json.data[0] : null;
    const success = Boolean(row?.success) || clean(json?.status) === 'OK';
    const awb = clean(row?.reference_number);
    if (!success || !awb) {
      const reason = clean(row?.reason || row?.error);
      const detail = clean(row?.message || row?.event_description);
      // Prefer human detail ("Special destination not enabled…") over bare
      // codes like WRONG_INPUT so admin can act on it.
      const error =
        reason && detail && reason !== detail
          ? `${reason}: ${detail}`
          : detail || reason || 'DTDC booking did not return an AWB';
      return {
        ok: false,
        awb: '',
        customerReferenceNumber: clean(input.customerReferenceNumber),
        raw: json,
        error,
      };
    }
    return {
      ok: true,
      awb,
      customerReferenceNumber: clean(
        row?.customer_reference_number || input.customerReferenceNumber,
      ),
      raw: json,
    };
  } catch (error: any) {
    return {
      ok: false,
      awb: '',
      customerReferenceNumber: clean(input.customerReferenceNumber),
      raw: null,
      error: error?.message || String(error),
    };
  }
};

/**
 * Download shipping label (PDF bytes or base64 JSON).
 */
export const getShippingLabel = async (opts: {
  awb: string;
  labelCode?: string;
  labelFormat?: 'pdf' | 'base64';
}): Promise<{ok: boolean; contentType: string; body: Buffer | string; error?: string}> => {
  const awb = clean(opts.awb);
  if (!awb) {
    return {ok: false, contentType: '', body: '', error: 'AWB required'};
  }
  if (!clean(environment.DTDC_API_KEY)) {
    return {
      ok: false,
      contentType: '',
      body: '',
      error: 'DTDC_API_KEY is not configured',
    };
  }

  const labelCode = clean(opts.labelCode) || 'SHIP_LABEL_A4';
  const labelFormat = opts.labelFormat === 'base64' ? 'base64' : 'pdf';
  const url =
    `${shipsyBase()}/api/customer/integration/consignment/shippinglabel/stream` +
    `?reference_number=${encodeURIComponent(awb)}` +
    `&label_code=${encodeURIComponent(labelCode)}` +
    `&label_format=${labelFormat}`;

  try {
    return await withTimeout(async signal => {
      const response = await fetch(url, {
        method: 'GET',
        headers: {'api-key': clean(environment.DTDC_API_KEY)},
        signal,
      });
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok) {
        const text = await response.text();
        return {
          ok: false,
          contentType,
          body: '',
          error: `HTTP ${response.status}: ${text.slice(0, 400)}`,
        };
      }
      if (labelFormat === 'base64' || contentType.includes('json')) {
        const json = await readJsonSafe(response);
        return {
          ok: true,
          contentType: 'application/json',
          body: clean(json?.label || json?.data || JSON.stringify(json)),
        };
      }
      const ab = await response.arrayBuffer();
      return {
        ok: true,
        contentType: contentType || 'application/pdf',
        body: Buffer.from(ab),
      };
    });
  } catch (error: any) {
    return {
      ok: false,
      contentType: '',
      body: '',
      error: error?.message || String(error),
    };
  }
};

/**
 * Cancel one or more AWBs.
 */
export const cancelConsignments = async (
  awbs: string[],
): Promise<DtdcCancelResult> => {
  const list = (awbs || []).map(clean).filter(Boolean);
  if (!list.length) {
    return {ok: false, raw: null, error: 'No AWB numbers provided'};
  }
  if (!isDtdcConfigured()) {
    return {
      ok: false,
      raw: null,
      error: 'DTDC_API_KEY / DTDC_CUSTOMER_CODE not configured',
    };
  }

  const url = `${shipsyBase()}/api/customer/integration/consignment/cancel`;
  try {
    const json = await withTimeout(async signal => {
      const response = await fetch(url, {
        method: 'POST',
        headers: apiKeyHeaders(),
        body: JSON.stringify({
          AWBNo: list,
          customerCode: clean(environment.DTDC_CUSTOMER_CODE),
        }),
        signal,
      });
      const body = await readJsonSafe(response);
      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status}: ${JSON.stringify(body).slice(0, 500)}`,
        );
      }
      return body;
    });
    return {ok: true, raw: json};
  } catch (error: any) {
    return {ok: false, raw: null, error: error?.message || String(error)};
  }
};

let cachedTrackingToken = '';
let cachedTrackingTokenAt = 0;
const TRACKING_TOKEN_TTL_MS = 50 * 60 * 1000;

/**
 * Resolve x-access-token: prefer DTDC_TRACKING_TOKEN, else authenticate.
 */
export const getTrackingAccessToken = async (): Promise<string> => {
  const direct = clean(environment.DTDC_TRACKING_TOKEN);
  if (direct) {
    return direct;
  }

  const now = Date.now();
  if (cachedTrackingToken && now - cachedTrackingTokenAt < TRACKING_TOKEN_TTL_MS) {
    return cachedTrackingToken;
  }

  const username = clean(environment.DTDC_TRACKING_USERNAME);
  const password = clean(environment.DTDC_TRACKING_PASSWORD);
  if (!username || !password) {
    throw new Error(
      'Set DTDC_TRACKING_TOKEN or DTDC_TRACKING_USERNAME + DTDC_TRACKING_PASSWORD',
    );
  }

  const url =
    `${trackingBase()}/dtdc-api/api/dtdc/authenticate` +
    `?username=${encodeURIComponent(username)}` +
    `&password=${encodeURIComponent(password)}`;

  const token = await withTimeout(async signal => {
    const response = await fetch(url, {method: 'GET', signal});
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Tracking auth HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    // Response may be plain token string or JSON.
    try {
      const json = JSON.parse(text);
      const fromJson =
        clean(json?.token) ||
        clean(json?.accessToken) ||
        clean(json?.access_token) ||
        clean(json?.data);
      if (fromJson) {
        return fromJson;
      }
    } catch {
      // plain text token
    }
    const plain = clean(text).replace(/^"|"$/g, '');
    if (!plain) {
      throw new Error('Tracking auth returned empty token');
    }
    return plain;
  });

  cachedTrackingToken = token;
  cachedTrackingTokenAt = now;
  return token;
};

/**
 * Pull tracking details by AWB (cnno) or customer reference.
 */
export const trackConsignment = async (opts: {
  number: string;
  type?: 'cnno' | 'reference';
  additionalDetails?: boolean;
}): Promise<DtdcTrackResult> => {
  const number = clean(opts.number);
  if (!number) {
    return {
      ok: false,
      status: '',
      header: null,
      details: [],
      raw: null,
      error: 'Tracking number required',
    };
  }
  if (!isDtdcTrackingConfigured()) {
    return {
      ok: false,
      status: '',
      header: null,
      details: [],
      raw: null,
      error: 'DTDC tracking credentials not configured',
    };
  }

  const env = clean(environment.DTDC_ENV).toLowerCase() || 'test';
  const isLive = env === 'live' || env === 'prod' || env === 'production';
  // Staging path has a hyphenated segment per DTDC doc.
  const trackUrl = isLive
    ? `${trackingBase()}/dtdc-api/rest/JSONCnTrk/getTrackDetails`
    : `${trackingBase()}/dtdc-tracking-api/dtdc-api/rest/JSONCnTrk/getTrackDetails`;

  try {
    const token = await getTrackingAccessToken();
    const json = await withTimeout(async signal => {
      const response = await fetch(trackUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-access-token': token,
        },
        body: JSON.stringify({
          trkType: opts.type || 'cnno',
          strcnno: number,
          addtnlDtl: opts.additionalDetails === false ? 'N' : 'Y',
        }),
        signal,
      });
      const body = await readJsonSafe(response);
      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status}: ${JSON.stringify(body).slice(0, 500)}`,
        );
      }
      return body;
    });

    const header = json?.trackHeader || json?.TrackHeader || null;
    const details = json?.trackDetails || json?.TrackDetails || [];
    const statusFlag = json?.statusFlag ?? json?.StatusFlag;
    const status = clean(
      header?.strStatus ||
        json?.status ||
        (statusFlag === true || statusFlag === 'true' ? 'SUCCESS' : ''),
    );
    const ok =
      statusFlag === true ||
      statusFlag === 'true' ||
      clean(json?.status).toUpperCase() === 'SUCCESS' ||
      Boolean(header);

    return {
      ok,
      status,
      header,
      details: Array.isArray(details) ? details : [],
      raw: json,
      error: ok
        ? undefined
        : clean(json?.errorDetails?.[0]?.value || json?.strError) ||
          'Tracking lookup failed',
    };
  } catch (error: any) {
    return {
      ok: false,
      status: '',
      header: null,
      details: [],
      raw: null,
      error: error?.message || String(error),
    };
  }
};

export const getDtdcRuntimeInfo = () => ({
  env: clean(environment.DTDC_ENV) || 'test',
  shipsyBase: shipsyBase(),
  trackingBase: trackingBase(),
  customerCode: clean(environment.DTDC_CUSTOMER_CODE),
  apiKeyConfigured: Boolean(clean(environment.DTDC_API_KEY)),
  trackingConfigured: isDtdcTrackingConfigured(),
  serviceTypeId:
    clean(environment.DTDC_SERVICE_TYPE_ID) || 'B2C PRIORITY',
});

/** Public DTDC track page for a specific AWB (one unique link per order). */
export const buildDtdcPublicTrackUrl = (awb: string): string => {
  const cn = clean(awb);
  if (!cn) {
    return '';
  }
  // Opens DTDC track page with AWB pre-filled.
  return `https://www.dtdc.com/track-your-shipment/?awb=${encodeURIComponent(cn)}`;
};

export type DtdcCourierStatus =
  | 'BOOKED'
  | 'SHIPPED'
  | 'PICKUP_SCHEDULED'
  | 'PICKED_UP'
  | 'DISPATCHED'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'RTO'
  | 'CANCELLED'
  | 'UNKNOWN';

/**
 * Map DTDC track header / detail text → app courier status.
 */
export const mapDtdcTrackToCourierStatus = (
  tracked: DtdcTrackResult,
): {courierStatus: DtdcCourierStatus; rawStatus: string; label: string} => {
  const header = tracked.header || {};
  const rawStatus = clean(
    header?.strStatus ||
      header?.Status ||
      header?.status ||
      tracked.status ||
      '',
  );
  const latestDetail = Array.isArray(tracked.details)
    ? tracked.details[0]
    : null;
  const detailText = clean(
    latestDetail?.strAction ||
      latestDetail?.strRemarks ||
      latestDetail?.Status ||
      latestDetail?.status ||
      '',
  );
  const blob = `${rawStatus} ${detailText}`.toLowerCase();

  let courierStatus: DtdcCourierStatus = 'UNKNOWN';
  if (
    blob.includes('deliver') &&
    !blob.includes('undeliver') &&
    !blob.includes('out for delivery')
  ) {
    courierStatus = 'DELIVERED';
  } else if (
    blob.includes('out for delivery') ||
    blob.includes('out_for_delivery') ||
    /\bofd\b/.test(blob)
  ) {
    courierStatus = 'OUT_FOR_DELIVERY';
  } else if (
    blob.includes('rto') ||
    blob.includes('return to origin') ||
    blob.includes('returned')
  ) {
    courierStatus = 'RTO';
  } else if (blob.includes('cancel')) {
    courierStatus = 'CANCELLED';
  } else if (
    blob.includes('pickup scheduled') ||
    blob.includes('pickup schedule') ||
    blob.includes('pick up scheduled') ||
    blob.includes('awaiting pickup') ||
    blob.includes('ready for pickup') ||
    blob.includes('pickup pending')
  ) {
    courierStatus = 'PICKUP_SCHEDULED';
  } else if (
    blob.includes('picked up') ||
    blob.includes('pickedup') ||
    blob.includes('pickup done') ||
    blob.includes('consignment picked') ||
    (blob.includes('picked') && !blob.includes('scheduled'))
  ) {
    courierStatus = 'PICKED_UP';
  } else if (
    blob.includes('in transit') ||
    blob.includes('intransit') ||
    blob.includes('transit') ||
    blob.includes('reached at') ||
    blob.includes('arrived') ||
    blob.includes('processed at') ||
    blob.includes('connected to')
  ) {
    courierStatus = 'IN_TRANSIT';
  } else if (
    blob.includes('dispatch') ||
    blob.includes('shipped') ||
    blob.includes('manifest')
  ) {
    courierStatus = 'DISPATCHED';
  } else if (blob.includes('pickup') || blob.includes('pick up')) {
    // Generic "pickup" without "scheduled" / "picked" → treat as scheduled.
    courierStatus = 'PICKUP_SCHEDULED';
  } else if (
    blob.includes('book') ||
    blob.includes('softdata') ||
    blob.includes('uploaded') ||
    blob.includes('created')
  ) {
    courierStatus = 'BOOKED';
  } else if (rawStatus) {
    courierStatus = 'IN_TRANSIT';
  } else {
    courierStatus = 'SHIPPED';
  }

  const labelMap: Record<DtdcCourierStatus, string> = {
    BOOKED: 'Booked with courier',
    SHIPPED: 'Shipped',
    PICKUP_SCHEDULED: 'Pickup scheduled',
    PICKED_UP: 'Picked up',
    DISPATCHED: 'Dispatched',
    IN_TRANSIT: 'In transit',
    OUT_FOR_DELIVERY: 'Out for delivery',
    DELIVERED: 'Delivered',
    RTO: 'Return to origin',
    CANCELLED: 'Cancelled',
    UNKNOWN: rawStatus || 'In transit',
  };

  return {
    courierStatus,
    rawStatus: rawStatus || detailText || courierStatus,
    label: labelMap[courierStatus],
  };
};
