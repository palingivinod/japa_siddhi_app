import path from 'path';
import dotenv from 'dotenv';

dotenv.config({
  path: path.join(__dirname, '../../.env'),
});
dotenv.config();

const environment = {
  PORT: process.env.PORT || 5000,

  NODE_ENV:
    process.env.NODE_ENV || 'development',

  JWT_SECRET:
    process.env.JWT_SECRET || '',

  DB_HOST:
    process.env.DB_HOST || process.env.MYSQL_HOST || 'localhost',

  DB_PORT: Number(
    process.env.DB_PORT || process.env.MYSQL_PORT || 3306,
  ),

  DB_NAME:
    process.env.DB_NAME || process.env.MYSQL_DATABASE || 'japa_siddhi',

  DB_USER:
    process.env.DB_USER || process.env.MYSQL_USER || 'root',

  DB_PASSWORD:
    process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || '',

  DB_ENGINE:
    process.env.DB_ENGINE || '',

  DATABASE_URL:
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    '',

  FIREBASE_PROJECT_ID:
    process.env.FIREBASE_PROJECT_ID || '',

  FIREBASE_CLIENT_EMAIL:
    process.env.FIREBASE_CLIENT_EMAIL || '',

  FIREBASE_PRIVATE_KEY:
    process.env.FIREBASE_PRIVATE_KEY || '',

  // Paste the full Firebase service-account JSON as one line on Render so FCM
  // push works without shipping firebase-service-account.json in the repo.
  // Prefer this OR the three split vars above. Also accepts BASE64 of the JSON.
  FIREBASE_SERVICE_ACCOUNT_JSON:
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',

  FIREBASE_SERVICE_ACCOUNT_BASE64:
    process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '',

  FIREBASE_STORAGE_BUCKET:
    process.env.FIREBASE_STORAGE_BUCKET ||
    'japa-siddhi-a1626.firebasestorage.app',

  SMTP_HOST:
    process.env.SMTP_HOST || 'smtp.gmail.com',

  SMTP_PORT: Number(process.env.SMTP_PORT || 587),

  SMTP_USER:
    process.env.SMTP_USER || '',
  // Gmail App Password is read from SMTP_PASS in .env

  SMTP_PASS:
    process.env.SMTP_PASS || '',

  OTP_EXPIRES_SECONDS: Number(process.env.OTP_EXPIRES_SECONDS || 300),

  OTP_RESEND_SECONDS: Number(process.env.OTP_RESEND_SECONDS || 45),

  OTP_MAX_ATTEMPTS: Number(process.env.OTP_MAX_ATTEMPTS || 5),

  /** Newest app release. Devotees on an older install are asked to update. */
  LATEST_APP_VERSION: String(process.env.LATEST_APP_VERSION || '1.3.6').trim(),

  RAZORPAY_KEY_ID: String(process.env.RAZORPAY_KEY_ID || '').trim(),

  RAZORPAY_KEY_SECRET: String(process.env.RAZORPAY_KEY_SECRET || '').trim(),

  RAZORPAY_WEBHOOK_SECRET: String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),

  // Phone OTP is sent by Firebase Auth on the app (not Twilio).
  // Backend only verifies the Firebase ID token after the user confirms SMS.

  AISENSY_API_KEY: String(
    process.env.AISENSY_API_KEY || 'a56fc3120c0ad30ea4dbf',
  ).trim(),

  UPLOAD_PATH:
    process.env.UPLOAD_PATH || 'uploads',

  VEDICORBIT_API_KEY:
    process.env.VEDICORBIT_API_KEY || '',

  VEDICORBIT_API_BASE_URL:
    process.env.VEDICORBIT_API_BASE_URL ||
    'https://vedicorbit-website.vercel.app/api/panchangam',

  VEDICORBIT_LAT: Number(process.env.VEDICORBIT_LAT || 17.385),

  VEDICORBIT_LON: Number(process.env.VEDICORBIT_LON || 78.4867),

  VEDICORBIT_TIMEZONE:
    process.env.VEDICORBIT_TIMEZONE || 'Asia/Kolkata',

  VEDICORBIT_LANG: process.env.VEDICORBIT_LANG || 'en',

  // Prokerala Astrology API (primary panchang / ritu; server-side only)
  PROKERALA_CLIENT_ID: String(process.env.PROKERALA_CLIENT_ID || '').trim(),

  PROKERALA_CLIENT_SECRET: String(
    process.env.PROKERALA_CLIENT_SECRET || '',
  ).trim(),

  PROKERALA_LAT: Number(
    process.env.PROKERALA_LAT || process.env.VEDICORBIT_LAT || 17.385,
  ),

  PROKERALA_LON: Number(
    process.env.PROKERALA_LON || process.env.VEDICORBIT_LON || 78.4867,
  ),

  PROKERALA_TIMEZONE:
    process.env.PROKERALA_TIMEZONE ||
    process.env.VEDICORBIT_TIMEZONE ||
    'Asia/Kolkata',

  PROKERALA_AYANAMSA: Number(process.env.PROKERALA_AYANAMSA || 1),

  // Navamsha astrology API (primary panchang source; server-side only).
  // Set NAVAMSHA_API_KEY on Render. Never put the key in code or chat.
  NAVAMSHA_API_KEY: String(process.env.NAVAMSHA_API_KEY || '').trim(),
  NAVAMSHA_LAT: Number(process.env.NAVAMSHA_LAT || 19.076),
  NAVAMSHA_LON: Number(process.env.NAVAMSHA_LON || 72.8777),
  NAVAMSHA_TIMEZONE: Number(process.env.NAVAMSHA_TIMEZONE || 5.5),

  // Shopify (one-way: app orders -> Shopify). Set both on Render to switch on.
  // Never put the token in code or chat. Leave empty to keep the feature off.
  SHOPIFY_STORE_DOMAIN: String(process.env.SHOPIFY_STORE_DOMAIN || '').trim(),
  SHOPIFY_ADMIN_TOKEN: String(process.env.SHOPIFY_ADMIN_TOKEN || '').trim(),
  SHOPIFY_API_VERSION: String(
    process.env.SHOPIFY_API_VERSION || '2025-07',
  ).trim(),
  // Optional: send orders with id greater than this. Default = orders created
  // after Shopify is first switched on (old orders are never back-filled).
  SHOPIFY_SYNC_FROM_ORDER_ID: String(
    process.env.SHOPIFY_SYNC_FROM_ORDER_ID || '',
  ).trim(),

  // DTDC courier (server-side only). Use DTDC_ENV=test until go-live.
  // Never put keys in code or chat — .env / Render env only.
  DTDC_ENV: String(process.env.DTDC_ENV || 'test').trim(),
  DTDC_API_KEY: String(process.env.DTDC_API_KEY || '').trim(),
  DTDC_CUSTOMER_CODE: String(
    process.env.DTDC_CUSTOMER_CODE || process.env.DTDC_CPDP_CODE || 'GL25631',
  ).trim(),
  DTDC_SERVICE_TYPE_ID: String(
    process.env.DTDC_SERVICE_TYPE_ID || 'B2C PRIORITY',
  ).trim(),
  DTDC_COMMODITY_ID: String(process.env.DTDC_COMMODITY_ID || 'Others').trim(),
  DTDC_TRACKING_TOKEN: String(process.env.DTDC_TRACKING_TOKEN || '').trim(),
  DTDC_TRACKING_USERNAME: String(
    process.env.DTDC_TRACKING_USERNAME || '',
  ).trim(),
  DTDC_TRACKING_PASSWORD: String(
    process.env.DTDC_TRACKING_PASSWORD || '',
  ).trim(),
  DTDC_ORIGIN_NAME: String(
    process.env.DTDC_ORIGIN_NAME || 'Bilva Patra Trust',
  ).trim(),
  DTDC_ORIGIN_PHONE: String(process.env.DTDC_ORIGIN_PHONE || '').trim(),
  DTDC_ORIGIN_ALT_PHONE: String(process.env.DTDC_ORIGIN_ALT_PHONE || '').trim(),
  DTDC_ORIGIN_ADDRESS1: String(process.env.DTDC_ORIGIN_ADDRESS1 || '').trim(),
  DTDC_ORIGIN_ADDRESS2: String(process.env.DTDC_ORIGIN_ADDRESS2 || '').trim(),
  DTDC_ORIGIN_PINCODE: String(process.env.DTDC_ORIGIN_PINCODE || '').trim(),
  DTDC_ORIGIN_CITY: String(process.env.DTDC_ORIGIN_CITY || '').trim(),
  DTDC_ORIGIN_STATE: String(process.env.DTDC_ORIGIN_STATE || '').trim(),
  DTDC_ORIGIN_EMAIL: String(
    process.env.DTDC_ORIGIN_EMAIL || 'bilvapatratrust@gmail.com',
  ).trim(),
  DTDC_DEFAULT_WEIGHT_KG: String(
    process.env.DTDC_DEFAULT_WEIGHT_KG || '0.5',
  ).trim(),
  DTDC_DEFAULT_LENGTH_CM: String(
    process.env.DTDC_DEFAULT_LENGTH_CM || '10',
  ).trim(),
  DTDC_DEFAULT_WIDTH_CM: String(
    process.env.DTDC_DEFAULT_WIDTH_CM || '10',
  ).trim(),
  DTDC_DEFAULT_HEIGHT_CM: String(
    process.env.DTDC_DEFAULT_HEIGHT_CM || '5',
  ).trim(),

  DEV_LOGIN_EMAIL:
    process.env.DEV_LOGIN_EMAIL || 'test@japasiddhi.local',

  DEV_LOGIN_PASSWORD:
    process.env.DEV_LOGIN_PASSWORD || 'test1234',
};

export default environment;