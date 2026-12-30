import {Router, Request, Response} from 'express';
import rateLimit from 'express-rate-limit';

import mysql from '../../database/mysql';
import adminAccountService from './adminAccount.service';
import {ensureDonationColumns} from '../payments/razorpay.service';
import {demoDonationSql, demoUserSql} from '../../utils/demoData';
import {
  compactSearch,
  orderNumberSearchClause,
  phoneSearchCandidates,
  phoneSearchClause,
  sqlCompact,
} from '../../utils/adminSearch';
import {ensureRegionColumn} from '../profile/profile.repository';
import {getShopifyInfo, pushOrderToShopify} from '../shopify/shopify.service';
import outOfAppRoutes from './outOfApp.routes';
import galleryAdminRoutes from '../gallery/gallery.admin.routes';

const router = Router();

// Homam / Anna Santharpana "out of app" devotee lists (own table and APIs).
router.use('/out-of-app', outOfAppRoutes);
router.use('/gallery', galleryAdminRoutes);

const adminOtpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  message: {
    success: false,
    message: 'Too many OTP requests. Please try again later.',
  },
});

router.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const identifier = String(
      req.body?.identifier || req.body?.email || req.body?.mobileNumber || '',
    );
    const data = await adminAccountService.login(
      identifier,
      String(req.body?.password || ''),
    );
    return res.json({success: true, message: 'Admin signed in', data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Admin login failed',
    });
  }
});

router.post(
  '/auth/forgot/send-otp',
  adminOtpLimiter,
  async (req: Request, res: Response) => {
    try {
      const data = await adminAccountService.sendForgotOtp(
        String(req.body?.email || ''),
      );
      return res.json({
        success: true,
        message: 'OTP sent to admin email',
        data,
      });
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Could not send OTP',
      });
    }
  },
);

router.post('/auth/forgot/reset', async (req: Request, res: Response) => {
  try {
    const data = await adminAccountService.resetPassword(
      String(req.body?.email || ''),
      String(req.body?.otp || ''),
      String(req.body?.newPassword || req.body?.password || ''),
    );
    return res.json({
      success: true,
      message: 'Password updated successfully',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not reset password',
    });
  }
});

router.get('/auth/accounts', async (_req: Request, res: Response) => {
  try {
    const data = await adminAccountService.listAdmins();
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not list admins',
    });
  }
});

router.post('/auth/accounts', async (req: Request, res: Response) => {
  try {
    const data = await adminAccountService.addAdmin({
      email: String(req.body?.email || ''),
      password: String(req.body?.password || ''),
      fullName: String(req.body?.fullName || ''),
      mobileCountryCode: String(req.body?.mobileCountryCode || '91'),
      mobileNumber: String(req.body?.mobileNumber || ''),
    });
    return res.json({
      success: true,
      message: 'Admin account created',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not add admin',
    });
  }
});

router.delete('/auth/accounts/:id', async (req: Request, res: Response) => {
  try {
    const data = await adminAccountService.deleteAdmin(Number(req.params.id));
    return res.json({
      success: true,
      message: 'Admin account removed',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not remove admin',
    });
  }
});

const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Blank or invalid admin target counts stay empty instead of a filled-in number. */
const positiveCount = (value: unknown) => {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

/**
 * Timestamps are stored in UTC but a devotee's day runs on IST, and the app
 * already buckets japa by IST (see japa.repository). Admin analytics has to use
 * the same boundary or the panel disagrees with what devotees see on their own
 * progress screen, and anything done between midnight and 05:30 IST is counted
 * on the previous day.
 */
const IST_OFFSET_MINUTES = 330;

/** The IST calendar day a stored UTC timestamp belongs to. */
const istDay = (engine: string, column: string) =>
  engine === 'mysql'
    ? `DATE(DATE_ADD(${column}, INTERVAL ${IST_OFFSET_MINUTES} MINUTE))`
    : `date(${column}, '+5 hours', '30 minutes')`;

/** Today in IST, optionally shifted by whole days (negative for the past). */
const istToday = (engine: string, offsetDays = 0) => {
  if (engine === 'mysql') {
    const minutes = IST_OFFSET_MINUTES + offsetDays * 1440;
    return `DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${minutes} MINUTE))`;
  }
  const shift = offsetDays
    ? `, '${offsetDays > 0 ? '+' : '-'}${Math.abs(offsetDays)} days'`
    : '';
  return `date('now', '+5 hours', '30 minutes'${shift})`;
};

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** The IST day `offsetDays` from today, as a Date read via its UTC parts. */
const istDayAt = (offsetDays: number) =>
  new Date(
    Date.now() +
      IST_OFFSET_MINUTES * 60 * 1000 +
      offsetDays * 24 * 60 * 60 * 1000,
  );

/** 'YYYY-MM-DD' in IST, matching what the grouped SQL returns. */
const istDayKey = (offsetDays: number) => {
  const day = istDayAt(offsetDays);
  return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(
    2,
    '0',
  )}-${String(day.getUTCDate()).padStart(2, '0')}`;
};

/** Short '17 Sep' label for a bar, on the same IST day as the bucket. */
const istDayLabel = (offsetDays: number) => {
  const day = istDayAt(offsetDays);
  return `${String(day.getUTCDate()).padStart(2, '0')} ${
    MONTH_LABELS[day.getUTCMonth()]
  }`;
};

/**
 * Turn one grouped 'day, total' result into a dense bar per day across the
 * window, so days with no activity still show up as a zero instead of being
 * missing. Replaces the old one-query-per-bar loops.
 */
const dailyBars = (rows: any[], barCount: number) => {
  const byDay = new Map<string, number>();
  (rows || []).forEach(row => {
    byDay.set(String(row.day || '').slice(0, 10), num(row.total));
  });

  const bars: Array<{label: string; value: number}> = [];
  for (let i = barCount - 1; i >= 0; i -= 1) {
    bars.push({
      label: istDayLabel(-i),
      value: byDay.get(istDayKey(-i)) || 0,
    });
  }
  return bars;
};

/**
 * A challenge chant is saved with remarks of 'Challenge:<id>' (japa.service), so
 * this is the exact complement of the exclusion filter used for normal japa.
 * Keeping them complementary means normal japa plus challenge japa always adds
 * up to every session, with nothing double counted and nothing dropped.
 */
const CHALLENGE_SESSION_SQL = `
  AND (
    lower(IFNULL(js.remarks, '')) LIKE 'challenge%'
    OR lower(IFNULL(js.remarks, '')) LIKE '%challenge japa%'
  )
`;

/** Everything that is not a challenge chant, i.e. Antharanga / normal japa. */
const NORMAL_SESSION_SQL = `
  AND (
    js.remarks IS NULL
    OR TRIM(js.remarks) = ''
    OR (
      lower(js.remarks) NOT LIKE 'challenge%'
      AND lower(js.remarks) NOT LIKE '%challenge japa%'
    )
  )
`;

/** Match a session's remarks to one specific challenge id, never a prefix. */
const challengeMatchSql = (engine: string) =>
  engine === 'mysql'
    ? `(js.remarks = CONCAT('Challenge:', c.id)
        OR js.remarks LIKE CONCAT('Challenge:', c.id, ' %'))`
    : `(js.remarks = 'Challenge:' || c.id
        OR js.remarks LIKE 'Challenge:' || c.id || ' %')`;

const formatDonationsLabel = (amount: number) => {
  if (amount >= 100000) {
    const lakhs = amount / 100000;
    const fixed = lakhs >= 10 ? lakhs.toFixed(1) : lakhs.toFixed(2);
    return `₹${fixed.replace(/\.0$/, '')}L`;
  }
  if (amount >= 1000) {
    return `₹${(amount / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
};

/** Short cache so opening Dashboard does not re-scan the DB every focus. */
let dashboardStatsCache: {at: number; payload: any} | null = null;
const DASHBOARD_STATS_TTL_MS = 45_000;

/** UTC ISO bounds for one IST calendar day (default: today). */
const istDayUtcRange = (offsetDays = 0) => {
  const istNow = new Date(Date.now() + IST_OFFSET_MINUTES * 60_000);
  const startIstMs = Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() + offsetDays,
    0,
    0,
    0,
    0,
  );
  const startUtc = new Date(startIstMs - IST_OFFSET_MINUTES * 60_000);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  // created_at is TEXT like "2026-12-24 05:29:40+00"; an ISO "T" bound sorts
  // after the space and drops 12:00–5:29 AM IST rows.
  const toDbStamp = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
  return {
    start: toDbStamp(startUtc),
    end: toDbStamp(endUtc),
  };
};

router.get('/dashboard-stats', async (_req: Request, res: Response) => {
  try {
    const now = Date.now();
    if (
      dashboardStatsCache &&
      now - dashboardStatsCache.at < DASHBOARD_STATS_TTL_MS
    ) {
      return res.json(dashboardStatsCache.payload);
    }

    const {start: todayStart, end: todayEnd} = istDayUtcRange(0);
    // Range filters (index-friendly) instead of wrapping every row in date().
    const [
      usersRows,
      usersTodayRows,
      japaGlobal,
      japaTodayRows,
      ordersRows,
      donationsRows,
    ] = await Promise.all([
      mysql.query<any[]>(`
        SELECT COUNT(*) AS totalUsers
        FROM users u
        WHERE u.deleted_at IS NULL
        ${demoUserSql('u')}
      `),
      mysql.query<any[]>(
        `
        SELECT COUNT(*) AS usersToday
        FROM users u
        WHERE u.deleted_at IS NULL
          AND u.created_at >= ?
          AND u.created_at < ?
          ${demoUserSql('u')}
        `,
        [todayStart, todayEnd],
      ),
      mysql.query<any[]>(`
        SELECT total_japa_count AS totalJapa
        FROM global_japa_counter
        WHERE id = 1
      `),
      mysql.query<any[]>(
        `
        SELECT IFNULL(SUM(session_count), 0) AS todayJapa
        FROM japa_sessions
        WHERE created_at >= ?
          AND created_at < ?
          AND (
            remarks IS NULL
            OR TRIM(remarks) = ''
            OR (
              lower(remarks) NOT LIKE 'challenge%'
              AND lower(remarks) NOT LIKE '%challenge japa%'
            )
          )
        `,
        [todayStart, todayEnd],
      ),
      mysql.query<any[]>(`
        SELECT COUNT(*) AS totalOrders
        FROM orders
        WHERE UPPER(REPLACE(REPLACE(IFNULL(order_status, ''), '-', '_'), ' ', '_'))
          NOT IN ('SHIPPED', 'DELIVERED')
      `),
      mysql.query<any[]>(`
        SELECT IFNULL(SUM(amount), 0) AS totalDonations
        FROM donations d
        WHERE (
          UPPER(IFNULL(d.payment_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
          OR UPPER(IFNULL(d.donation_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
        )
        ${demoDonationSql('d')}
      `),
    ]);

    const users = num(usersRows?.[0]?.totalUsers);
    const usersToday = num(usersTodayRows?.[0]?.usersToday);
    const japa = num(japaGlobal?.[0]?.totalJapa);
    const japaToday = num(japaTodayRows?.[0]?.todayJapa);
    const orders = num(ordersRows?.[0]?.totalOrders);
    const donations = num(donationsRows?.[0]?.totalDonations);

    const payload = {
      success: true,
      data: {
        users,
        usersToday,
        japa,
        japaToday,
        orders,
        donations,
        donationsLabel: formatDonationsLabel(donations),
      },
    };
    dashboardStatsCache = {at: now, payload};
    return res.json(payload);
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load admin dashboard stats.',
    });
  }
});

router.get('/analytics', async (req: Request, res: Response) => {
  try {
    await mysql.query('SELECT 1');
    const engine = mysql.getEngineName() || 'sqlite';
    const range = String(req.query.range || '7d').toLowerCase();
    const region = String(req.query.region || 'all').toLowerCase();
    const metricRaw = String(req.query.metric || 'japa').toLowerCase();
    const metric =
      metricRaw === 'users' ||
      metricRaw === 'demographics' ||
      metricRaw === 'user'
        ? 'users'
        : metricRaw === 'donations' || metricRaw === 'donation'
          ? 'donations'
          : metricRaw === 'challenges' || metricRaw === 'challenge'
            ? 'challenges'
            : metricRaw === 'festivals' || metricRaw === 'festival'
              ? 'festivals'
              : metricRaw === 'overview'
                ? 'overview'
                : 'japa';

    const days =
      range === 'today' || range === '1d'
        ? 1
        : range === '30d' || range === 'month'
          ? 30
          : range === 'all'
            ? 180
            : 7;

    const regionFilterUsers =
      region === 'in' || region === 'india'
        ? `AND IFNULL(u.country_id, 1) = 1`
        : '';

    const regionFilterSessions =
      region === 'in' || region === 'india'
        ? `AND js.user_id IN (SELECT id FROM users WHERE IFNULL(country_id, 1) = 1 AND deleted_at IS NULL)`
        : '';

    const regionFilterUserId =
      region === 'in' || region === 'india'
        ? `AND user_id IN (SELECT id FROM users WHERE IFNULL(country_id, 1) = 1 AND deleted_at IS NULL)`
        : '';

    const dateGte = istToday(engine, -(days - 1));
    const prevGte = istToday(engine, -(days * 2 - 1));
    const prevLt = istToday(engine, -(days - 1));

    const donationSuccess = `
      (
        UPPER(IFNULL(payment_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
        OR UPPER(IFNULL(donation_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
      )
    `;
    const donationDemoFilter = demoDonationSql('d');
    const donationStamp = 'IFNULL(donated_at, created_at)';

    const totalUsersSql = `
      SELECT COUNT(*) AS total
      FROM users u
      WHERE u.deleted_at IS NULL
      ${demoUserSql('u')}
      ${regionFilterUsers}
    `;
    const totalUsersRows = await mysql.query<any[]>(totalUsersSql);
    const users = num(totalUsersRows?.[0]?.total);

    const bars: Array<{label: string; value: number}> = [];
    let kpi = 0;
    let prev = 0;
    let kpiLabel = 'Japa count';
    let kpiFormat: 'number' | 'currency' = 'number';

    if (metric === 'users') {
      kpiLabel = range === 'all' ? 'Total users' : 'New users';

      const userDay = istDay(engine, 'u.created_at');

      const usersInRangeSql = `SELECT COUNT(*) AS total
             FROM users u
             WHERE u.deleted_at IS NULL
               AND ${userDay} >= ${dateGte}
               ${demoUserSql('u')}
               ${regionFilterUsers}`;

      const prevUsersSql = `SELECT COUNT(*) AS total
             FROM users u
             WHERE u.deleted_at IS NULL
               AND ${userDay} >= ${prevGte}
               AND ${userDay} < ${prevLt}
               ${demoUserSql('u')}
               ${regionFilterUsers}`;

      const [inRangeRows, prevRows] = await Promise.all([
        mysql.query<any[]>(usersInRangeSql),
        mysql.query<any[]>(prevUsersSql),
      ]);

      kpi = range === 'all' ? users : num(inRangeRows?.[0]?.total);
      prev = num(prevRows?.[0]?.total);

      // 'All' covers the whole devotee base; a narrower window shows the mix of
      // devotees who joined inside it. The demo filter has to match the KPI
      // above, otherwise the bars and the headline number disagree.
      const genderWindow =
        range === 'all' ? '' : `AND ${userDay} >= ${dateGte}`;

      const genderSql = `SELECT
               CASE
                 WHEN LOWER(IFNULL(u.gender, '')) IN ('male', 'm') THEN 'Male'
                 WHEN LOWER(IFNULL(u.gender, '')) IN ('female', 'f') THEN 'Female'
                 WHEN TRIM(IFNULL(u.gender, '')) = '' THEN 'Unknown'
                 ELSE IFNULL(u.gender, 'Other')
               END AS label,
               COUNT(*) AS total
             FROM users u
             WHERE u.deleted_at IS NULL
               ${genderWindow}
               ${demoUserSql('u')}
               ${regionFilterUsers}
             GROUP BY label
             ORDER BY total DESC
             LIMIT 6`;

      const genderRows = await mysql.query<any[]>(genderSql);
      if (genderRows?.length) {
        genderRows.forEach((row: any) => {
          bars.push({
            label: String(row.label || 'Other').slice(0, 10),
            value: num(row.total),
          });
        });
      } else {
        const barCount = Math.min(days, 6);
        const dayRows = await mysql.query<any[]>(
          `SELECT ${userDay} AS day, COUNT(*) AS total
           FROM users u
           WHERE u.deleted_at IS NULL
             AND ${userDay} >= ${istToday(engine, -(barCount - 1))}
             ${demoUserSql('u')}
             ${regionFilterUsers}
           GROUP BY day`,
        );
        bars.push(...dailyBars(dayRows, barCount));
      }
    } else if (metric === 'donations') {
      kpiLabel = 'Donations ₹';
      kpiFormat = 'currency';

      const donationDay = istDay(engine, donationStamp);
      const donationWindow =
        range === 'all' ? '' : `AND ${donationDay} >= ${dateGte}`;

      const sumSql = `SELECT IFNULL(SUM(amount), 0) AS total
             FROM donations d
             WHERE ${donationSuccess}
               ${donationWindow}
               ${donationDemoFilter}
               ${regionFilterUserId}`;

      const prevSumSql = `SELECT IFNULL(SUM(amount), 0) AS total
             FROM donations d
             WHERE ${donationSuccess}
               AND ${donationDay} >= ${prevGte}
               AND ${donationDay} < ${prevLt}
               ${donationDemoFilter}
               ${regionFilterUserId}`;

      const [sumRows, prevRows] = await Promise.all([
        mysql.query<any[]>(sumSql),
        mysql.query<any[]>(prevSumSql),
      ]);
      kpi = Math.round(num(sumRows?.[0]?.total));
      prev = Math.round(num(prevRows?.[0]?.total));

      const barCount = Math.min(days, 6);
      const dayRows = await mysql.query<any[]>(
        `SELECT ${donationDay} AS day, IFNULL(SUM(amount), 0) AS total
         FROM donations d
         WHERE ${donationSuccess}
           AND ${donationDay} >= ${istToday(engine, -(barCount - 1))}
           ${donationDemoFilter}
           ${regionFilterUserId}
         GROUP BY day`,
      );
      bars.push(
        ...dailyBars(dayRows, barCount).map(bar => ({
          label: bar.label,
          value: Math.round(bar.value),
        })),
      );
    } else if (metric === 'challenges') {
      kpiLabel = 'Challenge japas';

      // Chants are what this screen reports, so they are read from the sessions
      // themselves. The old query summed challenge_participants.current_value
      // filtered on the row's created_at, which is the date the devotee joined,
      // not the date they chanted — so chanting today against a challenge joined
      // last week counted as zero, while a join today dragged in its whole
      // lifetime total.
      const sessionDay = istDay(engine, 'js.created_at');
      const windowFilter =
        range === 'all' ? '' : `AND ${sessionDay} >= ${dateGte}`;

      const japaSql = `SELECT IFNULL(SUM(js.session_count), 0) AS total
             FROM japa_sessions js
             WHERE 1=1
               ${windowFilter}
               ${CHALLENGE_SESSION_SQL}
               ${regionFilterSessions}`;

      const prevJapaSql = `SELECT IFNULL(SUM(js.session_count), 0) AS total
             FROM japa_sessions js
             WHERE ${sessionDay} >= ${prevGte}
               AND ${sessionDay} < ${prevLt}
               ${CHALLENGE_SESSION_SQL}
               ${regionFilterSessions}`;

      const [japaRows, prevRows] = await Promise.all([
        mysql.query<any[]>(japaSql),
        mysql.query<any[]>(prevJapaSql),
      ]);
      kpi = num(japaRows?.[0]?.total);
      prev = num(prevRows?.[0]?.total);

      // One bar per challenge, counting only japa inside the selected window.
      // The date filter used to be missing here entirely, so the chart showed
      // all-time totals and never changed when the range changed. The join stays
      // a LEFT JOIN so a challenge with no chants yet still shows as zero.
      const topRows = await mysql.query<any[]>(
        `SELECT
               IFNULL(c.title, 'Challenge') AS label,
               IFNULL(SUM(js.session_count), 0) AS total
             FROM challenges c
             LEFT JOIN japa_sessions js
               ON ${challengeMatchSql(engine)}
               ${windowFilter}
               ${regionFilterSessions}
             GROUP BY c.id, c.title
             ORDER BY total DESC, c.id DESC
             LIMIT 6`,
      );

      if (topRows?.length) {
        topRows.forEach((row: any) => {
          bars.push({
            label: String(row.label || 'Challenge').slice(0, 10),
            value: num(row.total),
          });
        });
      } else {
        // No challenges exist yet, so fall back to a daily view of challenge
        // japa rather than leaving the chart blank.
        const barCount = Math.min(days, 6);
        const dayRows = await mysql.query<any[]>(
          `SELECT ${sessionDay} AS day, IFNULL(SUM(js.session_count), 0) AS total
           FROM japa_sessions js
           WHERE ${sessionDay} >= ${istToday(engine, -(barCount - 1))}
             ${CHALLENGE_SESSION_SQL}
             ${regionFilterSessions}
           GROUP BY day`,
        );
        bars.push(...dailyBars(dayRows, barCount));
      }
    } else if (metric === 'festivals') {
      kpiLabel = 'Festivals';

      const festWindowSql =
        engine === 'mysql'
          ? range === 'all'
            ? `SELECT COUNT(*) AS total FROM festivals f WHERE IFNULL(f.is_active, 1) = 1`
            : `SELECT COUNT(*) AS total
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
                 AND DATE(f.festival_date) >= ${dateGte}
                 AND DATE(f.festival_date) <= DATE_ADD(CURDATE(), INTERVAL ${days - 1} DAY)`
          : range === 'all'
            ? `SELECT COUNT(*) AS total FROM festivals f WHERE IFNULL(f.is_active, 1) = 1`
            : `SELECT COUNT(*) AS total
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
                 AND date(f.festival_date) >= ${dateGte}
                 AND date(f.festival_date) <= date('now', '+${days - 1} days')`;

      const prevFestSql =
        engine === 'mysql'
          ? `SELECT COUNT(*) AS total
             FROM festivals f
             WHERE IFNULL(f.is_active, 1) = 1
               AND DATE(f.festival_date) >= ${prevGte}
               AND DATE(f.festival_date) < ${prevLt}`
          : `SELECT COUNT(*) AS total
             FROM festivals f
             WHERE IFNULL(f.is_active, 1) = 1
               AND date(f.festival_date) >= ${prevGte}
               AND date(f.festival_date) < ${prevLt}`;

      const [festRows, prevRows] = await Promise.all([
        mysql.query<any[]>(festWindowSql),
        mysql.query<any[]>(prevFestSql),
      ]);
      kpi = num(festRows?.[0]?.total);
      prev = num(prevRows?.[0]?.total);

      const listSql =
        engine === 'mysql'
          ? range === 'all'
            ? `SELECT festival_name AS label, 1 AS total, festival_date
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
               ORDER BY f.festival_date ASC
               LIMIT 6`
            : `SELECT festival_name AS label, 1 AS total, festival_date
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
                 AND DATE(f.festival_date) >= ${dateGte}
                 AND DATE(f.festival_date) <= DATE_ADD(CURDATE(), INTERVAL ${days - 1} DAY)
               ORDER BY f.festival_date ASC
               LIMIT 6`
          : range === 'all'
            ? `SELECT festival_name AS label, 1 AS total, festival_date
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
               ORDER BY date(f.festival_date) ASC
               LIMIT 6`
            : `SELECT festival_name AS label, 1 AS total, festival_date
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
                 AND date(f.festival_date) >= ${dateGte}
                 AND date(f.festival_date) <= date('now', '+${days - 1} days')
               ORDER BY date(f.festival_date) ASC
               LIMIT 6`;

      const typeSql =
        engine === 'mysql'
          ? range === 'all'
            ? `SELECT IFNULL(festival_type, 'OTHER') AS label, COUNT(*) AS total
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
               GROUP BY label
               ORDER BY total DESC
               LIMIT 6`
            : `SELECT IFNULL(festival_type, 'OTHER') AS label, COUNT(*) AS total
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
                 AND DATE(f.festival_date) >= ${dateGte}
                 AND DATE(f.festival_date) <= DATE_ADD(CURDATE(), INTERVAL ${days - 1} DAY)
               GROUP BY label
               ORDER BY total DESC
               LIMIT 6`
          : range === 'all'
            ? `SELECT IFNULL(festival_type, 'OTHER') AS label, COUNT(*) AS total
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
               GROUP BY label
               ORDER BY total DESC
               LIMIT 6`
            : `SELECT IFNULL(festival_type, 'OTHER') AS label, COUNT(*) AS total
               FROM festivals f
               WHERE IFNULL(f.is_active, 1) = 1
                 AND date(f.festival_date) >= ${dateGte}
                 AND date(f.festival_date) <= date('now', '+${days - 1} days')
               GROUP BY label
               ORDER BY total DESC
               LIMIT 6`;

      const typeRows = await mysql.query<any[]>(typeSql);
      if (typeRows?.length && typeRows.some((r: any) => num(r.total) > 0)) {
        typeRows.forEach((row: any) => {
          bars.push({
            label: String(row.label || 'Other').slice(0, 10),
            value: num(row.total),
          });
        });
      } else {
        const listRows = await mysql.query<any[]>(listSql);
        (listRows || []).forEach((row: any) => {
          bars.push({
            label: String(row.label || 'Festival').slice(0, 10),
            value: 1,
          });
        });
      }
    } else {
      // japa / overview
      kpiLabel = 'Japa count';

      const sessionDay = istDay(engine, 'js.created_at');
      const windowFilter =
        range === 'all' ? '' : `AND ${sessionDay} >= ${dateGte}`;

      const japaSql = `SELECT IFNULL(SUM(js.session_count), 0) AS total
             FROM japa_sessions js
             WHERE 1=1
               ${windowFilter}
               ${NORMAL_SESSION_SQL}
               ${regionFilterSessions}`;

      const prevJapaSql = `SELECT IFNULL(SUM(js.session_count), 0) AS total
             FROM japa_sessions js
             WHERE ${sessionDay} >= ${prevGte}
               AND ${sessionDay} < ${prevLt}
               ${NORMAL_SESSION_SQL}
               ${regionFilterSessions}`;

      const [japaRows, prevRows] = await Promise.all([
        mysql.query<any[]>(japaSql),
        mysql.query<any[]>(prevJapaSql),
      ]);
      kpi = num(japaRows?.[0]?.total);
      prev = num(prevRows?.[0]?.total);

      const barCount = Math.min(days, 6);
      const dayRows = await mysql.query<any[]>(
        `SELECT ${sessionDay} AS day, IFNULL(SUM(js.session_count), 0) AS total
         FROM japa_sessions js
         WHERE ${sessionDay} >= ${istToday(engine, -(barCount - 1))}
           ${NORMAL_SESSION_SQL}
           ${regionFilterSessions}
         GROUP BY day`,
      );
      bars.push(...dailyBars(dayRows, barCount));
    }

    let changePercent = 0;
    if (prev > 0) {
      changePercent = Math.round(((kpi - prev) / prev) * 100);
    } else if (kpi > 0) {
      changePercent = 100;
    }

    // An all-time KPI has no earlier period to be compared against, and the
    // stale 180-360 day window used before made every 'All' view read '+100%'.
    // Users are handled separately just below with a real 7-day trend.
    if (range === 'all' && metric !== 'users') {
      changePercent = 0;
    }

    // For total-users KPI on "all", compare new users this 7d vs prior 7d for change.
    if (metric === 'users' && range === 'all') {
      const allUserDay = istDay(engine, 'u.created_at');
      const recentSql = `SELECT COUNT(*) AS total FROM users u
             WHERE u.deleted_at IS NULL
               AND ${allUserDay} >= ${istToday(engine, -6)}
               ${demoUserSql('u')}
               ${regionFilterUsers}`;
      const priorSql = `SELECT COUNT(*) AS total FROM users u
             WHERE u.deleted_at IS NULL
               AND ${allUserDay} >= ${istToday(engine, -13)}
               AND ${allUserDay} < ${istToday(engine, -6)}
               ${demoUserSql('u')}
               ${regionFilterUsers}`;
      const [recentRows, priorRows] = await Promise.all([
        mysql.query<any[]>(recentSql),
        mysql.query<any[]>(priorSql),
      ]);
      const recent = num(recentRows?.[0]?.total);
      const prior = num(priorRows?.[0]?.total);
      if (prior > 0) {
        changePercent = Math.round(((recent - prior) / prior) * 100);
      } else if (recent > 0) {
        changePercent = 100;
      } else {
        changePercent = 0;
      }
    }

    const changeLabel =
      changePercent > 0
        ? `+${changePercent}%`
        : changePercent < 0
          ? `${changePercent}%`
          : '0%';

    return res.json({
      success: true,
      data: {
        metric,
        kpi,
        kpiLabel,
        kpiFormat,
        users,
        change: changeLabel,
        changePercent,
        range,
        region,
        bars,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load analytics.',
    });
  }
});

const mapUserRow = (row: any) => {
  const country = String(row.mobileCountryCode || '').replace(/\D/g, '');
  const mobile = String(row.mobileNumber || '').replace(/\D/g, '');
  const statusRaw = String(row.accountStatus || 'ACTIVE').toUpperCase();
  const status = statusRaw === 'BLOCKED' || statusRaw === 'SUSPENDED'
    ? 'Blocked'
    : 'Active';

  const idNum = Number(row.id) || 0;
  const userCode =
    String(row.userCode || row.user_code || '').trim() ||
    (idNum > 0 ? `BPJS${String(idNum).padStart(2, '0')}` : '');

  return {
    id: String(row.id),
    userCode,
    name: row.fullName || 'Devotee',
    email: row.email || '',
    mobile: country && mobile ? `+${country} ${mobile}` : mobile || '—',
    mobileCountryCode: country,
    mobileNumber: mobile,
    appVersion: String(row.appVersion || row.app_version || '').trim(),
    japaCount: num(row.japaCount),
    status,
    accountStatus: statusRaw,
    enrolledOn: enrolledOnValue(row.enrolledOn || row.enrolled_on),
    gender: row.gender != null ? String(row.gender) : '',
    dateOfBirth: row.dateOfBirth != null ? String(row.dateOfBirth) : '',
    address: row.address != null ? String(row.address) : '',
    postalCode: row.postalCode != null ? String(row.postalCode) : '',
    region: row.region != null ? String(row.region) : '',
    stateName: row.stateName != null ? String(row.stateName) : '',
    cityName: row.cityName != null ? String(row.cityName) : '',
    maritalStatus: row.maritalStatus != null ? String(row.maritalStatus) : '',
    spouseName: row.spouseName != null ? String(row.spouseName) : '',
    spouseDob: row.spouseDob != null ? String(row.spouseDob) : '',
    anniversaryDate:
      row.anniversaryDate != null ? String(row.anniversaryDate) : '',
    gothram: row.gothram != null ? String(row.gothram) : '',
    nakshatram: row.nakshatram != null ? String(row.nakshatram) : '',
    allowShivaLingaReorder:
      Number(row.allowShivaLingaReorder ?? row.allow_shiva_linga_reorder ?? 0) ===
      1,
  };
};

const userDetailSelect = `
  SELECT
    u.id,
    u.user_code AS userCode,
    u.full_name AS fullName,
    u.email,
    u.mobile_country_code AS mobileCountryCode,
    u.mobile_number AS mobileNumber,
    u.account_status AS accountStatus,
    u.app_version AS appVersion,
    u.gender,
    u.date_of_birth AS dateOfBirth,
    u.address,
    u.postal_code AS postalCode,
    u.region,
    u.marital_status AS maritalStatus,
    u.spouse_name AS spouseName,
    u.spouse_dob AS spouseDob,
    u.anniversary_date AS anniversaryDate,
    u.gothram,
    u.nakshatram,
    IFNULL(u.allow_shiva_linga_reorder, 0) AS allowShivaLingaReorder,
    s.name AS stateName,
    ci.name AS cityName,
    IFNULL((
      SELECT SUM(js.session_count)
      FROM japa_sessions js
      WHERE js.user_id = u.id
        AND (
          js.remarks IS NULL
          OR TRIM(js.remarks) = ''
          OR (
            lower(js.remarks) NOT LIKE 'challenge%'
            AND lower(js.remarks) NOT LIKE '%challenge japa%'
          )
        )
    ), 0) AS japaCount
  FROM users u
  LEFT JOIN states s ON u.state_id = s.id
  LEFT JOIN cities ci ON u.city_id = ci.id
`;

const ensureAdminUserProfileColumns = async () => {
  const alters = [
    `ALTER TABLE users ADD COLUMN postal_code TEXT`,
    `ALTER TABLE users ADD COLUMN region TEXT`,
    `ALTER TABLE users ADD COLUMN gothram TEXT`,
    `ALTER TABLE users ADD COLUMN nakshatram TEXT`,
    `ALTER TABLE users ADD COLUMN spouse_name TEXT`,
    `ALTER TABLE users ADD COLUMN spouse_dob TEXT`,
    `ALTER TABLE users ADD COLUMN anniversary_date TEXT`,
    `ALTER TABLE users ADD COLUMN allow_shiva_linga_reorder INTEGER NOT NULL DEFAULT 0`,
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
    } catch {
      // Column already exists.
    }
  }
};

let adminProfileColumnsEnsured = false;
/** Same as ensureAdminUserProfileColumns, but only runs once per process. */
const ensureAdminUserProfileColumnsOnce = async () => {
  if (adminProfileColumnsEnsured) {
    return;
  }
  await ensureAdminUserProfileColumns();
  adminProfileColumnsEnsured = true;
};

const enrolledOnValue = (value: unknown) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = String(value.getFullYear());
    const mm = String(value.getMonth() + 1).padStart(2, '0');
    const dd = String(value.getDate()).padStart(2, '0');
    return `${year}-${mm}-${dd}`;
  }
  const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
};

/** IST calendar day a user registered, returned as YYYY-MM-DD text. */
const enrolledOnSql = (engine: string) =>
  engine === 'mysql'
    ? `DATE_FORMAT(DATE(DATE_ADD(u.created_at, INTERVAL 330 MINUTE)), '%Y-%m-%d')`
    : `date(u.created_at, '+5 hours', '30 minutes')`;

router.get('/users', async (req: Request, res: Response) => {
  try {
    const engine = mysql.getEngineName() || 'sqlite';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limitRaw = Number(req.query.limit);
    // Default page size 50. Cap 200. `limit=0` / `all=1` still available for rare full dumps.
    const wantAll =
      String(req.query.all || '').trim() === '1' ||
      String(req.query.limit || '').toLowerCase() === 'all';
    const limit = wantAll
      ? 10000
      : Math.min(200, Math.max(1, Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 50));
    const offset = (page - 1) * limit;
    const q = String(req.query.q || req.query.search || '').trim();
    const japaFilter = String(req.query.japaFilter || 'all').trim();
    const enrolledOn = String(req.query.enrolledOn || '')
      .trim()
      .slice(0, 10);

    const japaAgg = `
      SELECT js.user_id AS user_id, SUM(js.session_count) AS total
      FROM japa_sessions js
      WHERE (
        js.remarks IS NULL
        OR TRIM(js.remarks) = ''
        OR (
          lower(js.remarks) NOT LIKE 'challenge%'
          AND lower(js.remarks) NOT LIKE '%challenge japa%'
        )
      )
      GROUP BY js.user_id
    `;

    const where: string[] = ['u.deleted_at IS NULL'];
    const params: any[] = [];

    if (q) {
      const like = `%${q.toLowerCase()}%`;
      const digits = q.replace(/\D/g, '');
      const phoneSearch = phoneSearchClause(q, 'u.mobile_number');
      where.push(`(
        lower(IFNULL(u.full_name, '')) LIKE ?
        OR lower(IFNULL(u.email, '')) LIKE ?
        OR lower(IFNULL(u.user_code, '')) LIKE ?
        OR ('' || u.id) LIKE ?
        OR lower(IFNULL(u.mobile_number, '')) LIKE ?
        OR lower(IFNULL(u.mobile_country_code, '') || IFNULL(u.mobile_number, '')) LIKE ?
        ${digits.length >= 2 ? 'OR IFNULL(u.mobile_number, \'\') LIKE ? OR (\'\' || u.id) LIKE ?' : ''}
        ${phoneSearch.sql}
      )`);
      params.push(like, like, like, like, like, like);
      if (digits.length >= 2) {
        params.push(`%${digits}%`, `%${digits}%`);
      }
      params.push(...phoneSearch.params);
    }

    if (enrolledOn && /^\d{4}-\d{2}-\d{2}$/.test(enrolledOn)) {
      where.push(`${enrolledOnSql(engine)} = ?`);
      params.push(enrolledOn);
    }

    const japaExpr = 'IFNULL(j.total, 0)';
    if (japaFilter === '1-100') {
      where.push(`${japaExpr} BETWEEN 1 AND 100`);
    } else if (japaFilter === '101-500') {
      where.push(`${japaExpr} BETWEEN 101 AND 500`);
    } else if (japaFilter === '501-1000') {
      where.push(`${japaExpr} BETWEEN 501 AND 1000`);
    } else if (japaFilter === '1001-1500') {
      where.push(`${japaExpr} BETWEEN 1001 AND 1500`);
    } else if (japaFilter === '1501-2000') {
      where.push(`${japaExpr} BETWEEN 1501 AND 2000`);
    } else if (japaFilter === '2001-2500') {
      where.push(`${japaExpr} BETWEEN 2001 AND 2500`);
    } else if (japaFilter === 'gt-2500') {
      where.push(`${japaExpr} > 2500`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const countRows = await mysql.query<any[]>(
      `
      SELECT COUNT(*) AS total
      FROM users u
      LEFT JOIN (${japaAgg}) j ON j.user_id = u.id
      ${whereSql}
      `,
      params,
    );
    const total = num(countRows?.[0]?.total);

    const rows = await mysql.query<any[]>(
      `
      SELECT
        u.id,
        u.user_code AS userCode,
        u.full_name AS fullName,
        u.email,
        u.mobile_country_code AS mobileCountryCode,
        u.mobile_number AS mobileNumber,
        u.account_status AS accountStatus,
        u.app_version AS appVersion,
        ${enrolledOnSql(engine)} AS enrolledOn,
        ${japaExpr} AS japaCount
      FROM users u
      LEFT JOIN (${japaAgg}) j ON j.user_id = u.id
      ${whereSql}
      ORDER BY ${japaExpr} DESC, u.id DESC
      LIMIT ?
      OFFSET ?
      `,
      [...params, limit, offset],
    );

    const mapped = (rows || []).map(mapUserRow);
    return res.json({
      success: true,
      data: mapped,
      page,
      limit,
      total,
      hasMore: offset + mapped.length < total,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load users.',
    });
  }
});

/** Soft-deleted accounts still keep japa history — admin can restore them. */
router.get('/users-deleted', async (_req: Request, res: Response) => {
  try {
    const engine = mysql.getEngineName() || 'sqlite';
    const rows = await mysql.query<any[]>(`
      SELECT
        u.id,
        u.user_code AS userCode,
        u.full_name AS fullName,
        u.email,
        u.mobile_country_code AS mobileCountryCode,
        u.mobile_number AS mobileNumber,
        u.account_status AS accountStatus,
        u.deleted_at AS deletedAt,
        ${enrolledOnSql(engine)} AS enrolledOn,
        IFNULL(j.total, 0) AS japaCount
      FROM users u
      LEFT JOIN (
        SELECT user_id, SUM(session_count) AS total
        FROM japa_sessions
        GROUP BY user_id
      ) j ON j.user_id = u.id
      WHERE u.deleted_at IS NOT NULL
      ORDER BY u.deleted_at DESC
      LIMIT 500
    `);
    return res.json({
      success: true,
      data: (rows || []).map((row: any) => ({
        ...mapUserRow(row),
        deletedAt: row.deletedAt || row.deleted_at || null,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load deleted users.',
    });
  }
});

router.post('/users/:id/restore', async (req: Request, res: Response) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) {
      return res.status(400).json({success: false, message: 'Invalid user id.'});
    }
    const rows = await mysql.query<any[]>(
      `SELECT * FROM users WHERE id = ? AND deleted_at IS NOT NULL LIMIT 1`,
      [userId],
    );
    if (!rows?.length) {
      return res.status(404).json({
        success: false,
        message: 'No soft-deleted user found for this id.',
      });
    }
    const row = rows[0];
    const rawEmail = String(row.email || '');
    const rawMobile = String(row.mobile_number || row.mobileNumber || '');
    const prefix = `deleted_${userId}_`;
    const email = rawEmail.toLowerCase().startsWith(prefix)
      ? rawEmail.slice(prefix.length)
      : rawEmail.includes('@')
        ? rawEmail
        : null;
    const mobile = rawMobile.toLowerCase().startsWith(prefix)
      ? rawMobile.slice(prefix.length).replace(/\D/g, '')
      : rawMobile.replace(/\D/g, '');
    const country = String(
      row.mobile_country_code || row.mobileCountryCode || '91',
    ).replace(/\D/g, '') || '91';

    await mysql.query(
      `
      UPDATE users
      SET
        deleted_at = NULL,
        email = ?,
        mobile_country_code = ?,
        mobile_number = ?,
        firebase_uid = COALESCE(NULLIF(firebase_uid, ''), ?),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        email ? email.toLowerCase() : null,
        country,
        mobile || '0000000000',
        email ? `email:${email.toLowerCase()}` : `usr-restored-${userId}`,
        userId,
      ],
    );

    const restored = await mysql.query<any[]>(
      `
      SELECT
        u.id,
        u.full_name AS fullName,
        u.email,
        u.mobile_country_code AS mobileCountryCode,
        u.mobile_number AS mobileNumber,
        u.account_status AS accountStatus,
        IFNULL((
          SELECT SUM(js.session_count) FROM japa_sessions js WHERE js.user_id = u.id
        ), 0) AS japaCount
      FROM users u
      WHERE u.id = ? AND u.deleted_at IS NULL
      LIMIT 1
      `,
      [userId],
    );

    return res.json({
      success: true,
      message: 'User restored with previous japa history.',
      data: restored?.[0] ? mapUserRow(restored[0]) : null,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to restore user.',
    });
  }
});

router.get('/users/:id', async (req: Request, res: Response) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) {
      return res.status(400).json({success: false, message: 'Invalid user id.'});
    }

    await ensureAdminUserProfileColumns();
    const rows = await mysql.query<any[]>(
      `
      ${userDetailSelect}
      WHERE u.id = ?
        AND u.deleted_at IS NULL
      LIMIT 1
      `,
      [userId],
    );

    if (!rows?.length) {
      return res.status(404).json({success: false, message: 'User not found.'});
    }

    return res.json({
      success: true,
      data: mapUserRow(rows[0]),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load user.',
    });
  }
});

/**
 * User Lookup — search devotees (A→Z) with full details + all orders.
 * Query: q (name / uid / phone / email / user code)
 */
router.get('/user-lookup', async (req: Request, res: Response) => {
  try {
    await ensureAdminUserProfileColumns();
    await ensureOrderCancelColumns().catch(() => undefined);
    await ensureOrderDeletedColumn().catch(() => undefined);

    const q = String(req.query.q || req.query.search || '').trim();
    if (q.length < 2) {
      return res.json({
        success: true,
        data: {users: [], query: q},
        message: 'Enter at least 2 characters to search.',
      });
    }

    const like = `%${q.toLowerCase()}%`;
    const digits = q.replace(/\D/g, '');
    const phoneSearch = phoneSearchClause(q, 'u.mobile_number');
    const whereParts = [
      'u.deleted_at IS NULL',
      `(
        lower(IFNULL(u.full_name, '')) LIKE ?
        OR lower(IFNULL(u.email, '')) LIKE ?
        OR lower(IFNULL(u.user_code, '')) LIKE ?
        OR ('' || u.id) LIKE ?
        OR lower(IFNULL(u.mobile_number, '')) LIKE ?
        OR lower(IFNULL(u.mobile_country_code, '') || IFNULL(u.mobile_number, '')) LIKE ?
        ${digits.length >= 2 ? 'OR IFNULL(u.mobile_number, \'\') LIKE ? OR (\'\' || u.id) LIKE ?' : ''}
        ${phoneSearch.sql}
      )`,
    ];
    const params: any[] = [like, like, like, like, like, like];
    if (digits.length >= 2) {
      params.push(`%${digits}%`, `%${digits}%`);
    }
    params.push(...phoneSearch.params);

    const userRows = await mysql.query<any[]>(
      `
      ${userDetailSelect}
      WHERE ${whereParts.join(' AND ')}
      ORDER BY lower(IFNULL(u.full_name, '')) ASC, u.id ASC
      LIMIT 40
      `,
      params,
    );

    const users = (userRows || []).map(mapUserRow);
    const userIds = users
      .map(u => Number(u.id))
      .filter(id => Number.isFinite(id) && id > 0);

    const ordersByUser = new Map<number, any[]>();
    if (userIds.length) {
      const placeholders = userIds.map(() => '?').join(',');
      const orderRows = await mysql.query<any[]>(
        `
        SELECT
          o.id,
          o.user_id AS userId,
          o.order_number AS orderNumber,
          o.order_type AS orderType,
          o.order_source AS orderSource,
          o.item_name AS itemName,
          o.quantity,
          o.order_status AS orderStatus,
          o.payment_status AS paymentStatus,
          o.remarks,
          o.created_at AS createdAt,
          COALESCE(
            NULLIF(TRIM(crc.reward_name), ''),
            NULLIF(TRIM(mrc.reward_name), ''),
            ''
          ) AS rewardName
        FROM orders o
        LEFT JOIN challenge_reward_claims crc ON crc.order_id = o.id
        LEFT JOIN milestone_reward_claims mrc ON mrc.order_id = o.id
        WHERE o.user_id IN (${placeholders})
          AND COALESCE(o.deleted_by_user, 0) = 0
        ORDER BY o.id DESC
        `,
        userIds,
      );

      for (const row of orderRows || []) {
        const uid = Number(row.userId || 0);
        if (!uid) continue;
        const list = ordersByUser.get(uid) || [];
        list.push(row);
        ordersByUser.set(uid, list);
      }
    }

    const normalizeStatus = (raw: string) => {
      const value = String(raw || '')
        .trim()
        .toUpperCase()
        .replace(/[-\s]+/g, '_');
      if (value === 'UNDER_REVIEW' || value === 'PENDING') return 'Under Review';
      if (value === 'SHIPPED' || value === 'DISPATCHED') return 'Shipped';
      if (value === 'DELIVERED' || value === 'COMPLETED') return 'Delivered';
      if (value === 'CANCELLED' || value === 'CANCELED') return 'Cancelled';
      return value ? value.replace(/_/g, ' ') : 'Unknown';
    };

    const data = users.map(user => {
      const uid = Number(user.id);
      const orders = (ordersByUser.get(uid) || []).map(row => {
        const status = normalizeStatus(row.orderStatus);
        const itemName = String(
          row.rewardName || row.itemName || row.orderType || 'Order',
        ).trim();
        return {
          id: String(row.id),
          orderNumber: String(row.orderNumber || ''),
          itemName,
          orderType: String(row.orderType || ''),
          orderSource: String(row.orderSource || ''),
          quantity: Number(row.quantity || 1),
          status,
          paymentStatus: String(row.paymentStatus || ''),
          createdAt: row.createdAt || null,
          remarks: String(row.remarks || ''),
        };
      });

      // Duplicate = same item name appears more than once (non-cancelled).
      const activeItemCounts = new Map<string, number>();
      for (const order of orders) {
        if (order.status === 'Cancelled') continue;
        const key = order.itemName.toLowerCase();
        activeItemCounts.set(key, (activeItemCounts.get(key) || 0) + 1);
      }
      const ordersWithFlags = orders.map(order => ({
        ...order,
        isDuplicate:
          order.status !== 'Cancelled' &&
          (activeItemCounts.get(order.itemName.toLowerCase()) || 0) > 1,
      }));

      const summary = {
        total: ordersWithFlags.length,
        underReview: ordersWithFlags.filter(o => o.status === 'Under Review')
          .length,
        shipped: ordersWithFlags.filter(o => o.status === 'Shipped').length,
        delivered: ordersWithFlags.filter(o => o.status === 'Delivered').length,
        cancelled: ordersWithFlags.filter(o => o.status === 'Cancelled').length,
        duplicates: ordersWithFlags.filter(o => o.isDuplicate).length,
      };

      return {
        ...user,
        orderSummary: summary,
        orders: ordersWithFlags,
      };
    });

    return res.json({
      success: true,
      data: {
        query: q,
        users: data,
        total: data.length,
      },
    });
  } catch (error: any) {
    console.error('user-lookup error:', error);
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to run user lookup.',
    });
  }
});

router.put('/users/:id', async (req: Request, res: Response) => {
  try {
    const userId = Number(req.params.id);
    if (!userId) {
      return res.status(400).json({success: false, message: 'Invalid user id.'});
    }

    await ensureAdminUserProfileColumns();

    const fullName = String(req.body?.fullName || req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const mobileCountryCode = String(
      req.body?.mobileCountryCode || '',
    ).replace(/\D/g, '');
    const mobileNumber = String(req.body?.mobileNumber || '').replace(/\D/g, '');
    const statusInput = String(req.body?.status || req.body?.accountStatus || '')
      .trim()
      .toUpperCase();
    const gender = String(req.body?.gender || '').trim();
    const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
    const address = String(req.body?.address || '').trim();
    const postalCode = String(
      req.body?.postalCode || req.body?.pinCode || '',
    )
      .replace(/\D/g, '')
      .slice(0, 12);
    const region = String(req.body?.region || '').trim();
    const maritalStatus = String(req.body?.maritalStatus || '').trim();
    const spouseName = String(req.body?.spouseName || '').trim();
    const spouseDob = String(req.body?.spouseDob || '').trim();
    const anniversaryDate = String(req.body?.anniversaryDate || '').trim();
    const gothram = String(req.body?.gothram || '').trim();
    const nakshatram = String(req.body?.nakshatram || '').trim();
    const allowShivaLingaReorderRaw = req.body?.allowShivaLingaReorder;
    const allowShivaLingaReorder =
      allowShivaLingaReorderRaw === undefined
        ? undefined
        : allowShivaLingaReorderRaw === true ||
          allowShivaLingaReorderRaw === 1 ||
          allowShivaLingaReorderRaw === '1';

    let accountStatus: string | null = null;
    if (statusInput === 'BLOCKED' || statusInput === 'ACTIVE') {
      accountStatus = statusInput;
    } else if (statusInput === 'BLOCK') {
      accountStatus = 'BLOCKED';
    }

    const hasAnyField =
      fullName ||
      email ||
      mobileNumber ||
      accountStatus ||
      gender ||
      dateOfBirth ||
      address ||
      postalCode ||
      region ||
      maritalStatus ||
      spouseName ||
      spouseDob ||
      anniversaryDate ||
      gothram ||
      nakshatram ||
      allowShivaLingaReorder !== undefined ||
      req.body?.address === '' ||
      req.body?.postalCode === '' ||
      req.body?.pinCode === '' ||
      req.body?.region === '' ||
      req.body?.gothram === '' ||
      req.body?.nakshatram === '';

    if (!hasAnyField) {
      return res.status(400).json({
        success: false,
        message: 'Provide at least one field to update.',
      });
    }

    const existing = await mysql.query<any[]>(`
      SELECT id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1
    `, [userId]);
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'User not found.'});
    }

    // Profile text fields are written as provided so admin can clear/replace values.
    await mysql.query(
      `
      UPDATE users
      SET
        full_name = CASE WHEN ? <> '' THEN ? ELSE full_name END,
        email = CASE WHEN ? <> '' THEN ? ELSE email END,
        mobile_country_code = CASE WHEN ? <> '' THEN ? ELSE mobile_country_code END,
        mobile_number = CASE WHEN ? <> '' THEN ? ELSE mobile_number END,
        account_status = CASE WHEN ? IS NOT NULL THEN ? ELSE account_status END,
        gender = ?,
        date_of_birth = ?,
        address = ?,
        postal_code = ?,
        region = ?,
        marital_status = CASE WHEN ? <> '' THEN ? ELSE marital_status END,
        spouse_name = ?,
        spouse_dob = ?,
        anniversary_date = ?,
        gothram = ?,
        nakshatram = ?,
        allow_shiva_linga_reorder = CASE
          WHEN ? IS NOT NULL THEN ?
          ELSE allow_shiva_linga_reorder
        END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        fullName,
        fullName,
        email,
        email,
        mobileCountryCode,
        mobileCountryCode,
        mobileNumber,
        mobileNumber,
        accountStatus,
        accountStatus,
        gender || null,
        dateOfBirth || null,
        address,
        postalCode,
        region,
        maritalStatus,
        maritalStatus,
        spouseName || null,
        spouseDob || null,
        anniversaryDate || null,
        gothram || null,
        nakshatram || null,
        allowShivaLingaReorder === undefined ? null : allowShivaLingaReorder ? 1 : 0,
        allowShivaLingaReorder === undefined ? null : allowShivaLingaReorder ? 1 : 0,
        userId,
      ],
    );

    const rows = await mysql.query<any[]>(
      `
      ${userDetailSelect}
      WHERE u.id = ?
      LIMIT 1
      `,
      [userId],
    );

    return res.json({
      success: true,
      message: 'User updated successfully.',
      data: mapUserRow(rows[0]),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update user.',
    });
  }
});

const parseJsonSafely = (val: any) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  try {
    const res = JSON.parse(val);
    return typeof res === 'object' && res !== null ? res : null;
  } catch {
    return null;
  }
};

const mapMantraRow = (row: any) => ({
  id: String(row.id),
  name: row.mantraName || '',
  subtitle: row.deityName || 'Community mantra',
  deityName: row.deityName || '',
  sanskritText: row.sanskritText || '',
  transliteration: row.transliteration || '',
  target: num(row.defaultJapaCount),
  active: Number(row.isActive) === 1 || row.isActive === true,
  isFeatured: Number(row.isFeatured) === 1 || row.isFeatured === true,
  translations: parseJsonSafely(row.translations),
  japaList: row.japaList || 'SAMUHIKA',
  categoryCode: row.categoryCode || '',
  imageUrl: row.imageUrl || '',
  videoUrl: row.videoUrl || '',
  audioUrl: row.audioUrl || '',
  startsAt: row.startsAt || null,
  deadlineAt: row.deadlineAt || null,
});

router.get('/mantra-categories', async (req: Request, res: Response) => {
  try {
    const mantraRepository = (await import('../mantra/mantra.repository')).default;
    const rows = await mantraRepository.listCategories(
      String(req.query.list || ''),
    );
    return res.json({success: true, data: rows});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load categories.',
    });
  }
});

router.post('/mantra-categories', async (req: Request, res: Response) => {
  try {
    const mantraRepository = (await import('../mantra/mantra.repository')).default;
    const result = await mantraRepository.createCategory({
      name: String(req.body?.name || ''),
      categoryType:
        String(req.body?.categoryType || '').toUpperCase() === 'EVENT'
          ? 'EVENT'
          : 'NORMAL',
      japaList: req.body?.japaList,
      imageUrl: req.body?.imageUrl,
      videoUrl: req.body?.videoUrl,
      audioUrl: req.body?.audioUrl,
    });
    if (result.error || !result.category) {
      return res.status(400).json({
        success: false,
        message: result.error || 'Could not add the category.',
      });
    }
    const notifyUsers =
      req.body?.notifyUsers !== false &&
      req.body?.notify !== false &&
      String(req.body?.notifyUsers).toLowerCase() !== 'false';
    // Don't block save on push fan-out — notify in background.
    if (notifyUsers) {
      void import('./adminNotification.service')
        .then(({notifySamuhikaContent}) =>
          notifySamuhikaContent({
            kind: 'category',
            id: result.category.code,
            name: result.category.name,
            categoryCode: result.category.code,
            categoryName: result.category.name,
            categoryType: result.category.categoryType as 'EVENT' | 'NORMAL',
            imageUrl: result.category.imageUrl,
            videoUrl: result.category.videoUrl,
            audioUrl: result.category.audioUrl,
          }),
        )
        .catch(err => console.warn('Category create notify failed:', err));
    }
    return res.status(201).json({
      success: true,
      message: notifyUsers
        ? 'Category added. Notifications are sending in the background.'
        : 'Category added.',
      data: result.category,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to add the category.',
    });
  }
});

router.put('/mantra-categories/:code', async (req: Request, res: Response) => {
  try {
    const mantraRepository = (await import('../mantra/mantra.repository')).default;
    const result = await mantraRepository.updateCategory(
      String(req.params.code || ''),
      {
        name: String(req.body?.name || ''),
        categoryType:
          req.body?.categoryType !== undefined
            ? String(req.body?.categoryType || '').toUpperCase() === 'EVENT'
              ? 'EVENT'
              : 'NORMAL'
            : undefined,
        japaList: req.body?.japaList,
        imageUrl: req.body?.imageUrl,
        videoUrl: req.body?.videoUrl,
        audioUrl: req.body?.audioUrl,
      },
    );
    if (result.error || !result.category) {
      const missing = result.error === 'Category not found.';
      return res.status(missing ? 404 : 400).json({
        success: false,
        message: result.error || 'Could not save the category.',
      });
    }
    return res.json({
      success: true,
      message: 'Category updated.',
      data: result.category,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to save the category.',
    });
  }
});

router.delete('/mantra-categories/:code', async (req: Request, res: Response) => {
  try {
    const mantraRepository = (await import('../mantra/mantra.repository')).default;
    const removed = await mantraRepository.deleteCategory(String(req.params.code || ''));
    if (!removed) {
      return res.status(404).json({
        success: false,
        message: 'Category not found.',
      });
    }
    return res.json({
      success: true,
      message: 'Category deleted from the database.',
      data: removed,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete the category.',
    });
  }
});

router.get('/mantras', async (req: Request, res: Response) => {
  try {
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;
    // Admin sees all mantras (active + inactive). Users only get active ones.
    const rows = await mantraRepository.getAllMantras(
      String(req.query.list || ''),
    );
    return res.json({
      success: true,
      data: (rows || []).map((row: any) => mapMantraRow(row)),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load mantras.',
    });
  }
});

router.get('/mantras/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid mantra id.'});
    }
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;
    const row = await mantraRepository.getById(id);
    if (!row) {
      return res.status(404).json({success: false, message: 'Mantra not found.'});
    }
    return res.json({success: true, data: mapMantraRow(row)});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load mantra.',
    });
  }
});

router.post('/mantras', async (req: Request, res: Response) => {
  try {
    const mantraName = String(req.body?.mantraName || req.body?.name || '').trim();
    if (!mantraName) {
      return res.status(400).json({
        success: false,
        message: 'Mantra name is required.',
      });
    }
    const {normalizeMantraCategory, normalizeMantraList} = await import(
      '../mantra/mantraCategories'
    );
    const japaList = normalizeMantraList(req.body?.japaList);
    const categoryCode = normalizeMantraCategory(req.body?.categoryCode);
    if (!japaList || !categoryCode) {
      return res.status(400).json({
        success: false,
        message: 'Choose Samuhika, Antharanga, or Both, and a mantra category.',
      });
    }
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;
    const created = await mantraRepository.create({
      mantraName,
      deityName: req.body?.deityName || req.body?.subtitle,
      sanskritText: req.body?.sanskritText,
      transliteration: req.body?.transliteration,
      defaultJapaCount: positiveCount(req.body?.defaultJapaCount ?? req.body?.target),
      isActive: req.body?.isActive !== false && req.body?.active !== false,
      isFeatured: Boolean(req.body?.isFeatured),
      translations: req.body?.translations,
      japaList,
      categoryCode,
      imageUrl: req.body?.imageUrl,
      videoUrl: req.body?.videoUrl,
      audioUrl: req.body?.audioUrl,
      startsAt: req.body?.startsAt || req.body?.startAt || null,
      deadlineAt: req.body?.deadlineAt || req.body?.deadline || null,
    });
    const mapped = mapMantraRow(created);
    const notifyUsers =
      req.body?.notifyUsers !== false &&
      req.body?.notify !== false &&
      String(req.body?.notifyUsers).toLowerCase() !== 'false';
    // Don't block create on push fan-out — notify in background.
    if (notifyUsers) {
      void (async () => {
        try {
          if (japaList === 'SAMUHIKA' || japaList === 'BOTH') {
            const {notifySamuhikaContent} = await import(
              './adminNotification.service'
            );
            const category = await mantraRepository.getCategoryByCode(
              categoryCode,
            );
            await notifySamuhikaContent({
              kind: 'mantra',
              id: mapped.id,
              name: mapped.name || mantraName,
              categoryCode,
              categoryName: category?.name,
              categoryType:
                String(category?.categoryType || '').toUpperCase() === 'EVENT'
                  ? 'EVENT'
                  : 'NORMAL',
              mantraName: mapped.name || mantraName,
              imageUrl: mapped.imageUrl || category?.imageUrl,
              videoUrl: mapped.videoUrl || category?.videoUrl,
              audioUrl: mapped.audioUrl || category?.audioUrl,
              startsAt: mapped.startsAt,
              deadlineAt: mapped.deadlineAt,
              targetCount: mapped.target,
            });
          } else {
            const {notifyAdminContentCreated} = await import(
              './adminNotification.service'
            );
            await notifyAdminContentCreated({
              kind: 'mantra',
              id: mapped.id,
              name: mapped.name || mantraName,
            });
          }
        } catch (err) {
          console.warn('Mantra create notify failed:', err);
        }
      })();
    }
    return res.status(201).json({
      success: true,
      message: notifyUsers
        ? 'Mantra created successfully. Notifications are sending in the background.'
        : 'Mantra created successfully.',
      data: mapped,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to create mantra.',
    });
  }
});

router.put('/mantras/:id/category', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid mantra id.'});
    }
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;
    const updated = await mantraRepository.setCategory(
      id,
      String(req.body?.categoryCode || ''),
    );
    if (!updated) {
      return res.status(400).json({
        success: false,
        message: 'Choose a mantra category.',
      });
    }
    return res.json({
      success: true,
      message: 'Mantra moved.',
      data: mapMantraRow(updated),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to move mantra.',
    });
  }
});

router.put('/mantras/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid mantra id.'});
    }
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;

    const hasStatusOnly =
      (req.body?.isActive != null || req.body?.active != null) &&
      req.body?.mantraName == null &&
      req.body?.name == null &&
      req.body?.deityName == null &&
      req.body?.subtitle == null &&
      req.body?.sanskritText == null &&
      req.body?.transliteration == null &&
      req.body?.defaultJapaCount == null &&
      req.body?.target == null &&
      req.body?.isFeatured == null &&
      req.body?.translations == null &&
      req.body?.imageUrl == null &&
      req.body?.videoUrl == null &&
      req.body?.audioUrl == null &&
      req.body?.startsAt == null &&
      req.body?.startAt == null &&
      req.body?.deadlineAt == null &&
      req.body?.deadline == null;

    const nextActive =
      req.body?.isActive != null || req.body?.active != null
        ? Boolean(req.body?.isActive ?? req.body?.active)
        : undefined;

    // Status toggle: only flip is_active — never delete the mantra.
    const updated = hasStatusOnly
      ? await mantraRepository.setActive(id, Boolean(nextActive))
      : await mantraRepository.update(id, {
          mantraName: req.body?.mantraName || req.body?.name,
          deityName: req.body?.deityName || req.body?.subtitle,
          sanskritText: req.body?.sanskritText,
          transliteration: req.body?.transliteration,
          defaultJapaCount:
            req.body?.defaultJapaCount != null || req.body?.target != null
              ? positiveCount(req.body?.defaultJapaCount ?? req.body?.target)
              : undefined,
          isActive: nextActive,
          isFeatured:
            req.body?.isFeatured != null
              ? Boolean(req.body.isFeatured)
              : undefined,
          translations: req.body?.translations,
          imageUrl: req.body?.imageUrl,
          videoUrl: req.body?.videoUrl,
          audioUrl: req.body?.audioUrl,
          startsAt:
            req.body?.startsAt !== undefined
              ? req.body.startsAt
              : req.body?.startAt !== undefined
                ? req.body.startAt
                : undefined,
          deadlineAt:
            req.body?.deadlineAt !== undefined
              ? req.body.deadlineAt
              : req.body?.deadline !== undefined
                ? req.body.deadline
                : undefined,
        });
    if (!updated) {
      return res.status(404).json({success: false, message: 'Mantra not found.'});
    }
    return res.json({
      success: true,
      message: hasStatusOnly
        ? nextActive
          ? 'Mantra is now visible to users.'
          : 'Mantra is now hidden from users.'
        : 'Mantra updated successfully.',
      data: mapMantraRow(updated),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update mantra.',
    });
  }
});

router.put('/mantras/:id/deadline', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid mantra id.'});
    }
    const deadlineAt = String(
      req.body?.deadlineAt || req.body?.deadline || '',
    ).trim();
    if (!deadlineAt) {
      return res.status(400).json({
        success: false,
        message: 'Enter a new deadline date/time.',
      });
    }
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;
    const updated = await mantraRepository.setDeadline(id, deadlineAt);
    if (!updated) {
      return res.status(404).json({success: false, message: 'Mantra not found.'});
    }
    const mapped = mapMantraRow(updated);
    const notifyUsers =
      req.body?.notifyUsers !== false &&
      req.body?.notify !== false &&
      String(req.body?.notifyUsers).toLowerCase() !== 'false';
    const deadlineList = String(mapped.japaList || '').toUpperCase();
    if (
      notifyUsers &&
      (deadlineList === 'SAMUHIKA' || deadlineList === 'BOTH')
    ) {
      void (async () => {
        try {
          const {notifySamuhikaContent} = await import(
            './adminNotification.service'
          );
          const category = await mantraRepository.getCategoryByCode(
            mapped.categoryCode,
          );
          await notifySamuhikaContent({
            kind: 'deadline_extended',
            id: mapped.id,
            name: mapped.name,
            categoryCode: mapped.categoryCode,
            categoryName: category?.name,
            categoryType:
              String(category?.categoryType || '').toUpperCase() === 'EVENT'
                ? 'EVENT'
                : 'NORMAL',
            mantraName: mapped.name,
            imageUrl: mapped.imageUrl || category?.imageUrl,
            startsAt: mapped.startsAt,
            deadlineAt: mapped.deadlineAt,
            targetCount: mapped.target,
          });
        } catch (err) {
          console.warn('Deadline extend notify failed:', err);
        }
      })();
    }
    return res.json({
      success: true,
      message: 'Deadline updated.',
      data: mapped,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update deadline.',
    });
  }
});

router.get('/samuhika-analytics/categories', async (_req: Request, res: Response) => {
  try {
    const {listSamuhikaCategories} = await import(
      './samuhikaAnalytics.service'
    );
    const rows = await listSamuhikaCategories();
    return res.json({success: true, data: rows});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load Samuhika categories.',
    });
  }
});

router.get('/samuhika-analytics/mantras', async (req: Request, res: Response) => {
  try {
    const {listSamuhikaMantras} = await import('./samuhikaAnalytics.service');
    const rows = await listSamuhikaMantras(String(req.query.categoryCode || ''));
    return res.json({success: true, data: rows});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load Samuhika mantras.',
    });
  }
});

router.get(
  '/samuhika-analytics/mantras/:id',
  async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const {getSamuhikaMantraAnalytics} = await import(
        './samuhikaAnalytics.service'
      );
      const data = await getSamuhikaMantraAnalytics(id);
      if (!data) {
        return res.status(404).json({
          success: false,
          message: 'Mantra not found.',
        });
      }
      return res.json({success: true, data});
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Unable to load Samuhika analytics.',
      });
    }
  },
);

router.delete('/mantras/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid mantra id.'});
    }
    const mantraRepository = (await import('../mantra/mantra.repository'))
      .default;
    const deleted = await mantraRepository.softDelete(id);
    if (!deleted) {
      return res.status(404).json({success: false, message: 'Mantra not found.'});
    }
    return res.json({
      success: true,
      message: 'Mantra deleted from the database.',
      data: {id: String(deleted.id), name: deleted.mantraName || ''},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete mantra.',
    });
  }
});

const localYmd = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/** Normalize admin date input to YYYY-MM-DD (accepts DD/MM/YYYY too). */
const parseChallengeDate = (raw: unknown): string | null => {
  const value = String(raw || '').trim();
  if (!value) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const parts = value.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (parts) {
    const day = Number(parts[1]);
    const month = Number(parts[2]);
    const year = parts[3];
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return localYmd(parsed);
  }
  return null;
};

const mapChallengeRow = (row: any) => {
  const active = Number(row.isActive) === 1 || row.isActive === true;
  const participants = Number(row.participants || 0);
  const completed = Number(row.completed || 0);
  const avgProgress = Math.round(Number(row.avgProgress || 0));
  return {
    id: String(row.id),
    title: row.title || '',
    detail:
      row.description ||
      (Number(row.targetValue) > 0
        ? `${Number(row.targetValue).toLocaleString('en-IN')} target`
        : ''),
    description: row.description || '',
    challengeType: row.challengeType || 'JAPA_COUNT',
    targetValue: Number(row.targetValue) || 0,
    rewardType: row.rewardType || 'CERTIFICATE',
    rewardName: row.rewardName || '',
    rewardIds: Array.isArray(row.rewardIds)
      ? row.rewardIds.map((id: any) => Number(id)).filter((id: number) => id > 0)
      : [],
    rewardQuantity: Number(row.rewardQuantity) || 1,
    startDate: parseChallengeDate(row.startDate) || row.startDate,
    endDate: parseChallengeDate(row.endDate) || row.endDate,
    status: active ? 'Active' : 'Inactive',
    active,
    participants,
    completed,
    completionRate:
      participants > 0 ? Math.round((completed * 100) / participants) : 0,
    avgProgress,
    progressBuckets: {
      pct0: Number(row.bucket0 || 0),
      pct1to25: Number(row.bucket25 || 0),
      pct26to50: Number(row.bucket50 || 0),
      pct51to75: Number(row.bucket75 || 0),
      pct76to99: Number(row.bucket99 || 0),
      pct100: Number(row.bucket100 || 0),
    },
    translations: parseJsonSafely(row.translations),
  };
};

const parseChallengeRewardIds = (raw: unknown): number[] => {
  if (Array.isArray(raw)) {
    return [
      ...new Set(
        raw.map(item => Number(item) || 0).filter(id => id > 0),
      ),
    ];
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parseChallengeRewardIds(parsed);
      }
    } catch {
      // comma-separated
    }
    return [
      ...new Set(
        raw
          .split(',')
          .map(item => Number(item.trim()) || 0)
          .filter(id => id > 0),
      ),
    ];
  }
  return [];
};

const resolveChallengeRewardLabel = async (rewardIds: number[]) => {
  if (!rewardIds.length) {
    return '';
  }
  try {
    const placeholders = rewardIds.map(() => '?').join(', ');
    const rows = await mysql.query<any[]>(
      `
      SELECT id, name
      FROM challenge_rewards
      WHERE id IN (${placeholders})
      ORDER BY display_order ASC, id ASC
      `,
      rewardIds,
    );
    return (rows || [])
      .map((row: any) => String(row.name || '').trim())
      .filter(Boolean)
      .join(' · ');
  } catch {
    return '';
  }
};

const syncChallengeRewardOptions = async (
  challengeId: number,
  rewardIds: number[],
) => {
  const challengeRepository = (await import('../challenge/challenge.repository'))
    .default;
  return challengeRepository.setRewardIdsForChallenge(challengeId, rewardIds);
};

const challengeProgressPctSql = `
  CASE
    WHEN cp.id IS NULL THEN NULL
    WHEN IFNULL(cp.is_completed, 0) = 1 THEN 100
    WHEN IFNULL(c.target_value, 0) <= 0 THEN 0
    WHEN IFNULL(cp.current_value, 0) >= c.target_value THEN 100
    ELSE CAST(ROUND(100.0 * cp.current_value / c.target_value) AS INTEGER)
  END
`;

router.get('/challenges', async (_req: Request, res: Response) => {
  try {
    const rows = await mysql.query<any[]>(`
      SELECT
        c.id,
        c.title,
        c.description,
        c.challenge_type AS challengeType,
        c.target_value AS targetValue,
        c.reward_type AS rewardType,
        c.reward_name AS rewardName,
        c.reward_quantity AS rewardQuantity,
        c.start_date AS startDate,
        c.end_date AS endDate,
        c.is_active AS isActive,
        c.translations,
        COUNT(cp.id) AS participants,
        SUM(
          CASE
            WHEN cp.id IS NULL THEN 0
            WHEN IFNULL(cp.is_completed, 0) = 1 THEN 1
            WHEN IFNULL(c.target_value, 0) > 0
              AND IFNULL(cp.current_value, 0) >= c.target_value THEN 1
            ELSE 0
          END
        ) AS completed,
        IFNULL(AVG(${challengeProgressPctSql}), 0) AS avgProgress,
        SUM(CASE WHEN ${challengeProgressPctSql} = 0 THEN 1 ELSE 0 END) AS bucket0,
        SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 1 AND 25 THEN 1 ELSE 0 END) AS bucket25,
        SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 26 AND 50 THEN 1 ELSE 0 END) AS bucket50,
        SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 51 AND 75 THEN 1 ELSE 0 END) AS bucket75,
        SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 76 AND 99 THEN 1 ELSE 0 END) AS bucket99,
        SUM(CASE WHEN ${challengeProgressPctSql} >= 100 THEN 1 ELSE 0 END) AS bucket100
      FROM challenges c
      LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id
      GROUP BY
        c.id,
        c.title,
        c.description,
        c.challenge_type,
        c.target_value,
        c.reward_type,
        c.reward_name,
        c.reward_quantity,
        c.start_date,
        c.end_date,
        c.is_active,
        c.translations
      ORDER BY c.id DESC
    `);
    const challengeRepository = (await import('../challenge/challenge.repository'))
      .default;
    const data = await Promise.all(
      (rows || []).map(async row => {
        const mapped = mapChallengeRow(row);
        try {
          mapped.rewardIds = await challengeRepository.getRewardIdsForChallenge(
            Number(mapped.id),
          );
        } catch {
          mapped.rewardIds = [];
        }
        return mapped;
      }),
    );
    return res.json({
      success: true,
      data,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load challenges.',
    });
  }
});

router.post('/challenges', async (req: Request, res: Response) => {
  try {
    const title = String(req.body?.title || req.body?.name || '').trim();
    if (!title) {
      return res.status(400).json({
        success: false,
        message: 'Challenge name is required.',
      });
    }

    const targetValue = positiveCount(req.body?.targetValue ?? req.body?.target);
    const parsedStart = parseChallengeDate(req.body?.startDate);
    const parsedEnd = parseChallengeDate(req.body?.endDate);
    if (String(req.body?.startDate || '').trim() && !parsedStart) {
      return res.status(400).json({
        success: false,
        message: 'Start date must be YYYY-MM-DD or DD/MM/YYYY.',
      });
    }
    if (String(req.body?.endDate || '').trim() && !parsedEnd) {
      return res.status(400).json({
        success: false,
        message: 'End date must be YYYY-MM-DD or DD/MM/YYYY.',
      });
    }
    const startDate = parsedStart || localYmd();
    const endDate =
      parsedEnd ||
      localYmd(new Date(Date.now() + 30 * 86400000));
    if (endDate < startDate) {
      return res.status(400).json({
        success: false,
        message: 'End date must be on or after start date.',
      });
    }
    const description = String(req.body?.description || '').trim() || null;
    const mantraHint = String(req.body?.mantra || '').trim();
    const rewardIds = parseChallengeRewardIds(
      req.body?.rewardIds ?? req.body?.rewardIdList,
    );
    const linkedLabel = await resolveChallengeRewardLabel(rewardIds);
    const rewardName =
      linkedLabel ||
      String(req.body?.rewardName || '').trim() ||
      (mantraHint ? `${mantraHint} Certificate` : 'Certificate');

    const translations =
      typeof req.body?.translations === 'object'
        ? JSON.stringify(req.body.translations)
        : req.body?.translations || null;

    await mysql.query(
      `
      INSERT INTO challenges (
        title,
        description,
        challenge_type,
        target_value,
        reward_type,
        reward_name,
        reward_quantity,
        start_date,
        end_date,
        translations,
        is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `,
      [
        title,
        description,
        String(req.body?.challengeType || 'JAPA_COUNT'),
        targetValue,
        String(req.body?.rewardType || 'CERTIFICATE'),
        rewardName,
        Number(req.body?.rewardQuantity) || 1,
        startDate,
        endDate,
        translations,
      ],
    );

    const created = await mysql.query<any[]>(
      `SELECT
        id,
        title,
        description,
        challenge_type AS challengeType,
        target_value AS targetValue,
        reward_type AS rewardType,
        reward_name AS rewardName,
        reward_quantity AS rewardQuantity,
        start_date AS startDate,
        end_date AS endDate,
        translations,
        is_active AS isActive
      FROM challenges
      ORDER BY id DESC
      LIMIT 1`,
    );

    const mapped = mapChallengeRow(created[0]);
    if (rewardIds.length) {
      mapped.rewardIds = await syncChallengeRewardOptions(
        Number(mapped.id),
        rewardIds,
      );
      mapped.rewardName =
        (await resolveChallengeRewardLabel(mapped.rewardIds)) || mapped.rewardName;
    }
    // Await notify so Render does not cut off the work when the HTTP response ends.
    let notify: any = null;
    try {
      const {notifyAdminContentCreated} = await import(
        './adminNotification.service'
      );
      notify = await notifyAdminContentCreated({
        kind: 'challenge',
        id: mapped.id,
        name: mapped.title || title,
      });
      console.log('Challenge create notify result:', notify);
    } catch (err) {
      console.warn('Challenge create notify failed:', err);
      notify = {
        error: err instanceof Error ? err.message : String(err),
      };
    }
    return res.status(201).json({
      success: true,
      message: 'Challenge created successfully.',
      data: mapped,
      notify,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to create challenge.',
    });
  }
});

router.put('/challenges/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid challenge id.'});
    }

    const existing = await mysql.query<any[]>(`
      SELECT
        id,
        title,
        description,
        challenge_type AS challengeType,
        target_value AS targetValue,
        reward_type AS rewardType,
        reward_name AS rewardName,
        reward_quantity AS rewardQuantity,
        start_date AS startDate,
        end_date AS endDate,
        is_active AS isActive
      FROM challenges
      WHERE id = ?
      LIMIT 1
    `, [id]);

    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Challenge not found.'});
    }

    const current = existing[0];
    const statusRaw = String(req.body?.status || '').trim().toLowerCase();
    let isActive = Number(current.isActive) === 1 ? 1 : 0;

    if (statusRaw === 'active') {
      isActive = 1;
    } else if (statusRaw === 'inactive') {
      isActive = 0;
    } else if (req.body?.isActive !== undefined || req.body?.active !== undefined) {
      const raw = req.body?.isActive !== undefined ? req.body.isActive : req.body.active;
      isActive =
        raw === true || raw === 1 || raw === '1' || String(raw).toLowerCase() === 'true'
          ? 1
          : 0;
    }

    const title =
      String(req.body?.title || req.body?.name || '').trim() ||
      String(current.title || '');
    const description =
      req.body?.description !== undefined
        ? String(req.body.description || '').trim() || null
        : current.description ?? null;

    let targetValue = Number(current.targetValue || 0) || 0;
    if (
      req.body?.targetValue !== undefined ||
      req.body?.target !== undefined
    ) {
      targetValue = positiveCount(req.body?.targetValue ?? req.body?.target);
    }

    let startDate = parseChallengeDate(current.startDate) || String(current.startDate || '');
    let endDate = parseChallengeDate(current.endDate) || String(current.endDate || '');
    if (String(req.body?.startDate || '').trim()) {
      const parsedStart = parseChallengeDate(req.body.startDate);
      if (!parsedStart) {
        return res.status(400).json({
          success: false,
          message: 'Start date must be YYYY-MM-DD or DD/MM/YYYY.',
        });
      }
      startDate = parsedStart;
    }
    if (String(req.body?.endDate || '').trim()) {
      const parsedEnd = parseChallengeDate(req.body.endDate);
      if (!parsedEnd) {
        return res.status(400).json({
          success: false,
          message: 'End date must be YYYY-MM-DD or DD/MM/YYYY.',
        });
      }
      endDate = parsedEnd;
    }
    if (startDate && endDate && endDate < startDate) {
      return res.status(400).json({
        success: false,
        message: 'End date must be on or after start date.',
      });
    }

    const mantraHint = String(req.body?.mantra || '').trim();
    const rewardIdsProvided =
      req.body?.rewardIds !== undefined || req.body?.rewardIdList !== undefined;
    const rewardIds = rewardIdsProvided
      ? parseChallengeRewardIds(req.body?.rewardIds ?? req.body?.rewardIdList)
      : [];
    let rewardName = String(current.rewardName || 'Certificate');
    if (rewardIdsProvided) {
      const linkedLabel = await resolveChallengeRewardLabel(rewardIds);
      rewardName =
        linkedLabel ||
        String(req.body?.rewardName || '').trim() ||
        rewardName;
    } else if (req.body?.rewardName !== undefined) {
      rewardName = String(req.body.rewardName || '').trim() || rewardName;
    } else if (mantraHint) {
      rewardName = `${mantraHint} Certificate`;
    }

    const challengeType =
      String(req.body?.challengeType || current.challengeType || 'JAPA_COUNT').trim() ||
      'JAPA_COUNT';
    const rewardType =
      String(req.body?.rewardType || current.rewardType || 'CERTIFICATE').trim() ||
      'CERTIFICATE';
    const rewardQuantity = Math.max(
      1,
      Number(req.body?.rewardQuantity ?? current.rewardQuantity ?? 1) || 1,
    );

    const translations =
      req.body?.translations !== undefined
        ? typeof req.body.translations === 'object'
          ? JSON.stringify(req.body.translations)
          : req.body.translations || null
        : current.translations;

    await mysql.query(
      `
      UPDATE challenges
      SET
        title = ?,
        description = ?,
        challenge_type = ?,
        target_value = ?,
        reward_type = ?,
        reward_name = ?,
        reward_quantity = ?,
        start_date = ?,
        end_date = ?,
        translations = ?,
        is_active = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        title,
        description,
        challengeType,
        targetValue,
        rewardType,
        rewardName,
        rewardQuantity,
        startDate,
        endDate,
        translations,
        isActive,
        id,
      ],
    );

    if (rewardIdsProvided) {
      await syncChallengeRewardOptions(id, rewardIds);
    }

    const rows = await mysql.query<any[]>(`
      SELECT
        id,
        title,
        description,
        challenge_type AS challengeType,
        target_value AS targetValue,
        reward_type AS rewardType,
        reward_name AS rewardName,
        reward_quantity AS rewardQuantity,
        start_date AS startDate,
        end_date AS endDate,
        translations,
        is_active AS isActive
      FROM challenges
      WHERE id = ?
      LIMIT 1
    `, [id]);

    const mappedUpdate = mapChallengeRow(rows[0]);
    try {
      const challengeRepository = (
        await import('../challenge/challenge.repository')
      ).default;
      mappedUpdate.rewardIds =
        await challengeRepository.getRewardIdsForChallenge(id);
    } catch {
      mappedUpdate.rewardIds = rewardIds;
    }

    return res.json({
      success: true,
      message: 'Challenge updated successfully.',
      data: mappedUpdate,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update challenge.',
    });
  }
});

router.delete('/challenges/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid challenge id.'});
    }
    await mysql.query(`DELETE FROM challenge_participants WHERE challenge_id = ?`, [id]);
    await mysql.query(`DELETE FROM challenges WHERE id = ?`, [id]);
    return res.json({
      success: true,
      message: 'Challenge deleted successfully.',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete challenge.',
    });
  }
});

router.post('/notifications/send', async (req: Request, res: Response) => {
  try {
    const {sendAdminNotification} = await import('./adminNotification.service');
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const rawImage = String(req.body?.imageUrl || '').trim();
    const imageUrl = rawImage
      ? absoluteMediaUrl(req, rawImage) || rawImage
      : undefined;
    const rawVideo = String(req.body?.videoUrl || '').trim();
    const videoUrl = rawVideo
      ? absoluteMediaUrl(req, rawVideo) || rawVideo
      : undefined;
    const rawAudio = String(req.body?.audioUrl || '').trim();
    const audioUrl = rawAudio
      ? absoluteMediaUrl(req, rawAudio) || rawAudio
      : undefined;
    const rawUserIds = Array.isArray(req.body?.userIds)
      ? req.body.userIds
      : [];
    let mediaBundleId = '';
    if (Array.isArray(req.body?.mediaList)) {
      const {saveNotificationMedia} = await import('./notificationTemplates.service');
      mediaBundleId = await saveNotificationMedia(
        req.body.mediaList,
        url => absoluteMediaUrl(req, url) || url,
      );
    }
    const result = await sendAdminNotification({
      title: String(req.body?.title || ''),
      message: String(req.body?.message || ''),
      translations: req.body?.translations,
      targetRaw: String(req.body?.target || req.body?.targetGroup || 'All users'),
      scheduleRaw: String(req.body?.schedule || 'Now'),
      scheduledAt: req.body?.scheduledAt
        ? String(req.body.scheduledAt)
        : undefined,
      testQuery: String(
        req.body?.testQuery ||
          req.body?.targetUser ||
          req.body?.lookup ||
          '',
      ),
      userIds: rawUserIds
        .map((id: any) => Number(id))
        .filter((id: number) => Number.isFinite(id) && id > 0),
      imageUrl: imageUrl || undefined,
      videoUrl: videoUrl || undefined,
      url: req.body?.url || req.body?.link || req.body?.linkUrl || undefined,
      link: req.body?.url || req.body?.link || req.body?.linkUrl || undefined,
      linkLabel:
        String(req.body?.linkLabel || req.body?.linkName || '').trim() ||
        undefined,
      extraData: {
        ...(req.body?.extraData && typeof req.body.extraData === 'object'
          ? req.body.extraData
          : {}),
        ...(audioUrl ? {audioUrl} : {}),
        ...(mediaBundleId ? {mediaBundleId} : {}),
      },
    });
    const status =
      result.mode === 'scheduled' || result.mode === 'sending' ? 202 : 200;
    return res.status(status).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to send notification.',
    });
  }
});

router.post('/notifications/excel-recipients', async (req: Request, res: Response) => {
  const multer = (await import('multer')).default;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {fileSize: 5 * 1024 * 1024},
    fileFilter: (_req, file, cb) => {
      const name = String(file.originalname || '').toLowerCase();
      const mime = String(file.mimetype || '').toLowerCase();
      const ok =
        name.endsWith('.xlsx') ||
        name.endsWith('.csv') ||
        mime.includes('spreadsheet') ||
        mime.includes('excel') ||
        mime === 'text/csv' ||
        mime === 'application/csv' ||
        mime === 'application/octet-stream';
      if (ok) {
        cb(null, true);
        return;
      }
      cb(new Error('Upload an .xlsx or .csv file.'));
    },
  }).single('file');

  upload(req, res, async err => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err?.message || 'Could not read the Excel file.',
      });
    }
    try {
      const file = (req as any).file as
        | {buffer?: Buffer; originalname?: string}
        | undefined;
      if (!file?.buffer) {
        return res.status(400).json({
          success: false,
          message: 'Choose an Excel file with a user_id or phone column.',
        });
      }
      const {matchNotificationExcel} = await import('./notificationExcel.service');
      const result = await matchNotificationExcel(
        file.buffer,
        String(file.originalname || ''),
      );
      return res.json({
        success: true,
        message: `${result.matched.length} user(s) matched. Only these people will get the notification.`,
        data: result,
      });
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Unable to match Excel users.',
      });
    }
  });
});

router.get(
  '/notifications/delivery/:id',
  async (req: Request, res: Response) => {
    try {
      const {getAdminNotificationDelivery} = await import(
        './adminNotification.service'
      );
      const data = await getAdminNotificationDelivery(Number(req.params.id));
      return res.json({success: true, data});
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Unable to load delivery result.',
      });
    }
  },
);

router.post(
  '/notifications/upload-image',
  async (req: Request, res: Response, next) => {
    const {handleNotifyImageUpload, publicNotifyPath} = await import(
      '../../middleware/upload.middleware'
    );
    handleNotifyImageUpload(req, res, async err => {
      if (err) {
        next(err);
        return;
      }
      try {
        const file = (req as any).file as Express.Multer.File | undefined;
        if (!file?.filename) {
          return res.status(400).json({
            success: false,
            message: 'Choose a JPEG, PNG, or WebP image to upload.',
          });
        }

        const {
          deleteLocalUploadQuietly,
          isFirebaseStorageReady,
          uploadFileToFirebase,
        } = await import('../../firebase/firebaseStorage');

        if (isFirebaseStorageReady() && file.path) {
          try {
            const imageUrl = await uploadFileToFirebase({
              localPath: file.path,
              filename: file.filename,
              folder: 'notifications',
              contentType: file.mimetype,
            });
            deleteLocalUploadQuietly(file.path);
            return res.json({
              success: true,
              message: 'Notification image uploaded.',
              data: {
                path: imageUrl,
                imageUrl,
                storage: 'firebase',
              },
            });
          } catch (firebaseError: any) {
            console.warn(
              'Firebase Storage image upload failed; falling back to local URL:',
              firebaseError?.message || firebaseError,
            );
          }
        }

        const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
        const path = publicNotifyPath(file.filename);
        return res.json({
          success: true,
          message: 'Notification image uploaded.',
          data: {
            path,
            imageUrl: absoluteMediaUrl(req, path),
            storage: 'local',
          },
        });
      } catch (error: any) {
        return res.status(500).json({
          success: false,
          message: error?.message || 'Unable to upload notification image.',
        });
      }
    });
  },
);

router.post(
  '/notifications/upload-video',
  async (req: Request, res: Response, next) => {
    const {handleNotifyVideoUpload, publicNotifyPath} = await import(
      '../../middleware/upload.middleware'
    );
    handleNotifyVideoUpload(req, res, async err => {
      if (err) {
        next(err);
        return;
      }
      try {
        const file = (req as any).file as Express.Multer.File | undefined;
        if (!file?.filename) {
          return res.status(400).json({
            success: false,
            message: 'Choose an MP4/MOV/WebM video to upload.',
          });
        }

        const {
          deleteLocalUploadQuietly,
          isFirebaseStorageReady,
          uploadFileToFirebase,
        } = await import('../../firebase/firebaseStorage');

        if (isFirebaseStorageReady() && file.path) {
          try {
            const videoUrl = await uploadFileToFirebase({
              localPath: file.path,
              filename: file.filename,
              folder: 'notifications',
              contentType: file.mimetype,
            });
            deleteLocalUploadQuietly(file.path);
            return res.json({
              success: true,
              message: 'Notification video uploaded.',
              data: {
                path: videoUrl,
                videoUrl,
                storage: 'firebase',
              },
            });
          } catch (firebaseError: any) {
            console.warn(
              'Firebase Storage video upload failed; falling back to local URL:',
              firebaseError?.message || firebaseError,
            );
          }
        }

        const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
        const path = publicNotifyPath(file.filename);
        return res.json({
          success: true,
          message: 'Notification video uploaded.',
          data: {
            path,
            videoUrl: absoluteMediaUrl(req, path),
            storage: 'local',
          },
        });
      } catch (error: any) {
        return res.status(500).json({
          success: false,
          message: error?.message || 'Unable to upload notification video.',
        });
      }
    });
  },
);

router.post(
  '/notifications/upload-audio',
  async (req: Request, res: Response, next) => {
    const {handleNotifyAudioUpload, publicNotifyPath} = await import(
      '../../middleware/upload.middleware'
    );
    handleNotifyAudioUpload(req, res, async err => {
      if (err) {
        next(err);
        return;
      }
      try {
        const file = (req as any).file as Express.Multer.File | undefined;
        if (!file?.filename) {
          return res.status(400).json({
            success: false,
            message: 'Choose an MP3/M4A/AAC/WAV audio file to upload.',
          });
        }

        const {
          deleteLocalUploadQuietly,
          isFirebaseStorageReady,
          uploadFileToFirebase,
        } = await import('../../firebase/firebaseStorage');

        if (isFirebaseStorageReady() && file.path) {
          try {
            const audioUrl = await uploadFileToFirebase({
              localPath: file.path,
              filename: file.filename,
              folder: 'notifications',
              contentType: file.mimetype,
            });
            deleteLocalUploadQuietly(file.path);
            return res.json({
              success: true,
              message: 'Notification audio uploaded.',
              data: {
                path: audioUrl,
                audioUrl,
                storage: 'firebase',
              },
            });
          } catch (firebaseError: any) {
            console.warn(
              'Firebase Storage audio upload failed; falling back to local URL:',
              firebaseError?.message || firebaseError,
            );
          }
        }

        const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
        const path = publicNotifyPath(file.filename);
        return res.json({
          success: true,
          message: 'Notification audio uploaded.',
          data: {
            path,
            audioUrl: absoluteMediaUrl(req, path),
            storage: 'local',
          },
        });
      } catch (error: any) {
        return res.status(500).json({
          success: false,
          message: error?.message || 'Unable to upload notification audio.',
        });
      }
    });
  },
);

router.get('/notifications/analytics', async (req: Request, res: Response) => {
  try {
    const {getNotificationAnalytics} = await import(
      './adminNotification.service'
    );
    const category =
      typeof req.query?.category === 'string'
        ? (req.query.category as string)
        : undefined;
    const data = await getNotificationAnalytics({
      categoryFilter: category,
      page: Number(req.query?.page) || 1,
      limit: Number(req.query?.limit) || 30,
      q: typeof req.query?.q === 'string' ? req.query.q : undefined,
    });
    return res.json({success: true, data});
  } catch (error: any) {
    console.error('getNotificationAnalytics error:', error);
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load notification analytics.',
    });
  }
});

router.get('/annadanam-features', async (_req: Request, res: Response) => {
  try {
    const {listAnnadanamFeatures} = await import('./annadanamFeatures.service');
    const data = await listAnnadanamFeatures();
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load Annadanam features.',
    });
  }
});

router.put('/annadanam-features/:id', async (req: Request, res: Response) => {
  try {
    const {setAnnadanamFeatureActive} = await import(
      './annadanamFeatures.service'
    );
    const active =
      req.body?.active === true ||
      req.body?.active === 1 ||
      req.body?.active === '1' ||
      String(req.body?.status || '').toLowerCase() === 'active';
    const data = await setAnnadanamFeatureActive(String(req.params.id), active);
    return res.json({
      success: true,
      message: 'Annadanam feature updated.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update Annadanam feature.',
    });
  }
});

const resolveDonationUtr = (row: {
  transactionId?: unknown;
  paymentId?: unknown;
  utr?: unknown;
  remarks?: unknown;
}) => {
  const direct = String(
    row.utr || row.transactionId || row.paymentId || '',
  ).trim();
  if (direct) {
    return direct;
  }
  const remarks = String(row.remarks || '');
  const utrMatch = remarks.match(/UTR:\s*([A-Z0-9]+)/i);
  if (utrMatch?.[1]) {
    return utrMatch[1].trim();
  }
  const txnMatch = remarks.match(
    /(?:Txn(?:\s*ID)?|Transaction(?:\s*ID)?):\s*([A-Z0-9]+)/i,
  );
  return txnMatch?.[1]?.trim() || '';
};

const mapHomamEnrollment = (row: any) => {
  const statusRaw = String(row.orderStatus || '').toUpperCase();
  const paymentRaw = String(row.paymentStatus || '').toUpperCase();
  const remarks = String(row.remarks || '');
  const mobileMatch = remarks.match(/Mobile:\s*([^|]+)/i);
  const nameFromRemarks = remarks.match(/Name:\s*([^|]+)/i);

  let stage = 'Pending verification';
  let status: 'Pending' | 'Active' | 'Inactive' = 'Pending';
  if (statusRaw === 'INACTIVE' || statusRaw === 'CANCELLED') {
    stage = 'Inactive';
    status = 'Inactive';
  } else if (
    paymentRaw === 'SUCCESS' ||
    paymentRaw === 'PAID' ||
    statusRaw === 'ACTIVE'
  ) {
    stage = 'Verified';
    status = 'Active';
  }

  return {
    id: String(row.id),
    code: `NH${row.id}`,
    name: row.customerName || nameFromRemarks?.[1]?.trim() || 'Devotee',
    mobile: mobileMatch?.[1]?.trim() || '',
    utr: resolveDonationUtr({
      transactionId: row.paymentId,
      paymentId: row.paymentId,
      remarks,
    }),
    remarks,
    stage,
    status,
    paymentStatus: paymentRaw || 'PENDING',
    orderNumber: row.orderNumber,
    createdAt: row.createdAt,
  };
};

router.get('/homam-enrollments', async (_req: Request, res: Response) => {
  try {
    const rows = await mysql.query<any[]>(`
      SELECT
        o.id,
        o.order_number AS orderNumber,
        o.payment_status AS paymentStatus,
        o.order_status AS orderStatus,
        o.payment_id AS paymentId,
        o.remarks,
        o.created_at AS createdAt,
        IFNULL(u.full_name, 'Devotee') AS customerName
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      WHERE o.order_type = 'NITHYA_HOMAM'
      ORDER BY o.id DESC
    `);
    return res.json({
      success: true,
      data: (rows || []).map(mapHomamEnrollment),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load Homam enrollments.',
    });
  }
});

router.put('/homam-enrollments/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid enrollment id.'});
    }
    const existing = await mysql.query<any[]>(`
      SELECT id FROM orders
      WHERE id = ? AND order_type = 'NITHYA_HOMAM'
      LIMIT 1
    `, [id]);
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Enrollment not found.'});
    }

    const action = String(req.body?.action || '').toLowerCase();
    const statusRaw = String(req.body?.status || '').toLowerCase();
    const verify =
      action === 'verify' ||
      statusRaw === 'active' ||
      req.body?.active === true ||
      req.body?.active === 1 ||
      req.body?.active === '1';
    const reject =
      action === 'reject' ||
      statusRaw === 'inactive' ||
      req.body?.active === false ||
      req.body?.active === 0 ||
      req.body?.active === '0';

    if (verify) {
      await mysql.query(
        `
        UPDATE orders
        SET
          payment_status = 'SUCCESS',
          order_status = 'ACTIVE',
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        `,
        [id],
      );
    } else if (reject) {
      await mysql.query(
        `
        UPDATE orders
        SET
          payment_status = 'FAILED',
          order_status = 'INACTIVE',
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        `,
        [id],
      );
    } else {
      return res.status(400).json({
        success: false,
        message: 'Use action verify or reject.',
      });
    }

    const rows = await mysql.query<any[]>(`
      SELECT
        o.id,
        o.order_number AS orderNumber,
        o.payment_status AS paymentStatus,
        o.order_status AS orderStatus,
        o.remarks,
        o.created_at AS createdAt,
        IFNULL(u.full_name, 'Devotee') AS customerName
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      WHERE o.id = ?
      LIMIT 1
    `, [id]);

    return res.json({
      success: true,
      message: verify
        ? 'Payment verified. Enrollment is now active.'
        : 'Enrollment marked inactive / payment rejected.',
      data: mapHomamEnrollment(rows?.[0] || {}),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update enrollment.',
    });
  }
});

const toAdminBaanalingamStatus = (raw: string) => {
  const value = String(raw || '').toUpperCase();
  if (value === 'COMPLETED' || value === 'DELIVERED') {
    return 'Delivered';
  }
  if (value === 'APPROVED' || value === 'SENT') {
    return 'Sent';
  }
  return 'Pending';
};

const fromAdminBaanalingamStatus = (raw: string) => {
  const value = String(raw || '').toLowerCase();
  if (value === 'delivered') {
    return 'COMPLETED';
  }
  if (value === 'sent') {
    return 'APPROVED';
  }
  return 'PENDING';
};

const mapBaanalingamRow = (row: any) => ({
  id: String(row.id),
  code: `BP${row.id}`,
  name: row.customerName || row.fullName || 'Devotee',
  status: toAdminBaanalingamStatus(row.requestStatus),
  requestStatus: row.requestStatus,
  mobile: row.mobile || '',
  createdAt: row.createdAt,
});

router.get('/baanalingam', async (_req: Request, res: Response) => {
  try {
    const banaLingamService = (await import('../banaLingam/banaLingam.service'))
      .default;
    const rows = await banaLingamService.listAll();
    return res.json({
      success: true,
      data: (rows || []).map(mapBaanalingamRow),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load Baanalingam applications.',
    });
  }
});

router.put('/baanalingam/:id/status', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid id.'});
    }
    const nextStatus = fromAdminBaanalingamStatus(
      String(req.body?.status || ''),
    ) as any;
    const banaLingamService = (await import('../banaLingam/banaLingam.service'))
      .default;
    await banaLingamService.updateStatus(id, nextStatus);
    const row = await banaLingamService.getById(id);
    return res.json({
      success: true,
      message: 'Baanalingam status updated.',
      data: mapBaanalingamRow({
        ...row,
        customerName: row.fullName,
      }),
    });
  } catch (error: any) {
    return res.status(error?.message?.includes('not found') ? 404 : 500).json({
      success: false,
      message: error?.message || 'Unable to update Baanalingam status.',
    });
  }
});

router.get('/banners', async (_req: Request, res: Response) => {
  try {
    const {listBanners} = await import('./banner.service');
    const data = await listBanners(false);
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load banners.',
    });
  }
});

router.post('/banners', async (req: Request, res: Response) => {
  try {
    const {createBanner} = await import('./banner.service');
    const data = await createBanner({
      title: String(req.body?.title || ''),
      subtitle: req.body?.subtitle,
      module: req.body?.module || req.body?.moduleName,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      videoUrl: req.body?.videoUrl,
      audioUrl: req.body?.audioUrl,
      linkUrl: req.body?.linkUrl,
      linkLabel: req.body?.linkLabel || req.body?.linkName,
      buttonText: req.body?.buttonText,
      status: req.body?.status || 'Active',
      startsAt: req.body?.startsAt,
      expiresAt: req.body?.expiresAt,
      translations: req.body?.translations,
    });
    // Notifying every user (inbox row + push per user) can take a long time on
    // a large user base. Run it in the background so admin's "Saving..." ends
    // as soon as the banner is saved.
    // Admin can turn this off with `sendNotification: false` (older app
    // versions don't send the field, so they keep notifying).
    const rawSendNotification = req.body?.sendNotification;
    const shouldNotifyBanner = !(
      rawSendNotification === false ||
      String(rawSendNotification).toLowerCase() === 'false' ||
      String(rawSendNotification) === '0'
    );
    const bannerNotifyId = data?.id;
    const bannerNotifyName = String(
      data?.title || req.body?.title || 'Home update',
    );
    if (shouldNotifyBanner) void (async () => {
      try {
        const {notifyAdminContentCreated} = await import(
          './adminNotification.service'
        );
        await notifyAdminContentCreated({
          kind: 'banner',
          id: bannerNotifyId,
          name: bannerNotifyName,
        });
      } catch (err) {
        console.warn('Banner create notify failed:', err);
      }
    })();
    return res.status(201).json({
      success: true,
      message: 'Banner created.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to create banner.',
    });
  }
});

router.put('/banners/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid banner id.'});
    }
    const {updateBanner} = await import('./banner.service');
    const data = await updateBanner(id, {
      title: req.body?.title,
      subtitle: req.body?.subtitle,
      module: req.body?.module || req.body?.moduleName,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      videoUrl: req.body?.videoUrl,
      audioUrl: req.body?.audioUrl,
      linkUrl: req.body?.linkUrl,
      linkLabel: req.body?.linkLabel || req.body?.linkName,
      buttonText: req.body?.buttonText,
      status: req.body?.status,
      startsAt: req.body?.startsAt,
      expiresAt: req.body?.expiresAt,
      translations: req.body?.translations,
    });
    return res.json({
      success: true,
      message: 'Banner updated.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update banner.',
    });
  }
});

router.delete('/banners/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid banner id.'});
    }
    const {deleteBanner} = await import('./banner.service');
    await deleteBanner(id);
    return res.json({
      success: true,
      message: 'Banner deleted.',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete banner.',
    });
  }
});

const toAdminOrderStatus = (raw: string) => {
  const value = String(raw || '').toUpperCase();
  if (value === 'DELIVERED') {
    return 'Delivered';
  }
  if (value === 'SHIPPED') {
    return 'Shipped';
  }
  if (value === 'PACKING') {
    return 'Packing';
  }
  if (value === 'CONFIRMED' || value === 'PROCESSING' || value === 'READY') {
    return 'Confirmed';
  }
  if (value === 'SANKALP_TAKEN') {
    return 'Sankalp Taken';
  }
  if (value === 'CALLED_TALKED' || value === 'CALLED_DEVOTEE') {
    return 'Called Devotee';
  }
  if (value === 'CANCELLED' || value === 'CANCELED') {
    return 'Cancelled';
  }
  if (value === 'UNDER_REVIEW' || value === 'PENDING') {
    return 'Under Review';
  }
  return 'Under Review';
};

const fromAdminOrderStatus = (raw: string) => {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'delivered') {
    return 'DELIVERED';
  }
  if (value === 'shipped') {
    return 'SHIPPED';
  }
  if (value === 'packing') {
    return 'PACKING';
  }
  if (
    value === 'confirmed' ||
    value === 'confirm' ||
    value === 'order confirmation' ||
    value === 'processing' ||
    value === 'ready'
  ) {
    return 'CONFIRMED';
  }
  if (
    value === 'sankalp taken' ||
    value === 'sankalp_taken' ||
    value === 'sankalp taken by devotee' ||
    value === 'sankalp'
  ) {
    return 'SANKALP_TAKEN';
  }
  if (
    value === 'called devotee' ||
    value === 'called_talked' ||
    value === 'called_devotee' ||
    value === 'called and talked with devotee' ||
    value === 'called'
  ) {
    return 'CALLED_TALKED';
  }
  if (value === 'under review' || value === 'under_review' || value === 'pending') {
    return 'UNDER_REVIEW';
  }
  if (value === 'cancelled' || value === 'canceled') {
    return 'CANCELLED';
  }
  return 'CONFIRMED';
};

const userFacingOrderStatusLabel = (dbStatus: string) => {
  const value = String(dbStatus || '').toUpperCase();
  if (value === 'DELIVERED') return 'Delivered';
  if (value === 'SHIPPED') return 'Shipped';
  if (value === 'PACKING') return 'Packing';
  if (value === 'CONFIRMED' || value === 'PROCESSING' || value === 'READY') {
    return 'Order Confirmed';
  }
  if (value === 'SANKALP_TAKEN') return 'Sankalp taken by devotee';
  if (value === 'CALLED_TALKED' || value === 'CALLED_DEVOTEE') {
    return 'Called and talked with devotee';
  }
  if (value === 'CANCELLED' || value === 'CANCELED') return 'Cancelled';
  if (value === 'UNDER_REVIEW' || value === 'PENDING') return 'Under Review';
  return toAdminOrderStatus(dbStatus);
};

const notifyUserOrderStatus = async (input: {
  orderId: number | string;
  userId?: number | string | null;
  orderNo?: string | null;
  product?: string | null;
  orderType?: string | null;
  remarks?: string | null;
  dbStatus: string;
  courierAwb?: string | null;
  courierTrackingUrl?: string | null;
}) => {
  const userId = Number(input.userId || 0);
  if (!userId) {
    return;
  }
  const orderId = Number(input.orderId || 0);
  const orderNo = String(input.orderNo || `#${orderId}`).trim() || `#${orderId}`;
  const product = String(input.product || 'your order').trim() || 'your order';
  const dbStatus = String(input.dbStatus || '').toUpperCase();
  const label = userFacingOrderStatusLabel(dbStatus);
  const awb = String(input.courierAwb || '').trim();
  const trackingUrl = String(input.courierTrackingUrl || '').trim();

  let title = `Order ${orderNo} update`;
  let message = `Your order ${orderNo} (${product}) is now: ${label}.`;
  let imageUrl: string | undefined;
  let videoUrl: string | undefined;
  let shippedKind: string | undefined;
  let translations: Record<string, {title: string; message: string}> | undefined;

  if (dbStatus === 'SHIPPED') {
    const {getShippedNotifyContent, appendShippedTracking} = await import(
      './shippedNotifyContent'
    );
    const baseShipped = getShippedNotifyContent({
      orderType: input.orderType,
      orderNo,
      product,
      remarks: input.remarks,
    });
    let customProduct: {
      shippedNotifyTitle?: string;
      shippedNotifyMessage?: string;
      shippedNotifyImageUrl?: string;
      shippedNotifyVideoUrl?: string;
    } | null = null;
    try {
      const {findSevaHubProductByTitle} = await import(
        './sevaHubCategories.service'
      );
      customProduct = await findSevaHubProductByTitle(product);
    } catch {
      customProduct = null;
    }
    const customTitle = String(customProduct?.shippedNotifyTitle || '').trim();
    const customMessage = String(
      customProduct?.shippedNotifyMessage || '',
    ).trim();
    const customImage = String(
      customProduct?.shippedNotifyImageUrl || '',
    ).trim();
    const customVideo = String(
      customProduct?.shippedNotifyVideoUrl || '',
    ).trim();
    const hasCustomCopy = Boolean(customTitle || customMessage);
    const mergedShipped = {
      ...baseShipped,
      title: customTitle || baseShipped.title,
      message: customMessage || baseShipped.message,
      imageUrl: customImage || baseShipped.imageUrl,
      videoUrl: customVideo || baseShipped.videoUrl,
      ...(hasCustomCopy ? {translations: undefined} : {}),
    };
    const shipped = appendShippedTracking(mergedShipped, awb, trackingUrl);
    title = shipped.title;
    message = shipped.message;
    imageUrl = String(shipped.imageUrl || '').trim() || undefined;
    videoUrl = String(shipped.videoUrl || '').trim() || undefined;
    shippedKind = shipped.kind;
    if (shipped.translations && Object.keys(shipped.translations).length) {
      translations = shipped.translations;
    }
  }

  try {
    const {deliverAdminNotification, nowIstStamp} = await import(
      './adminNotification.service'
    );
    let queueId = 0;
    const now = nowIstStamp();
    try {
      const q = await mysql.query<any>(
        `INSERT INTO admin_notification_queue (
          title, message, target_group, category, action_type, send_at, status, recipient_count, created_at
        ) VALUES (?, ?, 'selected_users', 'specific', 'ORDER_STATUS', ?, 'SENDING', 1, ?)`,
        [title, message, now, now],
      );
      queueId = Number((q as any)?.insertId ?? (q as any)?.id ?? 0);
    } catch (qErr) {
      console.warn('Order status queue insert failed', qErr);
    }

    const delivered = await deliverAdminNotification({
      title,
      message,
      target: 'selected_users',
      userIds: [userId],
      actionType: 'ORDER_STATUS',
      actionId: orderId > 0 ? orderId : null,
      imageUrl,
      videoUrl,
      ...(translations ? {translations} : {}),
      extraData: {
        screen: 'OrderDetails',
        orderId: orderId > 0 ? orderId : undefined,
        orderStatus: dbStatus,
        ...(awb ? {courierAwb: awb, awbNumber: awb} : {}),
        ...(trackingUrl ? {courierTrackingUrl: trackingUrl, trackingUrl} : {}),
        ...(shippedKind ? {shippedKind} : {}),
        ...(imageUrl ? {imageUrl} : {}),
        ...(videoUrl ? {videoUrl} : {}),
        ...(queueId ? {broadcastId: queueId, queuedId: queueId} : {}),
      },
      bypassHours: true,
    });

    if (queueId) {
      await mysql.query(
        `UPDATE admin_notification_queue SET status = 'SENT', recipient_count = ?, processed_at = ? WHERE id = ?`,
        [delivered.recipientCount || 1, now, queueId],
      ).catch(() => {});
    }
  } catch (err) {
    console.warn('Order status notify failed', err);
  }
};

/** Reward orders are earned from a challenge or a japa milestone, not purchased. */
const isRewardOrder = (row: any) => {
  const source = String(row.orderSource || '').toUpperCase();
  const type = String(row.orderType || '').toUpperCase();
  const number = String(row.orderNumber || '')
    .replace(/^#/, '')
    .toUpperCase();
  const remarks = String(row.remarks || '').toLowerCase();
  if (source === 'CHALLENGE' || source === 'MILESTONE') {
    return true;
  }
  const rewardPrefixes = [
    'RW',
    'RM',
    'TM',
    'PM',
    'SW',
    'KM',
    'SM',
    'GA',
    'YA',
    'MSC',
    'MS',
  ];
  if (rewardPrefixes.some(p => number.startsWith(p))) {
    return true;
  }
  if (
    remarks.includes('challenge reward') ||
    remarks.includes('milestone reward') ||
    remarks.includes('relative reward')
  ) {
    return true;
  }
  return type === 'SPIRITUAL_PRODUCT' && source !== 'ADMIN_GIFT' && source !== 'PURCHASE';
};

const isNormalBaanalingamOrder = (row: any) => {
  if (isRewardOrder(row)) {
    return false;
  }
  const type = String(row.orderType || '').toUpperCase();
  const item = String(row.itemName || '').toLowerCase();
  const number = String(row.orderNumber || '').toUpperCase();
  return (
    type === 'BANA_LINGAM' ||
    type === 'RAMAKOTI_BOOKS' ||
    type === 'HOMA_BHASMA' ||
    type === 'BIRAVA_PENDANT' ||
    type === 'SHIVAKOTI_BOOKS' ||
    type === 'GOU_MAYA_BHASMA' ||
    type === 'YANTRAS' ||
    type === 'TEMPLE_PRATHISTA_YANTRA' ||
    number.startsWith('BL-') ||
    number.startsWith('RK') ||
    number.startsWith('HB') ||
    number.startsWith('BP') ||
    number.startsWith('SK') ||
    number.startsWith('PB') ||
    number.startsWith('GM') ||
    number.startsWith('YT') ||
    number.startsWith('TPY') ||
    item.includes('baanalingam') ||
    item.includes('banalingam') ||
    item.includes('ramakoti') ||
    item.includes('homa bhasma') ||
    item.includes('birava') ||
    item.includes('shivakoti') ||
    item.includes('siva koti') ||
    item.includes('sivakoti') ||
    item.includes('gou maya') ||
    item.includes('pooja bhasmam') ||
    item.includes('pooja bhasma') ||
    item.includes('yantra')
  );
};

/** Format an instant as Asia/Kolkata wall clock without seconds. */
const formatIstWallNoSeconds = (date: Date): string => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find(part => part.type === type)?.value || '00';
  let hour = get('hour');
  if (hour === '24') {
    hour = '00';
  }
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}`;
};

/**
 * Order timestamps from Render Postgres are UTC. Convert once to IST wall
 * (YYYY-MM-DD HH:mm) so admin UI does not show 12:xx for a 17:xx IST order.
 */
const cleanTimestamp = (raw: any): string | null => {
  if (raw == null || raw === '') {
    return null;
  }
  if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return formatIstWallNoSeconds(raw);
  }
  const str = String(raw).trim();
  if (!str) {
    return null;
  }
  // Already tagged IST — keep wall clock, drop seconds.
  if (/\+05:30$/.test(str)) {
    const m = str.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    return m ? `${m[1]} ${m[2]}` : str.replace('T', ' ').slice(0, 16);
  }
  // Explicit UTC / offset → convert to IST.
  if (/Z$/i.test(str) || /[+-]\d{2}:\d{2}$/.test(str)) {
    const ms = Date.parse(str.includes(' ') ? str.replace(' ', 'T') : str);
    if (Number.isFinite(ms)) {
      return formatIstWallNoSeconds(new Date(ms));
    }
  }
  // Naive "YYYY-MM-DD HH:mm[:ss]" from DB = UTC wall on Render.
  const naive = str.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/,
  );
  if (naive) {
    const sec = naive[3] || '00';
    const ms = Date.parse(`${naive[1]}T${naive[2]}:${sec}Z`);
    if (Number.isFinite(ms)) {
      return formatIstWallNoSeconds(new Date(ms));
    }
    return `${naive[1]} ${naive[2]}`;
  }
  return str.replace(/\.\d+.*$/, '').replace('T', ' ').slice(0, 16) || null;
};

/** Admin timeline: every status change with when it was set. */
const loadOrderStatusHistory = async (
  orderId: number,
): Promise<Array<{status: string; statusCode: string; at: string}>> => {
  try {
    const orderRepository = (await import('../orders/order.repository'))
      .default;
    await orderRepository.ensureStatusEventsTable();
    const rows = await mysql.query<any[]>(
      `
      SELECT status, created_at AS createdAt
      FROM order_status_events
      WHERE order_id = ?
      ORDER BY id ASC
      `,
      [orderId],
    );
    return (rows || []).map(row => {
      const code = String(row.status || '')
        .trim()
        .toUpperCase();
      return {
        statusCode: code,
        status: toAdminOrderStatus(code),
        at: cleanTimestamp(row.createdAt) || '',
      };
    });
  } catch {
    return [];
  }
};

const attachStatusHistoryToOrders = async (
  orders: any[],
): Promise<any[]> => {
  const ids = orders
    .map(o => Number(o?.id || 0))
    .filter(id => id > 0);
  if (!ids.length) {
    return orders;
  }
  try {
    const orderRepository = (await import('../orders/order.repository'))
      .default;
    await orderRepository.ensureStatusEventsTable();
    const placeholders = ids.map(() => '?').join(',');
    const rows = await mysql.query<any[]>(
      `
      SELECT order_id AS orderId, status, created_at AS createdAt
      FROM order_status_events
      WHERE order_id IN (${placeholders})
      ORDER BY id ASC
      `,
      ids,
    );
    const byOrder: Record<
      number,
      Array<{status: string; statusCode: string; at: string}>
    > = {};
    for (const row of rows || []) {
      const oid = Number(row.orderId || 0);
      if (!oid) {
        continue;
      }
      const code = String(row.status || '')
        .trim()
        .toUpperCase();
      if (!byOrder[oid]) {
        byOrder[oid] = [];
      }
      byOrder[oid].push({
        statusCode: code,
        status: toAdminOrderStatus(code),
        at: cleanTimestamp(row.createdAt) || '',
      });
    }
    return orders.map(o => ({
      ...o,
      statusHistory: byOrder[Number(o.id)] || [],
    }));
  } catch {
    return orders.map(o => ({...o, statusHistory: []}));
  }
};

const mapOrderRow = (row: any) => {
  const orderNo = String(row.orderNumber || `#${row.id}`);
  const rewardName = String(
    row.rewardName || row.claimRewardName || row.itemName || '',
  ).trim();
  const country = String(
    row.customerMobileCode || row.mobileCountryCode || '',
  ).replace(/\D/g, '');
  const mobile = String(
    row.customerMobile || row.mobileNumber || row.claimMobile || '',
  ).replace(/\D/g, '');
  return {
    id: String(row.id),
    orderNo: orderNo.startsWith('#') ? orderNo : `#${orderNo}`,
    // Admin-only running count for this item (Item #1, #2…). Not shown to devotees.
    itemSequence: Number(row.itemSequence || row.item_sequence || 0) || null,
    product: row.itemName || 'Item',
    customer: row.customerName || 'Devotee',
    status: toAdminOrderStatus(row.orderStatus),
    orderStatus: row.orderStatus,
    paymentStatus: row.paymentStatus,
    quantity: Number(row.quantity) || 1,
    remarks: row.remarks || '',
    adminNote: row.adminNote != null ? String(row.adminNote) : '',
    adminNoteAt: cleanTimestamp(row.adminNoteAt) || '',
    cancelReason: row.cancelReason || '',
    cancelledBy: row.cancelledBy || '',
    createdAt: cleanTimestamp(row.createdAt),
    orderType: row.orderType || '',
    orderSource: row.orderSource || '',
    rewardName,
    customerMobile:
      country && mobile
        ? `+${country} ${mobile}`
        : mobile || String(row.claimMobile || '').trim() || '',
    mobileCountryCode: country,
    mobileNumber: mobile,
    userId: Number(row.userId || row.user_id || 0) || null,
    userCode: String(
      row.userCode || (row.userId ? `BPJS${String(row.userId).padStart(2, '0')}` : ''),
    ).trim(),
    deletedFromOrders: Boolean(
      row.deletedFromOrders || row.deleted_from_orders,
    ),
    userReceived: Boolean(row.userReceived || row.user_received),
    userReceivedAt: cleanTimestamp(row.userReceivedAt || row.user_received_at) || '',
    courierAwb: String(row.courierAwb || row.courier_awb || '').trim(),
    courierName: String(row.courierName || row.courier_name || '').trim(),
    courierStatus: String(row.courierStatus || row.courier_status || '').trim(),
    courierTrackingUrl: String(
      row.courierTrackingUrl || row.courier_tracking_url || '',
    ).trim(),
    outDtdcPlatformId: Number(row.outDtdcPlatformId || row.out_dtdc_platform_id || 0) || null,
    outDtdcPlatformName: String(
      row.outDtdcPlatformName || row.out_dtdc_platform_name || '',
    ).trim(),
    outDtdcTrackId: String(
      row.outDtdcTrackId || row.out_dtdc_track_id || '',
    ).trim(),
    shippingChannel: (() => {
      const raw = String(
        row.shippingChannel || row.shipping_channel || '',
      )
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_');
      if (raw === 'DTDC') {
        return 'DTDC';
      }
      if (raw === 'OUT_OF_DTDC' || raw === 'OUTSIDE_DTDC' || raw === 'NON_DTDC') {
        return 'OUT_OF_DTDC';
      }
      // Legacy: AWB already booked counts as DTDC.
      if (String(row.courierAwb || row.courier_awb || '').trim()) {
        return 'DTDC';
      }
      return '';
    })(),
    courierBookedAt:
      cleanTimestamp(row.courierBookedAt || row.courier_booked_at) || '',
    courierLastSyncedAt:
      cleanTimestamp(row.courierLastSyncedAt || row.courier_last_synced_at) ||
      '',
    courierError: String(row.courierError || row.courier_error || '').trim(),
    courierRawStatus: String(
      row.courierRawStatus || row.courier_raw_status || '',
    ).trim(),
    orderGroup: isRewardOrder(row)
      ? 'reward'
      : isNormalBaanalingamOrder(row)
        ? 'normal'
        : 'other',
  };
};

const parseRemarkLine = (remarks: string, label: string) => {
  // Prefer the last match so a later edit (often appended) wins over stale
  // pipe-separated values from the original checkout remarks.
  const matches = String(remarks || '')
    .split(/\r?\n|\s*\|\s*/)
    .map(line => line.trim())
    .filter(line => line.toLowerCase().startsWith(`${label.toLowerCase()}:`));
  if (!matches.length) {
    return '';
  }
  const match = matches[matches.length - 1];
  return match.slice(label.length + 1).trim();
};

/** Parse city/state/PIN from AddAddress-style "street, city, state, 600001" text. */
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

/** Drop trailing city / state / PIN that are already stored as separate fields. */
const stripTrailingGeoFromAddress = (
  address: string,
  city: string,
  state: string,
  pin: string,
) => {
  let s = String(address || '').trim().replace(/,+\s*$/, '');
  const dropOnce = (value: string) => {
    const v = String(value || '').trim();
    if (!v || v.length < 2) {
      return;
    }
    const esc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const next = s
      .replace(new RegExp(`(?:,\\s*)+${esc}\\s*$`, 'i'), '')
      .trim()
      .replace(/,+\s*$/, '');
    if (next !== s) {
      s = next;
    }
  };
  dropOnce(pin);
  dropOnce(state);
  // City may appear twice (e.g. "karim Nagar, Karim Nagar").
  dropOnce(city);
  dropOnce(city);
  return s.replace(/,\s*,/g, ',').trim();
};

export const mapOrderDetail = (row: any) => {
  const base = mapOrderRow(row);
  const remarks = String(row.remarks || '');
  const deliveryName =
    parseRemarkLine(remarks, 'Name') ||
    row.claimFullName ||
    row.banaFullName ||
    row.customerName ||
    '';
  const deliveryMobile =
    parseRemarkLine(remarks, 'Mobile') ||
    row.claimMobile ||
    row.banaMobile ||
    row.customerMobile ||
    '';
  const rawDeliveryAddress =
    parseRemarkLine(remarks, 'Address') ||
    row.claimAddress ||
    row.banaAddress ||
    '';
  // Never fall back to profile city/state (those defaulted to Hyderabad/Telangana).
  const fromAddress = parseAddressParts(rawDeliveryAddress);
  const deliveryCity =
    parseRemarkLine(remarks, 'City') ||
    row.claimCity ||
    row.banaCityName ||
    fromAddress.city ||
    row.profileCityName ||
    '';
  const deliveryState =
    parseRemarkLine(remarks, 'State') ||
    row.claimState ||
    row.banaStateName ||
    fromAddress.state ||
    row.profileStateName ||
    '';
  const banaPin = String(row.banaPostalCode || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  const profilePin = String(row.profilePostalCode || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  const deliveryPin =
    parseRemarkLine(remarks, 'PIN') ||
    parseRemarkLine(remarks, 'PIN Code') ||
    row.claimPinCode ||
    (banaPin && banaPin !== '000000' ? banaPin : '') ||
    fromAddress.pinCode ||
    (profilePin && profilePin !== '000000' ? profilePin : '') ||
    '';
  // Street line only — drop trailing city/state/PIN already shown as fields
  // (checkout often dumps the full one-line address into Address).
  const deliveryAddress = stripTrailingGeoFromAddress(
    rawDeliveryAddress,
    deliveryCity,
    deliveryState,
    deliveryPin,
  );
  // Region is optional locality only — never fall back to profile.region when
  // that column was misused to store the full street address.
  const remarkRegion = parseRemarkLine(remarks, 'Region');
  const deliveryRegion =
    remarkRegion &&
    remarkRegion.toLowerCase() !== deliveryAddress.toLowerCase() &&
    !deliveryAddress.toLowerCase().includes(remarkRegion.toLowerCase()) &&
    remarkRegion.toLowerCase() !== deliveryCity.toLowerCase()
      ? remarkRegion
      : '';
  const email =
    parseRemarkLine(remarks, 'Email') || row.banaEmail || row.customerEmail || '';
  const mobile = [row.customerMobileCode, row.customerMobile]
    .filter(Boolean)
    .join(' ')
    .trim() || deliveryMobile;

  return {
    ...base,
    orderType: row.orderType || '',
    orderSource: row.orderSource || '',
    paymentId: row.paymentId || null,
    updatedAt: cleanTimestamp(row.updatedAt),
    customerEmail: email,
    customerMobile: mobile,
    userId: row.userId ? String(row.userId) : null,
    delivery: {
      fullName: deliveryName,
      mobile: deliveryMobile || mobile,
      alternateMobile:
        parseRemarkLine(remarks, 'Alternate Mobile') ||
        parseRemarkLine(remarks, 'Alternative Number') ||
        parseRemarkLine(remarks, 'Alternative Mobile') ||
        parseRemarkLine(remarks, 'Alternate Number'),
      email,
      address: deliveryAddress,
      city: deliveryCity,
      state: deliveryState,
      pinCode: deliveryPin,
      region: deliveryRegion,
      gothram: row.banaGothram || '',
      nakshatram: row.banaNakshatram || '',
    },
    challengeId: row.claimChallengeId || null,
    rewardName: row.claimRewardName || null,
  };
};

export const orderDetailSelect = `
  SELECT
    o.id,
    o.user_id AS userId,
    o.order_number AS orderNumber,
    o.order_type AS orderType,
    o.order_source AS orderSource,
    o.item_name AS itemName,
    o.quantity,
    o.item_sequence AS itemSequence,
    o.payment_id AS paymentId,
    o.payment_status AS paymentStatus,
    o.order_status AS orderStatus,
    o.remarks,
    o.cancel_reason AS cancelReason,
    o.cancelled_by AS cancelledBy,
    COALESCE(o.user_received, 0) AS userReceived,
    o.user_received_at AS userReceivedAt,
    o.courier_awb AS courierAwb,
    o.courier_name AS courierName,
    o.courier_status AS courierStatus,
    o.courier_tracking_url AS courierTrackingUrl,
    o.courier_booked_at AS courierBookedAt,
    o.courier_last_synced_at AS courierLastSyncedAt,
    o.courier_error AS courierError,
    o.courier_raw_status AS courierRawStatus,
    o.shipping_channel AS shippingChannel,
    o.out_dtdc_platform_id AS outDtdcPlatformId,
    o.out_dtdc_platform_name AS outDtdcPlatformName,
    o.out_dtdc_track_id AS outDtdcTrackId,
    o.created_at AS createdAt,
    o.updated_at AS updatedAt,
    IFNULL(u.full_name, 'Devotee') AS customerName,
    u.email AS customerEmail,
    u.mobile_country_code AS customerMobileCode,
    u.mobile_number AS customerMobile,
    u.postal_code AS profilePostalCode,
    u.region AS profileRegion,
    s.name AS profileStateName,
    ci.name AS profileCityName,
    crc.challenge_id AS claimChallengeId,
    crc.reward_name AS claimRewardName,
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
    bl.gothram AS banaGothram,
    bl.nakshatram AS banaNakshatram,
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

export const ensureOrderCancelColumns = async () => {
  const alters = [
    'ALTER TABLE orders ADD COLUMN cancel_reason TEXT NULL',
    'ALTER TABLE orders ADD COLUMN cancelled_by TEXT NULL',
    'ALTER TABLE orders ADD COLUMN admin_note TEXT NULL',
    'ALTER TABLE orders ADD COLUMN admin_note_at TEXT NULL',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
    } catch {
      // Column already exists.
    }
  }
};

const ensureOrderDeletedColumn = async () => {
  const alters = [
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS deleted_from_orders INTEGER DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN deleted_from_orders INTEGER DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN deleted_from_orders INT DEFAULT 0',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or trying alternate syntax.
    }
  }
};

export const ensureOrderUserReceivedColumn = async () => {
  const alters = [
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS user_received INTEGER DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN user_received INTEGER DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN user_received INT DEFAULT 0',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or trying alternate syntax.
    }
  }
  const dateAlters = [
    'ALTER TABLE orders ADD COLUMN IF NOT EXISTS user_received_at TEXT NULL',
    'ALTER TABLE orders ADD COLUMN user_received_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN user_received_at DATETIME NULL',
  ];
  for (const sql of dateAlters) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or trying alternate syntax.
    }
  }
};

router.get('/orders', async (req: Request, res: Response) => {
  try {
    await ensureOrderCancelColumns();
    await ensureOrderDetailJoins();
    await ensureOrderDeletedColumn();
    await ensureOrderUserReceivedColumn();
    try {
      const orderRepository = (await import('../orders/order.repository'))
        .default;
      await orderRepository.ensureItemSequenceColumn();
    } catch {
      // Column backfill is best-effort; list still works without it.
    }

    // Check dynamically if deleted_from_orders column exists on table
    let hasDeletedCol = false;
    try {
      await mysql.query('SELECT deleted_from_orders FROM orders LIMIT 1');
      hasDeletedCol = true;
    } catch {
      hasDeletedCol = false;
    }

    const includeDeleted =
      req.query.includeDeleted === 'true' ||
      req.query.scope === 'history' ||
      req.query.includeAll === 'true';

    const statusFilter = String(req.query.status || '')
      .trim()
      .toLowerCase();
    const wantCancelled =
      statusFilter === 'cancelled' || statusFilter === 'canceled';
    const pageRaw = Number(req.query.page);
    const limitRaw = Number(req.query.limit);
    const paginate =
      wantCancelled ||
      (Number.isFinite(pageRaw) && pageRaw > 0) ||
      (Number.isFinite(limitRaw) && limitRaw > 0);
    const page = Math.max(1, Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 50),
    );
    const offset = (page - 1) * limit;
    const q = String(req.query.q || req.query.search || '').trim();

    const whereParts: string[] = [];
    const params: any[] = [];
    if (!includeDeleted && hasDeletedCol) {
      whereParts.push('COALESCE(o.deleted_from_orders, 0) = 0');
    }
    if (wantCancelled) {
      whereParts.push(
        `UPPER(REPLACE(REPLACE(IFNULL(o.order_status, ''), '-', '_'), ' ', '_')) IN ('CANCELLED', 'CANCELED')`,
      );
    }
    if (q) {
      const like = `%${q.toLowerCase()}%`;
      const digits = q.replace(/\D/g, '');
      const orderNoSearch = orderNumberSearchClause(q, 'o.order_number');
      const phoneSearch = phoneSearchClause(q, 'u.mobile_number');
      whereParts.push(`(
        lower(IFNULL(o.order_number, '')) LIKE ?
        OR lower(IFNULL(o.item_name, '')) LIKE ?
        OR lower(IFNULL(o.remarks, '')) LIKE ?
        OR lower(IFNULL(o.cancel_reason, '')) LIKE ?
        OR lower(IFNULL(u.full_name, '')) LIKE ?
        OR lower(IFNULL(u.user_code, '')) LIKE ?
        OR lower(IFNULL(u.mobile_number, '')) LIKE ?
        OR ('' || o.id) LIKE ?
        ${digits.length >= 2 ? 'OR IFNULL(u.mobile_number, \'\') LIKE ? OR (\'\' || o.id) LIKE ?' : ''}
        ${orderNoSearch.sql}
        ${phoneSearch.sql}
      )`);
      params.push(like, like, like, like, like, like, like, like);
      if (digits.length >= 2) {
        params.push(`%${digits}%`, `%${digits}%`);
      }
      params.push(...orderNoSearch.params, ...phoneSearch.params);
    }
    const whereClause = whereParts.length
      ? `WHERE ${whereParts.join(' AND ')}`
      : '';

    const deletedSelect = hasDeletedCol
      ? 'COALESCE(o.deleted_from_orders, 0) AS deletedFromOrders'
      : '0 AS deletedFromOrders';

    const selectSql = `
      SELECT
        o.id,
        o.user_id AS userId,
        u.user_code AS userCode,
        o.order_number AS orderNumber,
        o.order_type AS orderType,
        o.order_source AS orderSource,
        o.item_name AS itemName,
        o.quantity,
        o.item_sequence AS itemSequence,
        o.payment_status AS paymentStatus,
        o.order_status AS orderStatus,
        o.remarks,
        o.admin_note AS adminNote,
        o.admin_note_at AS adminNoteAt,
        o.cancel_reason AS cancelReason,
        o.cancelled_by AS cancelledBy,
        COALESCE(o.user_received, 0) AS userReceived,
        o.user_received_at AS userReceivedAt,
        o.created_at AS createdAt,
        ${deletedSelect},
        IFNULL(u.full_name, 'Devotee') AS customerName,
        u.mobile_country_code AS customerMobileCode,
        u.mobile_number AS customerMobile,
        COALESCE(
          NULLIF(TRIM(crc.mobile), ''),
          NULLIF(TRIM(mrc.mobile), ''),
          ''
        ) AS claimMobile,
        COALESCE(
          NULLIF(TRIM(crc.reward_name), ''),
          NULLIF(TRIM(mrc.reward_name), ''),
          CASE
            WHEN UPPER(IFNULL(o.order_source, '')) IN ('CHALLENGE', 'MILESTONE')
              THEN NULLIF(TRIM(o.item_name), '')
            ELSE NULL
          END,
          ''
        ) AS rewardName
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      LEFT JOIN challenge_reward_claims crc ON crc.order_id = o.id
      LEFT JOIN milestone_reward_claims mrc ON mrc.order_id = o.id
      ${whereClause}
    `;

    if (!paginate) {
      const rows = await mysql.query<any[]>(
        `
        ${selectSql}
        ORDER BY o.user_id ASC, o.id DESC
        `,
        params,
      );
      const mapped = await attachStatusHistoryToOrders(
        (rows || []).map(mapOrderRow),
      );
      return res.json({
        success: true,
        data: mapped,
      });
    }

    const countRows = await mysql.query<any[]>(
      `
      SELECT COUNT(*) AS total
      FROM orders o
      LEFT JOIN users u ON u.id = o.user_id
      ${whereClause}
      `,
      params,
    );
    const total = Number(countRows?.[0]?.total || 0);
    const rows = await mysql.query<any[]>(
      `
      ${selectSql}
      ORDER BY o.id DESC
      LIMIT ?
      OFFSET ?
      `,
      [...params, limit, offset],
    );
    const mapped = await attachStatusHistoryToOrders(
      (rows || []).map(mapOrderRow),
    );
    return res.json({
      success: true,
      data: mapped,
      page,
      limit,
      total,
      hasMore: offset + mapped.length < total,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load orders.',
    });
  }
});

export const ensureOrderDetailJoins = async () => {
  const alters = [
    'ALTER TABLE challenge_reward_claims ADD COLUMN full_name TEXT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN mobile TEXT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN address TEXT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN city TEXT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN state TEXT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN pin_code TEXT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN order_id INT NULL',
    'ALTER TABLE challenge_reward_claims ADD COLUMN order_number VARCHAR(64) NULL',
  ];
  for (const sql of alters) {
    try {
      await mysql.query(sql);
    } catch {
      // Column already exists.
    }
  }
  try {
    const {ensureOrderCourierColumns} = await import(
      '../orders/orderShipping.service'
    );
    await ensureOrderCourierColumns();
  } catch {
    // Courier columns best-effort.
  }
};

/** Load profile + user_addresses for admin order screen (read-only). */
const loadSavedAddressesForUser = async (userId: number) => {
  if (!userId) {
    return [] as Array<{id: string; address: string; createdAt?: string; source: string}>;
  }
  const out: Array<{
    id: string;
    address: string;
    createdAt?: string;
    source: string;
  }> = [];
  const seen = new Set<string>();
  const push = (
    id: string,
    addressRaw: unknown,
    createdAt?: unknown,
    source = 'saved',
  ) => {
    const address = String(addressRaw || '').trim();
    const key = address.toLowerCase();
    if (!address || seen.has(key)) {
      return;
    }
    seen.add(key);
    out.push({
      id,
      address,
      createdAt: createdAt ? String(createdAt) : undefined,
      source,
    });
  };

  try {
    const saved = await mysql.query<any[]>(
      `
      SELECT id, address, created_at AS createdAt
      FROM user_addresses
      WHERE user_id = ?
      ORDER BY id DESC
      `,
      [userId],
    );
    (saved || []).forEach(row =>
      push(`ua-${row.id}`, row.address, row.createdAt, 'saved'),
    );
  } catch {
    // Table may be missing on older DBs.
  }

  try {
    const profile = await mysql.query<any[]>(
      `
      SELECT address, updated_at AS updatedAt
      FROM users
      WHERE id = ?
      LIMIT 1
      `,
      [userId],
    );
    if (profile?.[0]?.address) {
      push('profile', profile[0].address, profile[0].updatedAt, 'profile');
    }
  } catch {
    // Ignore.
  }

  return out;
};

/** Upsert or remove a "Label: value" segment inside order remarks.
 *  Checkout remarks are often one line joined by " | "; older edits used
 *  newlines. Split on both so Address/City/State/PIN actually update. */
const upsertRemarkLine = (remarks: string, label: string, value: string) => {
  const raw = String(remarks || '');
  const usePipe = /\s\|\s/.test(raw);
  const parts = raw
    .split(/\r?\n|\s*\|\s*/)
    .map(line => line.trim())
    .filter(Boolean);
  const prefix = `${label}:`.toLowerCase();
  const cleaned = String(value || '').trim();
  let replaced = false;
  const next: string[] = [];
  for (const line of parts) {
    if (line.toLowerCase().startsWith(prefix)) {
      if (!replaced && cleaned) {
        next.push(`${label}: ${cleaned}`);
        replaced = true;
      }
      // Drop duplicate / cleared labels.
      continue;
    }
    next.push(line);
  }
  if (!replaced && cleaned) {
    next.push(`${label}: ${cleaned}`);
  }
  return next.join(usePipe ? ' | ' : '\n');
};

router.get('/delivery-platforms', async (_req: Request, res: Response) => {
  try {
    const {listDeliveryPlatforms} = await import('./deliveryPlatform.service');
    const data = await listDeliveryPlatforms();
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to load delivery platforms.',
    });
  }
});

router.post('/delivery-platforms', async (req: Request, res: Response) => {
  try {
    const {createDeliveryPlatform} = await import('./deliveryPlatform.service');
    const data = await createDeliveryPlatform({
      name: req.body?.name,
      trackingUrl: req.body?.trackingUrl || req.body?.tracking_url,
    });
    return res.json({
      success: true,
      message: 'Platform added.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to add platform.',
    });
  }
});

router.put('/delivery-platforms/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid platform id.'});
    }
    const {updateDeliveryPlatform} = await import('./deliveryPlatform.service');
    const data = await updateDeliveryPlatform(id, {
      name: req.body?.name,
      trackingUrl: req.body?.trackingUrl || req.body?.tracking_url,
    });
    return res.json({
      success: true,
      message: 'Platform updated.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update platform.',
    });
  }
});

router.delete('/delivery-platforms/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid platform id.'});
    }
    const {deleteDeliveryPlatform} = await import('./deliveryPlatform.service');
    const data = await deleteDeliveryPlatform(id);
    return res.json({
      success: true,
      message: 'Platform removed.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to remove platform.',
    });
  }
});

/** One previous Out of DTDC track ID source. Must be before /orders/:id. */
router.get(
  '/orders/out-of-dtdc/previous-track-id',
  async (_req: Request, res: Response) => {
    try {
      const {listPreviousOutOfDtdcTrackIds} = await import(
        './deliveryPlatform.service'
      );
      const data = await listPreviousOutOfDtdcTrackIds();
      return res.json({success: true, data});
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Unable to load the previous track ID.',
      });
    }
  },
);

/** Shipped orders sent outside DTDC (admin list). Must be before /orders/:id. */
router.get('/orders/out-of-dtdc', async (req: Request, res: Response) => {
  try {
    await ensureOrderCancelColumns();
    await ensureOrderDetailJoins();
    await ensureOrderDeletedColumn();
    await ensureAdminUserProfileColumnsOnce();
    try {
      const {ensureOrderCourierColumns} = await import(
        '../orders/orderShipping.service'
      );
      await ensureOrderCourierColumns();
    } catch {
      // best-effort
    }
    try {
      const orderRepository = (await import('../orders/order.repository'))
        .default;
      await orderRepository.ensureItemSequenceColumn();
    } catch {
      // Best-effort; list still loads after the column exists.
    }

    let hasDeletedCol = false;
    try {
      await mysql.query('SELECT deleted_from_orders FROM orders LIMIT 1');
      hasDeletedCol = true;
    } catch {
      hasDeletedCol = false;
    }

    const includeDelivered =
      String(req.query.includeDelivered || '') === '1' ||
      String(req.query.includeDelivered || '').toLowerCase() === 'true';

    const whereParts: string[] = [
      `UPPER(IFNULL(o.shipping_channel, '')) = 'OUT_OF_DTDC'`,
    ];
    if (includeDelivered) {
      whereParts.push(
        `UPPER(REPLACE(REPLACE(IFNULL(o.order_status, ''), '-', '_'), ' ', '_')) IN ('SHIPPED', 'DELIVERED')`,
      );
    } else {
      whereParts.push(
        `UPPER(REPLACE(REPLACE(IFNULL(o.order_status, ''), '-', '_'), ' ', '_')) = 'SHIPPED'`,
      );
    }
    if (hasDeletedCol) {
      whereParts.push('COALESCE(o.deleted_from_orders, 0) = 0');
    }

    const rows = await mysql.query<any[]>(
      `
      ${orderDetailSelect}
      WHERE ${whereParts.join(' AND ')}
      ORDER BY o.updated_at DESC, o.id DESC
      LIMIT 500
      `,
    );

    return res.json({
      success: true,
      data: (rows || []).map((row: any) => mapOrderDetail(row)),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load out-of-DTDC orders.',
    });
  }
});

router.get('/orders/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    await ensureOrderDetailJoins();
    await ensureOrderCancelColumns();
    await ensureOrderUserReceivedColumn();
    try {
      const {ensureOrderCourierColumns} = await import(
        '../orders/orderShipping.service'
      );
      await ensureOrderCourierColumns();
    } catch {
      // Best-effort courier / shipping_channel columns.
    }
    try {
      const orderRepository = (await import('../orders/order.repository'))
        .default;
      await orderRepository.ensureItemSequenceColumn();
    } catch {
      // Best-effort; detail still loads without the column.
    }
    const rows = await mysql.query<any[]>(
      `
      ${orderDetailSelect}
      WHERE o.id = ?
      LIMIT 1
      `,
      [id],
    );
    if (!rows?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const detail = mapOrderDetail(rows[0]);
    const statusHistory = await loadOrderStatusHistory(id);
    const shopify = await getShopifyInfo(id);
    const userIdNum = Number(rows[0].userId || detail.userId || 0) || 0;
    const savedAddresses = await loadSavedAddressesForUser(userIdNum);
    let merge: any = null;
    try {
      const {buildMergePayload, ensureOrderMergeColumns} = await import(
        '../orders/orderMerge.service'
      );
      await ensureOrderMergeColumns();
      merge = await buildMergePayload(id);
    } catch {
      merge = null;
    }
    let userJapaCount = 0;
    let userLastChantedAt = '';
    let previousOrders: Array<{
      id: string;
      orderNo: string;
      product: string;
      orderType: string;
      status: string;
      createdAt: string;
      userReceived: boolean;
      userReceivedAt: string;
    }> = [];
    if (userIdNum > 0) {
      try {
        const japaRows = await mysql.query<any[]>(
          `
          SELECT
            COALESCE(SUM(session_count), 0) AS totalJapa,
            MAX(created_at) AS lastChantedAt
          FROM japa_sessions
          WHERE user_id = ?
          `,
          [userIdNum],
        );
        userJapaCount = Number(japaRows?.[0]?.totalJapa || 0) || 0;
        userLastChantedAt = cleanTimestamp(japaRows?.[0]?.lastChantedAt) || '';
      } catch {
        userJapaCount = 0;
        userLastChantedAt = '';
      }
    }
    try {
      const {loadPreviousOrdersForPerson} = await import(
        './orderPersonMatch.service'
      );
      previousOrders = await loadPreviousOrdersForPerson(id, rows[0], detail);
    } catch {
      previousOrders = [];
    }
    let donations: Array<{
      id: string;
      date: string;
      amount: number;
      purpose: string;
    }> = [];
    let autopayRequests: Array<{
      id: string;
      date: string;
      amount: number;
      status: string;
      purpose: string;
    }> = [];
    try {
      const {loadUserGivingHistory} = await import('./orderUserGiving.service');
      const giving = await loadUserGivingHistory(
        userIdNum,
        String(detail.mobileNumber || detail.customerMobile || ''),
      );
      donations = giving.donations;
      autopayRequests = giving.autopayRequests;
    } catch {
      donations = [];
      autopayRequests = [];
    }
    return res.json({
      success: true,
      data: {
        ...detail,
        statusHistory,
        savedAddresses,
        merge,
        userJapaCount,
        userLastChantedAt,
        previousOrders,
        donations,
        autopayRequests,
        ...(shopify ? {shopify} : {}),
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load order.',
    });
  }
});

/** Merge selected same-user orders (checkbox selection). PIN must match. */
router.post('/orders/:id/merge', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const rawIds = Array.isArray(req.body?.orderIds) ? req.body.orderIds : [];
    const orderIds = rawIds
      .map((v: any) => Number(v))
      .filter((n: number) => Number.isFinite(n) && n > 0);
    const {mergeOrders, ensureOrderMergeColumns} = await import(
      '../orders/orderMerge.service'
    );
    await ensureOrderMergeColumns();
    const merge = await mergeOrders(id, orderIds);
    await ensureOrderDetailJoins();
    const rows = await mysql.query<any[]>(
      `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
      [id],
    );
    if (!rows?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const detail = mapOrderDetail(rows[0]);
    const statusHistory = await loadOrderStatusHistory(id);
    const shopify = await getShopifyInfo(id);
    const savedAddresses = await loadSavedAddressesForUser(
      Number(detail.userId || 0) || 0,
    );
    return res.json({
      success: true,
      message: `Merged ${merge.members?.length || orderIds.length} orders. Verify the DTDC address, then ship.`,
      data: {
        ...detail,
        statusHistory,
        savedAddresses,
        merge,
        ...(shopify ? {shopify} : {}),
      },
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to merge orders.',
    });
  }
});

/** Undo merge before DTDC booking / shipped. */
router.post('/orders/:id/merge-undo', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const {undoMerge, ensureOrderMergeColumns} = await import(
      '../orders/orderMerge.service'
    );
    await ensureOrderMergeColumns();
    const merge = await undoMerge(id);
    await ensureOrderDetailJoins();
    const rows = await mysql.query<any[]>(
      `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
      [id],
    );
    if (!rows?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const detail = mapOrderDetail(rows[0]);
    const statusHistory = await loadOrderStatusHistory(id);
    const shopify = await getShopifyInfo(id);
    const savedAddresses = await loadSavedAddressesForUser(
      Number(detail.userId || 0) || 0,
    );
    return res.json({
      success: true,
      message: 'Merge undone. Orders are separate again.',
      data: {
        ...detail,
        statusHistory,
        savedAddresses,
        merge,
        ...(shopify ? {shopify} : {}),
      },
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to undo merge.',
    });
  }
});

/**
 * Admin-only: fix wrong / incomplete delivery details on this order.
 * Updates claim / bana / milestone row when present, and remarks lines
 * that DTDC booking reads. Does not change saved profile addresses.
 */
router.put('/orders/:id/delivery-address', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }

    const rawAddress = String(req.body?.address ?? '').trim();
    const city = String(req.body?.city ?? '').trim();
    const state = String(req.body?.state ?? '').trim();
    const pinCode = String(req.body?.pinCode ?? req.body?.pin_code ?? '')
      .replace(/\D/g, '')
      .slice(0, 6);
    const fullName = String(req.body?.fullName ?? req.body?.name ?? '').trim();
    const mobile = String(req.body?.mobile ?? '').trim();
    const alternateMobile = String(
      req.body?.alternateMobile ?? req.body?.alternativeMobile ?? '',
    ).trim();
    const email = String(req.body?.email ?? '').trim();
    const editingContact =
      req.body?.fullName != null ||
      req.body?.name != null ||
      req.body?.mobile != null ||
      req.body?.alternateMobile != null ||
      req.body?.alternativeMobile != null ||
      req.body?.email != null;

    if (!rawAddress) {
      return res.status(400).json({
        success: false,
        message: 'Address is required.',
      });
    }
    if (editingContact && !fullName) {
      return res.status(400).json({
        success: false,
        message: 'Full name is required.',
      });
    }
    if (editingContact && email && !email.includes('@')) {
      return res.status(400).json({
        success: false,
        message: 'Enter a valid email.',
      });
    }

    await ensureOrderDetailJoins();
    const existing = await mysql.query<any[]>(
      `
      SELECT
        o.id,
        o.user_id AS userId,
        o.remarks,
        (SELECT COUNT(*) FROM challenge_reward_claims c WHERE c.order_id = o.id) AS claimCount,
        (SELECT COUNT(*) FROM bana_lingam b WHERE b.order_id = o.id) AS banaCount,
        (SELECT COUNT(*) FROM milestone_reward_claims m WHERE m.order_id = o.id) AS milestoneCount
      FROM orders o
      WHERE o.id = ?
      LIMIT 1
      `,
      [id],
    );
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }

    const row = existing[0];
    const parsed = parseAddressParts(rawAddress);
    const nextCity = city || parsed.city || '';
    const nextState = state || parsed.state || '';
    const nextPin = pinCode || parsed.pinCode || '';
    const address =
      stripTrailingGeoFromAddress(rawAddress, nextCity, nextState, nextPin) ||
      rawAddress;

    if (Number(row.claimCount || 0) > 0) {
      if (editingContact) {
        await mysql.query(
          `
          UPDATE challenge_reward_claims
          SET full_name = ?,
              mobile = ?,
              address = ?,
              city = ?,
              state = ?,
              pin_code = ?
          WHERE order_id = ?
          `,
          [
            fullName,
            mobile || null,
            address,
            nextCity || null,
            nextState || null,
            nextPin || null,
            id,
          ],
        );
      } else {
        await mysql.query(
          `
          UPDATE challenge_reward_claims
          SET address = ?,
              city = ?,
              state = ?,
              pin_code = ?
          WHERE order_id = ?
          `,
          [address, nextCity || null, nextState || null, nextPin || null, id],
        );
      }
    }
    if (Number(row.banaCount || 0) > 0) {
      if (editingContact) {
        await mysql.query(
          `
          UPDATE bana_lingam
          SET full_name = ?,
              mobile = ?,
              email = ?,
              address = ?,
              postal_code = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE order_id = ?
          `,
          [fullName, mobile || null, email || null, address, nextPin || null, id],
        );
      } else {
        await mysql.query(
          `
          UPDATE bana_lingam
          SET address = ?,
              postal_code = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE order_id = ?
          `,
          [address, nextPin || null, id],
        );
      }
    }
    if (Number(row.milestoneCount || 0) > 0) {
      try {
        if (editingContact) {
          await mysql.query(
            `
            UPDATE milestone_reward_claims
            SET full_name = ?,
                mobile = ?,
                address = ?,
                city = ?,
                state = ?,
                pin_code = ?
            WHERE order_id = ?
            `,
            [
              fullName,
              mobile || null,
              address,
              nextCity || null,
              nextState || null,
              nextPin || null,
              id,
            ],
          );
        } else {
          await mysql.query(
            `
            UPDATE milestone_reward_claims
            SET address = ?,
                city = ?,
                state = ?,
                pin_code = ?
            WHERE order_id = ?
            `,
            [address, nextCity || null, nextState || null, nextPin || null, id],
          );
        }
      } catch {
        // Older schema may lack some columns.
        await mysql.query(
          `UPDATE milestone_reward_claims SET address = ? WHERE order_id = ?`,
          [address, id],
        );
      }
    }

    let remarks = String(row.remarks || '');
    if (editingContact) {
      remarks = upsertRemarkLine(remarks, 'Name', fullName);
      remarks = upsertRemarkLine(remarks, 'Mobile', mobile);
      remarks = upsertRemarkLine(remarks, 'Alternate Mobile', alternateMobile);
      remarks = upsertRemarkLine(remarks, 'Email', email);
    }
    remarks = upsertRemarkLine(remarks, 'Address', address);
    if (nextCity) {
      remarks = upsertRemarkLine(remarks, 'City', nextCity);
    }
    if (nextState) {
      remarks = upsertRemarkLine(remarks, 'State', nextState);
    }
    if (nextPin) {
      remarks = upsertRemarkLine(remarks, 'PIN', nextPin);
    }
    // Region is not edited from admin order form — clear stale dumps.
    remarks = upsertRemarkLine(remarks, 'Region', '');

    await mysql.query(
      `
      UPDATE orders
      SET remarks = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [remarks, id],
    );

    const rows = await mysql.query<any[]>(
      `
      ${orderDetailSelect}
      WHERE o.id = ?
      LIMIT 1
      `,
      [id],
    );
    const detail = mapOrderDetail(rows[0]);
    const statusHistory = await loadOrderStatusHistory(id);
    const shopify = await getShopifyInfo(id);
    const savedAddresses = await loadSavedAddressesForUser(
      Number(row.userId || detail.userId || 0) || 0,
    );
    let merge: any = null;
    try {
      const {buildMergePayload, ensureOrderMergeColumns} = await import(
        '../orders/orderMerge.service'
      );
      await ensureOrderMergeColumns();
      merge = await buildMergePayload(id);
    } catch {
      merge = null;
    }
    let previousOrders: any[] = [];
    try {
      const {loadPreviousOrdersForPerson} = await import(
        './orderPersonMatch.service'
      );
      previousOrders = await loadPreviousOrdersForPerson(id, rows[0], detail);
    } catch {
      previousOrders = [];
    }
    return res.json({
      success: true,
      message: 'Delivery details updated.',
      data: {
        ...detail,
        statusHistory,
        savedAddresses,
        merge,
        previousOrders,
        ...(shopify ? {shopify} : {}),
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update delivery details.',
    });
  }
});

/** Re-send one order to Shopify (never sends an order twice). */
router.post('/orders/:id/shopify-resend', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!id) {
    return res.status(400).json({success: false, message: 'Invalid order id.'});
  }
  let result = {ok: false, message: 'Could not send to Shopify.'};
  try {
    result = await pushOrderToShopify(id, {manual: true});
  } catch {
    result = {ok: false, message: 'Shopify is busy. Try again in a minute.'};
  }
  const shopify = await getShopifyInfo(id);
  return res.json({
    success: result.ok,
    message: result.message,
    data: {shopify},
  });
});

/** Admin order note under phone: Save only, or Save + notify devotee in-app. */
router.put('/orders/:id/admin-note', async (req: Request, res: Response) => {
  try {
    await ensureOrderCancelColumns();
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const note = String(req.body?.note ?? req.body?.adminNote ?? '').trim();
    const sendNotify = Boolean(
      req.body?.sendNotify ?? req.body?.sendNotification ?? false,
    );

    const existing = await mysql.query<any[]>(
      `
      SELECT
        o.id,
        o.user_id AS userId,
        o.order_number AS orderNumber,
        o.item_name AS itemName
      FROM orders o
      WHERE o.id = ?
      LIMIT 1
      `,
      [id],
    );
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }

    const istNow = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(new Date());

    await mysql.query(
      `
      UPDATE orders
      SET admin_note = ?, admin_note_at = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [note || null, note ? istNow : null, id],
    );

    let notified = false;
    const userId = Number(existing[0].userId || 0);
    if (sendNotify && note && userId > 0) {
      try {
        const {deliverAdminNotification, nowIstStamp} = await import(
          './adminNotification.service'
        );
        const orderNo = String(existing[0].orderNumber || `#${id}`);
        const product = String(existing[0].itemName || 'your order');
        const title = `Update on order ${orderNo}`;
        const message = note;
        const now = nowIstStamp();
        let queueId = 0;
        try {
          const q = await mysql.query<any>(
            `INSERT INTO admin_notification_queue (
              title, message, target_group, category, action_type, send_at, status, recipient_count, created_at
            ) VALUES (?, ?, 'selected_users', 'specific', 'ORDER_ADMIN_NOTE', ?, 'SENDING', 1, ?)`,
            [title, message, now, now],
          );
          queueId = Number((q as any)?.insertId ?? (q as any)?.id ?? 0);
        } catch (qErr) {
          console.warn('Order admin-note queue insert failed', qErr);
        }

        const delivered = await deliverAdminNotification({
          title,
          message,
          target: 'selected_users',
          userIds: [userId],
          actionType: 'ORDER_ADMIN_NOTE',
          actionId: id,
          extraData: {
            screen: 'OrderDetails',
            orderId: id,
            product,
            ...(queueId ? {broadcastId: queueId, queuedId: queueId} : {}),
          },
          bypassHours: true,
        });

        if (queueId) {
          await mysql.query(
            `UPDATE admin_notification_queue SET status = 'SENT', recipient_count = ?, processed_at = ? WHERE id = ?`,
            [delivered.recipientCount || 1, now, queueId],
          ).catch(() => {});
        }
        notified = true;
      } catch (err) {
        console.warn('Order admin-note notify failed', err);
      }
    }

    // WhatsApp send can be wired later — leave hook in response.
    return res.json({
      success: true,
      message: notified
        ? 'Note saved and notification sent to devotee.'
        : 'Note saved.',
      data: {
        id: String(id),
        adminNote: note,
        adminNoteAt: note ? istNow : '',
        notified,
        whatsappPending: false,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to save order note.',
    });
  }
});

router.put('/orders/:id/status', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const nextStatus = fromAdminOrderStatus(
      String(req.body?.status || req.body?.orderStatus || ''),
    );
    const isUndo = Boolean(req.body?.isUndo);
    try {
      const {ensureOrderCourierColumns} = await import(
        '../orders/orderShipping.service'
      );
      await ensureOrderCourierColumns();
    } catch {
      // Best-effort schema.
    }

    let memberIds = [id];
    try {
      const {getMergeMemberIds, ensureOrderMergeColumns} = await import(
        '../orders/orderMerge.service'
      );
      await ensureOrderMergeColumns();
      memberIds = await getMergeMemberIds(id);
    } catch {
      memberIds = [id];
    }

    const existing = await mysql.query<any[]>(`
      SELECT id, order_status AS orderStatus FROM orders WHERE id = ? LIMIT 1
    `, [id]);
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const prevStatus = String(existing[0].orderStatus || '')
      .trim()
      .toUpperCase();

    const placeholders = memberIds.map(() => '?').join(',');
    await mysql.query(
      `
      UPDATE orders
      SET order_status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id IN (${placeholders})
      `,
      [nextStatus, ...memberIds],
    );
    try {
      const orderRepository = (await import('../orders/order.repository'))
        .default;
      for (const memberId of memberIds) {
        if (isUndo) {
          await orderRepository.revertStatusEvents(memberId, nextStatus);
        } else {
          await orderRepository.recordStatusEvent(memberId, nextStatus);
        }
      }
    } catch (err) {
      // Tracking dates depend on this — log so Render shows failures.
      console.warn('Order status timeline record failed:', id, nextStatus, err);
    }

    let dtdcBook: any = null;
    // Packing → Shipped: do NOT auto-book DTDC. Admin chooses
    // "Sent to DTDC" or "Sent to out of DTDC" on the order screen.

    // Undo away from Shipped (or leave Shipped): cancel open AWB when leaving shipped lane.
    if (
      isUndo &&
      prevStatus === 'SHIPPED' &&
      nextStatus !== 'SHIPPED' &&
      nextStatus !== 'DELIVERED'
    ) {
      try {
        const {cancelOrderShipment} = await import(
          '../orders/orderShipping.service'
        );
        // Cancel once on primary; clear courier fields on all members after.
        const primaryId = memberIds[0];
        try {
          const {getMergeGroupIdForOrder} = await import(
            '../orders/orderMerge.service'
          );
          const gid = await getMergeGroupIdForOrder(id);
          await cancelOrderShipment(gid || id);
        } catch {
          await cancelOrderShipment(id);
        }
        await mysql.query(
          `
          UPDATE orders
          SET
            courier_awb = NULL,
            courier_tracking_url = NULL,
            courier_status = NULL,
            courier_raw_status = NULL,
            courier_error = NULL,
            shipping_channel = NULL,
            updated_at = CURRENT_TIMESTAMP
          WHERE id IN (${placeholders})
          `,
          memberIds,
        );
        void primaryId;
      } catch (err) {
        console.warn('[dtdc] cancel on undo failed', id, err);
      }
    }

    await ensureOrderDetailJoins();
    try {
      const {ensureOrderCourierColumns} = await import(
        '../orders/orderShipping.service'
      );
      await ensureOrderCourierColumns();
    } catch {
      // Columns best-effort.
    }
    const rows = await mysql.query<any[]>(
      `
      ${orderDetailSelect}
      WHERE o.id = ?
      LIMIT 1
      `,
      [id],
    );
    const detail = mapOrderDetail(rows[0]);
    const statusHistory = await loadOrderStatusHistory(id);
    let merge: any = null;
    try {
      const {buildMergePayload} = await import('../orders/orderMerge.service');
      merge = await buildMergePayload(id);
    } catch {
      merge = null;
    }

    // Notify each order in the merge so every user order card updates.
    for (const memberId of memberIds) {
      try {
        const memberRows = await mysql.query<any[]>(
          `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
          [memberId],
        );
        if (!memberRows?.length) {
          continue;
        }
        const memberDetail = mapOrderDetail(memberRows[0]);
        await notifyUserOrderStatus({
          orderId: memberDetail.id,
          userId: memberDetail.userId,
          orderNo: memberDetail.orderNo,
          product: memberDetail.product,
          orderType: memberDetail.orderType,
          remarks: memberDetail.remarks,
          dbStatus: nextStatus,
          courierAwb: dtdcBook?.awb || memberDetail.courierAwb || '',
          courierTrackingUrl:
            dtdcBook?.trackingUrl || memberDetail.courierTrackingUrl || '',
        });
      } catch (err) {
        console.warn('[orders] merge status notify failed', memberId, err);
      }
    }

    const mergeNote =
      memberIds.length > 1 ? ` (${memberIds.length} merged orders)` : '';
    const message =
      nextStatus === 'SHIPPED' && !isUndo
        ? `Order marked Shipped${mergeNote}. Choose Sent to DTDC or Sent to out of DTDC.`
        : `Order status updated${mergeNote}.`;

    return res.json({
      success: true,
      message,
      data: {
        ...detail,
        statusHistory,
        merge,
        dtdc: dtdcBook
          ? {
              booked: Boolean(dtdcBook?.ok),
              awb: dtdcBook.awb || detail.courierAwb || '',
              trackingUrl:
                dtdcBook.trackingUrl || detail.courierTrackingUrl || '',
              error: dtdcBook.error || '',
              skipped: Boolean(dtdcBook.skipped),
            }
          : undefined,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update order status.',
    });
  }
});

/** Book DTDC for an already-SHIPPED order ("Sent to DTDC"). */
router.post('/orders/:id/dtdc-book', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const existing = await mysql.query<any[]>(
      `SELECT id, order_status AS orderStatus FROM orders WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const status = String(existing[0].orderStatus || '')
      .trim()
      .toUpperCase();
    if (status !== 'SHIPPED' && status !== 'DELIVERED') {
      return res.status(400).json({
        success: false,
        message: 'Book DTDC only after the order is marked Shipped.',
      });
    }
    const {
      bookOrderShipment,
      ensureOrderCourierColumns,
      describeDtdcBookError,
    } = await import('../orders/orderShipping.service');
    await ensureOrderCourierColumns();
    const booked = await bookOrderShipment(id);
    await ensureOrderDetailJoins();
    const rows = await mysql.query<any[]>(
      `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
      [id],
    );
    const detail = mapOrderDetail(rows[0]);
    const described = booked.ok
      ? null
      : describeDtdcBookError(booked.error);
    const locationNotServiceable = Boolean(
      described?.locationNotServiceable ||
        (booked as any).locationNotServiceable,
    );
    const errorKind = described?.kind || (booked as any).errorKind || '';
    const failMessage = described?.message || booked.error || 'DTDC booking failed.';

    // Refresh devotee notification with AWB when booking succeeds.
    if (booked.ok) {
      try {
        const {getMergeMemberIds} = await import('../orders/orderMerge.service');
        const memberIds = await getMergeMemberIds(id);
        for (const memberId of memberIds) {
          const memberRows = await mysql.query<any[]>(
            `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
            [memberId],
          );
          if (!memberRows?.length) {
            continue;
          }
          const memberDetail = mapOrderDetail(memberRows[0]);
          await notifyUserOrderStatus({
            orderId: memberDetail.id,
            userId: memberDetail.userId,
            orderNo: memberDetail.orderNo,
            product: memberDetail.product,
            orderType: memberDetail.orderType,
            remarks: memberDetail.remarks,
            dbStatus: 'SHIPPED',
            courierAwb: booked.awb || memberDetail.courierAwb || '',
            courierTrackingUrl:
              booked.trackingUrl || memberDetail.courierTrackingUrl || '',
          });
        }
      } catch (err) {
        console.warn('[dtdc] notify after book failed', id, err);
      }
    }

    return res.status(booked.ok ? 200 : 502).json({
      success: booked.ok,
      message: booked.ok
        ? booked.skipped
          ? 'DTDC AWB already present.'
          : `Sent to DTDC. AWB ${booked.awb}.`
        : failMessage,
      data: {
        ...detail,
        dtdc: {
          booked: booked.ok,
          awb: booked.awb,
          trackingUrl: booked.trackingUrl,
          error: booked.ok ? '' : failMessage,
          skipped: Boolean(booked.skipped),
          locationNotServiceable,
          errorKind,
        },
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to book DTDC consignment.',
    });
  }
});

/**
 * Mark a SHIPPED order as sent outside DTDC (manual courier / hand delivery).
 * Order stays Shipped for the devotee; appears under admin "Out of DTDC".
 */
router.post('/orders/:id/ship-out-of-dtdc', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const {ensureOrderCourierColumns} = await import(
      '../orders/orderShipping.service'
    );
    await ensureOrderCourierColumns();

    const existing = await mysql.query<any[]>(
      `
      SELECT
        id,
        order_status AS orderStatus,
        courier_awb AS courierAwb,
        shipping_channel AS shippingChannel
      FROM orders
      WHERE id = ?
      LIMIT 1
      `,
      [id],
    );
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const status = String(existing[0].orderStatus || '')
      .trim()
      .toUpperCase();
    if (status !== 'SHIPPED') {
      return res.status(400).json({
        success: false,
        message: 'Mark the order Shipped first, then choose out of DTDC.',
      });
    }
    if (String(existing[0].courierAwb || '').trim()) {
      return res.status(400).json({
        success: false,
        message: 'This order already has a DTDC AWB. Use DTDC tracking instead.',
      });
    }

    let memberIds = [id];
    try {
      const {getMergeMemberIds, ensureOrderMergeColumns} = await import(
        '../orders/orderMerge.service'
      );
      await ensureOrderMergeColumns();
      memberIds = await getMergeMemberIds(id);
    } catch {
      memberIds = [id];
    }
    const placeholders = memberIds.map(() => '?').join(',');
    await mysql.query(
      `
      UPDATE orders
      SET
        shipping_channel = 'OUT_OF_DTDC',
        courier_name = 'OUT_OF_DTDC',
        courier_status = 'SHIPPED',
        courier_error = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id IN (${placeholders})
      `,
      memberIds,
    );

    await ensureOrderDetailJoins();
    const rows = await mysql.query<any[]>(
      `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
      [id],
    );
    const detail = mapOrderDetail(rows[0]);
    let merge: any = null;
    try {
      const {buildMergePayload} = await import('../orders/orderMerge.service');
      merge = await buildMergePayload(id);
    } catch {
      merge = null;
    }

    return res.json({
      success: true,
      message: 'Order marked Sent to out of DTDC. It appears under Out of DTDC.',
      data: {...detail, merge},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to mark out of DTDC.',
    });
  }
});

/** Save platform and track ID for an Out of DTDC order. */
router.put(
  '/orders/:id/out-of-dtdc-tracking',
  async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!id) {
        return res
          .status(400)
          .json({success: false, message: 'Invalid order id.'});
      }
      const {saveOutOfDtdcTracking} = await import(
        './deliveryPlatform.service'
      );
      const saved = await saveOutOfDtdcTracking({
        orderId: id,
        platformId: req.body?.platformId || req.body?.platform_id,
        trackId: req.body?.trackId || req.body?.track_id,
      });
      await ensureOrderDetailJoins();
      const rows = await mysql.query<any[]>(
        `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
        [id],
      );
      return res.json({
        success: true,
        message: 'Track ID saved.',
        data: {...mapOrderDetail(rows[0]), ...saved},
      });
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Unable to save track ID.',
      });
    }
  },
);

/** Refresh DTDC tracking for one order (admin). */
router.post('/orders/:id/dtdc-sync', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const {
      syncOrderCourierTracking,
      ensureOrderCourierColumns,
    } = await import('../orders/orderShipping.service');
    await ensureOrderCourierColumns();
    const synced = await syncOrderCourierTracking(id);
    await ensureOrderDetailJoins();
    const rows = await mysql.query<any[]>(
      `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
      [id],
    );
    const detail = mapOrderDetail(rows[0]);
    return res.status(synced.ok ? 200 : 502).json({
      success: synced.ok,
      message: synced.ok
        ? synced.statusChanged
          ? `Tracking updated → ${synced.orderStatus || synced.courierStatus}`
          : `Tracking refreshed (${synced.courierStatus}).`
        : synced.error || 'Tracking sync failed.',
      data: {...detail, dtdcSync: synced},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to sync DTDC tracking.',
    });
  }
});

/**
 * One-time / ops: send photo+video shipped notify to current SHIPPED orders
 * that do not already have a media-style shipped ORDER_STATUS notification.
 * Body: { dryRun?: boolean, limit?: number }
 */
router.post('/orders/shipped-notify-backfill', async (req: Request, res: Response) => {
  try {
    const dryRun = Boolean(req.body?.dryRun ?? req.query?.dryRun === 'true');
    const limitRaw = Number(req.body?.limit ?? req.query?.limit ?? 500);
    const limit = Math.min(
      500,
      Math.max(1, Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 500),
    );

    const shippedRows = await mysql.query<any[]>(
      `
      SELECT
        o.id,
        o.user_id AS userId,
        o.order_number AS orderNo,
        o.order_type AS orderType,
        o.item_name AS product,
        o.remarks,
        o.order_status AS orderStatus
      FROM orders o
      WHERE UPPER(REPLACE(REPLACE(IFNULL(o.order_status, ''), '-', '_'), ' ', '_')) = 'SHIPPED'
        AND COALESCE(o.deleted_by_user, 0) = 0
      ORDER BY o.id ASC
      LIMIT ${limit}
      `,
    );

    const alreadyHasMediaNotify = async (orderId: number, userId: number) => {
      try {
        const rows = await mysql.query<any[]>(
          `
          SELECT id
          FROM notifications
          WHERE user_id = ?
            AND UPPER(IFNULL(action_type, '')) = 'ORDER_STATUS'
            AND action_id = ?
            AND (
              IFNULL(extra_data, '') LIKE '%shippedKind%'
              OR IFNULL(extra_data, '') LIKE '%"videoUrl"%'
              OR IFNULL(extra_data, '') LIKE '%videoUrl%'
              OR lower(IFNULL(title, '')) LIKE '%has been shipped%'
            )
          LIMIT 1
          `,
          [userId, orderId],
        );
        return Boolean(rows?.length);
      } catch {
        return false;
      }
    };

    const {resolveShippedOrderKind} = await import('./shippedNotifyContent');

    const summary: Record<string, number> = {};
    const sent: any[] = [];
    const skipped: any[] = [];
    const failed: any[] = [];

    for (const row of shippedRows || []) {
      const orderId = Number(row.id || 0);
      const userId = Number(row.userId || row.user_id || 0);
      const orderNo = String(row.orderNo || row.order_number || `#${orderId}`);
      const orderType = String(row.orderType || row.order_type || '');
      const product = String(row.product || row.item_name || 'Item');
      const kind = resolveShippedOrderKind({
        orderType,
        orderNo,
        product,
        remarks: row.remarks,
      });
      summary[kind] = (summary[kind] || 0) + 1;

      if (!orderId || !userId) {
        failed.push({orderId, orderNo, reason: 'missing user/order id'});
        continue;
      }

      if (await alreadyHasMediaNotify(orderId, userId)) {
        skipped.push({orderId, orderNo, userId, kind, reason: 'already_notified'});
        continue;
      }

      if (dryRun) {
        sent.push({orderId, orderNo, userId, kind, dryRun: true});
        continue;
      }

      try {
        await notifyUserOrderStatus({
          orderId,
          userId,
          orderNo,
          product,
          orderType,
          remarks: row.remarks,
          dbStatus: 'SHIPPED',
        });
        sent.push({orderId, orderNo, userId, kind});
      } catch (err: any) {
        failed.push({
          orderId,
          orderNo,
          userId,
          kind,
          reason: err?.message || 'notify failed',
        });
      }
    }

    return res.json({
      success: true,
      message: dryRun
        ? 'Dry run complete — no notifications sent.'
        : 'Shipped photo/video notify backfill finished.',
      data: {
        dryRun,
        shippedScanned: (shippedRows || []).length,
        wouldSendOrSent: sent.length,
        skippedAlreadyNotified: skipped.length,
        failedCount: failed.length,
        byKindScanned: summary,
        sent,
        skipped,
        failedItems: failed,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to run shipped notify backfill.',
    });
  }
});

router.put('/orders/:id/cancel', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    await ensureOrderCancelColumns();
    const existing = await mysql.query<any[]>(
      `SELECT id, order_status AS orderStatus FROM orders WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }
    const status = String(existing[0].orderStatus || '').toUpperCase();
    if (status === 'DELIVERED') {
      return res.status(400).json({
        success: false,
        message: 'Delivered orders cannot be cancelled.',
      });
    }
    if (status === 'CANCELLED') {
      return res.status(400).json({
        success: false,
        message: 'This order is already cancelled.',
      });
    }
    await mysql.query(
      `
      UPDATE orders
      SET order_status = 'CANCELLED',
          cancelled_by = 'ADMIN',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [id],
    );
    try {
      const orderRepository = (await import('../orders/order.repository'))
        .default;
      await orderRepository.recordStatusEvent(id, 'CANCELLED');
    } catch {
      // Timeline recording is best-effort.
    }
    try {
      const {cancelOrderShipment} = await import(
        '../orders/orderShipping.service'
      );
      await cancelOrderShipment(id);
    } catch (err) {
      console.warn('[dtdc] cancel on admin cancel failed', id, err);
    }
    try {
      const claimRows = await mysql.query<any[]>(
        'SELECT reward_id AS rewardId FROM milestone_reward_claims WHERE order_id = ?',
        [id],
      );
      if (claimRows?.length && claimRows[0].rewardId) {
        // Never restock when admin marked Out of Stock.
        await mysql.query(
          `
          UPDATE challenge_rewards
          SET stock = CASE
                WHEN IFNULL(admin_marked_oos, 0) = 1 THEN stock
                ELSE stock + 1
              END,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          `,
          [claimRows[0].rewardId],
        );
      }
    } catch {
      // Non-fatal
    }
    try {
      await ensureOrderDetailJoins();
      const rows = await mysql.query<any[]>(
        `
        ${orderDetailSelect}
        WHERE o.id = ?
        LIMIT 1
        `,
        [id],
      );
      if (rows?.length) {
        const detail = mapOrderDetail(rows[0]);
        await notifyUserOrderStatus({
          orderId: detail.id,
          userId: detail.userId,
          orderNo: detail.orderNo,
          product: detail.product,
          dbStatus: 'CANCELLED',
        });
      }
    } catch (notifyErr) {
      console.warn('Cancel order notify failed', notifyErr);
    }
    return res.json({success: true, message: 'Order cancelled.'});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to cancel order.',
    });
  }
});

router.delete('/orders/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const permanent =
      req.query.permanent === 'true' ||
      req.query.hard === 'true' ||
      req.query.scope === 'history';

    const existing = await mysql.query<any[]>(
      `SELECT id, order_status AS orderStatus FROM orders WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }

    if (permanent) {
      // Permanent hard delete from database completely (used in Order History)
      for (const sql of [
        'DELETE FROM bana_lingam WHERE order_id = ?',
        'DELETE FROM challenge_reward_claims WHERE order_id = ?',
        'DELETE FROM milestone_reward_claims WHERE order_id = ?',
      ]) {
        try {
          await mysql.query(sql, [id]);
        } catch {
          // Related table may not exist on older databases.
        }
      }
      await mysql.query('DELETE FROM orders WHERE id = ?', [id]);
      return res.json({
        success: true,
        message: 'Order permanently deleted from database.',
      });
    }

    // Soft delete: remove from active Order Management, but KEEP in database for Order History
    await ensureOrderDeletedColumn();
    await mysql.query(
      'UPDATE orders SET deleted_from_orders = 1 WHERE id = ?',
      [id],
    );
    return res.json({
      success: true,
      message:
        'Order removed from active orders and retained in Order History.',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete order.',
    });
  }
});

router.put('/orders/:id/confirm', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid order id.'});
    }
    const existing = await mysql.query<any[]>(`
      SELECT id FROM orders WHERE id = ? LIMIT 1
    `, [id]);
    if (!existing?.length) {
      return res.status(404).json({success: false, message: 'Order not found.'});
    }

    let memberIds = [id];
    try {
      const {getMergeMemberIds, ensureOrderMergeColumns} = await import(
        '../orders/orderMerge.service'
      );
      await ensureOrderMergeColumns();
      memberIds = await getMergeMemberIds(id);
    } catch {
      memberIds = [id];
    }

    const placeholders = memberIds.map(() => '?').join(',');
    await mysql.query(
      `
      UPDATE orders
      SET order_status = 'CONFIRMED', updated_at = CURRENT_TIMESTAMP
      WHERE id IN (${placeholders})
      `,
      memberIds,
    );
    try {
      const orderRepository = (await import('../orders/order.repository'))
        .default;
      for (const memberId of memberIds) {
        await orderRepository.recordStatusEvent(memberId, 'CONFIRMED');
      }
    } catch {
      // Timeline recording is best-effort.
    }

    await ensureOrderDetailJoins();
    const rows = await mysql.query<any[]>(
      `
      ${orderDetailSelect}
      WHERE o.id = ?
      LIMIT 1
      `,
      [id],
    );
    const detail = mapOrderDetail(rows[0]);
    const statusHistory = await loadOrderStatusHistory(id);
    let merge: any = null;
    try {
      const {buildMergePayload} = await import('../orders/orderMerge.service');
      merge = await buildMergePayload(id);
    } catch {
      merge = null;
    }

    for (const memberId of memberIds) {
      try {
        const memberRows = await mysql.query<any[]>(
          `${orderDetailSelect} WHERE o.id = ? LIMIT 1`,
          [memberId],
        );
        if (!memberRows?.length) {
          continue;
        }
        const memberDetail = mapOrderDetail(memberRows[0]);
        await notifyUserOrderStatus({
          orderId: memberDetail.id,
          userId: memberDetail.userId,
          orderNo: memberDetail.orderNo,
          product: memberDetail.product,
          dbStatus: 'CONFIRMED',
        });
      } catch {
        // Best-effort notify.
      }
    }

    return res.json({
      success: true,
      message:
        memberIds.length > 1
          ? `Confirmed ${memberIds.length} merged orders.`
          : 'Order confirmed successfully.',
      data: {...detail, statusHistory, merge},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to confirm order.',
    });
  }
});

const formatInr = (amount: number) =>
  `₹${Math.round(amount).toLocaleString('en-IN')}`;

/** Calendar YYYY-MM-DD in Asia/Kolkata (Render/DB clocks are UTC). */
const paymentIstYmd = (date = new Date()) =>
  date.toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'});

const paymentAddDaysYmd = (ymd: string, days: number) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
};

/**
 * Calendar date/month of donation stamps.
 * donated_at is already IST wall-clock (YYYY-MM-DD HH:mm:ss via istStamp) —
 * do NOT add +5:30 again or evening payments spill into the next IST day.
 */
const paymentStampIstDateSql = (engine: string, stampExpr: string) =>
  engine === 'mysql' ? `DATE(${stampExpr})` : `date(${stampExpr})`;

const paymentStampIstMonthSql = (engine: string, stampExpr: string) =>
  engine === 'mysql'
    ? `DATE_FORMAT(${stampExpr}, '%Y-%m')`
    : `strftime('%Y-%m', ${stampExpr})`;

const buildPaymentReportRows = async () => {
  await mysql.query('SELECT 1');
  const engine = mysql.getEngineName() || 'sqlite';
  const demoDonationFilter = demoDonationSql('d');
  const successFilter = `
    (
      UPPER(IFNULL(payment_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
      OR UPPER(IFNULL(donation_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
    )
  `;
  const stamp = 'IFNULL(donated_at, created_at)';
  const stampIstDate = paymentStampIstDateSql(engine, stamp);
  const stampIstMonth = paymentStampIstMonthSql(engine, stamp);
  const istToday = paymentIstYmd();
  const istWeekStart = paymentAddDaysYmd(istToday, -6);
  const istMonth = istToday.slice(0, 7);

  const todaySql = `SELECT IFNULL(SUM(amount), 0) AS total FROM donations d
         WHERE ${successFilter} AND ${stampIstDate} = ? ${demoDonationFilter}`;

  const weekSql = `SELECT IFNULL(SUM(amount), 0) AS total FROM donations d
         WHERE ${successFilter}
           AND ${stampIstDate} >= ? ${demoDonationFilter}`;

  const monthSql = `SELECT IFNULL(SUM(amount), 0) AS total FROM donations d
         WHERE ${successFilter}
           AND ${stampIstMonth} = ? ${demoDonationFilter}`;

  const refundSql = `
    SELECT IFNULL(SUM(amount), 0) AS total
    FROM donations d
    WHERE (
      UPPER(IFNULL(d.payment_status, '')) IN ('REFUNDED', 'REFUND', 'PENDING_REFUND')
      OR UPPER(IFNULL(d.donation_status, '')) IN ('REFUNDED', 'REFUND', 'PENDING_REFUND')
    )
    ${demoDonationFilter}
  `;

  const [todayRows, weekRows, monthRows, refundRows] = await Promise.all([
    mysql.query<any[]>(todaySql, [istToday]),
    mysql.query<any[]>(weekSql, [istWeekStart]),
    mysql.query<any[]>(monthSql, [istMonth]),
    mysql.query<any[]>(refundSql),
  ]);

  const today = num(todayRows?.[0]?.total);
  const week = num(weekRows?.[0]?.total);
  const month = num(monthRows?.[0]?.total);
  const refunds = num(refundRows?.[0]?.total);

  return [
    {
      id: 'today',
      label: 'Today',
      amount: formatInr(today),
      amountValue: today,
      status: today > 0 ? 'Sent' : 'Pending',
    },
    {
      id: 'week',
      label: 'This week',
      amount: formatInr(week),
      amountValue: week,
      status: week > 0 ? 'Sent' : 'Pending',
    },
    {
      id: 'month',
      label: 'This month',
      amount: formatInr(month),
      amountValue: month,
      status: month > 0 ? 'Sent' : 'Pending',
    },
    {
      id: 'refunds',
      label: 'Refunds',
      amount: formatInr(refunds),
      amountValue: refunds,
      status: refunds > 0 ? 'Pending' : 'Sent',
    },
  ];
};

router.get('/payment-reports', async (_req: Request, res: Response) => {
  try {
    const data = await buildPaymentReportRows();
    return res.json({
      success: true,
      data,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load payment reports.',
    });
  }
});

const paymentCategoryOf = (row: {
  donationType?: string;
  remarks?: string;
  occasion?: string;
}) => {
  const type = String(row.donationType || '').toUpperCase();
  const blob = `${row.remarks || ''} ${row.occasion || ''} ${type}`.toLowerCase();
  if (
    type.includes('MONTHLY') ||
    blob.includes('monthly support') ||
    blob.includes('monthly temple') ||
    blob.includes('autopay')
  ) {
    return 'MONTHLY_SUPPORT';
  }
  if (
    type === 'NITHYA_HOMAM' ||
    blob.includes('homam') ||
    blob.includes('nithya')
  ) {
    return 'NITHYA_HOMAM';
  }
  if (
    type === 'ANNADANAM' ||
    blob.includes('santharpana') ||
    blob.includes('annadanam') ||
    (blob.includes('anna') && !blob.includes('monthly'))
  ) {
    return 'ANNADANAM';
  }
  return 'OTHER';
};

const paymentCategoryLabel = (key: string) => {
  switch (String(key || '').toUpperCase()) {
    case 'MONTHLY_SUPPORT':
      return 'Monthly Support';
    case 'ANNADANAM':
      return 'Annadanam';
    case 'NITHYA_HOMAM':
      return 'Nithya Homam';
    default:
      return 'Other';
  }
};

router.get('/payment-reports/details', async (req: Request, res: Response) => {
  try {
    await ensureDonationColumns();
    const period = String(req.query.period || 'today').trim().toLowerCase();
    const category = String(req.query.category || 'ALL').trim().toUpperCase();
    const fromDate = String(req.query.fromDate || '').trim();
    const toDate = String(req.query.toDate || '').trim();
    const engine = mysql.getEngineName() || 'sqlite';
    const demoDonationFilter = demoDonationSql('d');
    const stamp = 'IFNULL(d.donated_at, d.created_at)';

    const whereClauses: string[] = [];
    const params: any[] = [];

    if (period === 'refunds') {
      whereClauses.push(`(
        UPPER(IFNULL(d.payment_status, '')) IN ('REFUNDED', 'REFUND', 'PENDING_REFUND')
        OR UPPER(IFNULL(d.donation_status, '')) IN ('REFUNDED', 'REFUND', 'PENDING_REFUND')
      )`);
    } else {
      whereClauses.push(`(
        UPPER(IFNULL(d.payment_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
        OR UPPER(IFNULL(d.donation_status, '')) IN ('SUCCESS', 'PAID', 'COMPLETED')
      )`);
    }

    const validFrom = /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? fromDate : '';
    const validTo = /^\d{4}-\d{2}-\d{2}$/.test(toDate) ? toDate : '';
    const stampIstDate = paymentStampIstDateSql(engine, stamp);
    const stampIstMonth = paymentStampIstMonthSql(engine, stamp);

    if (validFrom || validTo) {
      if (validFrom) {
        whereClauses.push(`${stampIstDate} >= ?`);
        params.push(validFrom);
      }
      if (validTo) {
        whereClauses.push(`${stampIstDate} <= ?`);
        params.push(validTo);
      }
    } else if (period === 'today') {
      whereClauses.push(`${stampIstDate} = ?`);
      params.push(paymentIstYmd());
    } else if (period === 'week') {
      whereClauses.push(`${stampIstDate} >= ?`);
      params.push(paymentAddDaysYmd(paymentIstYmd(), -6));
    } else if (period === 'month') {
      whereClauses.push(`${stampIstMonth} = ?`);
      params.push(paymentIstYmd().slice(0, 7));
    }

    const whereSql = `WHERE ${whereClauses.join(' AND ')} ${demoDonationFilter}`;
    const rows = await mysql.query<any[]>(
      `
      SELECT
        d.id,
        d.remarks,
        IFNULL(NULLIF(d.donor_name, ''), IFNULL(u.full_name, 'Devotee')) AS donorName,
        IFNULL(NULLIF(d.donor_phone, ''), IFNULL(u.mobile_number, '')) AS donorPhone,
        IFNULL(d.prefer_date, '') AS preferDate,
        IFNULL(d.occasion, '') AS occasion,
        IFNULL(d.for_whom, '') AS forWhom,
        IFNULL(d.person_name, '') AS personName,
        d.donation_type AS donationType,
        d.amount,
        d.payment_status AS paymentStatus,
        d.transaction_id AS transactionId,
        IFNULL(d.donated_at, d.created_at) AS donatedAt
      FROM donations d
      LEFT JOIN users u ON u.id = d.user_id
      ${whereSql}
      ORDER BY ${stamp} DESC, d.id DESC
      LIMIT 2000
      `,
      params,
    );

    const mapped = (rows || []).map((row: any) => {
      const remarks = String(row.remarks || '');
      const cat = paymentCategoryOf({
        donationType: row.donationType,
        remarks,
        occasion: row.occasion,
      });
      const purpose =
        String(row.occasion || '').trim() ||
        remarkField(remarks, 'Occasion') ||
        remarkField(remarks, 'Seva') ||
        paymentCategoryLabel(cat);
      return {
        id: String(row.id),
        name:
          String(row.donorName || '').trim() ||
          remarkField(remarks, 'Name') ||
          'Devotee',
        phone:
          String(row.donorPhone || '').trim() ||
          remarkField(remarks, 'Phone') ||
          '',
        amount: Number(row.amount || 0),
        amountLabel: formatInr(Number(row.amount || 0)),
        purpose,
        category: cat,
        categoryLabel: paymentCategoryLabel(cat),
        preferDate:
          String(row.preferDate || '').trim() ||
          remarkField(remarks, 'Prefer date') ||
          '',
        donatedAt: String(row.donatedAt || ''),
        transactionId: String(row.transactionId || ''),
        utr: resolveDonationUtr({
          transactionId: row.transactionId,
          remarks,
        }),
        remarks,
        paymentStatus: String(row.paymentStatus || ''),
      };
    });

    const filtered =
      category && category !== 'ALL'
        ? mapped.filter(item => item.category === category)
        : mapped;

    const totalsByCategory: Record<string, {count: number; amount: number}> = {};
    filtered.forEach(item => {
      const key = item.category;
      const cur = totalsByCategory[key] || {count: 0, amount: 0};
      cur.count += 1;
      cur.amount += Number(item.amount || 0);
      totalsByCategory[key] = cur;
    });

    const totalAmount = filtered.reduce(
      (sum, item) => sum + Number(item.amount || 0),
      0,
    );

    return res.json({
      success: true,
      data: {
        period,
        category,
        fromDate: validFrom || null,
        toDate: validTo || null,
        totalCount: filtered.length,
        totalAmount,
        totalAmountLabel: formatInr(totalAmount),
        categories: [
          {id: 'ALL', label: 'All'},
          {id: 'MONTHLY_SUPPORT', label: 'Monthly Support'},
          {id: 'ANNADANAM', label: 'Annadanam'},
          {id: 'NITHYA_HOMAM', label: 'Nithya Homam'},
          {id: 'OTHER', label: 'Other'},
        ],
        totalsByCategory: Object.entries(totalsByCategory).map(
          ([id, value]) => ({
            id,
            label: paymentCategoryLabel(id),
            count: value.count,
            amount: value.amount,
            amountLabel: formatInr(value.amount),
          }),
        ),
        items: filtered,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load payment details.',
    });
  }
});

const remarkField = (remarks: string, label: string) => {
  const match = String(remarks || '').match(new RegExp(`${label}:\\s*([^|]+)`, 'i'));
  return match ? match[1].trim() : '';
};

const exportMonth = (value: unknown) => {
  const month = String(value || '').replace(/\D/g, '').padStart(2, '0').slice(-2);
  return /^(0[1-9]|1[0-2])$/.test(month) ? month : '';
};

router.get('/payment-reports/export', async (req: Request, res: Response) => {
  try {
    const ExcelJS = (await import('exceljs')).default;
    const fs = await import('fs');
    const path = await import('path');
    const {uploadsRoot} = await import('../../middleware/upload.middleware');

    const summary = await buildPaymentReportRows();
    await ensureDonationColumns();
    const donations = await mysql.query<any[]>(`
      SELECT
        d.id,
        d.remarks,
        IFNULL(NULLIF(d.donor_name, ''), IFNULL(u.full_name, 'Devotee')) AS donorName,
        IFNULL(NULLIF(d.donor_phone, ''), IFNULL(u.mobile_number, '')) AS donorPhone,
        IFNULL(d.prefer_date, '') AS preferDate,
        IFNULL(d.occasion, '') AS occasion,
        IFNULL(d.for_whom, '') AS forWhom,
        IFNULL(d.person_name, '') AS personName,
        d.donation_type AS donationType,
        d.amount,
        d.payment_status AS paymentStatus,
        d.donation_status AS donationStatus,
        d.payment_method AS paymentMethod,
        d.transaction_id AS transactionId,
        IFNULL(d.donated_at, d.created_at) AS donatedAt
      FROM donations d
      LEFT JOIN users u ON u.id = d.user_id
      WHERE 1=1
      ${demoDonationSql('d')}
      ORDER BY d.id DESC
      LIMIT 1000
    `);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Japa Siddhi Admin';
    workbook.created = new Date();

    const summarySheet = workbook.addWorksheet('Payment Summary');
    summarySheet.columns = [
      {header: 'Period', key: 'label', width: 18},
      {header: 'Amount', key: 'amount', width: 16},
      {header: 'Value', key: 'amountValue', width: 14},
      {header: 'Status', key: 'status', width: 12},
    ];
    summary.forEach(row => summarySheet.addRow(row));
    summarySheet.getRow(1).font = {bold: true};

    const detailSheet = workbook.addWorksheet('Donations');
    detailSheet.columns = [
      {header: 'Serial No', key: 'sno', width: 12},
      {header: 'Name', key: 'donorName', width: 24},
      {header: 'Phone', key: 'donorPhone', width: 16},
      {header: 'Prefer date', key: 'preferDate', width: 16},
      {header: 'Occasion', key: 'occasion', width: 18},
      {header: 'For whom', key: 'forWhom', width: 16},
      {header: 'Person name', key: 'personName', width: 24},
      {header: 'Type', key: 'donationType', width: 16},
      {header: 'Amount', key: 'amount', width: 12},
      {header: 'Payment Status', key: 'paymentStatus', width: 16},
      {header: 'Donation Status', key: 'donationStatus', width: 16},
      {header: 'Method', key: 'paymentMethod', width: 14},
      {header: 'UTR / Txn ID', key: 'utr', width: 28},
      {header: 'Payment Date', key: 'donatedAt', width: 22},
    ];
    (donations || []).forEach((row: any, index: number) =>
      detailSheet.addRow({
        sno: index + 1,
        donorName: row.donorName || remarkField(row.remarks, 'Name') || 'Devotee',
        donorPhone: row.donorPhone || remarkField(row.remarks, 'Phone'),
        preferDate: row.preferDate || remarkField(row.remarks, 'Prefer date'),
        occasion: row.occasion || remarkField(row.remarks, 'Occasion'),
        forWhom: row.forWhom || remarkField(row.remarks, 'For whom'),
        personName: row.personName || remarkField(row.remarks, 'Person name'),
        donationType: row.donationType,
        amount: row.amount,
        paymentStatus: row.paymentStatus,
        donationStatus: row.donationStatus,
        paymentMethod: row.paymentMethod,
        utr: resolveDonationUtr({
          transactionId: row.transactionId,
          remarks: row.remarks,
        }),
        donatedAt: row.donatedAt,
      }),
    );
    detailSheet.getRow(1).font = {bold: true};

    const reportsDir = path.join(uploadsRoot, 'reports');
    fs.mkdirSync(reportsDir, {recursive: true});
    const fileName = `payment-reports-${Date.now()}.xlsx`;
    const filePath = path.join(reportsDir, fileName);
    await workbook.xlsx.writeFile(filePath);

    const host = `${req.protocol}://${req.get('host')}`;
    const downloadUrl = `${host}/uploads/reports/${fileName}`;

    // Also stream download for browser/direct clients.
    if (String(req.query.download || '') === '1') {
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileName}"`,
      );
      return res.sendFile(filePath);
    }

    return res.json({
      success: true,
      message: 'Excel report ready.',
      data: {
        fileName,
        url: downloadUrl,
        path: `/uploads/reports/${fileName}`,
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        base64: fs.readFileSync(filePath).toString('base64'),
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to export payment report.',
    });
  }
});

const mapLanguageRow = (row: any) => ({
  id: String(row.id),
  code: String(row.code || ''),
  name: String(row.name || ''),
  nativeName: String(row.nativeName || row.native_name || ''),
  active: Number(row.isActive ?? row.is_active ?? 0) === 1,
  isDefault: Number(row.isDefault ?? row.is_default ?? 0) === 1,
});

router.get('/languages', async (_req: Request, res: Response) => {
  try {
    await mysql.query('SELECT 1');
    const rows = await mysql.query<any[]>(`
      SELECT
        id,
        code,
        name,
        native_name AS nativeName,
        is_active AS isActive,
        is_default AS isDefault,
        display_order AS displayOrder
      FROM languages
      ORDER BY display_order ASC, name ASC
    `);
    return res.json({
      success: true,
      data: (rows || []).map(mapLanguageRow),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load languages.',
    });
  }
});

router.put('/languages/:id/status', async (req: Request, res: Response) => {
  try {
    await mysql.query('SELECT 1');
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({success: false, message: 'Invalid language id.'});
    }

    const activeRaw = req.body?.active;
    const active =
      activeRaw === true ||
      activeRaw === 1 ||
      String(activeRaw).toLowerCase() === 'true' ||
      String(activeRaw).toLowerCase() === 'active'
        ? 1
        : 0;

    // Keep at least one active language.
    if (active === 0) {
      const activeRows = await mysql.query<any[]>(`
        SELECT COUNT(*) AS total FROM languages WHERE is_active = 1 AND id <> ?
      `, [id]);
      if (num(activeRows?.[0]?.total) <= 0) {
        return res.status(400).json({
          success: false,
          message: 'At least one language must stay active.',
        });
      }
    }

    await mysql.query(
      `UPDATE languages SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [active, id],
    );

    const rows = await mysql.query<any[]>(`
      SELECT
        id, code, name, native_name AS nativeName,
        is_active AS isActive, is_default AS isDefault
      FROM languages WHERE id = ? LIMIT 1
    `, [id]);

    if (!rows?.[0]) {
      return res.status(404).json({success: false, message: 'Language not found.'});
    }

    return res.json({
      success: true,
      message: active ? 'Language activated.' : 'Language deactivated.',
      data: mapLanguageRow(rows[0]),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update language.',
    });
  }
});

router.post('/languages', async (req: Request, res: Response) => {
  try {
    await mysql.query('SELECT 1');
    const code = String(req.body?.code || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const nativeName = String(req.body?.nativeName || name).trim();
    if (!code || !name) {
      return res.status(400).json({
        success: false,
        message: 'Language code and name are required.',
      });
    }

    const existing = await mysql.query<any[]>(`
      SELECT id FROM languages WHERE code = ? LIMIT 1
    `, [code]);
    if (existing?.[0]) {
      await mysql.query(
        `UPDATE languages SET is_active = 1, name = ?, native_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [name, nativeName, existing[0].id],
      );
      const rows = await mysql.query<any[]>(`
        SELECT id, code, name, native_name AS nativeName,
               is_active AS isActive, is_default AS isDefault
        FROM languages WHERE id = ? LIMIT 1
      `, [existing[0].id]);
      return res.json({
        success: true,
        message: 'Language enabled.',
        data: mapLanguageRow(rows[0]),
      });
    }

    const orderRows = await mysql.query<any[]>(`
      SELECT IFNULL(MAX(display_order), 0) + 1 AS nextOrder FROM languages
    `);
    const displayOrder = num(orderRows?.[0]?.nextOrder) || 1;

    await mysql.query(
      `INSERT INTO languages
        (code, locale, name, native_name, direction, google_translate_code, is_default, is_active, display_order)
       VALUES (?, ?, ?, ?, 'LTR', ?, 0, 1, ?)`,
      [code, `${code}-IN`, name, nativeName, code, displayOrder],
    );

    const rows = await mysql.query<any[]>(`
      SELECT id, code, name, native_name AS nativeName,
             is_active AS isActive, is_default AS isDefault
      FROM languages WHERE code = ? LIMIT 1
    `, [code]);

    return res.status(201).json({
      success: true,
      message: 'Language added.',
      data: mapLanguageRow(rows[0]),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to add language.',
    });
  }
});

const sendExcelResponse = async (
  req: Request,
  res: Response,
  workbook: any,
  filePrefix: string,
) => {
  const fs = await import('fs');
  const path = await import('path');
  const {uploadsRoot} = await import('../../middleware/upload.middleware');

  const reportsDir = path.join(uploadsRoot, 'reports');
  fs.mkdirSync(reportsDir, {recursive: true});
  const fileName = `${filePrefix}-${Date.now()}.xlsx`;
  const filePath = path.join(reportsDir, fileName);
  await workbook.xlsx.writeFile(filePath);

  const host = `${req.protocol}://${req.get('host')}`;
  const downloadUrl = `${host}/uploads/reports/${fileName}`;

  if (String(req.query.download || '') === '1') {
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.sendFile(filePath);
  }

  return res.json({
    success: true,
    message: 'Excel report ready.',
    data: {
      fileName,
      url: downloadUrl,
      path: `/uploads/reports/${fileName}`,
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      base64: fs.readFileSync(filePath).toString('base64'),
    },
  });
};

const loadRegionAnalytics = async (region?: string) => {
  await ensureRegionColumn();
  const placeRows = await mysql.query<any[]>(`
    SELECT MIN(TRIM(u.region)) AS region
    FROM users u
    WHERE u.deleted_at IS NULL
      AND TRIM(COALESCE(u.region, '')) != ''
      ${demoUserSql('u')}
    GROUP BY LOWER(TRIM(u.region))
    ORDER BY 1
  `);
  const regions = (placeRows || [])
    .map((row: any) => String(row.region || '').trim())
    .filter(Boolean);
  const selected = String(region || '').trim();
  if (!selected) {
    return {
      regions,
      selected: '',
      people: 0,
      japaCount: 0,
      mantras: [] as Array<{name: string; japaCount: number; people: number}>,
      peopleRows: [] as Array<{
        name: string;
        phone: string;
        japaCount: number;
        mantras: string;
      }>,
    };
  }

  // Match the same LOWER(TRIM(...)) key used to build the dropdown.
  // Order by expressions (not camelCase aliases) so Postgres stays happy.
  const peopleRowsRaw = await mysql.query<any[]>(
    `
    SELECT
      u.id AS user_id,
      u.full_name AS full_name,
      u.mobile_country_code AS country_code,
      u.mobile_number AS mobile,
      COALESCE(SUM(js.session_count), 0) AS japa_count
    FROM users u
    LEFT JOIN japa_sessions js ON js.user_id = u.id
    WHERE u.deleted_at IS NULL
      AND LOWER(TRIM(COALESCE(u.region, ''))) = LOWER(TRIM(?))
      ${demoUserSql('u')}
    GROUP BY u.id, u.full_name, u.mobile_country_code, u.mobile_number
    ORDER BY COALESCE(SUM(js.session_count), 0) DESC, u.full_name ASC
    `,
    [selected],
  );

  const mantraRows = await mysql.query<any[]>(
    `
    SELECT
      js.user_id AS user_id,
      COALESCE(
        m.mantra_name,
        upm.mantra_name,
        CASE
          WHEN js.mantra_type = 'PERSONAL' THEN 'Private Japa'
          ELSE 'Japa'
        END
      ) AS mantra,
      COALESCE(SUM(js.session_count), 0) AS japa_count
    FROM japa_sessions js
    INNER JOIN users u ON u.id = js.user_id
    LEFT JOIN mantras m ON m.id = js.mantra_id
    LEFT JOIN user_personal_mantras upm ON upm.id = js.personal_mantra_id
    WHERE u.deleted_at IS NULL
      AND LOWER(TRIM(COALESCE(u.region, ''))) = LOWER(TRIM(?))
      ${demoUserSql('u')}
    GROUP BY js.user_id, m.mantra_name, upm.mantra_name, js.mantra_type
    HAVING COALESCE(SUM(js.session_count), 0) > 0
    `,
    [selected],
  );

  const mantrasByUser = new Map<number, Array<{name: string; japaCount: number}>>();
  const mantraTotals = new Map<string, {japaCount: number; people: Set<number>}>();
  (mantraRows || []).forEach((row: any) => {
    const userId = Number(row.user_id ?? row.userId ?? 0);
    const name = String(row.mantra || 'Japa').trim() || 'Japa';
    const count = Number(row.japa_count ?? row.japaCount ?? 0);
    if (!userId || count <= 0) {
      return;
    }
    const list = mantrasByUser.get(userId) || [];
    list.push({name, japaCount: count});
    mantrasByUser.set(userId, list);
    const total = mantraTotals.get(name) || {japaCount: 0, people: new Set<number>()};
    total.japaCount += count;
    total.people.add(userId);
    mantraTotals.set(name, total);
  });

  const peopleRows = (peopleRowsRaw || []).map((row: any) => {
    const userId = Number(row.user_id ?? row.userId ?? 0);
    const code = String(row.country_code ?? row.countryCode ?? '').replace(/\D/g, '');
    const mobile = String(row.mobile || '').replace(/\D/g, '');
    const chants = (mantrasByUser.get(userId) || [])
      .sort((a, b) => b.japaCount - a.japaCount)
      .map(item => `${item.name} (${item.japaCount})`);
    return {
      name: String(row.full_name ?? row.fullName ?? '').trim() || `User #${userId}`,
      phone: mobile ? `${code ? `+${code} ` : ''}${mobile}` : '',
      japaCount: Number(row.japa_count ?? row.japaCount ?? 0),
      mantras: chants.join(', '),
    };
  });

  const mantras = Array.from(mantraTotals.entries())
    .map(([name, total]) => ({
      name,
      japaCount: total.japaCount,
      people: total.people.size,
    }))
    .sort((a, b) => b.japaCount - a.japaCount);

  return {
    regions,
    selected,
    people: peopleRows.length,
    japaCount: peopleRows.reduce((sum, row) => sum + row.japaCount, 0),
    mantras,
    peopleRows,
  };
};

router.get('/region-analytics', async (req: Request, res: Response) => {
  try {
    const data = await loadRegionAnalytics(String(req.query.region || ''));
    return res.json({
      success: true,
      data: {
        regions: data.regions,
        selected: data.selected,
        people: data.people,
        japaCount: data.japaCount,
        mantras: data.mantras,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load region analytics.',
    });
  }
});

router.get('/dob-details', async (req: Request, res: Response) => {
  try {
    await mysql.query('SELECT 1');
    const type = String(req.query.type || '')
      .trim()
      .toLowerCase();
    const span = String(req.query.month || '').trim().toLowerCase();
    const dayRaw = String(req.query.day || req.query.date || '').trim();
    let dayFilter = '';
    let monthFromDay = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dayRaw)) {
      monthFromDay = dayRaw.slice(5, 7);
      dayFilter = dayRaw.slice(8, 10);
    } else if (/^\d{1,2}$/.test(dayRaw)) {
      dayFilter = dayRaw.padStart(2, '0');
    }
    const allYear =
      !dayFilter && (span === 'year' || span === 'all' || span === 'total');
    const month = dayFilter
      ? monthFromDay || exportMonth(req.query.month) || ''
      : allYear
        ? ''
        : exportMonth(req.query.month);
    if (
      type !== 'birthdays' &&
      type !== 'jayanthi' &&
      type !== 'vardhanti' &&
      type !== 'anniversary'
    ) {
      return res.status(400).json({
        success: false,
        message: 'Select birthdays, jayanthi, vardhanti, or anniversary.',
      });
    }
    if (!allYear && !month) {
      return res.status(400).json({
        success: false,
        message: 'Select a month, Total year, or a specific date.',
      });
    }

    const phoneOf = (code: string, number: string) =>
      `${String(code || '').trim()}${String(number || '').trim()}`.trim();

    if (type === 'birthdays') {
      const params: any[] = [];
      let dateSql = `AND substr(IFNULL(u.date_of_birth, ''), 6, 2) <> ''`;
      if (dayFilter && month) {
        dateSql += ` AND substr(IFNULL(u.date_of_birth, ''), 6, 2) = ? AND substr(IFNULL(u.date_of_birth, ''), 9, 2) = ?`;
        params.push(month, dayFilter);
      } else if (!allYear && month) {
        dateSql += ` AND substr(IFNULL(u.date_of_birth, ''), 6, 2) = ?`;
        params.push(month);
      }
      const rows = await mysql.query<any[]>(
        `
        SELECT
          u.id,
          u.full_name AS fullName,
          IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
          IFNULL(u.mobile_number, '') AS mobileNumber,
          u.date_of_birth AS dateOfBirth
        FROM users u
        WHERE u.deleted_at IS NULL
          ${dateSql}
          ${demoUserSql('u')}
        ORDER BY substr(u.date_of_birth, 6, 2), substr(u.date_of_birth, 9, 2), u.full_name
        `,
        params,
      );
      return res.json({
        success: true,
        data: {
          type,
          month: allYear ? 'year' : month,
          day: dayFilter || null,
          people: (rows || []).map((row: any) => ({
            id: String(row.id),
            userId: Number(row.id) || null,
            fullName: row.fullName || 'Devotee',
            phone: phoneOf(row.mobileCountryCode, row.mobileNumber),
            date: row.dateOfBirth || '',
          })),
        },
      });
    }

    await ensureDonationColumns();
    const occasionTitle =
      type === 'jayanthi'
        ? 'Jayanthi'
        : type === 'vardhanti'
          ? 'Vardhanti'
          : 'Anniversary';
    const params: any[] = [occasionTitle];
    let dateSql = `AND substr(IFNULL(d.prefer_date, ''), 6, 2) <> ''`;
    if (dayFilter && month) {
      dateSql += ` AND substr(IFNULL(d.prefer_date, ''), 6, 2) = ? AND substr(IFNULL(d.prefer_date, ''), 9, 2) = ?`;
      params.push(month, dayFilter);
    } else if (!allYear && month) {
      dateSql += ` AND substr(IFNULL(d.prefer_date, ''), 6, 2) = ?`;
      params.push(month);
    }
    const rows = await mysql.query<any[]>(
      `
      SELECT
        d.id,
        d.user_id AS userId,
        IFNULL(NULLIF(d.donor_name, ''), IFNULL(u.full_name, 'Devotee')) AS fullName,
        IFNULL(NULLIF(d.donor_phone, ''), IFNULL(u.mobile_number, '')) AS donorPhone,
        IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
        IFNULL(u.mobile_number, '') AS mobileNumber,
        IFNULL(d.prefer_date, '') AS preferDate,
        IFNULL(d.for_whom, '') AS forWhom,
        IFNULL(d.person_name, '') AS personName,
        d.remarks
      FROM donations d
      LEFT JOIN users u ON u.id = d.user_id
      WHERE lower(IFNULL(d.occasion, '')) = lower(?)
        ${dateSql}
        ${demoDonationSql('d')}
      ORDER BY substr(IFNULL(d.prefer_date, ''), 6, 2), d.prefer_date, d.id
      `,
      params,
    );
    return res.json({
      success: true,
      data: {
        type,
        month: allYear ? 'year' : month,
        day: dayFilter || null,
        people: (rows || []).map((row: any) => {
          const remarkPhone = remarkField(row.remarks, 'Phone');
          const phone =
            String(row.donorPhone || '').trim() ||
            phoneOf(row.mobileCountryCode, row.mobileNumber) ||
            remarkPhone;
          const userId = Number(row.userId || 0) || null;
          return {
            id: String(row.id),
            userId,
            fullName:
              row.fullName || remarkField(row.remarks, 'Name') || 'Devotee',
            phone,
            date: row.preferDate || remarkField(row.remarks, 'Prefer date'),
            forWhom: row.forWhom || remarkField(row.remarks, 'For whom'),
            personName:
              row.personName || remarkField(row.remarks, 'Person name'),
          };
        }),
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load DOB details.',
    });
  }
});

router.post('/dob-details/notify', async (req: Request, res: Response) => {
  try {
    const type = String(req.body?.type || '')
      .trim()
      .toLowerCase();
    const message = String(req.body?.message || '').trim();
    const scheduleRaw = String(req.body?.schedule || 'Now');
    const scheduledAt = req.body?.scheduledAt
      ? String(req.body.scheduledAt)
      : undefined;
    const userIds = Array.isArray(req.body?.userIds)
      ? req.body.userIds
          .map((id: any) => Number(id))
          .filter((id: number) => Number.isFinite(id) && id > 0)
      : [];

    if (
      type !== 'birthdays' &&
      type !== 'jayanthi' &&
      type !== 'vardhanti' &&
      type !== 'anniversary'
    ) {
      return res.status(400).json({
        success: false,
        message: 'Select birthdays, jayanthi, vardhanti, or anniversary.',
      });
    }
    if (!userIds.length) {
      return res.status(400).json({
        success: false,
        message: 'Select at least one devotee with an app account.',
      });
    }
    if (!message) {
      return res.status(400).json({
        success: false,
        message: 'Enter a message to send.',
      });
    }

    const defaultTitle =
      type === 'birthdays'
        ? 'Happy Birthday'
        : type === 'jayanthi'
          ? 'Happy Jayanthi'
          : type === 'vardhanti'
            ? 'Happy Vardhanti'
            : 'Happy Anniversary';
    const title = String(req.body?.title || '').trim() || defaultTitle;
    const linkUrl = String(req.body?.linkUrl || req.body?.url || '').trim();
    const linkLabel = linkUrl
      ? String(req.body?.linkLabel || req.body?.linkName || '')
          .trim()
          .slice(0, 60)
      : '';

    const {sendAdminNotification} = await import('./adminNotification.service');
    const result = await sendAdminNotification({
      title,
      message,
      targetRaw: 'All users',
      scheduleRaw,
      scheduledAt,
      userIds,
      bypassHours: true,
      actionType: 'DOB_WISH',
      url: linkUrl || undefined,
      link: linkUrl || undefined,
      linkLabel: linkLabel || undefined,
      extraData: linkLabel
        ? {linkLabel, linkName: linkLabel}
        : undefined,
    });

    let whatsappResult: any = null;
    if (scheduleRaw === 'Now') {
      try {
        const {sendBirthdayWhatsAppWishes} = await import(
          '../../services/aisensy.service'
        );
        whatsappResult = await sendBirthdayWhatsAppWishes({
          userIds,
          title,
          message,
        });
      } catch (waErr: any) {
        console.warn(
          '[Admin DOB] WhatsApp broadcast error:',
          waErr?.message || waErr,
        );
      }
    }

    let messageWithWa = result.message;
    if (whatsappResult?.sentCount && Number(whatsappResult.sentCount) > 0) {
      messageWithWa = `${result.message} & WhatsApp sent to ${whatsappResult.sentCount} devotees.`;
    } else if (whatsappResult && Number(whatsappResult.failedCount) > 0) {
      messageWithWa = `${result.message}\n⚠️ WhatsApp delivery failed for ${whatsappResult.failedCount} devotee(s) (check AiSensy API key / campaign setup).`;
    }

    return res.status(result.mode === 'scheduled' ? 202 : 200).json({
      success: true,
      message: messageWithWa,
      data: {
        ...result,
        whatsapp: whatsappResult,
      },
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to send DOB notification.',
    });
  }
});

/** Preview tomorrow's birthdays (dry-run without sending) in IST */
router.get('/birthdays/advance-preview', async (req: Request, res: Response) => {
  try {
    const { runAdvanceBirthdaySweep } = await import('../notification/advanceBirthdayReminder.service');
    const result = await runAdvanceBirthdaySweep({ dryRun: true });
    return res.json({ success: true, data: result });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to preview advance birthdays.' });
  }
});

/** Manually trigger tomorrow's advance birthday sweep in IST */
router.post('/birthdays/advance-trigger', async (req: Request, res: Response) => {
  try {
    const { runAdvanceBirthdaySweep } = await import('../notification/advanceBirthdayReminder.service');
    const result = await runAdvanceBirthdaySweep({ dryRun: false });
    return res.json({
      success: true,
      message: `Advance birthday sweep completed: ${result.sentInApp} In-App, ${result.sentWhatsApp} WhatsApp.`,
      data: result,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to trigger advance birthdays.' });
  }
});

/** Preview today's 6:00 AM birthdays (dry-run without sending) in IST */
router.get('/birthdays/today-preview', async (req: Request, res: Response) => {
  try {
    const { runTodayBirthdaySweep } = await import('../notification/advanceBirthdayReminder.service');
    const result = await runTodayBirthdaySweep({ dryRun: true });
    return res.json({ success: true, data: result });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to preview today birthdays.' });
  }
});

/** Manually trigger today's 6:00 AM birthday sweep with all_birthday_wishes in IST */
router.post('/birthdays/today-trigger', async (req: Request, res: Response) => {
  try {
    const { runTodayBirthdaySweep } = await import('../notification/advanceBirthdayReminder.service');
    const result = await runTodayBirthdaySweep({ dryRun: false });
    return res.json({
      success: true,
      message: `Today birthday sweep completed: ${result.sentInApp} In-App, ${result.sentWhatsApp} WhatsApp.`,
      data: result,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to trigger today birthdays.' });
  }
});

router.get('/reports/export', async (req: Request, res: Response) => {
  try {
    await mysql.query('SELECT 1');
    const ExcelJS = (await import('exceljs')).default;
    const type = String(req.query.type || 'all').toLowerCase();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Japa Siddhi Admin';
    workbook.created = new Date();

    const addUsers = async () => {
      await ensureAdminUserProfileColumns();
      const rows = await mysql.query<any[]>(`
        SELECT
          u.id AS userId,
          IFNULL(u.full_name, '') AS fullName,
          TRIM(
            IFNULL(u.mobile_country_code, '') || IFNULL(u.mobile_number, '')
          ) AS phone,
          IFNULL(u.date_of_birth, '') AS dob,
          IFNULL(ci.name, '') AS city,
          IFNULL(s.name, '') AS state,
          IFNULL(u.postal_code, '') AS pinCode,
          IFNULL(u.gothram, '') AS gothram,
          IFNULL(u.nakshatram, '') AS star,
          IFNULL(u.address, '') AS address,
          IFNULL((
            SELECT SUM(js.session_count)
            FROM japa_sessions js
            WHERE js.user_id = u.id
              AND (
                js.remarks IS NULL
                OR TRIM(js.remarks) = ''
                OR (
                  lower(js.remarks) NOT LIKE 'challenge%'
                  AND lower(js.remarks) NOT LIKE '%challenge japa%'
                )
              )
          ), 0) AS totalJapa
        FROM users u
        LEFT JOIN states s ON u.state_id = s.id
        LEFT JOIN cities ci ON u.city_id = ci.id
        WHERE u.deleted_at IS NULL
        ${demoUserSql('u')}
        ORDER BY u.id ASC
        LIMIT 10000
      `);
      const sheet = workbook.addWorksheet('User Data');
      sheet.columns = [
        {header: 'User ID', key: 'userId', width: 10},
        {header: 'Full Name', key: 'fullName', width: 26},
        {header: 'Phone No', key: 'phone', width: 16},
        {header: 'DOB', key: 'dob', width: 14},
        {header: 'City', key: 'city', width: 18},
        {header: 'State', key: 'state', width: 18},
        {header: 'Pincode', key: 'pinCode', width: 12},
        {header: 'Gothram', key: 'gothram', width: 18},
        {header: 'Star', key: 'star', width: 16},
        {header: 'Address', key: 'address', width: 36},
        {header: 'Total Japa Count', key: 'totalJapa', width: 16},
      ];
      (rows || []).forEach((row: any) => {
        sheet.addRow({
          userId: row.userId ?? row.user_id ?? '',
          fullName: row.fullName || row.full_name || '',
          phone: String(row.phone || '').trim(),
          dob: String(row.dob || '').slice(0, 10),
          city: row.city || '',
          state: row.state || '',
          pinCode: row.pinCode || row.pin_code || '',
          gothram: row.gothram || '',
          star: row.star || '',
          address: row.address || '',
          totalJapa: Number(row.totalJapa ?? row.total_japa ?? 0),
        });
      });
      sheet.getRow(1).font = {bold: true};
    };

    const addJapa = async () => {
      const challengeFilter = `
        AND (
          js.remarks IS NULL
          OR TRIM(js.remarks) = ''
          OR (
            lower(js.remarks) NOT LIKE 'challenge%'
            AND lower(js.remarks) NOT LIKE '%challenge japa%'
          )
        )
      `;

      // Lifetime total across ALL mantras per user (for Total Count column).
      // Include orphaned sessions (user row missing) so history is never dropped.
      const lifetimeRows = await mysql.query<any[]>(`
        SELECT
          js.user_id AS userId,
          COALESCE(SUM(js.session_count), 0) AS allMantraTotal
        FROM japa_sessions js
        WHERE 1=1
        ${challengeFilter}
        GROUP BY js.user_id
      `);
      const lifetimeByUser = new Map<number, number>();
      (lifetimeRows || []).forEach((row: any) => {
        const id = Number(row.userId ?? row.user_id ?? 0);
        if (id) {
          lifetimeByUser.set(
            id,
            Number(row.allMantraTotal ?? row.all_mantra_total ?? 0),
          );
        }
      });

      // Sheet 1: daily rows — keep every historical chant day
      const dailyRows = await mysql.query<any[]>(`
        SELECT
          js.user_id AS userId,
          COALESCE(
            NULLIF(TRIM(u.full_name), ''),
            NULLIF(TRIM(js.user_name), ''),
            NULLIF(TRIM(js.user_email), ''),
            CASE
              WHEN js.user_id IS NOT NULL THEN 'User #' || js.user_id
              ELSE 'Devotee'
            END
          ) AS userName,
          IFNULL(js.user_email, u.email) AS userEmail,
          DATE(js.created_at, '+5 hours', '30 minutes') AS japaDate,
          COALESCE(
            m.mantra_name,
            upm.mantra_name,
            CASE
              WHEN js.mantra_type = 'PERSONAL' THEN 'Private Japa'
              ELSE 'Japa'
            END
          ) AS japaName,
          COALESCE(SUM(js.session_count), 0) AS japaCount
        FROM japa_sessions js
        LEFT JOIN users u ON u.id = js.user_id
        LEFT JOIN mantras m ON m.id = js.mantra_id
        LEFT JOIN user_personal_mantras upm ON upm.id = js.personal_mantra_id
        WHERE 1=1
        ${challengeFilter}
        GROUP BY
          js.user_id,
          DATE(js.created_at, '+5 hours', '30 minutes'),
          js.mantra_id,
          js.personal_mantra_id,
          js.mantra_type,
          u.full_name,
          u.email,
          js.user_name,
          js.user_email,
          m.mantra_name,
          upm.mantra_name
        HAVING COALESCE(SUM(js.session_count), 0) > 0
        ORDER BY japaDate DESC, userName ASC, japaName ASC
        LIMIT 50000
      `);

      const dailySheet = workbook.addWorksheet('Japa by Date');
      dailySheet.columns = [
        {header: 'S.No', key: 'sno', width: 8},
        {header: 'User Name', key: 'userName', width: 26},
        {header: 'Email', key: 'userEmail', width: 28},
        {header: 'Date', key: 'japaDate', width: 14},
        {header: 'Japa Name', key: 'japaName', width: 28},
        {header: 'Japa Count', key: 'japaCount', width: 12},
        {header: 'Total Count', key: 'totalCount', width: 14},
      ];
      (dailyRows || []).forEach((row: any, index: number) => {
        const userId = Number(row.userId ?? row.user_id ?? 0);
        const name = String(row.userName || row.user_name || '').trim();
        dailySheet.addRow({
          sno: index + 1,
          userName: name && name.toLowerCase() !== 'devotee'
            ? name
            : String(row.userEmail || row.user_email || name || `User #${userId}`),
          userEmail: row.userEmail || row.user_email || '',
          japaDate: String(row.japaDate || row.japa_date || '').slice(0, 10),
          japaName: row.japaName || row.japa_name || 'Japa',
          japaCount: Number(row.japaCount ?? row.japa_count ?? 0),
          totalCount: lifetimeByUser.get(userId) || 0,
        });
      });
      dailySheet.getRow(1).font = {bold: true};

      // Sheet 2: per-mantra count + overall total across all mantras
      const totalRows = await mysql.query<any[]>(`
        SELECT
          js.user_id AS userId,
          COALESCE(
            NULLIF(TRIM(u.full_name), ''),
            NULLIF(TRIM(js.user_name), ''),
            NULLIF(TRIM(js.user_email), ''),
            CASE
              WHEN js.user_id IS NOT NULL THEN 'User #' || js.user_id
              ELSE 'Devotee'
            END
          ) AS userName,
          IFNULL(js.user_email, u.email) AS userEmail,
          COALESCE(
            m.mantra_name,
            upm.mantra_name,
            CASE
              WHEN js.mantra_type = 'PERSONAL' THEN 'Private Japa'
              ELSE 'Japa'
            END
          ) AS japaName,
          COALESCE(SUM(js.session_count), 0) AS japaCount
        FROM japa_sessions js
        LEFT JOIN users u ON u.id = js.user_id
        LEFT JOIN mantras m ON m.id = js.mantra_id
        LEFT JOIN user_personal_mantras upm ON upm.id = js.personal_mantra_id
        WHERE 1=1
        ${challengeFilter}
        GROUP BY
          js.user_id,
          js.mantra_id,
          js.personal_mantra_id,
          js.mantra_type,
          u.full_name,
          u.email,
          js.user_name,
          js.user_email,
          m.mantra_name,
          upm.mantra_name
        HAVING COALESCE(SUM(js.session_count), 0) > 0
        ORDER BY userName ASC, japaCount DESC
        LIMIT 50000
      `);

      const totalsSheet = workbook.addWorksheet('Mantra Totals');
      totalsSheet.columns = [
        {header: 'S.No', key: 'sno', width: 8},
        {header: 'User Name', key: 'userName', width: 26},
        {header: 'Email', key: 'userEmail', width: 28},
        {header: 'Japa Name', key: 'japaName', width: 28},
        {header: 'Japa Count', key: 'japaCount', width: 12},
        {header: 'Total Count', key: 'totalCount', width: 14},
      ];
      (totalRows || []).forEach((row: any, index: number) => {
        const userId = Number(row.userId ?? row.user_id ?? 0);
        const name = String(row.userName || row.user_name || '').trim();
        totalsSheet.addRow({
          sno: index + 1,
          userName: name && name.toLowerCase() !== 'devotee'
            ? name
            : String(row.userEmail || row.user_email || name || `User #${userId}`),
          userEmail: row.userEmail || row.user_email || '',
          japaName: row.japaName || row.japa_name || 'Japa',
          japaCount: Number(row.japaCount ?? row.japa_count ?? 0),
          totalCount: lifetimeByUser.get(userId) || 0,
        });
      });
      totalsSheet.getRow(1).font = {bold: true};

      // Sheet 3: one row per user with overall japa total
      const userTotalRows = await mysql.query<any[]>(`
        SELECT
          u.id AS userId,
          IFNULL(u.full_name, 'Devotee') AS userName,
          IFNULL(u.email, '') AS email,
          TRIM(
            IFNULL(u.mobile_country_code, '') || IFNULL(u.mobile_number, '')
          ) AS mobile,
          COALESCE(SUM(js.session_count), 0) AS totalJapa
        FROM users u
        LEFT JOIN japa_sessions js
          ON js.user_id = u.id
          AND (
            js.remarks IS NULL
            OR TRIM(js.remarks) = ''
            OR (
              lower(js.remarks) NOT LIKE 'challenge%'
              AND lower(js.remarks) NOT LIKE '%challenge japa%'
            )
          )
        WHERE u.deleted_at IS NULL
        ${demoUserSql('u')}
        GROUP BY u.id, u.full_name, u.email, u.mobile_country_code, u.mobile_number
        ORDER BY totalJapa DESC, userName ASC
        LIMIT 10000
      `);

      const usersSheet = workbook.addWorksheet('User Totals');
      usersSheet.columns = [
        {header: 'S.No', key: 'sno', width: 8},
        {header: 'User Name', key: 'userName', width: 26},
        {header: 'Email', key: 'email', width: 28},
        {header: 'Mobile', key: 'mobile', width: 16},
        {header: 'Total Japa Count', key: 'totalJapa', width: 16},
      ];
      (userTotalRows || []).forEach((row: any, index: number) => {
        usersSheet.addRow({
          sno: index + 1,
          userName: row.userName || row.user_name || 'Devotee',
          email: row.email || '',
          mobile: row.mobile || '',
          totalJapa: Number(row.totalJapa ?? row.total_japa ?? 0),
        });
      });
      usersSheet.getRow(1).font = {bold: true};
    };

    const addChallenges = async (challengeIdFilter?: number) => {
      const idFilter =
        challengeIdFilter && challengeIdFilter > 0
          ? `WHERE c.id = ${challengeIdFilter}`
          : '';
      const summaryRows = await mysql.query<any[]>(`
        SELECT
          c.id,
          c.title,
          c.challenge_type AS challengeType,
          c.target_value AS targetValue,
          c.start_date AS startDate,
          c.end_date AS endDate,
          c.is_active AS isActive,
          COUNT(cp.id) AS participants,
          SUM(
            CASE
              WHEN cp.id IS NULL THEN 0
              WHEN IFNULL(cp.is_completed, 0) = 1 THEN 1
              WHEN IFNULL(c.target_value, 0) > 0
                AND IFNULL(cp.current_value, 0) >= c.target_value THEN 1
              ELSE 0
            END
          ) AS completed,
          IFNULL(AVG(${challengeProgressPctSql}), 0) AS avgProgress,
          SUM(CASE WHEN ${challengeProgressPctSql} = 0 THEN 1 ELSE 0 END) AS bucket0,
          SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 1 AND 25 THEN 1 ELSE 0 END) AS bucket25,
          SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 26 AND 50 THEN 1 ELSE 0 END) AS bucket50,
          SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 51 AND 75 THEN 1 ELSE 0 END) AS bucket75,
          SUM(CASE WHEN ${challengeProgressPctSql} BETWEEN 76 AND 99 THEN 1 ELSE 0 END) AS bucket99,
          SUM(CASE WHEN ${challengeProgressPctSql} >= 100 THEN 1 ELSE 0 END) AS bucket100
        FROM challenges c
        LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id
        ${idFilter}
        GROUP BY
          c.id,
          c.title,
          c.challenge_type,
          c.target_value,
          c.start_date,
          c.end_date,
          c.is_active
        ORDER BY c.id DESC
        LIMIT 2000
      `);

      const summarySheet = workbook.addWorksheet('Challenge Summary');
      summarySheet.columns = [
        {header: 'ID', key: 'id', width: 8},
        {header: 'Title', key: 'title', width: 28},
        {header: 'Type', key: 'challengeType', width: 16},
        {header: 'Target', key: 'targetValue', width: 12},
        {header: 'Start', key: 'startDate', width: 14},
        {header: 'End', key: 'endDate', width: 14},
        {header: 'Active', key: 'isActive', width: 10},
        {header: 'Joined', key: 'participants', width: 10},
        {header: 'Completed', key: 'completed', width: 12},
        {header: 'Completion %', key: 'completionRate', width: 14},
        {header: 'Avg Progress %', key: 'avgProgress', width: 14},
        {header: '0%', key: 'bucket0', width: 8},
        {header: '1-25%', key: 'bucket25', width: 10},
        {header: '26-50%', key: 'bucket50', width: 10},
        {header: '51-75%', key: 'bucket75', width: 10},
        {header: '76-99%', key: 'bucket99', width: 10},
        {header: '100%', key: 'bucket100', width: 8},
      ];
      (summaryRows || []).forEach((row: any) => {
        const participants = Number(row.participants || 0);
        const completed = Number(row.completed || 0);
        summarySheet.addRow({
          id: row.id,
          title: row.title,
          challengeType: row.challengeType,
          targetValue: Number(row.targetValue || 0),
          startDate: row.startDate,
          endDate: row.endDate,
          isActive: Number(row.isActive) === 1 ? 'Yes' : 'No',
          participants,
          completed,
          completionRate:
            participants > 0
              ? Math.round((completed * 100) / participants)
              : 0,
          avgProgress: Math.round(Number(row.avgProgress || 0)),
          bucket0: Number(row.bucket0 || 0),
          bucket25: Number(row.bucket25 || 0),
          bucket50: Number(row.bucket50 || 0),
          bucket75: Number(row.bucket75 || 0),
          bucket99: Number(row.bucket99 || 0),
          bucket100: Number(row.bucket100 || 0),
        });
      });
      summarySheet.getRow(1).font = {bold: true};

      const participantFilter =
        challengeIdFilter && challengeIdFilter > 0
          ? `AND c.id = ${challengeIdFilter}`
          : '';
      const participantRows = await mysql.query<any[]>(`
        SELECT
          c.id AS challengeId,
          c.title AS challengeTitle,
          c.target_value AS targetValue,
          u.id AS userId,
          IFNULL(u.full_name, 'Devotee') AS userName,
          IFNULL(u.email, '') AS email,
          IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
          IFNULL(u.mobile_number, '') AS mobileNumber,
          IFNULL(cp.current_value, 0) AS currentValue,
          IFNULL(cp.is_completed, 0) AS isCompleted,
          cp.completed_at AS completedAt,
          ${challengeProgressPctSql} AS progressPct,
          IFNULL(cp.reward_given, 0) AS rewardGiven,
          cp.created_at AS joinedAt
        FROM challenge_participants cp
        INNER JOIN challenges c ON c.id = cp.challenge_id
        LEFT JOIN users u ON u.id = cp.user_id
        WHERE 1=1
        ${participantFilter}
        ORDER BY c.id DESC, progressPct DESC, cp.id ASC
        LIMIT 20000
      `);

      const peopleSheet = workbook.addWorksheet('Participants Progress');
      peopleSheet.columns = [
        {header: 'S.No', key: 'sno', width: 8},
        {header: 'Challenge', key: 'challengeTitle', width: 28},
        {header: 'User Name', key: 'userName', width: 24},
        {header: 'Email', key: 'email', width: 28},
        {header: 'Mobile', key: 'mobile', width: 16},
        {header: 'Current Count', key: 'currentValue', width: 14},
        {header: 'Target', key: 'targetValue', width: 12},
        {header: 'Progress %', key: 'progressPct', width: 12},
        {header: 'Completed', key: 'completed', width: 12},
        {header: 'Completed At', key: 'completedAt', width: 20},
        {header: 'Reward Given', key: 'rewardGiven', width: 14},
        {header: 'Joined At', key: 'joinedAt', width: 20},
      ];
      (participantRows || []).forEach((row: any, index: number) => {
        const pct = Number(row.progressPct ?? 0);
        const mobile = `${row.mobileCountryCode || ''}${row.mobileNumber || ''}`.trim();
        peopleSheet.addRow({
          sno: index + 1,
          challengeTitle: row.challengeTitle || '',
          userName: row.userName || 'Devotee',
          email: row.email || '',
          mobile,
          currentValue: Number(row.currentValue || 0),
          targetValue: Number(row.targetValue || 0),
          progressPct: pct,
          completed:
            Number(row.isCompleted) === 1 || pct >= 100 ? 'Yes' : 'No',
          completedAt: row.completedAt || '',
          rewardGiven: Number(row.rewardGiven) === 1 ? 'Yes' : 'No',
          joinedAt: row.joinedAt || '',
        });
      });
      peopleSheet.getRow(1).font = {bold: true};
    };

    const addDonations = async () => {
      await ensureDonationColumns();
      const rows = await mysql.query<any[]>(`
        SELECT
          d.id,
          d.remarks,
          IFNULL(NULLIF(d.donor_name, ''), IFNULL(u.full_name, 'Devotee')) AS donorName,
          IFNULL(NULLIF(d.donor_phone, ''), IFNULL(u.mobile_number, '')) AS donorPhone,
          IFNULL(d.prefer_date, '') AS preferDate,
          IFNULL(d.occasion, '') AS occasion,
          IFNULL(d.for_whom, '') AS forWhom,
          IFNULL(d.person_name, '') AS personName,
          d.donation_type AS donationType,
          d.amount,
          d.payment_status AS paymentStatus,
          d.donation_status AS donationStatus,
          d.payment_method AS paymentMethod,
          d.transaction_id AS transactionId,
          IFNULL(d.donated_at, d.created_at) AS donatedAt
        FROM donations d
        LEFT JOIN users u ON u.id = d.user_id
        WHERE 1=1
        ${demoDonationSql('d')}
        ORDER BY d.id DESC
        LIMIT 5000
      `);
      const sheet = workbook.addWorksheet('Donations');
      sheet.columns = [
        {header: 'Serial No', key: 'sno', width: 12},
        {header: 'Name', key: 'donorName', width: 24},
        {header: 'Phone', key: 'donorPhone', width: 16},
        {header: 'Prefer date', key: 'preferDate', width: 16},
        {header: 'Occasion', key: 'occasion', width: 18},
        {header: 'For whom', key: 'forWhom', width: 16},
        {header: 'Person name', key: 'personName', width: 24},
        {header: 'Type', key: 'donationType', width: 16},
        {header: 'Amount', key: 'amount', width: 12},
        {header: 'Payment Status', key: 'paymentStatus', width: 16},
        {header: 'Donation Status', key: 'donationStatus', width: 16},
        {header: 'Method', key: 'paymentMethod', width: 14},
        {header: 'UTR / Txn ID', key: 'utr', width: 28},
        {header: 'Payment Date', key: 'donatedAt', width: 22},
      ];
      (rows || []).forEach((row: any, index: number) =>
        sheet.addRow({
          sno: index + 1,
          donorName: row.donorName || remarkField(row.remarks, 'Name') || 'Devotee',
          donorPhone: row.donorPhone || remarkField(row.remarks, 'Phone'),
          preferDate: row.preferDate || remarkField(row.remarks, 'Prefer date'),
          occasion: row.occasion || remarkField(row.remarks, 'Occasion'),
          forWhom: row.forWhom || remarkField(row.remarks, 'For whom'),
          personName: row.personName || remarkField(row.remarks, 'Person name'),
          donationType: row.donationType,
          amount: row.amount,
          paymentStatus: row.paymentStatus,
          donationStatus: row.donationStatus,
          paymentMethod: row.paymentMethod,
          utr: resolveDonationUtr({
            transactionId: row.transactionId,
            remarks: row.remarks,
          }),
          donatedAt: row.donatedAt,
        }),
      );
      sheet.getRow(1).font = {bold: true};
    };

    const addSevaDonationsSheet = async (query: any) => {
      await ensureDonationColumns();
      const sevaType = String(query.sevaType || query.type || 'ALL').toUpperCase();
      const scope = String(query.scope || 'all').toLowerCase();
      const preferDate = String(query.preferDate || '').trim();
      // Nithya Homam month filter = payment month (donated_at), not prefer_date.
      const paymentMonth = String(
        query.paymentMonth || query.preferMonth || '',
      ).trim();

      const today = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());

      const whereClauses: string[] = ["UPPER(IFNULL(d.payment_status, 'SUCCESS')) = 'SUCCESS'"];
      const params: any[] = [];

      if (sevaType === 'ANNADANAM') {
        whereClauses.push(
          `(
            UPPER(IFNULL(d.donation_type, '')) = 'ANNADANAM'
            OR LOWER(IFNULL(d.remarks, '')) LIKE '%santharpana%'
            OR LOWER(IFNULL(d.remarks, '')) LIKE '%annadanam%'
            OR (
              LOWER(IFNULL(d.remarks, '')) LIKE '%anna%'
              AND LOWER(IFNULL(d.remarks, '')) NOT LIKE '%monthly%'
            )
          )`,
        );
        whereClauses.push("LOWER(IFNULL(d.remarks, '')) NOT LIKE '%homam%'");
        whereClauses.push("UPPER(IFNULL(d.donation_type, '')) NOT LIKE '%MONTHLY%'");
        whereClauses.push(
          "LOWER(CONCAT(IFNULL(d.remarks, ''), ' ', IFNULL(d.occasion, ''))) NOT LIKE '%monthly support%'",
        );
        whereClauses.push(
          "LOWER(CONCAT(IFNULL(d.remarks, ''), ' ', IFNULL(d.occasion, ''))) NOT LIKE '%monthly temple%'",
        );
      } else if (sevaType === 'NITHYA_HOMAM') {
        whereClauses.push(
          "(UPPER(IFNULL(d.donation_type, '')) = 'NITHYA_HOMAM' OR LOWER(IFNULL(d.remarks, '')) LIKE '%homam%')",
        );
      }

      if (/^\d{4}-\d{2}$/.test(paymentMonth)) {
        whereClauses.push(
          "d.donated_at IS NOT NULL AND TRIM(IFNULL(d.donated_at, '')) <> '' AND SUBSTR(IFNULL(d.donated_at, ''), 1, 7) = ?",
        );
        params.push(paymentMonth);
      }

      if (preferDate === '__none__' || preferDate.toLowerCase() === 'none') {
        whereClauses.push(
          "(d.prefer_date IS NULL OR TRIM(IFNULL(d.prefer_date, '')) = '')",
        );
      } else if (preferDate && /^\d{4}-\d{2}-\d{2}$/.test(preferDate)) {
        whereClauses.push(
          `(
            d.prefer_date = ?
            OR d.prefer_date LIKE ?
            OR d.prefer_date LIKE ?
            OR d.prefer_date LIKE ?
          )`,
        );
        params.push(
          preferDate,
          `${preferDate},%`,
          `%,${preferDate}`,
          `%,${preferDate},%`,
        );
      }

      const effectiveDateExprWithD = "COALESCE(NULLIF(d.prefer_date, ''), SUBSTR(IFNULL(d.donated_at, ''), 1, 10))";

      if (scope === 'upcoming') {
        whereClauses.push(`${effectiveDateExprWithD} >= ?`);
        params.push(today);
      } else if (scope === 'past') {
        whereClauses.push(`${effectiveDateExprWithD} < ?`);
        params.push(today);
      }

      const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const orderSql =
        scope === 'upcoming'
          ? `ORDER BY ${effectiveDateExprWithD} ASC, d.id ASC`
          : `ORDER BY ${effectiveDateExprWithD} DESC, d.id DESC`;

      const rows = await mysql.query<any[]>(
        `
        SELECT
          d.id,
          IFNULL(NULLIF(d.donor_name, ''), IFNULL(u.full_name, 'Devotee')) AS donorName,
          IFNULL(NULLIF(d.donor_phone, ''), IFNULL(u.mobile_number, '')) AS donorPhone,
          d.donation_type AS donationType,
          d.amount,
          IFNULL(d.prefer_date, '') AS preferDate,
          IFNULL(d.occasion, '') AS occasion,
          IFNULL(d.for_whom, '') AS forWhom,
          IFNULL(d.person_name, '') AS personName,
          d.remarks,
          d.transaction_id AS transactionId,
          IFNULL(d.donated_at, d.created_at) AS donatedAt,
          d.admin_reply AS adminReply,
          d.admin_replied_at AS adminRepliedAt
        FROM donations d
        LEFT JOIN users u ON u.id = d.user_id
        ${whereSql}
        ${orderSql}
        LIMIT 10000
        `,
        params,
      );

      const sheetName =
        sevaType === 'ANNADANAM'
          ? 'Anna Santharpana'
          : sevaType === 'NITHYA_HOMAM'
          ? 'Nithya Homam'
          : 'Seva Offerings';

      const sheet = workbook.addWorksheet(sheetName);
      sheet.columns = [
        {header: 'S.No', key: 'sno', width: 8},
        {header: 'Devotee Name', key: 'donorName', width: 24},
        {header: 'Mobile Number', key: 'donorPhone', width: 16},
        {header: 'Seva', key: 'sevaName', width: 20},
        {header: 'Prefer Date', key: 'preferDate', width: 14},
        {header: 'Timing', key: 'timing', width: 12},
        {header: 'Occasion / Purpose', key: 'occasion', width: 20},
        {header: 'For Whom', key: 'forWhom', width: 16},
        {header: 'Person Name', key: 'personName', width: 22},
        {header: 'Amount (₹)', key: 'amount', width: 14},
        {header: 'Comments / Remarks', key: 'remarks', width: 35},
        {header: 'UTR / Txn ID', key: 'utr', width: 26},
        {header: 'Payment Date', key: 'donatedAt', width: 20},
        {header: 'Admin Reply', key: 'adminReply', width: 30},
        {header: 'Replied At', key: 'adminRepliedAt', width: 18},
      ];

      (rows || []).forEach((row: any, index: number) => {
        const isUp = row.preferDate && row.preferDate > today;
        const timing = isUp ? 'Upcoming' : row.preferDate ? 'Past' : '—';
        const sevaLabel =
          row.donationType === 'ANNADANAM'
            ? 'Anna Santharpana'
            : row.donationType === 'NITHYA_HOMAM'
            ? 'Nithya Homam'
            : 'Seva Offering';

        sheet.addRow({
          sno: index + 1,
          donorName: row.donorName || 'Devotee',
          donorPhone: row.donorPhone || '',
          sevaName: sevaLabel,
          preferDate: row.preferDate || '—',
          timing,
          occasion: row.occasion || '',
          forWhom: row.forWhom || '',
          personName: row.personName || '',
          amount: row.amount || 0,
          remarks: row.remarks || '',
          utr: resolveDonationUtr({
            transactionId: row.transactionId,
            remarks: row.remarks,
          }),
          donatedAt: row.donatedAt || '',
          adminReply: row.adminReply || '',
          adminRepliedAt: row.adminRepliedAt || '',
        });
      });

      sheet.getRow(1).font = {bold: true};
    };

    const addBirthdaySheet = async (month: string) => {
      const allYear = !month;
      const rows = await mysql.query<any[]>(
        `
        SELECT
          u.full_name AS fullName,
          IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
          IFNULL(u.mobile_number, '') AS mobileNumber,
          u.date_of_birth AS dateOfBirth
        FROM users u
        WHERE u.deleted_at IS NULL
          AND substr(IFNULL(u.date_of_birth, ''), 6, 2) <> ''
          ${allYear ? '' : "AND substr(IFNULL(u.date_of_birth, ''), 6, 2) = ?"}
          ${demoUserSql('u')}
        ORDER BY substr(u.date_of_birth, 6, 2), substr(u.date_of_birth, 9, 2), u.full_name
        `,
        allYear ? [] : [month],
      );
      const sheet = workbook.addWorksheet('Birthdays');
      sheet.columns = [
        {header: 'Serial No', key: 'sno', width: 12},
        {header: 'Name', key: 'fullName', width: 24},
        {header: 'Phone', key: 'phone', width: 16},
        {header: 'DOB', key: 'dateOfBirth', width: 16},
      ];
      (rows || []).forEach((row: any, index: number) =>
        sheet.addRow({
          sno: index + 1,
          fullName: row.fullName || 'Devotee',
          phone: `${row.mobileCountryCode || ''}${row.mobileNumber || ''}`.trim(),
          dateOfBirth: row.dateOfBirth || '',
        }),
      );
      sheet.getRow(1).font = {bold: true};
    };

    const addOccasionSheet = async (title: string, month: string) => {
      await ensureDonationColumns();
      const allYear = !month;
      const rows = await mysql.query<any[]>(
        `
        SELECT
          IFNULL(NULLIF(d.donor_name, ''), IFNULL(u.full_name, 'Devotee')) AS donorName,
          IFNULL(NULLIF(d.donor_phone, ''), IFNULL(u.mobile_number, '')) AS donorPhone,
          IFNULL(d.prefer_date, '') AS preferDate,
          IFNULL(d.for_whom, '') AS forWhom,
          IFNULL(d.person_name, '') AS personName,
          d.remarks
        FROM donations d
        LEFT JOIN users u ON u.id = d.user_id
        WHERE lower(IFNULL(d.occasion, '')) = lower(?)
          AND substr(IFNULL(d.prefer_date, ''), 6, 2) <> ''
          ${allYear ? '' : "AND substr(IFNULL(d.prefer_date, ''), 6, 2) = ?"}
          ${demoDonationSql('d')}
        ORDER BY substr(IFNULL(d.prefer_date, ''), 6, 2), d.prefer_date, d.id
        `,
        allYear ? [title] : [title, month],
      );
      const sheet = workbook.addWorksheet(title);
      sheet.columns = [
        {header: 'Serial No', key: 'sno', width: 12},
        {header: 'Name', key: 'donorName', width: 24},
        {header: 'Phone', key: 'donorPhone', width: 16},
        {header: 'Prefer date', key: 'preferDate', width: 16},
        {header: 'For whom', key: 'forWhom', width: 16},
        {header: 'Person name', key: 'personName', width: 24},
      ];
      (rows || []).forEach((row: any, index: number) =>
        sheet.addRow({
          sno: index + 1,
          donorName: row.donorName || remarkField(row.remarks, 'Name') || 'Devotee',
          donorPhone: row.donorPhone || remarkField(row.remarks, 'Phone'),
          preferDate: row.preferDate || remarkField(row.remarks, 'Prefer date'),
          forWhom: row.forWhom || remarkField(row.remarks, 'For whom'),
          personName: row.personName || remarkField(row.remarks, 'Person name'),
        }),
      );
      sheet.getRow(1).font = {bold: true};
    };

    const addRewardsSheet = async () => {
      const phoneOf = (row: any) => {
        const claim = String(row.claimPhone || '').trim();
        if (claim) {
          return claim;
        }
        return `${row.mobileCountryCode || ''}${row.mobileNumber || ''}`.trim();
      };
      let rows: any[] = [];
      try {
        const confirmedSql = `UPPER(IFNULL(o.order_status, '')) IN ('CONFIRMED', 'PROCESSING', 'READY', 'PACKING', 'SHIPPED', 'DELIVERED')`;
        rows = await mysql.query<any[]>(`
          SELECT fullName, claimPhone, mobileCountryCode, mobileNumber, rewardName
          FROM (
            SELECT
              IFNULL(NULLIF(m.full_name, ''), IFNULL(u.full_name, 'Devotee')) AS fullName,
              IFNULL(m.mobile, '') AS claimPhone,
              IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
              IFNULL(u.mobile_number, '') AS mobileNumber,
              m.reward_name AS rewardName,
              m.created_at AS createdAt
            FROM milestone_reward_claims m
            INNER JOIN orders o ON o.id = m.order_id
            LEFT JOIN users u ON u.id = m.user_id
            WHERE IFNULL(m.reward_name, '') <> ''
              AND ${confirmedSql}
              ${demoUserSql('u')}
            UNION ALL
            SELECT
              IFNULL(NULLIF(c.full_name, ''), IFNULL(u.full_name, 'Devotee')) AS fullName,
              IFNULL(c.mobile, '') AS claimPhone,
              IFNULL(u.mobile_country_code, '') AS mobileCountryCode,
              IFNULL(u.mobile_number, '') AS mobileNumber,
              c.reward_name AS rewardName,
              c.created_at AS createdAt
            FROM challenge_reward_claims c
            INNER JOIN orders o ON o.id = c.order_id
            LEFT JOIN users u ON u.id = c.user_id
            WHERE IFNULL(c.reward_name, '') <> ''
              AND ${confirmedSql}
              ${demoUserSql('u')}
          ) rewards
          ORDER BY createdAt
        `);
      } catch {
        rows = [];
      }
      const sheet = workbook.addWorksheet('Rewards');
      sheet.columns = [
        {header: 'Serial No', key: 'sno', width: 12},
        {header: 'Name', key: 'fullName', width: 24},
        {header: 'Phone', key: 'phone', width: 16},
        {header: 'Reward item', key: 'rewardName', width: 28},
      ];
      (rows || []).forEach((row: any, index: number) =>
        sheet.addRow({
          sno: index + 1,
          fullName: row.fullName || 'Devotee',
          phone: phoneOf(row),
          rewardName: row.rewardName || '',
        }),
      );
      sheet.getRow(1).font = {bold: true};
    };

    const addOrders = async () => {
      const rows = await mysql.query<any[]>(`
        SELECT
          o.id,
          o.order_number AS orderNumber,
          IFNULL(u.full_name, 'Devotee') AS userName,
          o.order_type AS orderType,
          o.item_name AS itemName,
          o.quantity,
          o.order_status AS orderStatus,
          o.payment_status AS paymentStatus,
          o.created_at AS createdAt
        FROM orders o
        LEFT JOIN users u ON u.id = o.user_id
        ORDER BY o.id DESC
        LIMIT 5000
      `);
      const sheet = workbook.addWorksheet('Orders');
      sheet.columns = [
        {header: 'ID', key: 'id', width: 8},
        {header: 'Order No', key: 'orderNumber', width: 18},
        {header: 'User', key: 'userName', width: 24},
        {header: 'Type', key: 'orderType', width: 18},
        {header: 'Item', key: 'itemName', width: 24},
        {header: 'Qty', key: 'quantity', width: 8},
        {header: 'Order Status', key: 'orderStatus', width: 14},
        {header: 'Payment Status', key: 'paymentStatus', width: 16},
        {header: 'Created At', key: 'createdAt', width: 22},
      ];
      (rows || []).forEach((row: any) => sheet.addRow(row));
      sheet.getRow(1).font = {bold: true};
    };

    const challengeIdFilter = Number(req.query.challengeId || 0);

    if (type === 'users' || type === 'user') {
      await addUsers();
    } else if (type === 'japa') {
      await addJapa();
    } else if (
      type === 'challenges' ||
      type === 'challenge' ||
      type === 'challenge-progress' ||
      type === 'challenge_progress'
    ) {
      await addChallenges(
        Number.isFinite(challengeIdFilter) && challengeIdFilter > 0
          ? challengeIdFilter
          : undefined,
      );
    } else if (type === 'donations' || type === 'donation') {
      await addDonations();
    } else if (type === 'seva' || type === 'annadanam' || type === 'nithya_homam') {
      await addSevaDonationsSheet(req.query);
    } else if (
      type === 'birthdays' ||
      type === 'jayanthi' ||
      type === 'vardhanti' ||
      type === 'anniversary'
    ) {
      const span = String(req.query.month || '').trim().toLowerCase();
      const allYear = span === 'year' || span === 'all' || span === 'total';
      const month = allYear ? '' : exportMonth(req.query.month);
      if (!allYear && !month) {
        return res.status(400).json({
          success: false,
          message: 'Select a month or Total year.',
        });
      }
      if (type === 'birthdays') {
        await addBirthdaySheet(month);
      } else {
        const title =
          type === 'jayanthi'
            ? 'Jayanthi'
            : type === 'vardhanti'
              ? 'Vardhanti'
              : 'Anniversary';
        await addOccasionSheet(title, month);
      }
    } else if (type === 'rewards' || type === 'reward') {
      await addRewardsSheet();
    } else if (type === 'region' || type === 'regions') {
      const region = String(req.query.region || '').trim();
      if (!region) {
        return res.status(400).json({
          success: false,
          message: 'Select a region or place.',
        });
      }
      const data = await loadRegionAnalytics(region);
      const summary = workbook.addWorksheet('Summary');
      summary.columns = [
        {header: 'Region / Place', key: 'region', width: 28},
        {header: 'People', key: 'people', width: 12},
        {header: 'Total japa count', key: 'japaCount', width: 18},
      ];
      summary.addRow({
        region: data.selected,
        people: data.people,
        japaCount: data.japaCount,
      });
      summary.getRow(1).font = {bold: true};

      const mantraSheet = workbook.addWorksheet('Mantras');
      mantraSheet.columns = [
        {header: 'Mantra', key: 'name', width: 32},
        {header: 'Japa count', key: 'japaCount', width: 14},
        {header: 'People', key: 'people', width: 12},
      ];
      data.mantras.forEach(row => mantraSheet.addRow(row));
      mantraSheet.getRow(1).font = {bold: true};

      const peopleSheet = workbook.addWorksheet('People');
      peopleSheet.columns = [
        {header: 'Name', key: 'name', width: 26},
        {header: 'Phone', key: 'phone', width: 18},
        {header: 'Japa count', key: 'japaCount', width: 14},
        {header: 'Mantras', key: 'mantras', width: 48},
      ];
      data.peopleRows.forEach(row => peopleSheet.addRow(row));
      peopleSheet.getRow(1).font = {bold: true};
    } else if (type === 'orders' || type === 'order') {
      await addOrders();
    } else {
      await addUsers();
      await addJapa();
      await addChallenges();
      await addDonations();
      await addOrders();
    }

    if (workbook.worksheets.length === 0) {
      workbook.addWorksheet('Empty').addRow(['No data']);
    }

    return sendExcelResponse(req, res, workbook, `report-${type}`);
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to export report.',
    });
  }
});

const ensureRewardColumns = async () => {
  try {
    await mysql.query(
      'ALTER TABLE challenge_rewards ADD COLUMN image_url TEXT NULL',
    );
  } catch {
    // Column already exists.
  }
  try {
    await mysql.query(
      'ALTER TABLE challenge_rewards ADD COLUMN description TEXT NULL',
    );
  } catch {
    // Column already exists.
  }
  try {
    await mysql.query(
      'ALTER TABLE challenge_rewards ADD COLUMN eligibility_criteria INTEGER NOT NULL DEFAULT 0',
    );
  } catch {
    // Column already exists.
  }
  try {
    // INTEGER works on Postgres + MySQL/SQLite (TINYINT breaks Postgres).
    await mysql.query(
      'ALTER TABLE challenge_rewards ADD COLUMN admin_marked_oos INTEGER NOT NULL DEFAULT 0',
    );
  } catch {
    // Column already exists.
  }
  try {
    await mysql.query(
      `ALTER TABLE challenge_rewards ADD COLUMN unlock_mode TEXT NOT NULL DEFAULT 'fixed'`,
    );
  } catch {
    // Column already exists.
  }
  try {
    await mysql.query(
      'ALTER TABLE challenge_rewards ADD COLUMN order_prefix TEXT NULL',
    );
  } catch {
    // Column already exists.
  }
  // Backfill missing order prefixes from reward names (once).
  try {
    const {rewardOrderPrefix, normalizeOrderPrefix} = await import(
      '../orders/rewardOrderPrefix'
    );
    const missing = await mysql.query<any[]>(
      `
      SELECT id, name, IFNULL(order_prefix, '') AS orderPrefix
      FROM challenge_rewards
      WHERE order_prefix IS NULL OR TRIM(IFNULL(order_prefix, '')) = ''
      `,
    );
    for (const row of missing || []) {
      const prefix = normalizeOrderPrefix(
        rewardOrderPrefix(String(row.name || '')),
      );
      if (prefix.length < 2) {
        continue;
      }
      await mysql.query(
        `UPDATE challenge_rewards SET order_prefix = ? WHERE id = ?`,
        [prefix, row.id],
      );
    }
  } catch {
    // Non-fatal.
  }
  // Marakata Shivling: default to absolute 8,000 Japas (no present+) ONLY when
  // no target is saved. This runs on every rewards request, so it must never
  // overwrite a target count the admin has saved.
  try {
    await mysql.query(
      `
      UPDATE challenge_rewards
      SET
        unlock_mode = 'fixed',
        eligibility_criteria = 8000
      WHERE (
        lower(name) LIKE '%marakata%shivling%'
        OR lower(name) LIKE '%marakatha%shivling%'
        OR (lower(name) LIKE '%aventurine%' AND lower(name) LIKE '%shivling%')
      )
        AND lower(name) NOT LIKE '%chakra%'
        AND lower(name) NOT LIKE '%chakram%'
        AND lower(name) NOT LIKE '%yantra%'
        AND IFNULL(eligibility_criteria, 0) <= 0
      `,
    );
  } catch {
    // Non-fatal.
  }
  // Sandal Wood / Chandan: default 75k only when no target is saved.
  try {
    await mysql.query(
      `
      UPDATE challenge_rewards
      SET eligibility_criteria = 75000
      WHERE (
        lower(name) LIKE '%sandal%'
        OR lower(name) LIKE '%chandan%'
      )
        AND IFNULL(eligibility_criteria, 0) <= 0
      `,
    );
  } catch {
    // Non-fatal.
  }
  // Seed Narmada Baanalingam as absolute 5,000 Japas (no present+). An existing
  // reward is only given the default when no target is saved, so an admin's
  // saved target count is never reset.
  try {
    const banaRows = await mysql.query<any[]>(
      `
      SELECT id, name
      FROM challenge_rewards
      WHERE (
        lower(name) LIKE '%baanalingam%'
        OR lower(name) LIKE '%banalingam%'
        OR (lower(name) LIKE '%narmada%' AND lower(name) LIKE '%ling%')
      )
        AND lower(name) NOT LIKE '%marakata%'
        AND lower(name) NOT LIKE '%marakatha%'
      LIMIT 5
      `,
    );
    if (Array.isArray(banaRows) && banaRows.length) {
      for (const row of banaRows) {
        await mysql.query(
          `
          UPDATE challenge_rewards
          SET unlock_mode = 'fixed', eligibility_criteria = 5000
          WHERE id = ? AND IFNULL(eligibility_criteria, 0) <= 0
          `,
          [row.id],
        );
      }
    } else {
      await mysql.query(
        `
        INSERT INTO challenge_rewards
          (name, stock, is_active, display_order, eligibility_criteria, unlock_mode, admin_marked_oos)
        VALUES (?, 50, 1, 4, 5000, 'fixed', 0)
        `,
        ['Narmada Baanalingam'],
      );
    }
  } catch {
    // Non-fatal.
  }
  // NOTE: Do NOT auto-set admin_marked_oos from stock=0.
  // Stock number is a label/counter only; availability is admin In/Out toggle.
};
const ensureRewardImageColumn = ensureRewardColumns;

const normalizeUnlockMode = (raw: any): 'fixed' | 'relative' => {
  const mode = String(raw || '')
    .trim()
    .toLowerCase();
  return mode === 'relative' || mode === 'present' || mode === 'present_plus'
    ? 'relative'
    : 'fixed';
};

const mapRewardRow = (row: any, absoluteUrl?: string | null) => {
  const path = String(row.imageUrl || row.image_url || '').trim();
  const stock = Math.max(0, Number(row.stock || 0));
  const adminMarkedOos =
    Number(row.adminMarkedOos ?? row.admin_marked_oos ?? 0) === 1;
  const unlockMode = normalizeUnlockMode(
    row.unlockMode ?? row.unlock_mode ?? 'fixed',
  );
  const rawPrefix = String(
    row.orderPrefix ?? row.order_prefix ?? '',
  ).trim();
  // Availability = admin toggle only. Stock qty is informational.
  return {
    id: String(row.id),
    name: String(row.name || ''),
    title: String(row.name || ''),
    description: String(row.description || ''),
    eligibilityCriteria: Number(row.eligibilityCriteria ?? row.eligibility_criteria ?? 0),
    unlockMode,
    orderPrefix: rawPrefix || null,
    stock,
    inStock: !adminMarkedOos,
    adminMarkedOos,
    active: Number(row.isActive ?? row.is_active ?? 1) === 1,
    imageUrl: absoluteUrl || path || null,
    imagePath: path || null,
  };
};

const findRewardPrefixConflict = async (
  prefix: string,
  excludeId?: number,
): Promise<{id: string; name: string} | null> => {
  const {
    normalizeOrderPrefix,
    resolveRewardOrderPrefix,
  } = await import('../orders/rewardOrderPrefix');
  const wanted = normalizeOrderPrefix(prefix);
  if (wanted.length < 2) {
    return null;
  }
  const rows = await mysql.query<any[]>(
    `
    SELECT
      id,
      name,
      IFNULL(order_prefix, '') AS orderPrefix
    FROM challenge_rewards
    `,
  );
  for (const row of rows || []) {
    if (excludeId && Number(row.id) === Number(excludeId)) {
      continue;
    }
    const resolved = resolveRewardOrderPrefix({
      name: row.name,
      orderPrefix: row.orderPrefix,
    });
    if (resolved === wanted) {
      return {id: String(row.id), name: String(row.name || '')};
    }
  }
  try {
    const {findSevaPrefixConflict} = await import('../orders/sevaOrderPrefix.service');
    return await findSevaPrefixConflict(wanted);
  } catch {
    return null;
  }
};

const isMarakataShivlingRewardName = (name: string) => {
  const lower = String(name || '').toLowerCase();
  if (!lower || lower.includes('chakra') || lower.includes('chakram') || lower.includes('yantra')) {
    return false;
  }
  const isMarakata = lower.includes('marakata') || lower.includes('marakatha');
  const isShivling =
    lower.includes('shivling') ||
    lower.includes('shivalinga') ||
    lower.includes('lingam');
  return (isMarakata && isShivling) || (lower.includes('aventurine') && isShivling);
};

const CANONICAL_REWARDS = [
  {name: 'Rudrakshi Mala', stock: 50, order: 1, eligibility: 5000, description: 'Sacred Rudraksha bead mala for spiritual protection, inner peace, and focused daily mantra japa.', aliases: ['rudraksh']},
  {name: 'Tulasi Mala', stock: 50, order: 2, eligibility: 5000, description: 'Sacred Tulasi bead mala revered for heart-centered devotion, calm awareness, and Vishnu / Krishna worship.', aliases: ['tulasi', 'tulsi']},
  {name: 'Pasupu Mala', stock: 50, order: 3, eligibility: 5000, description: 'Traditional consecrated turmeric (Haldi) bead mala attracting divine grace, positivity, and obstacle removal.', aliases: ['pasupu', 'turmeric', 'haldi', 'pasupu kommuka maa', 'pasupu kommula mala']},
  {name: 'Narmada Baanalingam', stock: 50, order: 4, eligibility: 5000, unlockMode: 'fixed', description: 'Self-manifested sacred stone from the holy Narmada River. Unlocks at 5,000 Japas. Choosing this means you cannot claim Markata Shivalinga at 8,000.', aliases: ['baanalingam', 'banalingam', 'narmada', 'bana lingam']},
  {name: 'Sandal Wood Mala', stock: 50, order: 5, eligibility: 75000, description: 'Pure fragrant sandalwood beads providing cooling energy, mental serenity, and focused meditation.', aliases: ['sandal wood', 'sandalwood', 'chandan', 'chandana', 'sandal']},
  {name: 'Karungali Mala', stock: 50, order: 6, eligibility: 50000, description: 'Authentic dense black ebony wood beads renowned for shielding against negative energies and victory in sadhana.', aliases: ['karungali', 'ebony', 'sacred japa mala', 'sacred mala', 'black wood']},
  {name: 'Spatik Mala', stock: 50, order: 7, eligibility: 100000, description: 'Natural clear quartz crystal (Sphatik) beads known for radiating soothing cooling energy and mental tranquility.', aliases: ['spatik', 'sphatik', 'crystal', 'quartz', 'spatika']},
  {name: 'Green Agate', stock: 50, order: 8, eligibility: 200000, description: 'Natural green agate bead gemstone known for harmony, emotional healing, and prosperity in spiritual pursuit.', aliases: ['green agate', 'green hakik']},
  {name: 'Yellow Agate', stock: 50, order: 9, eligibility: 200000, description: 'Bright yellow agate gemstone beads fostering courage, knowledge, intellect, and divine auspiciousness.', aliases: ['yellow agate', 'yellow hakik']},
  {name: 'Marakata Shivling (Green Aventurine)', stock: 50, order: 10, eligibility: 8000, unlockMode: 'fixed', description: 'Sacred Shiva Lingam carved from green aventurine. Unlocks at absolute 8,000 Japas. Not available if you already ordered Baanalingam.', aliases: ['marakata shivling', 'marakatha shivling', 'shivling', 'shivalinga']},
  {name: 'Green Jade / Aventurine Sree Chakra (Marakata Sree Chakra)', stock: 50, order: 11, eligibility: 500000, description: 'Sacred Maha Meru Sree Chakra carved in authentic natural green jade stone for immense spiritual and material abundance.', aliases: ['green jade', 'sree chakra', 'sri chakram', 'sri chakra', 'sri yantra', 'emerald sri', 'marakata sree', 'marakatha sri']},
  {name: 'Spiritual Reward', stock: 50, order: 12, eligibility: 1000000, description: 'Sacred consecrated spiritual offering infused with positive divine energy, peace, and spiritual auspiciousness.', aliases: ['spiritual reward', 'spiritual offering', 'spiritual product']},
];

const ensureRewardSeed = async () => {
  try {
    await ensureRewardColumns();
    // Stock qty is a label only — never force it to 0 from admin_marked_oos.
    const existingRows = await mysql.query<any[]>(
      `SELECT id, name, display_order, stock, IFNULL(admin_marked_oos, 0) AS adminMarkedOos FROM challenge_rewards`,
    );
    const existingList = Array.isArray(existingRows) ? existingRows : [];

    if (existingList.length === 0) {
      for (const item of CANONICAL_REWARDS) {
        const unlockMode =
          (item as any).unlockMode === 'relative' ? 'relative' : 'fixed';
        await mysql.query(
          `
          INSERT INTO challenge_rewards
            (name, stock, is_active, display_order, description, eligibility_criteria, unlock_mode, admin_marked_oos)
          VALUES (?, ?, 1, ?, ?, ?, ?, 0)
          `,
          [
            item.name,
            item.stock,
            item.order,
            item.description,
            item.eligibility,
            unlockMode,
          ],
        );
      }
      return;
    }

    // Match each canonical reward with existing items or insert if missing.
    // Never touch stock / admin_marked_oos — OOS stays until admin sets In Stock.
    for (const item of CANONICAL_REWARDS) {
      const itemIsShivling = isMarakataShivlingRewardName(item.name);
      const match = existingList.find((r: any) => {
        const rowName = String(r.name || '').toLowerCase().trim();
        const rowIsShivling = isMarakataShivlingRewardName(rowName);
        // Never let Sree Chakra aliases overwrite Marakata Shivling (or vice versa)
        if (itemIsShivling !== rowIsShivling) {
          return false;
        }
        return (
          rowName === item.name.toLowerCase() ||
          item.aliases.some(alias => rowName.includes(alias))
        );
      });

      if (match) {
        // Fill missing eligibility/description from canonical; keep admin stock/OOS.
        await mysql.query(
          `
          UPDATE challenge_rewards
          SET
            name = ?,
            display_order = ?,
            is_active = 1,
            description = CASE
              WHEN description IS NULL OR TRIM(description) = '' THEN ?
              ELSE description
            END,
            eligibility_criteria = CASE
              WHEN IFNULL(eligibility_criteria, 0) <= 0 THEN ?
              ELSE eligibility_criteria
            END
          WHERE id = ?
          `,
          [item.name, item.order, item.description, item.eligibility, match.id],
        );
      } else {
        // Do not re-create a reward that admin already marked OOS under a close name.
        const oosTwin = existingList.find((r: any) => {
          if (Number(r.adminMarkedOos || 0) !== 1 && Number(r.stock || 0) > 0) {
            return false;
          }
          const rowName = String(r.name || '').toLowerCase().trim();
          const rowIsShivling = isMarakataShivlingRewardName(rowName);
          if (itemIsShivling !== rowIsShivling) {
            return false;
          }
          return (
            rowName === item.name.toLowerCase() ||
            item.aliases.some(alias => rowName.includes(alias))
          );
        });
        if (oosTwin) {
          continue;
        }
        await mysql.query(
          `
          INSERT INTO challenge_rewards
            (name, stock, is_active, display_order, description, eligibility_criteria, admin_marked_oos)
          VALUES (?, ?, 1, ?, ?, ?, 0)
          `,
          [item.name, item.stock, item.order, item.description, item.eligibility],
        );
      }
    }
  } catch {
    // Table may not exist yet on older MySQL deploys.
  }
};

router.get('/rewards', async (req: Request, res: Response) => {
  try {
    await ensureRewardSeed();
    await ensureRewardImageColumn();
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const {
      isBaanalingamRewardName,
      isSevaBaanalingamInStock,
    } = await import('../japa/milestoneReward.service');
    const sevaBanaInStock = await isSevaBaanalingamInStock();
    const rows = await mysql.query<any[]>(`
      SELECT
        id,
        name,
        stock,
        is_active AS isActive,
        IFNULL(description, '') AS description,
        IFNULL(eligibility_criteria, 0) AS eligibilityCriteria,
        IFNULL(unlock_mode, 'fixed') AS unlockMode,
        IFNULL(order_prefix, '') AS orderPrefix,
        IFNULL(image_url, '') AS imageUrl,
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos
      FROM challenge_rewards
      ORDER BY lower(name) ASC, id ASC
    `);
    return res.json({
      success: true,
      data: (rows || []).map((row: any) => {
        const mapped = mapRewardRow(
          row,
          row.imageUrl ? absoluteMediaUrl(req, row.imageUrl) : null,
        );
        if (
          !sevaBanaInStock &&
          isBaanalingamRewardName(String(mapped.name || ''))
        ) {
          return {...mapped, inStock: false, adminMarkedOos: true};
        }
        return mapped;
      }),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load rewards.',
    });
  }
});

router.put('/rewards/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid reward id.'});
    }
    const stock =
      req.body?.stock === undefined || req.body?.stock === null
        ? undefined
        : Math.max(0, Number(req.body.stock) || 0);
    const name =
      req.body?.name !== undefined || req.body?.title !== undefined
        ? String(req.body?.name || req.body?.title || '').trim()
        : undefined;
    const description =
      req.body?.description !== undefined
        ? String(req.body.description || '').trim()
        : undefined;
    const eligibilityCriteria =
      req.body?.eligibilityCriteria !== undefined ||
      req.body?.eligibility_criteria !== undefined
        ? Math.max(
            0,
            Number(
              req.body?.eligibilityCriteria ?? req.body?.eligibility_criteria ?? 0,
            ) || 0,
          )
        : undefined;
    const unlockModeRaw =
      req.body?.unlockMode ?? req.body?.unlock_mode;
    const unlockMode =
      unlockModeRaw !== undefined
        ? normalizeUnlockMode(unlockModeRaw)
        : undefined;
    const active =
      req.body?.active === undefined
        ? undefined
        : req.body.active === true ||
          req.body.active === 1 ||
          req.body.active === '1';
    const inStockRaw = req.body?.inStock;
    const adminOosRaw = req.body?.adminMarkedOos;
    const hasInStockFlag =
      inStockRaw !== undefined || adminOosRaw !== undefined;

    await ensureRewardImageColumn();
    const current = await mysql.query<any[]>(
      `
      SELECT
        id,
        name,
        stock,
        is_active AS isActive,
        IFNULL(description, '') AS description,
        IFNULL(eligibility_criteria, 0) AS eligibilityCriteria,
        IFNULL(unlock_mode, 'fixed') AS unlockMode,
        IFNULL(order_prefix, '') AS orderPrefix,
        IFNULL(image_url, '') AS imageUrl,
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos
      FROM challenge_rewards
      WHERE id = ?
      LIMIT 1
      `,
      [id],
    );
    if (!current?.length) {
      return res.status(404).json({success: false, message: 'Reward not found.'});
    }

    const nextStock =
      stock === undefined ? Number(current[0].stock || 0) : stock;
    // Availability is the admin In/Out toggle only. Stock qty is a label/counter.
    let nextAdminOos = Number(current[0].adminMarkedOos || 0);
    if (hasInStockFlag) {
      if (adminOosRaw !== undefined) {
        nextAdminOos =
          adminOosRaw === true ||
          adminOosRaw === 1 ||
          adminOosRaw === '1'
            ? 1
            : 0;
      } else {
        nextAdminOos =
          inStockRaw === false ||
          inStockRaw === 0 ||
          inStockRaw === '0'
            ? 1
            : 0;
      }
    }
    // Stock qty alone never flips availability — it is a label/counter only.

    const nextName = name !== undefined ? name : current[0].name;
    const nextDescription =
      description !== undefined
        ? description
        : String(current[0].description || '');
    const nextEligibility =
      eligibilityCriteria !== undefined
        ? eligibilityCriteria
        : Number(current[0].eligibilityCriteria || 0);
    const nextUnlockMode =
      unlockMode !== undefined
        ? unlockMode
        : normalizeUnlockMode(current[0].unlockMode);
    const {
      normalizeOrderPrefix,
      rewardOrderPrefix,
    } = await import('../orders/rewardOrderPrefix');
    const prefixRaw =
      req.body?.orderPrefix ?? req.body?.order_prefix;
    const nextOrderPrefix = normalizeOrderPrefix(
      prefixRaw !== undefined
        ? String(prefixRaw || '')
        : String(current[0].orderPrefix || '') ||
            rewardOrderPrefix(String(nextName || '')),
    );
    if (prefixRaw !== undefined && nextOrderPrefix.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Order ID must be at least 2 letters (A–Z).',
      });
    }
    if (nextOrderPrefix.length >= 2) {
      const conflict = await findRewardPrefixConflict(nextOrderPrefix, id);
      if (conflict) {
        return res.status(400).json({
          success: false,
          message: `Already this ID (${nextOrderPrefix}) is for "${conflict.name}". Please choose a new ID.`,
          data: {conflict},
        });
      }
    }

    await mysql.query(
      `
      UPDATE challenge_rewards
      SET
        name = ?,
        description = ?,
        eligibility_criteria = ?,
        unlock_mode = ?,
        order_prefix = ?,
        stock = ?,
        admin_marked_oos = ?,
        is_active = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        nextName,
        nextDescription,
        nextEligibility,
        nextUnlockMode,
        nextOrderPrefix.length >= 2
          ? nextOrderPrefix
          : String(current[0].orderPrefix || '') || null,
        nextStock,
        nextAdminOos,
        active === undefined
          ? Number(current[0].isActive ?? 1)
          : active
            ? 1
            : 0,
        id,
      ],
    );

    // Configure Rewards Baanalingam In/Out → mirror Seva Hub Baanalingam.
    if (hasInStockFlag) {
      try {
        const {isBaanalingamRewardName} = await import(
          '../japa/milestoneReward.service'
        );
        if (isBaanalingamRewardName(String(nextName || ''))) {
          await syncSevaBaanalingamWithRewardStock(nextAdminOos !== 1);
        }
      } catch (err) {
        console.warn('Seva Hub Baanalingam stock sync from reward failed:', err);
      }
    }

    // When Present+N extra changes, recompute locked unlock_target = baseline + new N.
    const prevEligibility = Number(current[0].eligibilityCriteria || 0);
    const isRelativeReward =
      nextUnlockMode === 'relative' ||
      isMarakataShivlingRewardName(String(nextName || ''));
    if (
      isRelativeReward &&
      nextEligibility > 0 &&
      eligibilityCriteria !== undefined &&
      nextEligibility !== prevEligibility
    ) {
      try {
        const {relativeRewardKey} = await import(
          '../japa/milestoneReward.service'
        );
        const rewardKey = relativeRewardKey(id, String(nextName || ''));
        await mysql.query(
          `
          UPDATE relative_reward_baselines
          SET unlock_target = baseline + ?
          WHERE reward_key = ?
          `,
          [nextEligibility, rewardKey],
        );
      } catch (err) {
        console.warn('Relative baseline unlock_target refresh failed:', err);
      }
    }

    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const rows = await mysql.query<any[]>(
      `
      SELECT
        id,
        name,
        stock,
        is_active AS isActive,
        IFNULL(description, '') AS description,
        IFNULL(eligibility_criteria, 0) AS eligibilityCriteria,
        IFNULL(unlock_mode, 'fixed') AS unlockMode,
        IFNULL(order_prefix, '') AS orderPrefix,
        IFNULL(image_url, '') AS imageUrl,
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos
      FROM challenge_rewards
      WHERE id = ?
      LIMIT 1
      `,
      [id],
    );
    const mapped = mapRewardRow(
      rows[0],
      rows[0]?.imageUrl
        ? absoluteMediaUrl(req, rows[0].imageUrl)
        : null,
    );

    const notifyUsers =
      req.body?.notifyUsers === true ||
      req.body?.notifyUsers === 1 ||
      req.body?.notifyUsers === '1' ||
      req.body?.notify_users === true ||
      req.body?.notify_users === 1 ||
      req.body?.notify_users === '1';
    if (notifyUsers) {
      try {
        const {notifyAdminContentCreated} = await import(
          './adminNotification.service'
        );
        await notifyAdminContentCreated({
          kind: 'reward',
          id: mapped.id,
          name: mapped.name || String(nextName || ''),
        });
      } catch (err) {
        console.warn('Reward update notify failed:', err);
      }
    }

    return res.json({
      success: true,
      message: notifyUsers
        ? 'Reward updated and users notified.'
        : 'Reward updated successfully.',
      data: mapped,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update reward.',
    });
  }
});

router.post(
  '/rewards/:id/image',
  async (req: Request, res: Response, next) => {
    const {handleRewardImageUpload, publicRewardPath} = await import(
      '../../middleware/upload.middleware'
    );
    handleRewardImageUpload(req, res, async err => {
      if (err) {
        next(err);
        return;
      }
      try {
        await ensureRewardImageColumn();
        const id = Number(req.params.id);
        if (!id) {
          return res.status(400).json({
            success: false,
            message: 'Invalid reward id.',
          });
        }
        const file = (req as any).file as Express.Multer.File | undefined;
        if (!file?.filename) {
          return res.status(400).json({
            success: false,
            message: 'Choose a JPEG, PNG, or WebP image to upload.',
          });
        }
        const current = await mysql.query<any[]>(
          `SELECT id FROM challenge_rewards WHERE id = ? LIMIT 1`,
          [id],
        );
        if (!current?.length) {
          return res.status(404).json({
            success: false,
            message: 'Reward not found.',
          });
        }
        // Prefer Firebase Storage (survives Render redeploys). Fall back to the
        // local path only if Firebase is unavailable or the upload fails.
        let path = publicRewardPath(file.filename);
        try {
          const {
            deleteLocalUploadQuietly,
            isFirebaseStorageReady,
            uploadFileToFirebase,
          } = await import('../../firebase/firebaseStorage');
          if (isFirebaseStorageReady() && file.path) {
            const cloudUrl = await uploadFileToFirebase({
              localPath: file.path,
              filename: file.filename,
              folder: 'rewards',
              contentType: file.mimetype,
            });
            deleteLocalUploadQuietly(file.path);
            path = cloudUrl;
          }
        } catch (firebaseError: any) {
          console.warn(
            'Firebase Storage reward image upload failed; keeping local copy:',
            firebaseError?.message || firebaseError,
          );
        }
        await mysql.query(
          `UPDATE challenge_rewards SET image_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [path, id],
        );
        const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
        const rows = await mysql.query<any[]>(
          `
          SELECT id, name, stock, is_active AS isActive, IFNULL(image_url, '') AS imageUrl
          FROM challenge_rewards
          WHERE id = ?
          LIMIT 1
          `,
          [id],
        );
        return res.json({
          success: true,
          message: 'Reward image uploaded.',
          data: mapRewardRow(rows[0], absoluteMediaUrl(req, path)),
        });
      } catch (error: any) {
        return res.status(500).json({
          success: false,
          message: error?.message || 'Unable to upload reward image.',
        });
      }
    });
  },
);

router.post('/rewards', async (req: Request, res: Response) => {
  try {
    await ensureRewardImageColumn();
    const name = String(req.body?.name || req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const eligibilityCriteria = Math.max(
      0,
      Number(
        req.body?.eligibilityCriteria ?? req.body?.eligibility_criteria ?? 0,
      ) || 0,
    );
    const unlockMode = normalizeUnlockMode(
      req.body?.unlockMode ?? req.body?.unlock_mode ?? 'fixed',
    );
    if (unlockMode === 'relative' && eligibilityCriteria <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Present + Count rewards need an extra japa count (> 0).',
      });
    }
    const stock = Math.max(0, Number(req.body?.stock || 0) || 0);
    const {
      normalizeOrderPrefix,
      rewardOrderPrefix,
    } = await import('../orders/rewardOrderPrefix');
    const orderPrefix = normalizeOrderPrefix(
      String(
        req.body?.orderPrefix ??
          req.body?.order_prefix ??
          rewardOrderPrefix(name),
      ),
    );
    if (orderPrefix.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Order ID must be at least 2 letters (A–Z).',
      });
    }
    const conflict = await findRewardPrefixConflict(orderPrefix);
    if (conflict) {
      return res.status(400).json({
        success: false,
        message: `Already this ID (${orderPrefix}) is for "${conflict.name}". Please choose a new ID.`,
        data: {conflict},
      });
    }
    // New rewards start In Stock (admin_marked_oos=0). Qty label may be 0.
    await mysql.query(
      `
      INSERT INTO challenge_rewards
        (name, stock, is_active, display_order, description, eligibility_criteria, unlock_mode, order_prefix, admin_marked_oos)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, 0)
      `,
      [
        name,
        stock,
        Number(req.body?.displayOrder || 99),
        description || null,
        eligibilityCriteria,
        unlockMode,
        orderPrefix,
      ],
    );
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const rows = await mysql.query<any[]>(`
      SELECT
        id,
        name,
        stock,
        is_active AS isActive,
        IFNULL(description, '') AS description,
        IFNULL(eligibility_criteria, 0) AS eligibilityCriteria,
        IFNULL(unlock_mode, 'fixed') AS unlockMode,
        IFNULL(order_prefix, '') AS orderPrefix,
        IFNULL(image_url, '') AS imageUrl,
        IFNULL(admin_marked_oos, 0) AS adminMarkedOos
      FROM challenge_rewards
      ORDER BY id DESC
      LIMIT 1
    `);
    const mapped = mapRewardRow(
      rows[0],
      rows[0]?.imageUrl
        ? absoluteMediaUrl(req, rows[0].imageUrl)
        : null,
    );
    // Opt-in only — creating rewards no longer auto-broadcasts to all users.
    const notifyUsers =
      req.body?.notifyUsers === true ||
      req.body?.notifyUsers === 1 ||
      req.body?.notifyUsers === '1' ||
      req.body?.notify_users === true ||
      req.body?.notify_users === 1 ||
      req.body?.notify_users === '1';
    if (notifyUsers) {
      try {
        const {notifyAdminContentCreated} = await import(
          './adminNotification.service'
        );
        await notifyAdminContentCreated({
          kind: 'reward',
          id: mapped.id,
          name: mapped.name || name,
        });
      } catch (err) {
        console.warn('Reward create notify failed:', err);
      }
    }
    return res.status(201).json({
      success: true,
      message: notifyUsers
        ? 'Reward created and users notified.'
        : 'Reward created (no user notification sent).',
      data: mapped,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to create reward.',
    });
  }
});

router.delete('/rewards/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid reward id.'});
    }
    const current = await mysql.query<any[]>(
      `SELECT id FROM challenge_rewards WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!current?.length) {
      return res.status(404).json({success: false, message: 'Reward not found.'});
    }
    await mysql.query(`DELETE FROM challenge_rewards WHERE id = ?`, [id]);
    return res.json({
      success: true,
      message: 'Reward deleted successfully.',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete reward.',
    });
  }
});

const mapProductRow = (row: any) => ({
  id: String(row.id),
  name: String(row.name || ''),
  stock: Number(row.stock || 0),
  active: Number(row.isActive ?? row.is_active ?? 1) === 1,
});

const ensureProductsTable = async () => {
  try {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS spiritual_products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        stock INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch {
    try {
      await mysql.query(`
        CREATE TABLE IF NOT EXISTS spiritual_products (
          id INT AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          stock INT NOT NULL DEFAULT 0,
          is_active TINYINT NOT NULL DEFAULT 1,
          display_order INT NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);
    } catch {
      // Table may already exist with engine-specific DDL.
    }
  }

  try {
    const countRows = await mysql.query<any[]>(
      `SELECT COUNT(*) AS total FROM spiritual_products`,
    );
    if (Number(countRows?.[0]?.total || 0) > 0) {
      return;
    }
    const defaults = [
      ['Rudraksha', 12, 1],
      ['Spatik mala', 5, 2],
      ['Pasupu kommuka maala', 0, 3],
      ['Tulasi mala', 0, 4],
    ];
    for (const [name, stock, order] of defaults) {
      await mysql.query(
        `
        INSERT INTO spiritual_products (name, stock, is_active, display_order)
        VALUES (?, ?, 1, ?)
        `,
        [name, stock, order],
      );
    }
  } catch {
    // Seed optional if table unavailable.
  }
};

router.get('/products', async (_req: Request, res: Response) => {
  try {
    await ensureProductsTable();
    const rows = await mysql.query<any[]>(`
      SELECT
        id,
        name,
        stock,
        is_active AS isActive
      FROM spiritual_products
      ORDER BY display_order ASC, id ASC
    `);
    return res.json({
      success: true,
      data: (rows || []).map(mapProductRow),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load products.',
    });
  }
});

router.post('/products', async (req: Request, res: Response) => {
  try {
    await ensureProductsTable();
    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({
        success: false,
        message: 'Product name is required.',
      });
    }
    const stock = Math.max(0, Number(req.body?.stock || 0) || 0);
    await mysql.query(
      `
      INSERT INTO spiritual_products (name, stock, is_active, display_order)
      VALUES (?, ?, 1, ?)
      `,
      [name, stock, Number(req.body?.displayOrder || 99)],
    );
    const rows = await mysql.query<any[]>(`
      SELECT id, name, stock, is_active AS isActive
      FROM spiritual_products
      ORDER BY id DESC
      LIMIT 1
    `);
    const mapped = mapProductRow(rows[0]);
    try {
      const {notifyAdminContentCreated} = await import(
        './adminNotification.service'
      );
      await notifyAdminContentCreated({
        kind: 'product',
        id: mapped.id,
        name: mapped.name || name,
      });
    } catch (err) {
      console.warn('Product create notify failed:', err);
    }
    return res.status(201).json({
      success: true,
      message: 'Product created successfully.',
      data: mapped,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to create product.',
    });
  }
});

router.put('/products/:id', async (req: Request, res: Response) => {
  try {
    await ensureProductsTable();
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid product id.'});
    }
    const current = await mysql.query<any[]>(
      `
      SELECT id, name, stock, is_active AS isActive
      FROM spiritual_products
      WHERE id = ?
      LIMIT 1
      `,
      [id],
    );
    if (!current?.length) {
      return res.status(404).json({success: false, message: 'Product not found.'});
    }

    const name = String(req.body?.name || '').trim();
    const stock =
      req.body?.stock === undefined || req.body?.stock === null
        ? undefined
        : Math.max(0, Number(req.body.stock) || 0);

    await mysql.query(
      `
      UPDATE spiritual_products
      SET
        name = ?,
        stock = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      `,
      [
        name || current[0].name,
        stock === undefined ? Number(current[0].stock || 0) : stock,
        id,
      ],
    );

    const rows = await mysql.query<any[]>(
      `
      SELECT id, name, stock, is_active AS isActive
      FROM spiritual_products
      WHERE id = ?
      LIMIT 1
      `,
      [id],
    );
    return res.json({
      success: true,
      message: 'Product updated successfully.',
      data: mapProductRow(rows[0]),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update product.',
    });
  }
});

router.delete('/products/:id', async (req: Request, res: Response) => {
  try {
    await ensureProductsTable();
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({success: false, message: 'Invalid product id.'});
    }
    const current = await mysql.query<any[]>(
      `SELECT id FROM spiritual_products WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!current?.length) {
      return res.status(404).json({success: false, message: 'Product not found.'});
    }
    await mysql.query(`DELETE FROM spiritual_products WHERE id = ?`, [id]);
    return res.json({
      success: true,
      message: 'Product deleted successfully.',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete product.',
    });
  }
});

const SEVA_OFFERING_LABELS: Record<string, string> = {
  BanaLingam: 'Baanalingam',
  RamakotiBooks: 'Ramakoti Books',
  HomaBhasma: 'Homa Bhasmam',
  BiravaPendant: 'Bhirava Pendant',
  ShivakotiBooks: 'Siva Koti Books',
  GouMayaBhasma: 'Pooja Bhasmam',
  Yantras: 'Yantras',
};

router.get('/seva-offerings-stock', async (_req: Request, res: Response) => {
  try {
    const appSettingsService = (await import('./appSettings.service')).default;
    const stock = await appSettingsService.getSevaOfferingsStockMerged();
    const {listSevaHubCategories} = await import('./sevaHubCategories.service');
    const custom = await listSevaHubCategories();
    const customByKey = new Map(custom.map(row => [row.key, row]));
    const fixedKeys = Object.keys(SEVA_OFFERING_LABELS);
    const data = [
      ...fixedKeys.map(key => ({
        key,
        name: SEVA_OFFERING_LABELS[key] || key,
        inStock: stock[key]?.inStock !== false,
        hasSubcategories: key === 'Yantras',
        custom: false,
      })),
      ...custom.map(row => ({
        key: row.key,
        name: row.name,
        inStock: row.inStock !== false,
        hasSubcategories: true,
        custom: true,
        categoryId: row.id,
        translations: row.translations,
        description: row.description,
        imageUrl: row.imageUrl,
      })),
    ];
    // Include any unknown keys from stock map last (defensive).
    for (const key of Object.keys(stock)) {
      if (fixedKeys.includes(key) || customByKey.has(key)) {
        continue;
      }
      data.push({
        key,
        name: key,
        inStock: stock[key]?.inStock !== false,
        hasSubcategories: key.startsWith('Hub_'),
        custom: key.startsWith('Hub_'),
      } as any);
    }
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load seva offering stock.',
    });
  }
});

/** Keep Narmada Baanalingam Configure Rewards OOS in sync with Seva Hub Baanalingam. */
const syncBaanalingamRewardsWithSevaStock = async (inStock: boolean) => {
  try {
    await ensureRewardImageColumn();
    const {isBaanalingamRewardName} = await import(
      '../japa/milestoneReward.service'
    );
    const rows = await mysql.query<any[]>(
      `SELECT id, name FROM challenge_rewards`,
    );
    const ids = (rows || [])
      .filter(row => isBaanalingamRewardName(String(row.name || '')))
      .map(row => Number(row.id))
      .filter(id => Number.isFinite(id) && id > 0);
    if (!ids.length) {
      return;
    }
    const placeholders = ids.map(() => '?').join(',');
    await mysql.query(
      `
      UPDATE challenge_rewards
      SET admin_marked_oos = ?
      WHERE id IN (${placeholders})
      `,
      [inStock ? 0 : 1, ...ids],
    );
  } catch (error) {
    console.warn('Baanalingam reward stock sync failed:', error);
  }
};

/** Configure Rewards Baanalingam In/Out → Seva Hub Baanalingam. */
const syncSevaBaanalingamWithRewardStock = async (inStock: boolean) => {
  try {
    const appSettingsService = (await import('./appSettings.service')).default;
    await appSettingsService.setSevaOfferingStock('BanaLingam', inStock);
  } catch (error) {
    console.warn('Seva Hub Baanalingam stock sync failed:', error);
  }
};

router.put('/seva-offerings-stock/:key', async (req: Request, res: Response) => {
  try {
    const key = String(req.params.key || '').trim();
    const appSettingsService = (await import('./appSettings.service')).default;
    const inStockRaw = req.body?.inStock;
    const inStock =
      !(
        inStockRaw === false ||
        inStockRaw === 0 ||
        inStockRaw === '0'
      );
    const stock = await appSettingsService.setSevaOfferingStock(key, inStock);
    if (key === 'BanaLingam') {
      await syncBaanalingamRewardsWithSevaStock(inStock);
    }
    return res.json({
      success: true,
      message: `${SEVA_OFFERING_LABELS[key] || key}: ${
        inStock ? 'In Stock' : 'Out of Stock'
      }`,
      data: Object.keys(stock).map(k => ({
        key: k,
        name: SEVA_OFFERING_LABELS[k] || k,
        inStock: stock[k]?.inStock !== false,
      })),
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      message: error?.message || 'Unable to update seva offering stock.',
    });
  }
});

// ---- Yantras subcategories (image, title, desc, In/Out stock) ----
router.get('/yantra-products', async (_req: Request, res: Response) => {
  try {
    const {listYantraProducts} = await import('./yantraProducts.service');
    return res.json({success: true, data: await listYantraProducts()});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load yantra items.',
    });
  }
});

router.post('/yantra-products', async (req: Request, res: Response) => {
  try {
    const {createYantraProduct} = await import('./yantraProducts.service');
    const data = await createYantraProduct({
      title: req.body?.title,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      inStock: req.body?.inStock,
      displayOrder: req.body?.displayOrder,
      translations: req.body?.translations,
    });
    return res.status(201).json({success: true, message: 'Created.', data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to create yantra item.',
    });
  }
});

router.put('/yantra-products/:id', async (req: Request, res: Response) => {
  try {
    const {updateYantraProduct} = await import('./yantraProducts.service');
    const data = await updateYantraProduct(String(req.params.id || ''), {
      title: req.body?.title,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      inStock: req.body?.inStock,
      displayOrder: req.body?.displayOrder,
      translations: req.body?.translations,
    });
    return res.json({success: true, message: 'Saved.', data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update yantra item.',
    });
  }
});

router.delete('/yantra-products/:id', async (req: Request, res: Response) => {
  try {
    const {deleteYantraProduct} = await import('./yantraProducts.service');
    await deleteYantraProduct(String(req.params.id || ''));
    return res.json({success: true, message: 'Deleted.'});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to delete yantra item.',
    });
  }
});

// ---- Custom Seva Hub categories + subcategory products ----
router.get('/order-filter-items', async (_req: Request, res: Response) => {
  try {
    const {listOrderFilterItems} = await import('./sevaHubCategories.service');
    return res.json({success: true, data: await listOrderFilterItems()});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load order filter items.',
    });
  }
});

router.get('/seva-order-prefixes', async (_req: Request, res: Response) => {
  try {
    const {listSevaOrderPrefixes} = await import('../orders/sevaOrderPrefix.service');
    return res.json({success: true, data: await listSevaOrderPrefixes()});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load order IDs.',
    });
  }
});

router.put('/seva-order-prefixes', async (req: Request, res: Response) => {
  try {
    const {updateSevaOrderPrefix} = await import('../orders/sevaOrderPrefix.service');
    const data = await updateSevaOrderPrefix(
      String(req.body?.key || ''),
      req.body?.prefix,
    );
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to save order ID.',
    });
  }
});

router.get('/seva-hub-categories', async (_req: Request, res: Response) => {
  try {
    const {listSevaHubCategories} = await import('./sevaHubCategories.service');
    return res.json({success: true, data: await listSevaHubCategories()});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load seva categories.',
    });
  }
});

router.post('/seva-hub-categories', async (req: Request, res: Response) => {
  try {
    const {createSevaHubCategory} = await import('./sevaHubCategories.service');
    const data = await createSevaHubCategory({
      name: req.body?.name,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      inStock: req.body?.inStock,
      showInOrderFilters: req.body?.showInOrderFilters,
      displayOrder: req.body?.displayOrder,
      translations: req.body?.translations,
      key: req.body?.key,
    });
    return res.status(201).json({success: true, message: 'Created.', data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to create seva category.',
    });
  }
});

router.put('/seva-hub-categories/:id', async (req: Request, res: Response) => {
  try {
    const {updateSevaHubCategory} = await import('./sevaHubCategories.service');
    const data = await updateSevaHubCategory(String(req.params.id || ''), {
      name: req.body?.name,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      inStock: req.body?.inStock,
      showInOrderFilters: req.body?.showInOrderFilters,
      displayOrder: req.body?.displayOrder,
      translations: req.body?.translations,
    });
    return res.json({success: true, message: 'Saved.', data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update seva category.',
    });
  }
});

router.delete('/seva-hub-categories/:id', async (req: Request, res: Response) => {
  try {
    const {deleteSevaHubCategory} = await import('./sevaHubCategories.service');
    await deleteSevaHubCategory(String(req.params.id || ''));
    return res.json({success: true, message: 'Deleted.'});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to delete seva category.',
    });
  }
});

router.get(
  '/seva-hub-categories/:id/products',
  async (req: Request, res: Response) => {
    try {
      const {listSevaHubProducts} = await import('./sevaHubCategories.service');
      return res.json({
        success: true,
        data: await listSevaHubProducts(String(req.params.id || '')),
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Unable to load subcategory items.',
      });
    }
  },
);

router.post(
  '/seva-hub-categories/:id/products',
  async (req: Request, res: Response) => {
    try {
      const {createSevaHubProduct} = await import('./sevaHubCategories.service');
      const data = await createSevaHubProduct(String(req.params.id || ''), {
        title: req.body?.title,
        description: req.body?.description,
        imageUrl: req.body?.imageUrl,
        inStock: req.body?.inStock,
        displayOrder: req.body?.displayOrder,
        japaUnlockCount: req.body?.japaUnlockCount,
        shippedNotifyTitle: req.body?.shippedNotifyTitle,
        shippedNotifyMessage: req.body?.shippedNotifyMessage,
        shippedNotifyImageUrl: req.body?.shippedNotifyImageUrl,
        shippedNotifyVideoUrl: req.body?.shippedNotifyVideoUrl,
        translations: req.body?.translations,
      });
      return res.status(201).json({success: true, message: 'Created.', data});
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Unable to create subcategory item.',
      });
    }
  },
);

router.put('/seva-hub-products/:id', async (req: Request, res: Response) => {
  try {
    const {updateSevaHubProduct} = await import('./sevaHubCategories.service');
    const data = await updateSevaHubProduct(String(req.params.id || ''), {
      title: req.body?.title,
      description: req.body?.description,
      imageUrl: req.body?.imageUrl,
      inStock: req.body?.inStock,
      showInOrderFilters: req.body?.showInOrderFilters,
      displayOrder: req.body?.displayOrder,
      japaUnlockCount: req.body?.japaUnlockCount,
      shippedNotifyTitle: req.body?.shippedNotifyTitle,
      shippedNotifyMessage: req.body?.shippedNotifyMessage,
      shippedNotifyImageUrl: req.body?.shippedNotifyImageUrl,
      shippedNotifyVideoUrl: req.body?.shippedNotifyVideoUrl,
      translations: req.body?.translations,
    });
    return res.json({success: true, message: 'Saved.', data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update subcategory item.',
    });
  }
});

router.delete('/seva-hub-products/:id', async (req: Request, res: Response) => {
  try {
    const {deleteSevaHubProduct} = await import('./sevaHubCategories.service');
    await deleteSevaHubProduct(String(req.params.id || ''));
    return res.json({success: true, message: 'Deleted.'});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to delete subcategory item.',
    });
  }
});

router.get('/feedback', async (req: Request, res: Response) => {
  try {
    const feedbackService = (await import('../feedback/feedback.service'))
      .default;
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const rows = await feedbackService.getAll();
    return res.json({
      success: true,
      data: (rows || []).map((row: any) => {
        const idNum = Number(row.userId) || 0;
        const country = String(row.mobileCountryCode || '').replace(/\D/g, '');
        const mobile = String(row.userMobile || '').replace(/\D/g, '');
        const userCode =
          String(row.userCode || '').trim() ||
          (idNum > 0 ? `BPJS${String(idNum).padStart(2, '0')}` : '');
        return {
          id: String(row.id),
          name:
            String(row.userName || '').trim() || `User #${row.userId || '-'}`,
          userId: row.userId || null,
          userCode,
          mobileNumber:
            country && mobile ? `+${country} ${mobile}` : mobile || '',
          japaCount: num(row.japaCount),
          email: row.userEmail || '',
          rating:
            Number(row.rating) > 0 ? `${Number(row.rating)}★` : '',
          comment: row.message || row.title || '',
          videoUrl: absoluteMediaUrl(req, row.videoUrl),
          status: 'Pending',
          createdAt: row.createdAt
            ? String(row.createdAt)
            : row.created_at
              ? String(row.created_at)
              : '',
        };
      }),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load feedback.',
    });
  }
});

router.get('/support-tickets', async (req: Request, res: Response) => {
  try {
    const customerCareService = (
      await import('../customerCare/customerCare.service')
    ).default;
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const rows = await customerCareService.getAll();
    return res.json({
      success: true,
      data: (rows || []).map((row: any) => {
        const country = String(row.mobileCountryCode || '91').replace(
          /\D/g,
          '',
        );
        const number = String(row.userMobile || '').replace(/\D/g, '');
        const mobile =
          number.length > 0
            ? `+${country || '91'}${number.replace(/^0+/, '')}`
            : '';
        return {
          id: String(row.id),
          code: `TK${row.id}`,
          userId: row.userId || null,
          userName:
            String(row.userName || '').trim() ||
            (row.userId ? `User #${row.userId}` : 'Unknown'),
          mobile,
          mobileCountryCode: country || '91',
          mobileNumber: number,
          subject: row.subject || '',
          message: row.message || '',
          screenshotUrl: absoluteMediaUrl(req, row.screenshotUrl),
          adminReply: row.adminReply || null,
          status: String(row.status || 'OPEN').toUpperCase(),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
      }),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load support tickets.',
    });
  }
});

router.put('/support-tickets/:id/reply', async (req: Request, res: Response) => {
  try {
    const customerCareService = (
      await import('../customerCare/customerCare.service')
    ).default;
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid ticket id.',
      });
    }
    const reply = String(req.body?.reply || '').trim();
    const statusRaw = String(req.body?.status || 'RESOLVED')
      .trim()
      .toUpperCase();
    const status =
      statusRaw === 'OPEN' || statusRaw === 'IN_PROGRESS'
        ? statusRaw
        : 'RESOLVED';

    const data = await customerCareService.reply(id, reply, status as any);
    return res.json({
      success: true,
      message:
        status === 'RESOLVED'
          ? 'Reply sent and ticket marked solved.'
          : 'Reply sent to the devotee.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to reply to support ticket.',
    });
  }
});

router.delete('/support-tickets/:id', async (req: Request, res: Response) => {
  try {
    const customerCareService = (
      await import('../customerCare/customerCare.service')
    ).default;
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid ticket id.',
      });
    }
    await customerCareService.delete(id);
    return res.json({
      success: true,
      message: 'Support ticket deleted successfully.',
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to delete support ticket.',
    });
  }
});

router.get('/daily-goal', async (_req: Request, res: Response) => {
  try {
    const appSettingsService = (
      await import('./appSettings.service')
    ).default;
    const dailyGoal = await appSettingsService.getDailyGoal();
    return res.json({
      success: true,
      data: {dailyGoal},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load daily goal.',
    });
  }
});

router.put('/daily-goal', async (req: Request, res: Response) => {
  try {
    const appSettingsService = (
      await import('./appSettings.service')
    ).default;
    const goal = Number(req.body?.dailyGoal ?? req.body?.goal ?? 2000);
    const updated = await appSettingsService.setDailyGoal(goal);
    return res.json({
      success: true,
      message: `Daily japa goal updated to ${updated.toLocaleString()}`,
      data: {dailyGoal: updated},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update daily goal.',
    });
  }
});

router.get('/autopay-requests', async (_req: Request, res: Response) => {
  try {
    const {getAutopayRequests} = await import('../donation/autopay.service');
    const data = await getAutopayRequests();
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load autopay requests.',
    });
  }
});

router.patch('/autopay-requests/:id/status', async (req: Request, res: Response) => {
  try {
    const {updateAutopayStatus} = await import('../donation/autopay.service');
    const data = await updateAutopayStatus(
      String(req.params.id),
      String(req.body?.status || 'Contacted'),
    );
    return res.json({
      success: true,
      message: 'Autopay request status updated',
      data,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update autopay request status.',
    });
  }
});

router.delete('/autopay-requests/:id', async (req: Request, res: Response) => {
  try {
    const {deleteAutopayRequest} = await import('../donation/autopay.service');
    const data = await deleteAutopayRequest(String(req.params.id));
    return res.json({
      success: true,
      message: 'Autopay request deleted',
      data,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete autopay request.',
    });
  }
});

router.get('/seva-donations', async (req: Request, res: Response) => {
  try {
    await ensureDonationColumns();
    // users.postal_code is read below for the city fallback.
    await ensureAdminUserProfileColumnsOnce();
    const type = String(req.query.type || 'ALL').toUpperCase();
    const scope = String(req.query.scope || 'all').toLowerCase();
    const preferDate = String(req.query.preferDate || '').trim();
    // Nithya Homam month filter = payment month (donated_at), not prefer_date.
    const paymentMonth = String(
      req.query.paymentMonth || req.query.preferMonth || '',
    ).trim();
    const search = String(req.query.search || '').trim();

    const today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const whereClauses: string[] = ["UPPER(IFNULL(payment_status, 'SUCCESS')) = 'SUCCESS'"];
    const params: any[] = [];

    if (type === 'ANNADANAM') {
      // Strict Anna Santharpana only — exclude Monthly Support / other GENERAL donations.
      whereClauses.push(
        `(
          UPPER(IFNULL(donation_type, '')) = 'ANNADANAM'
          OR LOWER(IFNULL(remarks, '')) LIKE '%santharpana%'
          OR LOWER(IFNULL(remarks, '')) LIKE '%annadanam%'
          OR (
            LOWER(IFNULL(remarks, '')) LIKE '%anna%'
            AND LOWER(IFNULL(remarks, '')) NOT LIKE '%monthly%'
          )
        )`,
      );
      whereClauses.push("LOWER(IFNULL(remarks, '')) NOT LIKE '%homam%'");
      whereClauses.push("UPPER(IFNULL(donation_type, '')) NOT LIKE '%MONTHLY%'");
      whereClauses.push(
        "LOWER(CONCAT(IFNULL(remarks, ''), ' ', IFNULL(occasion, ''))) NOT LIKE '%monthly support%'",
      );
      whereClauses.push(
        "LOWER(CONCAT(IFNULL(remarks, ''), ' ', IFNULL(occasion, ''))) NOT LIKE '%monthly temple%'",
      );
    } else if (type === 'NITHYA_HOMAM') {
      whereClauses.push(
        "(UPPER(IFNULL(donation_type, '')) = 'NITHYA_HOMAM' OR LOWER(IFNULL(remarks, '')) LIKE '%homam%')",
      );
    }

    // Month filter (YYYY-MM): paid cards whose payment date (donated_at) falls in that month.
    if (/^\d{4}-\d{2}$/.test(paymentMonth)) {
      whereClauses.push(
        "donated_at IS NOT NULL AND TRIM(IFNULL(donated_at, '')) <> '' AND SUBSTR(IFNULL(donated_at, ''), 1, 7) = ?",
      );
      params.push(paymentMonth);
    }

    if (preferDate === '__none__' || preferDate.toLowerCase() === 'none') {
      whereClauses.push(
        "(prefer_date IS NULL OR TRIM(IFNULL(prefer_date, '')) = '')",
      );
    } else if (preferDate && /^\d{4}-\d{2}-\d{2}$/.test(preferDate)) {
      // Single day or one day inside a comma-separated multi prefer-date list.
      whereClauses.push(
        `(
          prefer_date = ?
          OR prefer_date LIKE ?
          OR prefer_date LIKE ?
          OR prefer_date LIKE ?
        )`,
      );
      params.push(
        preferDate,
        `${preferDate},%`,
        `%,${preferDate}`,
        `%,${preferDate},%`,
      );
    }

    // First prefer date (before comma) for sort / legacy single-date scope.
    // INSTR is translated to strpos on Postgres (see postgresEngine.translateToPg).
    const effectiveDateExpr =
      "COALESCE(NULLIF(TRIM(CASE WHEN INSTR(IFNULL(prefer_date, ''), ',') > 0 THEN SUBSTR(prefer_date, 1, INSTR(prefer_date, ',') - 1) ELSE prefer_date END), ''), SUBSTR(IFNULL(donated_at, ''), 1, 10))";

    if (scope === 'upcoming') {
      whereClauses.push(`${effectiveDateExpr} >= ?`);
      params.push(today);
    } else if (scope === 'past') {
      whereClauses.push(`${effectiveDateExpr} < ?`);
      params.push(today);
    }

    if (search) {
      const q = `%${search}%`;
      whereClauses.push(
        '(donor_name LIKE ? OR donor_phone LIKE ? OR person_name LIKE ? OR occasion LIKE ? OR remarks LIKE ?)',
      );
      params.push(q, q, q, q, q);
    }

    const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const orderSql =
      scope === 'upcoming'
        ? `ORDER BY ${effectiveDateExpr} ASC, id ASC`
        : `ORDER BY ${effectiveDateExpr} DESC, id DESC`;

    const sql = `
      SELECT
        base.*,
        IFNULL(
          NULLIF(TRIM(IFNULL(ci.name, '')), ''),
          IFNULL(u.region, '')
        ) AS cityName,
        IFNULL(u.postal_code, '') AS postalCode,
        IFNULL(u.address, '') AS profileAddress
      FROM (
        SELECT
          id,
          COALESCE(
            user_id,
            (
              SELECT u.id
              FROM users u
              WHERE donations.donor_phone IS NOT NULL
                AND LENGTH(TRIM(donations.donor_phone)) >= 10
                AND RIGHT(REPLACE(REPLACE(REPLACE(donations.donor_phone, ' ', ''), '-', ''), '+', ''), 10) = RIGHT(REPLACE(REPLACE(u.mobile_number, ' ', ''), '-', ''), 10)
              ORDER BY u.id DESC
              LIMIT 1
            )
          ) AS userId,
          donation_type AS donationType,
          amount,
          donor_name AS donorName,
          donor_phone AS donorPhone,
          prefer_date AS preferDate,
          occasion,
          for_whom AS forWhom,
          person_name AS personName,
          remarks,
          transaction_id AS transactionId,
          donated_at AS donatedAt,
          admin_reply AS adminReply,
          admin_replied_at AS adminRepliedAt
        FROM donations
        ${whereSql}
        ${orderSql}
      ) base
      LEFT JOIN users u ON u.id = base.userId
      LEFT JOIN cities ci ON ci.id = u.city_id
    `;

    const rows = await mysql.query<any[]>(sql, params);

    // City: profile city first. If the devotee has none but has a 6-digit
    // profile PIN, derive the city from the PIN (read-only, cached, and
    // time-boxed so a slow lookup service can never block this list).
    try {
      const pinOf = (row: any) => {
        const fromProfile = String(row.postalCode || '').replace(/\D/g, '').slice(0, 6);
        if (/^\d{6}$/.test(fromProfile)) {
          return fromProfile;
        }
        const pinsInAddress = String(row.profileAddress || '').match(/\b\d{6}\b/g) || [];
        return pinsInAddress.length ? pinsInAddress[pinsInAddress.length - 1] : '';
      };
      const needCity = (rows || []).filter(
        row => !String(row.cityName || '').trim() && /^\d{6}$/.test(pinOf(row)),
      );
      if (needCity.length) {
        const pins = Array.from(new Set(needCity.map(row => pinOf(row)))).slice(0, 25);
        const masterService = (await import('../master/master.service'))
          .default;
        const pairs = await Promise.race([
          Promise.all(
            pins.map(
              async pin =>
                [pin, await masterService.peekPincodeCity(pin)] as const,
            ),
          ),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 6000)),
        ]);
        if (pairs) {
          const cityByPin = new Map<string, string>(pairs);
          for (const row of needCity) {
            const city = cityByPin.get(pinOf(row));
            if (city) {
              row.cityName = city;
            }
          }
        }
      }
    } catch (cityErr) {
      console.warn('Seva donation city lookup skipped:', cityErr);
    }
    for (const row of rows || []) {
      delete row.postalCode;
      delete row.profileAddress;
      row.utr = resolveDonationUtr({
        transactionId: row.transactionId,
        remarks: row.remarks,
      });
    }

    // Compute counts for tabs (respect month / prefer-date filters so admin sees that month clearly).
    const countWhereClauses: string[] = ["UPPER(IFNULL(payment_status, 'SUCCESS')) = 'SUCCESS'"];
    const countParams: any[] = [];
    if (type === 'ANNADANAM') {
      countWhereClauses.push(
        `(
          UPPER(IFNULL(donation_type, '')) = 'ANNADANAM'
          OR LOWER(IFNULL(remarks, '')) LIKE '%santharpana%'
          OR LOWER(IFNULL(remarks, '')) LIKE '%annadanam%'
          OR (
            LOWER(IFNULL(remarks, '')) LIKE '%anna%'
            AND LOWER(IFNULL(remarks, '')) NOT LIKE '%monthly%'
          )
        )`,
      );
      countWhereClauses.push("LOWER(IFNULL(remarks, '')) NOT LIKE '%homam%'");
      countWhereClauses.push("UPPER(IFNULL(donation_type, '')) NOT LIKE '%MONTHLY%'");
      countWhereClauses.push(
        "LOWER(CONCAT(IFNULL(remarks, ''), ' ', IFNULL(occasion, ''))) NOT LIKE '%monthly support%'",
      );
      countWhereClauses.push(
        "LOWER(CONCAT(IFNULL(remarks, ''), ' ', IFNULL(occasion, ''))) NOT LIKE '%monthly temple%'",
      );
    } else if (type === 'NITHYA_HOMAM') {
      countWhereClauses.push(
        "(UPPER(IFNULL(donation_type, '')) = 'NITHYA_HOMAM' OR LOWER(IFNULL(remarks, '')) LIKE '%homam%')",
      );
    }
    if (/^\d{4}-\d{2}$/.test(paymentMonth)) {
      countWhereClauses.push(
        "donated_at IS NOT NULL AND TRIM(IFNULL(donated_at, '')) <> '' AND SUBSTR(IFNULL(donated_at, ''), 1, 7) = ?",
      );
      countParams.push(paymentMonth);
    }
    if (preferDate === '__none__' || preferDate.toLowerCase() === 'none') {
      countWhereClauses.push(
        "(prefer_date IS NULL OR TRIM(IFNULL(prefer_date, '')) = '')",
      );
    } else if (preferDate && /^\d{4}-\d{2}-\d{2}$/.test(preferDate)) {
      countWhereClauses.push(
        `(
          prefer_date = ?
          OR prefer_date LIKE ?
          OR prefer_date LIKE ?
          OR prefer_date LIKE ?
        )`,
      );
      countParams.push(
        preferDate,
        `${preferDate},%`,
        `%,${preferDate}`,
        `%,${preferDate},%`,
      );
    }
    const countBaseSql = countWhereClauses.length
      ? `WHERE ${countWhereClauses.join(' AND ')}`
      : '';

    const allCounts = await mysql.query<any[]>(
      `
      SELECT
        COUNT(*) AS totalCount,
        COALESCE(SUM(CASE WHEN ${effectiveDateExpr} >= ? THEN 1 ELSE 0 END), 0) AS upcomingCount,
        COALESCE(SUM(CASE WHEN ${effectiveDateExpr} < ? THEN 1 ELSE 0 END), 0) AS pastCount
      FROM donations
      ${countBaseSql}
      `,
      [...countParams, today, today],
    );

    const countRow = allCounts?.[0] || {};
    const readCount = (...keys: string[]) => {
      for (const key of keys) {
        const raw = countRow[key];
        if (raw !== undefined && raw !== null && raw !== '') {
          const n = Number(raw);
          if (Number.isFinite(n)) {
            return n;
          }
        }
      }
      return 0;
    };
    const counts = {
      total: readCount('totalCount', 'totalcount', 'total'),
      upcoming: readCount('upcomingCount', 'upcomingcount', 'upcoming'),
      past: readCount('pastCount', 'pastcount', 'past'),
    };

    return res.json({
      success: true,
      data: {
        items: rows || [],
        counts,
        today,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load seva donations.',
    });
  }
});

const setRemarkLabeledField = (
  remarks: string,
  label: string,
  value: string,
) => {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const clean = String(value || '').trim();
  const pattern = new RegExp(`(?:^|\\s*\\|\\s*)${escaped}\\s*:\\s*[^|]*`, 'i');
  let next = String(remarks || '');
  if (!clean) {
    next = next.replace(pattern, '').replace(/^\s*\|\s*/, '').replace(/\s*\|\s*$/, '');
    next = next.replace(/\s*\|\s*\|\s*/g, ' | ').trim();
    return next;
  }
  if (new RegExp(`${escaped}\\s*:`, 'i').test(next)) {
    return next.replace(
      new RegExp(`${escaped}\\s*:\\s*[^|]*`, 'i'),
      `${label}: ${clean}`,
    );
  }
  return next ? `${next} | ${label}: ${clean}` : `${label}: ${clean}`;
};

/** Admin can correct devotee-submitted Homam / Anna Santharpana details. */
router.put('/seva-donations/:id', async (req: Request, res: Response) => {
  try {
    await ensureDonationColumns();
    const donationId = Number(req.params.id);
    if (!donationId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid donation id.',
      });
    }

    const rows = await mysql.query<any[]>(
      `SELECT * FROM donations WHERE id = ? LIMIT 1`,
      [donationId],
    );
    if (!rows?.length) {
      return res.status(404).json({
        success: false,
        message: 'Donation record not found.',
      });
    }

    const existing = rows[0];
    const donorName = String(
      req.body?.donorName ?? req.body?.fullName ?? existing.donor_name ?? '',
    ).trim();
    const donorPhone = String(
      req.body?.donorPhone ?? req.body?.mobile ?? existing.donor_phone ?? '',
    )
      .replace(/\D/g, '')
      .slice(-10);
    const preferDateRaw = String(
      req.body?.preferDate ?? existing.prefer_date ?? '',
    ).trim();
    const preferDate =
      preferDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(preferDateRaw)
        ? preferDateRaw
        : preferDateRaw
          ? preferDateRaw
          : null;
    const occasion = String(
      req.body?.occasion ?? existing.occasion ?? '',
    ).trim();
    const forWhom = String(
      req.body?.forWhom ?? existing.for_whom ?? '',
    ).trim();
    const personName = String(
      req.body?.personName ?? existing.person_name ?? '',
    ).trim();

    let remarks = String(existing.remarks || '');
    if (req.body?.gothram !== undefined) {
      remarks = setRemarkLabeledField(remarks, 'Gothram', req.body.gothram);
    }
    if (req.body?.nakshatram !== undefined) {
      remarks = setRemarkLabeledField(
        remarks,
        'Nakshatram',
        req.body.nakshatram,
      );
    }
    if (req.body?.comments !== undefined) {
      remarks = setRemarkLabeledField(remarks, 'Comments', req.body.comments);
    }
    if (req.body?.donorName !== undefined || req.body?.fullName !== undefined) {
      remarks = setRemarkLabeledField(remarks, 'Name', donorName);
    }
    if (req.body?.donorPhone !== undefined || req.body?.mobile !== undefined) {
      remarks = setRemarkLabeledField(remarks, 'Mobile', donorPhone);
    }
    if (req.body?.occasion !== undefined) {
      remarks = setRemarkLabeledField(remarks, 'Occasion', occasion);
    }
    if (req.body?.purpose !== undefined) {
      remarks = setRemarkLabeledField(
        remarks,
        'Purpose',
        String(req.body.purpose || ''),
      );
    }
    if (req.body?.remarks !== undefined && typeof req.body.remarks === 'string') {
      // Full remarks override only when explicitly sent as complete text.
      remarks = String(req.body.remarks);
    }

    await mysql.query(
      `
      UPDATE donations
      SET
        donor_name = ?,
        donor_phone = ?,
        prefer_date = ?,
        occasion = ?,
        for_whom = ?,
        person_name = ?,
        remarks = ?
      WHERE id = ?
      `,
      [
        donorName || null,
        donorPhone || null,
        preferDate,
        occasion || null,
        forWhom || null,
        personName || null,
        remarks || null,
        donationId,
      ],
    );

    const updated = await mysql.query<any[]>(
      `
      SELECT
        id,
        user_id AS userId,
        donation_type AS donationType,
        amount,
        donor_name AS donorName,
        donor_phone AS donorPhone,
        prefer_date AS preferDate,
        occasion,
        for_whom AS forWhom,
        person_name AS personName,
        remarks,
        transaction_id AS transactionId,
        donated_at AS donatedAt,
        admin_reply AS adminReply,
        admin_replied_at AS adminRepliedAt
      FROM donations
      WHERE id = ?
      LIMIT 1
      `,
      [donationId],
    );

    return res.json({
      success: true,
      message: 'Seva details updated.',
      data: updated?.[0] || null,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update seva details.',
    });
  }
});

router.post('/seva-donations/:id/reply', async (req: Request, res: Response) => {
  try {
    await ensureDonationColumns();
    const donationId = String(req.params.id);
    const cleanReply = String(req.body?.reply || '').trim();

    if (!cleanReply) {
      return res.status(400).json({
        success: false,
        message: 'Reply message cannot be empty.',
      });
    }

    const rows = await mysql.query<any[]>(
      `SELECT * FROM donations WHERE id = ? LIMIT 1`,
      [donationId],
    );

    if (!rows || rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Donation record not found.',
      });
    }

    const donation = rows[0];

    const istNow = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(new Date());

    await mysql.query(
      `UPDATE donations SET admin_reply = ?, admin_replied_at = ? WHERE id = ?`,
      [cleanReply, istNow, donationId],
    );

    let targetUserId = Number(donation.user_id || 0);
    if (!targetUserId && donation.donor_phone) {
      const {userIdForPhone} = await import('../payments/razorpay.service');
      targetUserId = Number((await userIdForPhone(donation.donor_phone)) || 0);
    }

    let pushSent = false;
    if (targetUserId > 0) {
      try {
        const notificationService = (
          await import('../notification/notification.service')
        ).default;
        const replyTitle = 'Message from Japasiddhi Admin 🪔';

        await notificationService.create({
          userId: targetUserId,
          title: replyTitle,
          message: cleanReply,
          notificationType: 'SYSTEM',
          actionType: 'ADMIN_SEVA_REPLY',
          actionId: Number(donationId),
          extraData: {
            donationId: Number(donationId),
            reply: cleanReply,
            donorName: donation.donor_name || '',
            sevaType: donation.donation_type || '',
            preferDate: donation.prefer_date || '',
          },
        });

        const userTokenRows = await mysql.query<any[]>(
          `SELECT fcm_token AS fcmToken FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
          [targetUserId],
        );
        const userFcm = String(userTokenRows?.[0]?.fcmToken || '').trim();

        if (userFcm) {
          const {sendPushToTokens} = await import(
            './adminNotification.service'
          );
          const pushRes = await sendPushToTokens(
            [userFcm],
            replyTitle,
            cleanReply,
            'ADMIN_SEVA_REPLY',
            {donationId: String(donationId)},
            true,
          );
          pushSent = Boolean(pushRes.pushSent > 0);
        }
      } catch (notifyErr) {
        console.warn('Admin seva reply notification error:', notifyErr);
      }
    }

    return res.json({
      success: true,
      message: 'Reply sent to devotee successfully',
      data: {
        donationId,
        adminReply: cleanReply,
        adminRepliedAt: istNow,
        userId: targetUserId || null,
        pushSent,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to send reply.',
    });
  }
});

/** Unique Homam payers (one card per user) — Admin More → Homam Master List. */
router.get('/homam-master-list', async (req: Request, res: Response) => {
  try {
    const search = String(req.query.search || req.query.q || '').trim();
    const {
      listHomamMaster,
      ensureHomamMasterListTable,
    } = await import('./homamMasterList.service');
    await ensureHomamMasterListTable();
    const users = await listHomamMaster(search);
    return res.json({
      success: true,
      data: {
        users,
        total: users.length,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load Homam master list.',
    });
  }
});

router.post('/homam-master-list/backfill', async (_req: Request, res: Response) => {
  try {
    const {backfillHomamMasterList} = await import('./homamMasterList.service');
    const result = await backfillHomamMasterList();
    return res.json({
      success: true,
      message: `Synced ${result.inserted} new devotee(s) from ${result.scanned} payer(s).`,
      data: result,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to backfill Homam master list.',
    });
  }
});

router.post('/seva-donations/notify', async (req: Request, res: Response) => {
  try {
    const sevaType = String(req.body?.sevaType || 'NITHYA_HOMAM').trim().toUpperCase();
    const defaultTitle =
      sevaType === 'NITHYA_HOMAM' ? 'Nithya Homam Blessing 🙏' : 'Seva Blessing 🙏';
    const title = String(req.body?.title || '').trim() || defaultTitle;
    const message = String(req.body?.message || '').trim();
    const scheduleRaw = String(req.body?.schedule || 'Now');
    const scheduledAt = req.body?.scheduledAt ? String(req.body.scheduledAt) : undefined;
    // Optional media / link (Nithya Homam updates).
    const imageUrl = String(req.body?.imageUrl || '').trim();
    const videoUrl = String(req.body?.videoUrl || '').trim();
    const audioUrl = String(req.body?.audioUrl || '').trim();
    const linkUrl = String(req.body?.linkUrl || req.body?.url || '').trim();
    const linkLabel = linkUrl
      ? String(req.body?.linkLabel || req.body?.linkName || '')
          .trim()
          .slice(0, 60)
      : '';
    const userIds: number[] = Array.isArray(req.body?.userIds)
      ? Array.from<number>(
          new Set(
            req.body.userIds
              .map((id: any) => Number(id))
              .filter((id: number) => Number.isFinite(id) && id > 0),
          ),
        )
      : [];

    if (!userIds.length) {
      return res.status(400).json({
        success: false,
        message: 'Select at least one devotee with an app account.',
      });
    }
    if (!message) {
      return res.status(400).json({
        success: false,
        message: 'Enter a message to send.',
      });
    }

    const {sendAdminNotification} = await import('./adminNotification.service');
    let mediaBundleId = '';
    if (Array.isArray(req.body?.mediaList)) {
      const {saveNotificationMedia} = await import('./notificationTemplates.service');
      mediaBundleId = await saveNotificationMedia(req.body.mediaList);
    }
    const result = await sendAdminNotification({
      title,
      message,
      targetRaw: 'All users',
      scheduleRaw,
      scheduledAt,
      userIds,
      bypassHours: true,
      // Nithya Homam and Anna Santharpana each get their own type so the app can
      // show the red card + updates list for just that seva.
      actionType:
        sevaType === 'NITHYA_HOMAM' || sevaType === 'HOMAM_MASTER'
          ? 'NITHYA_HOMAM_ANNOUNCEMENT'
          : sevaType === 'ANNADANAM'
            ? 'ANNADANAM_ANNOUNCEMENT'
            : 'SEVA_ANNOUNCEMENT',
      imageUrl: imageUrl || undefined,
      videoUrl: videoUrl || undefined,
      url: linkUrl || undefined,
      link: linkUrl || undefined,
      linkLabel: linkLabel || undefined,
      extraData: {
        ...(audioUrl ? {audioUrl} : {}),
        ...(linkLabel ? {linkLabel, linkName: linkLabel} : {}),
        ...(mediaBundleId ? {mediaBundleId} : {}),
      },
    });

    let whatsappResult: any = null;
    if (scheduleRaw === 'Now') {
      try {
        const {sendHomamWhatsAppMessage} = await import(
          '../../services/aisensy.service'
        );
        whatsappResult = await sendHomamWhatsAppMessage({
          userIds,
          title,
          message,
          campaignName:
            sevaType === 'NITHYA_HOMAM' || sevaType === 'HOMAM_MASTER'
              ? 'nithya_homam'
              : 'seva_announcement',
        });
      } catch (waErr: any) {
        console.warn(
          '[Admin Seva/Homam] WhatsApp broadcast error:',
          waErr?.message || waErr,
        );
      }
    }

    let messageWithWa = result.message;
    if (whatsappResult?.sentCount && Number(whatsappResult.sentCount) > 0) {
      messageWithWa = `${result.message} & WhatsApp sent to ${whatsappResult.sentCount} devotees.`;
    } else if (whatsappResult && Number(whatsappResult.failedCount) > 0) {
      messageWithWa = `${result.message}\n⚠️ WhatsApp delivery failed for ${whatsappResult.failedCount} devotee(s) (check AiSensy API key / campaign setup).`;
    }

    return res.status(result.mode === 'scheduled' ? 202 : 200).json({
      success: true,
      message: messageWithWa,
      data: {
        ...result,
        whatsapp: whatsappResult,
      },
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not send notification.',
    });
  }
});

// ---- Manually added devotees for Nithya Homam / Anna Santharpana messages ----
// The admin can add any registered devotee (by id, phone, name or email) so they
// show as a card on the seva screen and can be ticked for a message, even when
// they have no offering of that seva.
const SEVA_RECIPIENT_TYPES = ['NITHYA_HOMAM', 'ANNADANAM'];

let sevaRecipientsTableEnsured = false;
const ensureSevaRecipientsTable = async () => {
  if (sevaRecipientsTableEnsured) {
    return;
  }
  await mysql.query('SELECT 1');
  if (mysql.getEngineName() === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS seva_message_recipients (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        seva_type VARCHAR(32) NOT NULL,
        user_id INT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uniq_seva_message_recipient (seva_type, user_id)
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS seva_message_recipients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seva_type TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (seva_type, user_id)
      )
    `);
  }
  // Optional prefer date (YYYY-MM-DD) for Anna Santharpana devotees. Additive,
  // nullable column on this admin-only table.
  const dateAlters = [
    'ALTER TABLE seva_message_recipients ADD COLUMN IF NOT EXISTS prefer_date TEXT NULL',
    'ALTER TABLE seva_message_recipients ADD COLUMN prefer_date TEXT NULL',
  ];
  for (const sql of dateAlters) {
    try {
      await mysql.query(sql);
      break;
    } catch {
      // Column already exists or this engine uses different syntax.
    }
  }
  sevaRecipientsTableEnsured = true;
};

/** Valid YYYY-MM-DD, or '' for none. Returns null when a value was given but is invalid. */
const parseSevaPreferDate = (raw: unknown): string | null => {
  const value = String(raw ?? '').trim();
  if (!value) {
    return '';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }
  return value;
};

const parseSevaRecipientType = (raw: unknown) => {
  const type = String(raw || '').trim().toUpperCase();
  return SEVA_RECIPIENT_TYPES.includes(type) ? type : '';
};

const sevaRecipientUserColumns = `
  u.id,
  u.user_code AS userCode,
  u.full_name AS fullName,
  u.email,
  u.mobile_country_code AS mobileCountryCode,
  u.mobile_number AS mobileNumber,
  u.gothram,
  u.nakshatram,
  IFNULL(
    NULLIF(TRIM(IFNULL(ci.name, '')), ''),
    IFNULL(u.region, '')
  ) AS cityName
`;

const mapSevaRecipientUser = (row: any) => {
  const user = mapUserRow(row);
  return {
    userId: Number(user.id),
    userCode: user.userCode,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    mobileNumber: user.mobileNumber,
    cityName: user.cityName,
    gothram: user.gothram,
    nakshatram: user.nakshatram,
    addedAt: row.addedAt ? String(row.addedAt) : '',
    preferDate: row.preferDate ? String(row.preferDate).slice(0, 10) : '',
  };
};

/** Search registered devotees by id, phone, name, email or user code. */
router.get('/seva-recipients/search', async (req: Request, res: Response) => {
  try {
    await ensureAdminUserProfileColumnsOnce();
    const q = String(req.query.q || '').trim();
    const onlyDigits = /^\d+$/.test(q);
    const compactKey = compactSearch(q);
    if (compactKey.length < 2 && !onlyDigits) {
      return res.json({
        success: true,
        data: {users: [], query: q},
        message: 'Enter at least 2 characters to search.',
      });
    }

    const like = `%${q.toLowerCase()}%`;
    const digits = q.replace(/\D/g, '');
    const conditions = [
      `lower(IFNULL(u.full_name, '')) LIKE ?`,
      `lower(IFNULL(u.email, '')) LIKE ?`,
      `lower(IFNULL(u.user_code, '')) LIKE ?`,
    ];
    const params: any[] = [like, like, like];
    if (onlyDigits) {
      conditions.push('u.id = ?');
      params.push(Number(q));
    }
    if (digits.length >= 4) {
      // Works for 10-digit numbers and for numbers typed with +91.
      const phoneTail = digits.length > 10 ? digits.slice(-10) : digits;
      conditions.push(`IFNULL(u.mobile_number, '') LIKE ?`);
      params.push(`%${phoneTail}%`);
    }
    // Ignore spaces, dashes and other separators in names, ids and phones, e.g.
    // "ABC-123", "abc 123", "+91 81259 44079", "91-8125944079".
    if (compactKey.length >= 2) {
      const compactLike = `%${compactKey}%`;
      conditions.push(`${sqlCompact('u.full_name')} LIKE ?`);
      params.push(compactLike);
      conditions.push(`${sqlCompact('u.user_code')} LIKE ?`);
      params.push(compactLike);
    }
    for (const candidate of phoneSearchCandidates(q)) {
      conditions.push(`${sqlCompact('u.mobile_number')} LIKE ?`);
      params.push(`%${candidate}%`);
    }

    const rows = await mysql.query<any[]>(
      `
      SELECT ${sevaRecipientUserColumns}
      FROM users u
      LEFT JOIN cities ci ON u.city_id = ci.id
      WHERE u.deleted_at IS NULL
        AND (${conditions.join(' OR ')})
      ORDER BY lower(IFNULL(u.full_name, '')) ASC, u.id ASC
      LIMIT 20
      `,
      params,
    );

    return res.json({
      success: true,
      data: {query: q, users: (rows || []).map(mapSevaRecipientUser)},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to search devotees.',
    });
  }
});

/** Devotees the admin added for one seva (Nithya Homam or Anna Santharpana). */
router.get('/seva-recipients', async (req: Request, res: Response) => {
  try {
    const type = parseSevaRecipientType(req.query.type);
    if (!type) {
      return res
        .status(400)
        .json({success: false, message: 'Invalid seva type.'});
    }
    await ensureSevaRecipientsTable();
    await ensureAdminUserProfileColumnsOnce();

    const rows = await mysql.query<any[]>(
      `
      SELECT r.created_at AS addedAt, r.prefer_date AS preferDate, ${sevaRecipientUserColumns}
      FROM seva_message_recipients r
      JOIN users u ON u.id = r.user_id
      LEFT JOIN cities ci ON u.city_id = ci.id
      WHERE r.seva_type = ?
        AND u.deleted_at IS NULL
      ORDER BY r.id DESC
      `,
      [type],
    );

    return res.json({
      success: true,
      data: {users: (rows || []).map(mapSevaRecipientUser)},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load added devotees.',
    });
  }
});

router.post('/seva-recipients', async (req: Request, res: Response) => {
  try {
    const type = parseSevaRecipientType(req.body?.type);
    const userId = Number(req.body?.userId);
    if (!type) {
      return res
        .status(400)
        .json({success: false, message: 'Invalid seva type.'});
    }
    if (!Number.isFinite(userId) || userId <= 0) {
      return res
        .status(400)
        .json({success: false, message: 'Select a devotee to add.'});
    }
    await ensureSevaRecipientsTable();
    await ensureAdminUserProfileColumnsOnce();

    const userRows = await mysql.query<any[]>(
      `
      SELECT ${sevaRecipientUserColumns}
      FROM users u
      LEFT JOIN cities ci ON u.city_id = ci.id
      WHERE u.id = ? AND u.deleted_at IS NULL
      LIMIT 1
      `,
      [userId],
    );
    if (!userRows || userRows.length === 0) {
      return res
        .status(404)
        .json({success: false, message: 'Devotee not found.'});
    }

    const existing = await mysql.query<any[]>(
      `SELECT id FROM seva_message_recipients WHERE seva_type = ? AND user_id = ? LIMIT 1`,
      [type, userId],
    );
    const alreadyAdded = Boolean(existing && existing.length > 0);
    // The prefer date is optional and only used for Anna Santharpana. A bad or
    // missing date never blocks adding; it is simply left empty.
    const preferDate =
      type === 'ANNADANAM' ? parseSevaPreferDate(req.body?.preferDate) || '' : '';
    if (!alreadyAdded) {
      await mysql.query(
        `INSERT INTO seva_message_recipients (seva_type, user_id, created_at, prefer_date) VALUES (?, ?, ?, ?)`,
        [type, userId, new Date().toISOString(), preferDate || null],
      );
    } else if (preferDate) {
      await mysql.query(
        `UPDATE seva_message_recipients SET prefer_date = ? WHERE seva_type = ? AND user_id = ?`,
        [preferDate, type, userId],
      );
    }

    if (type === 'NITHYA_HOMAM') {
      try {
        const {ensureHomamMasterUser} = await import('./homamMasterList.service');
        await ensureHomamMasterUser(userId);
      } catch {
        // Non-blocking: manual recipient is already saved.
      }
    }

    const savedRows = await mysql.query<any[]>(
      `SELECT created_at AS addedAt, prefer_date AS preferDate FROM seva_message_recipients WHERE seva_type = ? AND user_id = ? LIMIT 1`,
      [type, userId],
    );

    return res.json({
      success: true,
      message: alreadyAdded
        ? 'This devotee is already in the list.'
        : 'Devotee added.',
      data: {
        alreadyAdded,
        user: mapSevaRecipientUser({...userRows[0], ...(savedRows?.[0] || {})}),
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to add devotee.',
    });
  }
});

/** Set, change or clear the prefer date of an added Anna Santharpana devotee. */
router.put(
  '/seva-recipients/:userId/prefer-date',
  async (req: Request, res: Response) => {
    try {
      const type = parseSevaRecipientType(req.body?.type);
      const userId = Number(req.params.userId);
      if (type !== 'ANNADANAM' || !Number.isFinite(userId) || userId <= 0) {
        return res
          .status(400)
          .json({success: false, message: 'Invalid request.'});
      }
      const preferDate = parseSevaPreferDate(req.body?.preferDate);
      if (preferDate === null) {
        return res
          .status(400)
          .json({success: false, message: 'Enter a valid date.'});
      }
      await ensureSevaRecipientsTable();
      await mysql.query(
        `UPDATE seva_message_recipients SET prefer_date = ? WHERE seva_type = ? AND user_id = ?`,
        [preferDate || null, type, userId],
      );
      return res.json({
        success: true,
        message: preferDate ? 'Prefer date saved.' : 'Prefer date cleared.',
        data: {userId, preferDate},
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Unable to save prefer date.',
      });
    }
  },
);

router.delete('/seva-recipients/:userId', async (req: Request, res: Response) => {
  try {
    const type = parseSevaRecipientType(req.query.type);
    const userId = Number(req.params.userId);
    if (!type || !Number.isFinite(userId) || userId <= 0) {
      return res
        .status(400)
        .json({success: false, message: 'Invalid request.'});
    }
    await ensureSevaRecipientsTable();
    await mysql.query(
      `DELETE FROM seva_message_recipients WHERE seva_type = ? AND user_id = ?`,
      [type, userId],
    );
    return res.json({success: true, message: 'Devotee removed.'});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to remove devotee.',
    });
  }
});

router.get('/meeting', async (_req: Request, res: Response) => {
  try {
    const appSettingsService = (await import('./appSettings.service')).default;
    // Keep admin toggle in sync: after 8:30 PM IST auto-off persists.
    await appSettingsService.enforceMeetingAutoOffIfNeeded();
    // Mon–Fri 6:30 PM IST: auto-show with 7:30 PM join countdown.
    const autoOn =
      await appSettingsService.enforceMeetingWeekdayAutoOnIfNeeded();
    if (autoOn.toggledOn && autoOn.meeting) {
      void import('./meetingNotify.service')
        .then(({notifyMeetingSaved}) => notifyMeetingSaved(autoOn.meeting!))
        .catch(() => undefined);
    }
    const meeting = await appSettingsService.getMeetingConfig();
    return res.json({
      success: true,
      data: meeting,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load meeting configuration.',
    });
  }
});

router.put('/meeting', async (req: Request, res: Response) => {
  try {
    const appSettingsMod = await import('./appSettings.service');
    const appSettingsService = appSettingsMod.default;
    const {enabled, title, link, time, scheduledAt, autoScheduleStopped} =
      req.body || {};
    const wantsEnabled = enabled !== undefined ? Boolean(enabled) : undefined;
    const pastCutoff = appSettingsMod.isPastMeetingAutoOffIst();
    // After 8:30 PM IST, do not allow publishing the class card again tonight.
    const nextEnabled =
      wantsEnabled === true && pastCutoff ? false : wantsEnabled;
    const contentChange =
      enabled !== undefined ||
      typeof title === 'string' ||
      typeof link === 'string' ||
      typeof time === 'string' ||
      scheduledAt !== undefined;
    const updated = await appSettingsService.setMeetingConfig({
      enabled: nextEnabled,
      title: typeof title === 'string' ? title : undefined,
      link: typeof link === 'string' ? link : undefined,
      time: typeof time === 'string' ? time : undefined,
      scheduledAt: scheduledAt !== undefined ? (scheduledAt ? String(scheduledAt) : null) : undefined,
      autoScheduleStopped:
        autoScheduleStopped !== undefined
          ? Boolean(autoScheduleStopped)
          : undefined,
    });
    // Notify only when meeting content is published — not for Stop schedule alone.
    if (contentChange) {
      void import('./meetingNotify.service')
        .then(({notifyMeetingSaved}) => notifyMeetingSaved(updated))
        .catch(() => undefined);
    }
    return res.json({
      success: true,
      message:
        wantsEnabled === true && pastCutoff
          ? 'Saved, but Show on Home stays off after 8:30 PM IST. Enable again tomorrow.'
          : autoScheduleStopped !== undefined && !contentChange
            ? Boolean(autoScheduleStopped)
              ? 'Stop schedule is ON. Weekday auto schedule and auto notifications are paused.'
              : 'Stop schedule is OFF. Weekday automation is active again.'
            : 'Meeting configuration updated successfully.',
      data: updated,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to update meeting configuration.',
    });
  }
});

router.delete('/meeting', async (_req: Request, res: Response) => {
  try {
    const appSettingsService = (await import('./appSettings.service')).default;
    await appSettingsService.removeMeetingConfig();
    void import('./meetingNotify.service')
      .then(({clearMeetingNotifyKeys}) => clearMeetingNotifyKeys())
      .catch(() => undefined);
    return res.json({
      success: true,
      message: 'Meeting removed successfully.',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to remove meeting configuration.',
    });
  }
});

/** Session-size audit for one user (junk vs real). Query: userId */
router.get('/japa/user-session-audit', async (req: Request, res: Response) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) {
      return res.status(400).json({success: false, message: 'userId required'});
    }
    const totalRows = await mysql.query<any[]>(
      `
      SELECT
        COALESCE(SUM(session_count), 0) AS totalJapa,
        COUNT(*) AS sessionRows,
        COALESCE(MAX(session_count), 0) AS maxRow
      FROM japa_sessions
      WHERE user_id = ?
      `,
      [userId],
    );
    const buckets = await mysql.query<any[]>(
      `
      SELECT
        CASE
          WHEN session_count <= 1 THEN '1'
          WHEN session_count BETWEEN 2 AND 20 THEN '2-20'
          WHEN session_count BETWEEN 21 AND 108 THEN '21-108'
          WHEN session_count BETWEEN 109 AND 500 THEN '109-500'
          WHEN session_count BETWEEN 501 AND 999 THEN '501-999'
          ELSE '1000+'
        END AS bucket,
        COUNT(*) AS rows,
        COALESCE(SUM(session_count), 0) AS japas
      FROM japa_sessions
      WHERE user_id = ?
      GROUP BY 1
      ORDER BY 1
      `,
      [userId],
    );
    const recentBig = await mysql.query<any[]>(
      `
      SELECT id, session_count AS sessionCount, created_at AS createdAt
      FROM japa_sessions
      WHERE user_id = ?
        AND session_count >= 200
      ORDER BY session_count DESC, id DESC
      LIMIT 25
      `,
      [userId],
    );
    const t = totalRows?.[0] || {};
    return res.json({
      success: true,
      data: {
        userId,
        totalJapa: Number(t.totalJapa || 0),
        sessionRows: Number(t.sessionRows || 0),
        maxRow: Number(t.maxRow || 0),
        buckets: buckets || [],
        recentBig: recentBig || [],
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Session audit failed.',
    });
  }
});

/**
 * Repair 1.3.0 japa inflate: oversized session rows (lifetime re-POSTs).
 * Default dryRun=true. Apply only with { dryRun:false, confirm:"REPAIR_JAPA_INFLATE" }.
 * Body: { dryRun?, minCount?, since?, ids?: number[] }
 * If ids is non-empty, only those session row ids are targeted (still recomputes goals/global).
 */
router.post('/japa/repair-inflate', async (req: Request, res: Response) => {
  try {
    const dryRun = req.body?.dryRun !== false && req.query?.dryRun !== 'false';
    const idList = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[])
          .map(v => Number(v))
          .filter(id => Number.isFinite(id) && id > 0)
      : [];
    const minCountRaw = Number(req.body?.minCount ?? req.query?.minCount ?? 501);
    const minCount = Math.max(
      501,
      Number.isFinite(minCountRaw) && minCountRaw > 0 ? Math.floor(minCountRaw) : 501,
    );
    // Accept YYYY-MM-DD or YYYY-MM-DD HH:mm[:ss] / ISO. Default = 1.3.0 live cutover
    // 2026-11-18 20:00 IST = 2026-11-18 14:30:00 UTC.
    const sinceRaw = String(
      req.body?.since || req.query?.since || '2026-11-18 14:30:00',
    ).trim();
    const sinceMatch = sinceRaw.match(
      /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/,
    );
    const since = sinceMatch
      ? sinceMatch[2]
        ? `${sinceMatch[1]} ${sinceMatch[2]}:${sinceMatch[3]}:${sinceMatch[4] || '00'}`
        : sinceMatch[1]
      : '2026-11-18 14:30:00';
    const confirm = String(req.body?.confirm || '').trim();

    const byIds = idList.length > 0;
    const summaryRows = byIds
      ? await mysql.query<any[]>(
          `
          SELECT
            COUNT(*) AS rowCount,
            COUNT(DISTINCT user_id) AS userCount,
            COALESCE(SUM(session_count), 0) AS japaSum,
            COALESCE(MAX(session_count), 0) AS maxRow
          FROM japa_sessions
          WHERE id IN (${idList.map(() => '?').join(',')})
          `,
          idList,
        )
      : await mysql.query<any[]>(
          `
          SELECT
            COUNT(*) AS rowCount,
            COUNT(DISTINCT user_id) AS userCount,
            COALESCE(SUM(session_count), 0) AS japaSum,
            COALESCE(MAX(session_count), 0) AS maxRow
          FROM japa_sessions
          WHERE session_count >= ?
            AND created_at >= ?
          `,
          [minCount, since],
        );
    const summary = summaryRows?.[0] || {};
    const sampleRows = byIds
      ? await mysql.query<any[]>(
          `
          SELECT
            id,
            user_id AS userId,
            session_count AS sessionCount,
            created_at AS createdAt,
            japa_goal_id AS japaGoalId
          FROM japa_sessions
          WHERE id IN (${idList.map(() => '?').join(',')})
          ORDER BY session_count DESC, id DESC
          `,
          idList,
        )
      : await mysql.query<any[]>(
          `
          SELECT
            id,
            user_id AS userId,
            session_count AS sessionCount,
            created_at AS createdAt,
            japa_goal_id AS japaGoalId
          FROM japa_sessions
          WHERE session_count >= ?
            AND created_at >= ?
          ORDER BY session_count DESC, id DESC
          LIMIT 40
          `,
          [minCount, since],
        );

    if (dryRun) {
      return res.json({
        success: true,
        message: 'Dry run only — no rows deleted.',
        data: {
          dryRun: true,
          minCount,
          since,
          ids: byIds ? idList : undefined,
          rowCount: Number(summary.rowCount || 0),
          userCount: Number(summary.userCount || 0),
          japaSum: Number(summary.japaSum || 0),
          maxRow: Number(summary.maxRow || 0),
          sample: sampleRows || [],
          applyHint: {
            dryRun: false,
            confirm: 'REPAIR_JAPA_INFLATE',
            minCount,
            since,
            ids: byIds ? idList : undefined,
          },
        },
      });
    }

    if (confirm !== 'REPAIR_JAPA_INFLATE') {
      return res.status(400).json({
        success: false,
        message:
          'Refusing apply without confirm: "REPAIR_JAPA_INFLATE". Run dryRun first.',
      });
    }

    const affectedGoals = byIds
      ? await mysql.query<any[]>(
          `
          SELECT DISTINCT japa_goal_id AS goalId, user_id AS userId
          FROM japa_sessions
          WHERE id IN (${idList.map(() => '?').join(',')})
            AND japa_goal_id IS NOT NULL
          `,
          idList,
        )
      : await mysql.query<any[]>(
          `
          SELECT DISTINCT japa_goal_id AS goalId, user_id AS userId
          FROM japa_sessions
          WHERE session_count >= ?
            AND created_at >= ?
            AND japa_goal_id IS NOT NULL
          `,
          [minCount, since],
        );

    if (byIds) {
      await mysql.query(
        `
        DELETE FROM japa_sessions
        WHERE id IN (${idList.map(() => '?').join(',')})
        `,
        idList,
      );
    } else {
      await mysql.query(
        `
        DELETE FROM japa_sessions
        WHERE session_count >= ?
          AND created_at >= ?
        `,
        [minCount, since],
      );
    }

    const japaRepository = (await import('../japa/japa.repository')).default;
    const globalTotal = await japaRepository.updateGlobalJapaCount(0);

    let goalsUpdated = 0;
    for (const row of affectedGoals || []) {
      const goalId = Number(row.goalId || 0);
      const userId = Number(row.userId || 0);
      if (goalId > 0 && userId > 0) {
        await japaRepository.updateJapaGoalProgress(goalId, 0, userId);
        goalsUpdated += 1;
      }
    }

    return res.json({
      success: true,
      message: 'Inflated japa sessions removed and counters recomputed.',
      data: {
        dryRun: false,
        minCount,
        since,
        ids: byIds ? idList : undefined,
        deletedRows: Number(summary.rowCount || 0),
        deletedJapas: Number(summary.japaSum || 0),
        usersTouched: Number(summary.userCount || 0),
        goalsUpdated,
        globalTotal,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Japa inflate repair failed.',
    });
  }
});

// ---- Engagement analytics (banner taps, Nithya Homam messages, Top 10 opens) ----
const engagementHandler =
  (loader: () => Promise<any>, failure: string) =>
  async (_req: Request, res: Response) => {
    try {
      return res.json({success: true, data: await loader()});
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || failure,
      });
    }
  };

router.get(
  '/analytics/banners',
  engagementHandler(async () => {
    const {getBannerAnalytics} = await import('./engagementAnalytics.service');
    return getBannerAnalytics();
  }, 'Could not load banner analytics.'),
);

router.get(
  '/analytics/activities',
  engagementHandler(async () => {
    const {getActivityAnalytics} = await import('./engagementAnalytics.service');
    return getActivityAnalytics();
  }, 'Could not load Daily Activities analytics.'),
);

// ---- Top 10 List: top 10 chanters of a chosen date, with member details ----
router.get('/top-chanters', async (req: Request, res: Response) => {
  try {
    const {getAdminTopChanters} = await import('./topChantersAdmin.service');
    return res.json({
      success: true,
      data: await getAdminTopChanters(req.query.date),
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not load the Top 10 list.',
    });
  }
});

router.post('/top-chanters/publish', async (req: Request, res: Response) => {
  try {
    const {publishAdminTopChanters} = await import(
      './topChantersAdmin.service'
    );
    return res.json({
      success: true,
      message: 'Top 10 list published for users.',
      data: await publishAdminTopChanters(req.body?.date ?? req.query?.date),
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not publish the Top 10 list.',
    });
  }
});

router.post('/top-chanters/unpublish', async (req: Request, res: Response) => {
  try {
    const {unpublishAdminTopChanters} = await import(
      './topChantersAdmin.service'
    );
    return res.json({
      success: true,
      message: 'Top 10 list unpublished for users.',
      data: await unpublishAdminTopChanters(req.body?.date ?? req.query?.date),
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not unpublish the Top 10 list.',
    });
  }
});

// ---- Admin Todo List (per area: Daily Activities, Seva Hub, Rewards…) ----
router.get('/order-blocked-users', async (_req: Request, res: Response) => {
  try {
    const {listOrderBlockedUsers} = await import('./orderBlockedUsers.service');
    const rows = await listOrderBlockedUsers();
    return res.json({success: true, data: rows});
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Unable to load order blocked users.',
    });
  }
});

router.post('/order-blocked-users', async (req: Request, res: Response) => {
  try {
    const {createOrderBlockedUser} = await import('./orderBlockedUsers.service');
    const created = await createOrderBlockedUser({
      userId: Number(req.body?.userId || 0),
      orderName: req.body?.orderName,
      orderId: req.body?.orderId,
      blocked: req.body?.blocked !== false && req.body?.blocked !== 0,
    });
    return res.json({
      success: true,
      message: 'User added to Order Blocked Users.',
      data: created,
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Unable to add blocked user.',
    });
  }
});

router.put('/order-blocked-users/:id', async (req: Request, res: Response) => {
  try {
    const {updateOrderBlockedUser} = await import('./orderBlockedUsers.service');
    const updated = await updateOrderBlockedUser(String(req.params.id || ''), {
      orderName: req.body?.orderName,
      orderId: req.body?.orderId,
      blocked:
        req.body?.blocked === undefined
          ? undefined
          : Boolean(req.body?.blocked),
    });
    return res.json({
      success: true,
      message: 'Blocked user card updated.',
      data: updated,
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Unable to update blocked user.',
    });
  }
});

router.delete('/order-blocked-users/:id', async (req: Request, res: Response) => {
  try {
    const {deleteOrderBlockedUser} = await import('./orderBlockedUsers.service');
    await deleteOrderBlockedUser(String(req.params.id || ''));
    return res.json({success: true, message: 'Blocked user card deleted.'});
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Unable to delete blocked user.',
    });
  }
});

router.get('/todos/categories', async (_req: Request, res: Response) => {
  try {
    const {listTodoCategories} = await import('./adminTodos.service');
    return res.json({success: true, data: listTodoCategories()});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Could not load todo categories.',
    });
  }
});

router.get('/todos', async (req: Request, res: Response) => {
  try {
    const {listAdminTodos} = await import('./adminTodos.service');
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const category =
      typeof req.query?.category === 'string' ? req.query.category : 'all';
    const rows = await listAdminTodos(category);
    return res.json({
      success: true,
      data: rows.map(row => ({
        ...row,
        audioUrl: absoluteMediaUrl(req, row.audioUrl) || row.audioUrl || '',
      })),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Could not load todos.',
    });
  }
});

router.post('/todos', async (req: Request, res: Response) => {
  try {
    const {createAdminTodo} = await import('./adminTodos.service');
    return res.json({
      success: true,
      message: 'Task added.',
      data: await createAdminTodo(req.body || {}),
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not add task.',
    });
  }
});

router.put('/todos/:id', async (req: Request, res: Response) => {
  try {
    const {updateAdminTodo} = await import('./adminTodos.service');
    return res.json({
      success: true,
      message: 'Task updated.',
      data: await updateAdminTodo(String(req.params.id || ''), req.body || {}),
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not update task.',
    });
  }
});

router.delete('/todos/:id', async (req: Request, res: Response) => {
  try {
    const {deleteAdminTodo} = await import('./adminTodos.service');
    await deleteAdminTodo(String(req.params.id || ''));
    return res.json({success: true, message: 'Task deleted.'});
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not delete task.',
    });
  }
});

router.post(
  '/todos/:id/audio',
  async (req: Request, res: Response, next) => {
    const {handleTodoAudioUpload, publicTodoAudioPath} = await import(
      '../../middleware/upload.middleware'
    );
    handleTodoAudioUpload(req, res, async err => {
      if (err) {
        next(err);
        return;
      }
      try {
        const id = String(req.params.id || '').trim();
        const file = (req as any).file as Express.Multer.File | undefined;
        if (!id) {
          return res.status(400).json({
            success: false,
            message: 'Task id is required.',
          });
        }
        if (!file?.filename) {
          return res.status(400).json({
            success: false,
            message: 'Choose an MP3/M4A/AAC/WAV audio file to upload.',
          });
        }

        const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
        const relativePath = publicTodoAudioPath(file.filename);
        const audioUrl = absoluteMediaUrl(req, relativePath) || relativePath;

        const {setAdminTodoAudio, getAdminTodo} = await import(
          './adminTodos.service'
        );
        const existing = await getAdminTodo(id);
        if (!existing) {
          try {
            const fs = await import('fs');
            if (file.path && fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          } catch {
            // ignore
          }
          return res.status(404).json({
            success: false,
            message: 'Todo not found.',
          });
        }

        const updated = await setAdminTodoAudio(id, audioUrl);
        return res.json({
          success: true,
          message: 'Todo audio saved.',
          data: {
            ...updated,
            audioUrl: absoluteMediaUrl(req, updated.audioUrl) || updated.audioUrl,
            path: relativePath,
          },
        });
      } catch (error: any) {
        return res.status(Number(error?.statusCode) || 500).json({
          success: false,
          message: error?.message || 'Unable to upload todo audio.',
        });
      }
    });
  },
);

router.delete('/todos/:id/audio', async (req: Request, res: Response) => {
  try {
    const {clearAdminTodoAudio} = await import('./adminTodos.service');
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const updated = await clearAdminTodoAudio(String(req.params.id || ''));
    return res.json({
      success: true,
      message: 'Todo audio removed.',
      data: {
        ...updated,
        audioUrl: absoluteMediaUrl(req, updated.audioUrl) || updated.audioUrl,
      },
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Could not remove todo audio.',
    });
  }
});

// ---- Our Activities (Home cards: Anna Santharpana + Homam) ----
const templateRoute =
  (handler: (req: Request) => Promise<unknown>, fallback: string) =>
  async (req: Request, res: Response) => {
    try {
      return res.json({success: true, data: await handler(req)});
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || fallback,
      });
    }
  };

router.get(
  '/notification-templates',
  templateRoute(async () => {
    const {listTemplates} = await import('./notificationTemplates.service');
    return listTemplates();
  }, 'Unable to load templates.'),
);

router.post(
  '/notification-templates',
  templateRoute(async req => {
    const {createTemplate} = await import('./notificationTemplates.service');
    return createTemplate(req.body || {});
  }, 'Unable to save template.'),
);

router.put(
  '/notification-templates/:id',
  templateRoute(async req => {
    const {updateTemplate} = await import('./notificationTemplates.service');
    return updateTemplate(String(req.params.id || ''), req.body || {});
  }, 'Unable to update template.'),
);

router.delete(
  '/notification-templates/:id',
  templateRoute(async req => {
    const {deleteTemplate} = await import('./notificationTemplates.service');
    return deleteTemplate(String(req.params.id || ''));
  }, 'Unable to delete template.'),
);

router.post(
  '/notification-templates/:id/send',
  templateRoute(async req => {
    const {sendTemplate} = await import('./notificationTemplates.service');
    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    return sendTemplate(String(req.params.id || ''), {
      mode: req.body?.mode,
      target: req.body?.target,
      testQuery: req.body?.testQuery,
      toAbsolute: url => absoluteMediaUrl(req, url) || url,
    });
  }, 'Unable to send template.'),
);

router.get('/activities/:key', async (req: Request, res: Response) => {
  try {
    const {getActivityForAdmin, isActivityKey} = await import(
      './activity.service'
    );
    const key = String(req.params.key || '').toLowerCase();
    if (!isActivityKey(key)) {
      return res.status(400).json({success: false, message: 'Unknown activity.'});
    }
    const activity = await getActivityForAdmin(key);
    const {activityExtraMedia} = await import('./notificationTemplates.service');
    const extraMedia = await activityExtraMedia(key, activity.version);
    return res.json({
      success: true,
      data: extraMedia.length ? {...activity, extraMedia} : activity,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load this activity.',
    });
  }
});

router.put('/activities/:key', async (req: Request, res: Response) => {
  try {
    const {saveActivity, isActivityKey} = await import('./activity.service');
    const key = String(req.params.key || '').toLowerCase();
    if (!isActivityKey(key)) {
      return res.status(400).json({success: false, message: 'Unknown activity.'});
    }
    const data = await saveActivity(key, {
      title: req.body?.title,
      subtitle: req.body?.subtitle,
      description: req.body?.description,
      media: req.body?.media,
      imageUrl: req.body?.imageUrl,
      videoUrl: req.body?.videoUrl,
      audioUrl: req.body?.audioUrl,
      linkUrl: req.body?.linkUrl,
      linkLabel: req.body?.linkLabel,
      eventDate: req.body?.eventDate,
      translations: req.body?.translations,
    });
    let notificationSent = false;
    let notificationError = '';
    const {wantsDailyActivityNotify} = await import(
      './dailyActivityNotify.service'
    );
    if (wantsDailyActivityNotify(req.body?.notifyUsers)) {
      const {notifyAnnaActivity} = await import('./dailyActivityNotify.service');
      const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
      const saved = await (
        await import('./activity.service')
      ).getActivityForAdmin('annasantharpana');
      const notified = await notifyAnnaActivity(saved, url =>
        absoluteMediaUrl(req, url) || url,
      );
      notificationSent = notified.sent;
      notificationError = notified.error;
    }
    return res.json({
      success: true,
      message: notificationError
        ? 'Saved. The notification could not be sent.'
        : 'Saved.',
      data: {...data, notificationSent, notificationError},
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to save this activity.',
    });
  }
});

router.delete('/activities/:key', async (req: Request, res: Response) => {
  try {
    const {clearActivity, isActivityKey} = await import('./activity.service');
    const key = String(req.params.key || '').toLowerCase();
    if (!isActivityKey(key)) {
      return res.status(400).json({success: false, message: 'Unknown activity.'});
    }
    return res.json({
      success: true,
      message: 'Cleared.',
      data: await clearActivity(key),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to clear this activity.',
    });
  }
});

// ---- Other Spiritual Activities (Home card: latest 4 posts) ----
router.get('/other-activities', async (_req: Request, res: Response) => {
  try {
    const {listOtherPosts, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    return res.json({
      success: true,
      data: {posts: await listOtherPosts(), max: MAX_OTHER_POSTS},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load these activities.',
    });
  }
});

router.post('/other-activities', async (req: Request, res: Response) => {
  try {
    const {addOtherPostsDetailed, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    const {posts, created} = await addOtherPostsDetailed(req.body?.posts);
    let notificationSent = false;
    let notificationError = '';
    let notificationCount = 0;
    const {wantsDailyActivityNotify, notifyFeedPosts} = await import(
      './dailyActivityNotify.service'
    );
    if (wantsDailyActivityNotify(req.body?.notifyUsers)) {
      const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
      const notified = await notifyFeedPosts('other', created, url =>
        absoluteMediaUrl(req, url) || url,
      );
      notificationSent = notified.sent;
      notificationError = notified.error;
      notificationCount = notified.sentCount;
    }
    return res.json({
      success: true,
      message: notificationError
        ? 'Posted. The notification could not be sent.'
        : 'Posted.',
      data: {
        posts,
        max: MAX_OTHER_POSTS,
        notificationSent,
        notificationError,
        notificationCount,
      },
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to save these posts.',
    });
  }
});

router.put('/other-activities/:id', async (req: Request, res: Response) => {
  try {
    const {updateOtherPost, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    const posts = await updateOtherPost(String(req.params.id || ''), {
      title: req.body?.title,
      description: req.body?.description,
      linkUrl: req.body?.linkUrl,
    });
    return res.json({
      success: true,
      message: 'Updated.',
      data: {posts, max: MAX_OTHER_POSTS},
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update this post.',
    });
  }
});

router.delete('/other-activities/:id', async (req: Request, res: Response) => {
  try {
    const {deleteOtherPost, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    const posts = await deleteOtherPost(String(req.params.id || ''));
    return res.json({
      success: true,
      message: 'Deleted.',
      data: {posts, max: MAX_OTHER_POSTS},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete this post.',
    });
  }
});

// ---- Homam Daily Activities (Home card: latest 4 posts, same as Other) ----
router.get('/homam-activities', async (_req: Request, res: Response) => {
  try {
    const {listHomamPosts, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    return res.json({
      success: true,
      data: {posts: await listHomamPosts(), max: MAX_OTHER_POSTS},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load these activities.',
    });
  }
});

router.post('/homam-activities', async (req: Request, res: Response) => {
  try {
    const {addHomamPostsDetailed, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    const {posts, created} = await addHomamPostsDetailed(req.body?.posts);
    let notificationSent = false;
    let notificationError = '';
    let notificationCount = 0;
    const {wantsDailyActivityNotify, notifyFeedPosts} = await import(
      './dailyActivityNotify.service'
    );
    if (wantsDailyActivityNotify(req.body?.notifyUsers)) {
      const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
      const notified = await notifyFeedPosts('homam', created, url =>
        absoluteMediaUrl(req, url) || url,
      );
      notificationSent = notified.sent;
      notificationError = notified.error;
      notificationCount = notified.sentCount;
    }
    return res.json({
      success: true,
      message: notificationError
        ? 'Posted. The notification could not be sent.'
        : 'Posted.',
      data: {
        posts,
        max: MAX_OTHER_POSTS,
        notificationSent,
        notificationError,
        notificationCount,
      },
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to save these posts.',
    });
  }
});

router.put('/homam-activities/:id', async (req: Request, res: Response) => {
  try {
    const {updateHomamPost, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    const posts = await updateHomamPost(String(req.params.id || ''), {
      title: req.body?.title,
      description: req.body?.description,
      linkUrl: req.body?.linkUrl,
    });
    return res.json({
      success: true,
      message: 'Updated.',
      data: {posts, max: MAX_OTHER_POSTS},
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Unable to update this post.',
    });
  }
});

router.delete('/homam-activities/:id', async (req: Request, res: Response) => {
  try {
    const {deleteHomamPost, MAX_OTHER_POSTS} = await import(
      './otherActivities.service'
    );
    const posts = await deleteHomamPost(String(req.params.id || ''));
    return res.json({
      success: true,
      message: 'Deleted.',
      data: {posts, max: MAX_OTHER_POSTS},
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to delete this post.',
    });
  }
});

router.get(
  '/analytics/nithya-homam',
  engagementHandler(async () => {
    const {getHomamAnalytics} = await import('./engagementAnalytics.service');
    return getHomamAnalytics();
  }, 'Could not load Nithya Homam analytics.'),
);

router.get(
  '/analytics/anna-santharpana',
  engagementHandler(async () => {
    const {getAnnadanamAnalytics} = await import(
      './engagementAnalytics.service'
    );
    return getAnnadanamAnalytics();
  }, 'Could not load Anna Santharpana analytics.'),
);

router.get(
  '/analytics/top-chanters',
  engagementHandler(async () => {
    const {getTopChantersOpenAnalytics} = await import(
      './engagementAnalytics.service'
    );
    return getTopChantersOpenAnalytics();
  }, 'Could not load Top 10 analytics.'),
);

export default router;
