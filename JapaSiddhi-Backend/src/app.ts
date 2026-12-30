import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import {uploadsRoot} from './middleware/upload.middleware';
import authRoutes from './modules/auth/auth.routes';
import homeRoutes from './modules/home/home.routes';
import japaRoutes from './modules/japa/japa.routes';
import japaGoalRoutes from './modules/japaGoal/japaGoal.routes';
import personalMantraRoutes from './modules/personalMantra/personalMantra.routes';
import biometricLoginRoutes from './modules/biometricLogin/biometricLogin.routes';
import calendarTaskRoutes from './modules/calendarTask/calendarTask.routes';
import festivalRoutes from './modules/festival/festival.routes';
import notificationRoutes from './modules/notification/notification.routes';
import donationRoutes from './modules/donation/donation.routes';
import familyRoutes from './modules/family/family.routes';
import profileRoutes from './modules/profile/profile.routes';
import masterRoutes from './modules/master/master.routes';
import orderRoutes from './modules/orders/order.routes';
import banaLingamRoutes from './modules/banaLingam/banaLingam.routes';
import customerCareRoutes from './modules/customerCare/customerCare.routes';
import feedbackRoutes from './modules/feedback/feedback.routes';
import challengeRoutes from './modules/challenge/challenge.routes';
import reportRoutes from './modules/report/report.routes';
import adminRoutes from './modules/admin/admin.routes';
import galleryRoutes from './modules/gallery/gallery.routes';
import bannerRoutes from './modules/banner/banner.routes';
import activityRoutes from './modules/activity/activity.routes';
import engagementRoutes from './modules/engagement/engagement.routes';
import annadanamRoutes from './modules/annadanam/annadanam.routes';
import mantraRoutes from './modules/mantra/mantra.routes';
import screensRoutes from './modules/screens/screens.routes';
import publicWebsiteRoutes from './modules/public/publicWebsite.routes';
import razorpayRoutes from './modules/payments/razorpay.routes';
import templeReclaimRoutes from './modules/templeReclaim/templeReclaim.routes';
import database from './database/mysql';
import {getSqlitePath} from './database/sqliteEngine';
import {
  APPSTORE,
  PLAYSTORE,
  isAndroidUserAgent,
  isIosUserAgent,
  pickLandingLang,
  renderDeepLinkLanding,
  renderStoreChooser,
  resolveBookingLanding,
  resolveMonthlySupportLanding,
} from './utils/deepLinkLanding';
const app = express();

app.set('trust proxy', 1);

app.use(cors());

app.use(
  helmet({
    // Uploaded screenshots / feedback media are opened from the admin app and
    // external browsers; same-origin CORP blocks those loads.
    crossOriginResourcePolicy: {policy: 'cross-origin'},
    crossOriginOpenerPolicy: {policy: 'same-origin-allow-popups'},
  }),
);

app.use(compression());

// Razorpay signs the raw body. This must run before JSON parsing.
app.use(
  '/api/v1/payments/razorpay/webhook',
  express.raw({type: 'application/json'}),
);

app.use((req, res, next) => {
  if (req.path === '/api/v1/payments/razorpay/webhook') {
    next();
    return;
  }
  express.json({limit: '20mb'})(req, res, next);
});


app.use(
  express.urlencoded({
    extended: true,
    limit: '20mb',
  }),
);


app.use(morgan('dev'));

// Intro MP4s ship with the server. Render has no persistent disk, and more
// than one instance cannot share an uploaded folder.
const bundledVideos = path.resolve(process.cwd(), 'public', 'videos');
app.use(
  '/uploads/videos',
  express.static(bundledVideos, {
    setHeaders: res => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }),
);

// Bundled shipped-order notify media (photo example collage, etc.).
const bundledShipped = path.resolve(process.cwd(), 'public', 'shipped');
app.use(
  '/uploads/shipped',
  express.static(bundledShipped, {
    setHeaders: res => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
    },
  }),
);

app.use(
  '/uploads',
  express.static(uploadsRoot, {
    setHeaders: res => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }),
);



app.get('/', async (_, res) => {
  await database.query('SELECT 1');
  res.status(200).json({
    success: true,
    application: 'Japa Siddhi Backend',
    version: '1.0.0',
    status: 'Running',
    database: database.getEngineName(),
    // Render sets this on every deploy: shows which commit is actually live.
    commit: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || undefined,
  });
});

const landingUserAgent = (req: {headers: {['user-agent']?: string}}) =>
  String(req.headers['user-agent'] || '');

// Phone store chooser. iPhone → App Store, Android → Play Store.
app.get(['/get-app', '/download'], (req, res) => {
  const userAgent = landingUserAgent(req);
  if (isIosUserAgent(userAgent)) {
    return res.redirect(302, APPSTORE);
  }
  if (isAndroidUserAgent(userAgent)) {
    return res.redirect(302, PLAYSTORE);
  }
  return res.status(200).send(renderStoreChooser());
});

