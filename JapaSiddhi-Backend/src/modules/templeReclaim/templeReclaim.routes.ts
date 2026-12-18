import { Router, Request, Response } from 'express';

import mysql from '../../database/mysql';
import authenticate from '../../middleware/auth.middleware';

const requireAdmin = (req: Request, res: Response, next: any) => {
  const role = String((req as any).user?.role || '').toUpperCase();
  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
    return res
      .status(403)
      .json({ success: false, message: 'Admin access required' });
  }
  return next();
};

const router = Router();

let tablesEnsured = false;
const ensureTables = async () => {
  if (tablesEnsured) {
    return;
  }
  await mysql.query('SELECT 1');
  if (mysql.getEngineName() === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_requests (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        temple_name VARCHAR(200) NOT NULL,
        description TEXT,
        address TEXT,
        target_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        collected_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'ONGOING',
        image_url TEXT,
        video_url TEXT,
        audio_url TEXT,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        completed_at VARCHAR(40) NULL,
        INDEX idx_temple_reclaim_status (status, id)
      )
    `);
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_donations (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        request_id INT NOT NULL,
        user_id INT NULL,
        donor_name VARCHAR(160) NOT NULL DEFAULT '',
        donor_city VARCHAR(160) NOT NULL DEFAULT '',
        donor_phone VARCHAR(30) NOT NULL DEFAULT '',
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        razorpay_order_id VARCHAR(120) NULL,
        razorpay_payment_id VARCHAR(120) NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_temple_donations_req (request_id, id),
        INDEX idx_temple_donations_pay (razorpay_payment_id)
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        temple_name TEXT NOT NULL,
        description TEXT,
        address TEXT,
        target_amount REAL NOT NULL DEFAULT 0,
        collected_amount REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ONGOING',
        image_url TEXT,
        video_url TEXT,
        audio_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT NULL
      )
    `);
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_temple_reclaim_status ON temple_reclaim_requests (status, id)`,
    );
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS temple_reclaim_donations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        user_id INTEGER NULL,
        donor_name TEXT NOT NULL DEFAULT '',
        donor_city TEXT NOT NULL DEFAULT '',
        donor_phone TEXT NOT NULL DEFAULT '',
        amount REAL NOT NULL DEFAULT 0,
        razorpay_order_id TEXT NULL,
        razorpay_payment_id TEXT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_temple_donations_req ON temple_reclaim_donations (request_id, id)`,
    );
    await mysql.query(
      `CREATE INDEX IF NOT EXISTS idx_temple_donations_pay ON temple_reclaim_donations (razorpay_payment_id)`,
    );
  }
  try {
    await mysql.query(
      `ALTER TABLE temple_reclaim_requests ADD COLUMN location TEXT NULL`,
    );
  } catch {
    // Column already exists.
  }
  tablesEnsured = true;
};

const mapRequest = (row: any) => {
  const targetAmount = Math.max(
    0,
    Number(row.targetAmount ?? row.target_amount ?? 0),
  );
  const collectedAmount = Math.max(
    0,
    Number(row.collectedAmount ?? row.collected_amount ?? 0),
  );
  const remainingAmount = Math.max(
    0,
    Math.round((targetAmount - collectedAmount) * 100) / 100,
  );
  const status =
    String(row.status || '').toUpperCase() === 'COMPLETED' ||
    (targetAmount > 0 && collectedAmount >= targetAmount)
      ? 'COMPLETED'
      : 'ONGOING';
  return {
    id: Number(row.id),
    templeName: String(row.templeName ?? row.temple_name ?? ''),
    description: String(row.description ?? ''),
    address: String(row.address ?? ''),
    location: String(row.location ?? ''),
    targetAmount,
    collectedAmount,
    remainingAmount,
    status,
    imageUrl: row.imageUrl ?? row.image_url ?? '',
    videoUrl: row.videoUrl ?? row.video_url ?? '',
    audioUrl: row.audioUrl ?? row.audio_url ?? '',
    donorCount: Number(row.donorCount ?? row.donor_count ?? 0),
    createdAt: String(row.createdAt ?? row.created_at ?? ''),
    updatedAt: String(row.updatedAt ?? row.updated_at ?? ''),
    completedAt: row.completedAt ?? row.completed_at ?? null,
  };
};

