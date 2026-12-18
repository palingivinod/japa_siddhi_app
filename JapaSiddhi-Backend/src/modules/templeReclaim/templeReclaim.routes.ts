import { Router, Request, Response } from 'express';

import mysql from '../../database/mysql';
import authenticate from '../../middleware/auth.middleware';
import {
  fetchRazorpayPayment,
  razorpayReady,
} from '../payments/razorpay.service';
import {
  backfillTempleDonations,
  creditTempleDonation,
  ensureTables,
  getRequestWithDonorCount,
  mapRequest,
  normalizeMediaUrls,
} from './templeReclaim.service';

const router = Router();

const listAllRequests = async () => {
  await ensureTables();
  // Safety net only: live temple payments are credited when the server saves
  // them, so never make the devotee wait for this background scan.
  void backfillTempleDonations().catch(() => {});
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
      r.image_urls AS imageUrls,
      r.video_urls AS videoUrls,
      r.audio_urls AS audioUrls,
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
      `SELECT COUNT(*) AS cnt, COALESCE(MAX(id), 0) AS latestId FROM temple_reclaim_requests WHERE UPPER(status) = 'ONGOING'`,
    );
    const ongoingCount = Number(rows?.[0]?.cnt || 0);
    const latestOngoingId = Number(
      rows?.[0]?.latestId ?? rows?.[0]?.latestid ?? 0,
    );
    return res.json({
      success: true,
      data: { ongoingCount, latestOngoingId },
    });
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
      const paymentId = String(req.body?.razorpayPaymentId || '')
        .trim()
        .slice(0, 120);
      if (!paymentId) {
        return res
          .status(400)
          .json({ success: false, message: 'Payment ID is missing' });
      }
      let orderId = String(req.body?.razorpayOrderId || '')
        .trim()
        .slice(0, 120);

      const current = await getRequestWithDonorCount(requestId);
      if (!current) {
        return res
          .status(404)
          .json({ success: false, message: 'Temple request not found' });
      }

      const credited = await mysql.query<any[]>(
        `SELECT id FROM temple_reclaim_donations WHERE razorpay_payment_id = ? LIMIT 1`,
        [paymentId],
      );
      if (credited && credited.length > 0) {
        return res.json({ success: true, data: current });
      }

      const pendingResponse = () =>
        res.json({
          success: true,
          pending: true,
          message:
            'Payment received. It will reflect in the temple total in a few minutes.',
          data: current,
        });

      // The amount always comes from Razorpay (or our saved donation row), never the client.
      let amount = 0;
      if (razorpayReady()) {
        try {
          const payment = await fetchRazorpayPayment(paymentId);
          const status = String(payment?.status || '').toLowerCase();
          const notes =
            payment?.notes && !Array.isArray(payment.notes)
              ? payment.notes
              : {};
          const note = String(notes.note || '');
          if (note && !/^\s*temple reclaim:/i.test(note)) {
            return res.status(400).json({
              success: false,
              message: 'This payment is not a temple offering.',
            });
          }
          if (status === 'captured') {
            amount = Number(payment.amount || 0) / 100;
            orderId = String(payment.order_id || orderId).slice(0, 120);
          } else if (status === 'authorized' || status === 'created') {
            return pendingResponse();
          } else {
            return res.status(400).json({
              success: false,
              message: `Payment is ${status || 'not completed'} at Razorpay.`,
            });
          }
        } catch (err: any) {
          console.warn(
            'Temple record-payment: Razorpay lookup failed',
            paymentId,
            err?.message || err,
          );
        }
      }
      if (!(amount > 0)) {
        const saved = await mysql.query<any[]>(
          `SELECT amount FROM donations WHERE transaction_id = ? LIMIT 1`,
          [paymentId],
        );
        amount = Number(saved?.[0]?.amount || 0);
      }
      if (!(amount > 0)) {
        return pendingResponse();
      }

      await creditTempleDonation({
        requestId,
        paymentId,
        orderId,
        amount,
        userId: Number((req as any).user?.id || 0) || null,
        donorName: String(req.body?.donorName || ''),
        donorCity: String(req.body?.donorCity || ''),
        donorPhone: String(req.body?.donorPhone || ''),
      });
      return res.json({
        success: true,
        data: await getRequestWithDonorCount(requestId),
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

router.get('/admin/requests', async (_req: Request, res: Response) => {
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

router.post('/admin/requests', async (req: Request, res: Response) => {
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
    const imageUrls = normalizeMediaUrls(
      req.body?.imageUrls,
      req.body?.imageUrl,
    );
    const videoUrls = normalizeMediaUrls(
      req.body?.videoUrls,
      req.body?.videoUrl,
    );
    const audioUrls = normalizeMediaUrls(
      req.body?.audioUrls,
      req.body?.audioUrl,
    );
    const imageUrl = imageUrls[0] || '';
    const videoUrl = videoUrls[0] || '';
    const audioUrl = audioUrls[0] || '';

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
          (temple_name, description, address, location, target_amount, collected_amount, status, image_url, video_url, audio_url, image_urls, video_urls, audio_urls, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, 'ONGOING', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        templeName,
        description,
        address,
        location || null,
        targetAmount,
        imageUrl || null,
        videoUrl || null,
        audioUrl || null,
        imageUrls.length ? JSON.stringify(imageUrls) : null,
        videoUrls.length ? JSON.stringify(videoUrls) : null,
        audioUrls.length ? JSON.stringify(audioUrls) : null,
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
});

router.put('/admin/requests/:id', async (req: Request, res: Response) => {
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
    const imageUrls =
      req.body?.imageUrls !== undefined || req.body?.imageUrl !== undefined
        ? normalizeMediaUrls(req.body?.imageUrls, req.body?.imageUrl)
        : normalizeMediaUrls(existing.image_urls, existing.image_url);
    const videoUrls =
      req.body?.videoUrls !== undefined || req.body?.videoUrl !== undefined
        ? normalizeMediaUrls(req.body?.videoUrls, req.body?.videoUrl)
        : normalizeMediaUrls(existing.video_urls, existing.video_url);
    const audioUrls =
      req.body?.audioUrls !== undefined || req.body?.audioUrl !== undefined
        ? normalizeMediaUrls(req.body?.audioUrls, req.body?.audioUrl)
        : normalizeMediaUrls(existing.audio_urls, existing.audio_url);
    const imageUrl = imageUrls[0] || '';
    const videoUrl = videoUrls[0] || '';
    const audioUrl = audioUrls[0] || '';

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
             status = ?, completed_at = ?, image_url = ?, video_url = ?, audio_url = ?,
             image_urls = ?, video_urls = ?, audio_urls = ?, updated_at = ?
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
        imageUrls.length ? JSON.stringify(imageUrls) : null,
        videoUrls.length ? JSON.stringify(videoUrls) : null,
        audioUrls.length ? JSON.stringify(audioUrls) : null,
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
});

router.delete('/admin/requests/:id', async (req: Request, res: Response) => {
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
    await mysql.query(`DELETE FROM temple_reclaim_requests WHERE id = ?`, [id]);
    return res.json({ success: true, message: 'Deleted' });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Failed to delete temple request',
    });
  }
});

router.get(
  '/admin/requests/:id/donors',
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
      const imageUrls = normalizeMediaUrls(
        req.body?.imageUrls,
        req.body?.imageUrl,
      );
      const videoUrls = normalizeMediaUrls(
        req.body?.videoUrls,
        req.body?.videoUrl,
      );
      const audioUrls = normalizeMediaUrls(
        req.body?.audioUrls,
        req.body?.audioUrl,
      );
      const imageUrl = imageUrls[0] || '';
      const videoUrl = videoUrls[0] || '';
      const audioUrl = audioUrls[0] || '';

      if (!message && imageUrls.length === 0 && videoUrls.length === 0 && audioUrls.length === 0) {
        return res
          .status(400)
          .json({ success: false, message: 'Please enter a message or attach media.' });
      }
      const finalMessage = message || 'Temple update shared.';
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

      const extraData: Record<string, any> = {
        requestId,
        message: finalMessage,
        ...(imageUrl ? { imageUrl } : {}),
        ...(videoUrl ? { videoUrl } : {}),
        ...(audioUrl ? { audioUrl } : {}),
        ...(imageUrls.length ? { imageUrls } : {}),
        ...(videoUrls.length ? { videoUrls } : {}),
        ...(audioUrls.length ? { audioUrls } : {}),
      };

      let sentCount = 0;
      const tokens: string[] = [];
      for (const uid of uniqueUserIds) {
        try {
          await notificationService.create({
            userId: uid,
            title,
            message: finalMessage,
            notificationType: 'SYSTEM',
            actionType: 'TEMPLE_RECLAIM_UPDATE',
            actionId: Number.isFinite(requestId) ? requestId : undefined,
            extraData,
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
            finalMessage,
            'TEMPLE_RECLAIM_UPDATE',
            {
              requestId: String(requestId),
              ...(imageUrl ? { imageUrl } : {}),
              ...(videoUrl ? { videoUrl } : {}),
              ...(audioUrl ? { audioUrl } : {}),
            },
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