// Direct Web Landing & Deep Link Redirect for Anna Santharpana
app.get(['/annasantharpana', '/annadanam'], (req, res) => {
  const lang = pickLandingLang({
    queryLang: String(req.query.lang || req.query.hl || ''),
    acceptLanguage: String(req.headers['accept-language'] || ''),
  });
  const page = resolveBookingLanding('annasantharpana', lang);
  res.status(200).send(
    renderDeepLinkLanding({
      title: page.title,
      subtitle: page.subtitle,
      appDeepLink: page.deepLink,
      icon: page.icon || '🍲',
      lang,
      userAgent: landingUserAgent(req),
    }),
  );
});

// Samuhika mantra share links → open app on Community Japa with mantra selected
app.get(
  ['/samuhika', '/samuhika/mantra', '/samuhika/mantra/:id'],
  (req, res) => {
  const lang = pickLandingLang({
    queryLang: String(req.query.lang || req.query.hl || ''),
    acceptLanguage: String(req.headers['accept-language'] || ''),
  });
  const mantraId = Number(req.params.id || 0);
  const deepLink =
    Number.isFinite(mantraId) && mantraId > 0
      ? `japasiddhi://samuhika/mantra/${mantraId}`
      : 'japasiddhi://samuhika/mantra';
  res.status(200).send(
    renderDeepLinkLanding({
      title: 'Samuhika Japa',
      subtitle:
        Number.isFinite(mantraId) && mantraId > 0
          ? 'Open Japa Siddhi to join this Samuhika mantra.'
          : 'Open Japa Siddhi to view Samuhika Japa.',
      appDeepLink: deepLink,
      icon: '🕉️',
      lang,
      userAgent: landingUserAgent(req),
    }),
  );
});

// Monthly Support flyer links (same open-app pattern as Anna Santharpana)
app.get(['/ms', '/ms/:slug'], (req, res) => {
  const lang = pickLandingLang({
    queryLang: String(req.query.lang || req.query.hl || ''),
    acceptLanguage: String(req.headers['accept-language'] || ''),
  });
  const page = resolveMonthlySupportLanding(String(req.params.slug || ''), lang);
  res.status(200).send(
    renderDeepLinkLanding({
      title: page.title,
      subtitle: page.subtitle,
      appDeepLink: page.deepLink,
      icon: '🙏',
      lang,
      userAgent: landingUserAgent(req),
    }),
  );
});

// Shared admin notification link: opens the app on that notification,
// or shows an Install button with the phone's store when the app is missing.
app.get('/n/:slug', async (req, res) => {
  const lang = pickLandingLang({
    queryLang: String(req.query.lang || req.query.hl || ''),
    acceptLanguage: String(req.headers['accept-language'] || ''),
  });
  const slug = String(req.params.slug || '').trim();
  const {getSharedNotification} = await import(
    './modules/admin/sharedNotification.service'
  );
  const row = await getSharedNotification(slug).catch(() => null);
  if (!row) {
    return res.status(404).send(
      renderDeepLinkLanding({
        title: 'Japa Siddhi',
        subtitle: 'This notification is no longer available.',
        appDeepLink: 'japasiddhi://shared-notification/unavailable',
        icon: '🔔',
        lang,
        userAgent: landingUserAgent(req),
      }),
    );
  }
  const localized = row.translations?.[lang];
  const title = String(localized?.title || row.title || 'Japa Siddhi');
  const body = String(localized?.message || row.message || '');
  const subtitle =
    body.length > 160 ? `${body.slice(0, 157).trimEnd()}…` : body;
  res.status(200).send(
    renderDeepLinkLanding({
      title,
      subtitle: subtitle || 'Open Japa Siddhi to read this notification.',
      appDeepLink: `japasiddhi://shared-notification/${slug}`,
      icon: '🔔',
      lang,
      userAgent: landingUserAgent(req),
    }),
  );
});

// Booking / seva flyer links
app.get(['/book', '/book/:slug', '/booking', '/booking/:slug'], (req, res) => {
  const lang = pickLandingLang({
    queryLang: String(req.query.lang || req.query.hl || ''),
    acceptLanguage: String(req.headers['accept-language'] || ''),
  });
  const page = resolveBookingLanding(String(req.params.slug || ''), lang);
  res.status(200).send(
    renderDeepLinkLanding({
      title: page.title,
      subtitle: page.subtitle,
      appDeepLink: page.deepLink,
      icon: page.icon || '🪔',
      lang,
      userAgent: landingUserAgent(req),
    }),
  );
});

app.get(
  ['/.well-known/apple-app-site-association', '/apple-app-site-association'],
  (_req, res) => {
    // iOS Universal Links. appID = Apple Team ID + bundle id.
    // Served as JSON with no redirect, otherwise iOS rejects it.
    const appID = 'A3UN672L57.com.japasiddhi';
    const paths = [
      '/book',
      '/book/*',
      '/booking',
      '/booking/*',
      '/ms',
      '/ms/*',
      '/annasantharpana',
      '/annadanam',
      '/samuhika',
      '/samuhika/*',
      '/n',
      '/n/*',
    ];
    res.setHeader('Content-Type', 'application/json');
    res.json({
      applinks: {
        apps: [],
        details: [
          {
            appID,
            appIDs: [appID],
            paths,
            components: paths.map(p => ({'/': p})),
          },
        ],
      },
    });
  },
);