const listAllRequests = async () => {
  await ensureTables();
  const rows = await mysql.query<any[]>(`
    SELECT
      r.id,
      r.temple_name AS templeName,
      r.description,
      r.address,
      r.location,
      r.target_amount AS targetAmount,
      r.collected_amount AS collectedAmount,
      r.status,
      r.image_url AS imageUrl,
      r.video_url AS videoUrl,
      r.audio_url AS audioUrl,
      r.created_at AS createdAt,
      r.updated_at AS updatedAt,
      r.completed_at AS completedAt,
      (SELECT COUNT(*) FROM temple_reclaim_donations d WHERE d.request_id = r.id) AS donorCount
    FROM temple_reclaim_requests r
    ORDER BY r.id DESC
  `);
  const items = (rows || []).map(mapRequest);
  const ongoing = items.filter(item => item.status === 'ONGOING');
  const completed = items.filter(item => item.status === 'COMPLETED');
  return { ongoing, completed, ongoingCount: ongoing.length };
};

// Lightweight summary for Home screen red highlight
router.get('/summary', authenticate, async (_req: Request, res: Response) => {
  try {
    await ensureTables();
    const rows = await mysql.query<any[]>(
      `SELECT COUNT(*) AS cnt FROM temple_reclaim_requests WHERE UPPER(status) = 'ONGOING'`,
    );
    const ongoingCount = Number(rows?.[0]?.cnt || 0);
    return res.json({ success: true, data: { ongoingCount } });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to load temple reclaim summary',
    });
  }
});

// User list: ongoing + completed
router.get('/', authenticate, async (_req: Request, res: Response) => {
  try {
    const data = await listAllRequests();
    return res.json({ success: true, data });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to load temple requests',
    });
  }
});