app.get('/.well-known/assetlinks.json', (_req, res) => {
  // Must match applicationId + signing certs (upload/release + debug).
  // If Play App Signing is on, also add the Play Console "App signing key" SHA-256.
  res.setHeader('Content-Type', 'application/json');
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.japasiddhi',
        sha256_cert_fingerprints: [
          // Firebase / Play Console SHA-256 fingerprints
          '7C:D4:F7:DE:45:34:8F:1C:1A:A0:7F:A7:FE:48:96:20:91:FC:E7:6B:0F:C3:0C:DE:A1:CA:BC:17:B3:02:2B:15',
          '4D:43:09:24:08:7A:B1:56:6D:AE:C0:61:7E:75:21:0F:70:DD:0E:A4:1C:EB:FD:D8:94:F9:BD:12:F4:47:16:BE',
          // Release / upload keystore
          '81:02:F4:49:E2:F5:54:B0:1B:46:9A:20:56:D0:B6:58:D3:48:B6:22:FA:BA:C3:F1:83:7C:CD:DE:F4:BE:30:BE',
          // Debug keystore
          'FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C',
        ],
      },
    },
  ]);
});

let healthDbCheck: Promise<unknown> | null = null;

const checkHealthDatabase = () => {
  if (!healthDbCheck) {
    healthDbCheck = database.query('SELECT 1').finally(() => {
      healthDbCheck = null;
    });
  }
  return healthDbCheck;
};

app.get('/api/v1/health', async (_, res) => {
  // Liveness for Render. A slow database must not return 500 here:
  // failed health checks restart the instance, and every restart used to
  // recount every japa session, which made the slowdown worse.
  let databaseState = database.getEngineName() || 'unknown';
  try {
    await Promise.race([
      checkHealthDatabase(),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('database busy')), 2000);
      }),
    ]);
  } catch (error) {
    databaseState = `${databaseState}-busy`;
    console.warn('[health] database check did not finish quickly:', error);
  }
  res.status(200).json({
    success: true,
    message: 'API and database are healthy',
    data: {
      database: databaseState,
      sqlitePath:
        database.getEngineName() === 'sqlite'
          ? getSqlitePath()
          : process.env.SQLITE_PATH || null,
      // Kept for older clients; always 0 (not scanned on health).
      usersActive: 0,
      usersDeleted: 0,
      donations: 0,
      japaSessions: 0,
    },
  });
});



app.use('/api/v1/auth/biometric', biometricLoginRoutes);
app.use(
  '/api/v1/auth',
  authRoutes,
);
app.use(
  '/api/v1/home',
  homeRoutes,
);
app.use(
  '/api/v1/mantras',
  mantraRoutes,
);
app.use(
  '/api/v1/japa',
  japaRoutes,
);
app.use(
  '/api/v1/japa-goals',
  japaGoalRoutes,
);
app.use(
  '/api/v1/personal-mantras',
  personalMantraRoutes,
);
app.use(
  '/api/v1/calendar-tasks',
  calendarTaskRoutes,
);
app.use(
  '/api/v1/festivals',
  festivalRoutes,
);
app.use(
  '/api/v1/notifications',
  notificationRoutes,
);
app.use(
  '/api/v1/donations',
  donationRoutes,
);
app.use(
  '/api/v1/family',
  familyRoutes,
);
app.use(
  '/api/v1/profile',
  profileRoutes,
);
app.use(
  '/api/v1/master',
  masterRoutes,
);
app.use(
  '/api/v1/orders',
  orderRoutes,
);
app.use(
  '/api/v1/bana-lingam',
  banaLingamRoutes,
);
app.use(
  '/api/v1/customer-care',
  customerCareRoutes,
);
app.use(
  '/api/v1/feedback',
  feedbackRoutes,
);
app.use(
  '/api/v1/challenges',
  challengeRoutes,
);
app.use(
  '/api/v1/reports',
  reportRoutes,
);
app.use(
  '/api/v1/admin',
  adminRoutes,
);
app.use(
  '/api/v1/gallery',
  galleryRoutes,
);
app.use(
  '/api/v1/banners',
  bannerRoutes,
);
app.use(
  '/api/v1/engagement',
  engagementRoutes,
);
app.use(
  '/api/v1/activities',
  activityRoutes,
);
app.use(
  '/api/v1/annadanam',
  annadanamRoutes,
);
app.use(
  '/api/v1/screens',
  screensRoutes,
);
// Read-only marketing site data (challenges, rewards, counts). No auth.
app.use(
  '/api/v1/public',
  publicWebsiteRoutes,
);
app.use(
  '/api/v1/payments/razorpay',
  razorpayRoutes,
);
app.use(
  '/api/v1/temple-reclaim',
  templeReclaimRoutes,
);

app.use((error: any, _req: any, res: any, _next: any) => {
  const status = error?.statusCode || error?.status || 500;
  res.status(status).json({
    success: false,
    message: error?.message || 'Internal server error',
  });
});

export default app;