// User-visible donor list (name, city, amount — no phone numbers)
router.get('/:id/donors', authenticate, async (req: Request, res: Response) => {
  try {
    await ensureTables();
    const requestId = Number(req.params.id);
    if (!Number.isFinite(requestId) || requestId <= 0) {
      return res
        .status(400)
        .json({ success: false, message: 'Invalid request ID' });
    }
    const rows = await mysql.query<any[]>(
      `SELECT
        id,
        donor_name AS donorName,
        donor_city AS donorCity,
        amount,
        created_at AS createdAt
      FROM temple_reclaim_donations
      WHERE request_id = ?
      ORDER BY id DESC`,
      [requestId],
    );
    return res.json({
      success: true,
      data: {
        donors: (rows || []).map(r => ({
          id: Number(r.id),
          donorName: String(r.donorName || 'Devotee'),
          donorCity: String(r.donorCity || ''),
          amount: Number(r.amount || 0),
          createdAt: String(r.createdAt || ''),
        })),
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to load donors',
    });
  }
});

// Record a verified Razorpay donation for a temple request
router.post(
  '/:id/record-payment',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      await ensureTables();
      const requestId = Number(req.params.id);
      if (!Number.isFinite(requestId) || requestId <= 0) {
        return res
          .status(400)
          .json({ success: false, message: 'Invalid request ID' });
      }
      const amount = Math.round(Number(req.body?.amount || 0) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0) {
        return res
          .status(400)
          .json({ success: false, message: 'Invalid amount' });
      }

      const paymentId = String(req.body?.razorpayPaymentId || '')
        .trim()
        .slice(0, 120);
      const orderId = String(req.body?.razorpayOrderId || '')
        .trim()
        .slice(0, 120);

      // Idempotency: do not double-count the same Razorpay payment
      if (paymentId) {
        const dup = await mysql.query<any[]>(
          `SELECT id FROM temple_reclaim_donations WHERE razorpay_payment_id = ? LIMIT 1`,
          [paymentId],
        );
        if (dup && dup.length > 0) {
          const reqRows = await mysql.query<any[]>(
            `SELECT * FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
            [requestId],
          );
          return res.json({
            success: true,
            data: reqRows?.[0] ? mapRequest(reqRows[0]) : null,
          });
        }
      }

      const reqRows = await mysql.query<any[]>(
        `SELECT * FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
        [requestId],
      );
      if (!reqRows || reqRows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: 'Temple request not found' });
      }

      const userId = Number((req as any).user?.id || 0) || null;
      let donorName = String(req.body?.donorName || '').trim();
      let donorCity = String(req.body?.donorCity || '').trim();
      let donorPhone = String(req.body?.donorPhone || '').trim();

      if (userId) {
        const uRows = await mysql.query<any[]>(
          `SELECT full_name AS fullName, city, mobile_number AS mobileNumber
           FROM users WHERE id = ? LIMIT 1`,
          [userId],
        );
        const u = uRows?.[0];
        if (u) {
          if (!donorName) {
            donorName = String(u.fullName || '').trim();
          }
          if (!donorCity) {
            donorCity = String(u.city || '').trim();
          }
          if (!donorPhone) {
            donorPhone = String(u.mobileNumber || '').trim();
          }
        }
      }
      if (!donorName) {
        donorName = 'Devotee';
      }

      const now = new Date().toISOString();
      await mysql.query(
        `INSERT INTO temple_reclaim_donations
          (request_id, user_id, donor_name, donor_city, donor_phone, amount, razorpay_order_id, razorpay_payment_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          requestId,
          userId,
          donorName.slice(0, 160),
          donorCity.slice(0, 160),
          donorPhone.slice(0, 30),
          amount,
          orderId || null,
          paymentId || null,
          now,
        ],
      );

      // Recompute total collected from donations so it is always accurate
      const sumRows = await mysql.query<any[]>(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM temple_reclaim_donations WHERE request_id = ?`,
        [requestId],
      );
      const newCollected =
        Math.round(Number(sumRows?.[0]?.total || 0) * 100) / 100;
      const targetAmount = Number(reqRows[0].target_amount || 0);
      const isCompleted = targetAmount > 0 && newCollected >= targetAmount;
      const nextStatus = isCompleted ? 'COMPLETED' : 'ONGOING';
      const completedAt = isCompleted ? reqRows[0].completed_at || now : null;

      await mysql.query(
        `UPDATE temple_reclaim_requests
         SET collected_amount = ?, status = ?, completed_at = ?, updated_at = ?
         WHERE id = ?`,
        [newCollected, nextStatus, completedAt, now, requestId],
      );

      const updatedRows = await mysql.query<any[]>(
        `SELECT
          r.*,
          (SELECT COUNT(*) FROM temple_reclaim_donations d WHERE d.request_id = r.id) AS donorCount
         FROM temple_reclaim_requests r WHERE r.id = ? LIMIT 1`,
        [requestId],
      );
      return res.json({
        success: true,
        data: updatedRows?.[0] ? mapRequest(updatedRows[0]) : null,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to record temple donation',
      });
    }
  },
);

// ---------------- ADMIN ROUTES ----------------

router.get(
  '/admin/requests',
  authenticate,
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const data = await listAllRequests();
      return res.json({ success: true, data });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load temple requests',
      });
    }
  },
);

router.post(
  '/admin/requests',
  authenticate,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureTables();
      const templeName = String(req.body?.templeName || '')
        .trim()
        .slice(0, 200);
      const description = String(req.body?.description || '').trim();
      const address = String(req.body?.address || '').trim();
      const location = String(req.body?.location || '')
        .trim()
        .slice(0, 1000);
      const targetAmount = Math.max(0, Number(req.body?.targetAmount || 0));
      const imageUrl = String(req.body?.imageUrl || '').trim();
      const videoUrl = String(req.body?.videoUrl || '').trim();
      const audioUrl = String(req.body?.audioUrl || '').trim();

      if (!templeName) {
        return res.status(400).json({
          success: false,
          message: 'Please enter the temple name.',
        });
      }
      if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid target amount.',
        });
      }

      const now = new Date().toISOString();
      const result: any = await mysql.query(
        `INSERT INTO temple_reclaim_requests
          (temple_name, description, address, location, target_amount, collected_amount, status, image_url, video_url, audio_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, 'ONGOING', ?, ?, ?, ?, ?)`,
        [
          templeName,
          description,
          address,
          location || null,
          targetAmount,
          imageUrl || null,
          videoUrl || null,
          audioUrl || null,
          now,
          now,
        ],
      );
      const insertId = Number(result?.insertId || 0);
      const rows = insertId
        ? await mysql.query<any[]>(
            `SELECT * FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
            [insertId],
          )
        : await mysql.query<any[]>(
            `SELECT * FROM temple_reclaim_requests ORDER BY id DESC LIMIT 1`,
          );
      return res.status(201).json({
        success: true,
        data: rows?.[0] ? mapRequest(rows[0]) : null,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to create temple request',
      });
    }
  },
);

router.put(
  '/admin/requests/:id',
  authenticate,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureTables();
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid ID' });
      }
      const existingRows = await mysql.query<any[]>(
        `SELECT * FROM temple_reclaim_requests WHERE id = ? LIMIT 1`,
        [id],
      );
      if (!existingRows || existingRows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: 'Request not found' });
      }
      const existing = existingRows[0];

      const templeName =
        req.body?.templeName !== undefined
          ? String(req.body.templeName || '')
              .trim()
              .slice(0, 200)
          : String(existing.temple_name || '');
      const description =
        req.body?.description !== undefined
          ? String(req.body.description || '').trim()
          : String(existing.description || '');
      const address =
        req.body?.address !== undefined
          ? String(req.body.address || '').trim()
          : String(existing.address || '');
      const location =
        req.body?.location !== undefined
          ? String(req.body.location || '')
              .trim()
              .slice(0, 1000)
          : String(existing.location || '');
      const targetAmount =
        req.body?.targetAmount !== undefined
          ? Math.max(0, Number(req.body.targetAmount || 0))
          : Number(existing.target_amount || 0);
      const imageUrl =
        req.body?.imageUrl !== undefined
          ? String(req.body.imageUrl || '').trim()
          : String(existing.image_url || '');
      const videoUrl =
        req.body?.videoUrl !== undefined
          ? String(req.body.videoUrl || '').trim()
          : String(existing.video_url || '');
      const audioUrl =
        req.body?.audioUrl !== undefined
          ? String(req.body.audioUrl || '').trim()
          : String(existing.audio_url || '');

      if (!templeName) {
        return res.status(400).json({
          success: false,
          message: 'Please enter the temple name.',
        });
      }
      if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid target amount.',
        });
      }

      const collectedAmount = Number(existing.collected_amount || 0);
      const now = new Date().toISOString();
      const isCompleted = collectedAmount >= targetAmount;
      const nextStatus = isCompleted ? 'COMPLETED' : 'ONGOING';
      const completedAt = isCompleted ? existing.completed_at || now : null;

      await mysql.query(
        `UPDATE temple_reclaim_requests
         SET temple_name = ?, description = ?, address = ?, location = ?, target_amount = ?,
             status = ?, completed_at = ?, image_url = ?, video_url = ?, audio_url = ?, updated_at = ?
         WHERE id = ?`,
        [
          templeName,
          description,
          address,
          location || null,
          targetAmount,
          nextStatus,
          completedAt,
          imageUrl || null,
          videoUrl || null,
          audioUrl || null,
          now,
          id,
        ],
      );

      const updatedRows = await mysql.query<any[]>(
        `SELECT
          r.*,
          (SELECT COUNT(*) FROM temple_reclaim_donations d WHERE d.request_id = r.id) AS donorCount
         FROM temple_reclaim_requests r WHERE r.id = ? LIMIT 1`,
        [id],
      );
      return res.json({
        success: true,
        data: updatedRows?.[0] ? mapRequest(updatedRows[0]) : null,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to update temple request',
      });
    }
  },
);

router.delete(
  '/admin/requests/:id',
  authenticate,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureTables();
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid ID' });
      }
      await mysql.query(
        `DELETE FROM temple_reclaim_donations WHERE request_id = ?`,
        [id],
      );
      await mysql.query(`DELETE FROM temple_reclaim_requests WHERE id = ?`, [
        id,
      ]);
      return res.json({ success: true, message: 'Deleted' });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to delete temple request',
      });
    }
  },
);

router.get(
  '/admin/requests/:id/donors',
  authenticate,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureTables();
      const requestId = Number(req.params.id);
      if (!Number.isFinite(requestId) || requestId <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid ID' });
      }
      const rows = await mysql.query<any[]>(
        `SELECT
          id,
          user_id AS userId,
          donor_name AS donorName,
          donor_city AS donorCity,
          donor_phone AS donorPhone,
          amount,
          created_at AS createdAt
        FROM temple_reclaim_donations
        WHERE request_id = ?
        ORDER BY id DESC`,
        [requestId],
      );
      return res.json({
        success: true,
        data: {
          donors: (rows || []).map(r => ({
            id: Number(r.id),
            userId: r.userId ? Number(r.userId) : null,
            donorName: String(r.donorName || 'Devotee'),
            donorCity: String(r.donorCity || ''),
            donorPhone: String(r.donorPhone || ''),
            amount: Number(r.amount || 0),
            createdAt: String(r.createdAt || ''),
          })),
        },
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load donors',
      });
    }
  },
);

// Admin reply / broadcast message to selected donors of a temple request
router.post(
  '/admin/requests/:id/notify',
  authenticate,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      await ensureTables();
      const requestId = Number(req.params.id);
      const message = String(req.body?.message || '').trim();
      const title =
        String(req.body?.title || '').trim() ||
        'Temple Reclaim/Rejuvenate Update 🪔';
      const rawUserIds: number[] = Array.isArray(req.body?.userIds)
        ? req.body.userIds
            .map((v: any) => Number(v))
            .filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const uniqueUserIds = Array.from(new Set(rawUserIds));

      if (!message) {
        return res
          .status(400)
          .json({ success: false, message: 'Please enter a message.' });
      }
      if (uniqueUserIds.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Select at least one donor with an app account.',
        });
      }

      const notificationService = (
        await import('../notification/notification.service')
      ).default;
      const { sendPushToTokens } = await import(
        '../admin/adminNotification.service'
      );

      let sentCount = 0;
      const tokens: string[] = [];
      for (const uid of uniqueUserIds) {
        try {
          await notificationService.create({
            userId: uid,
            title,
            message,
            notificationType: 'SYSTEM',
            actionType: 'TEMPLE_RECLAIM_UPDATE',
            actionId: Number.isFinite(requestId) ? requestId : undefined,
            extraData: { requestId, message },
          });
          sentCount += 1;
          const tokenRows = await mysql.query<any[]>(
            `SELECT fcm_token AS fcmToken FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
            [uid],
          );
          const fcm = String(tokenRows?.[0]?.fcmToken || '').trim();
          if (fcm) {
            tokens.push(fcm);
          }
        } catch (err) {
          console.warn('Temple reclaim notify user error:', uid, err);
        }
      }

      if (tokens.length > 0) {
        try {
          await sendPushToTokens(
            tokens,
            title,
            message,
            'TEMPLE_RECLAIM_UPDATE',
            { requestId: String(requestId) },
            true,
          );
        } catch (pushErr) {
          console.warn('Temple reclaim push error:', pushErr);
        }
      }

      return res.json({
        success: true,
        data: { sentCount, pushTargets: tokens.length },
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'Failed to send message',
      });
    }
  },
);

export default router;
