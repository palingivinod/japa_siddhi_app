import {Router, Request, Response} from 'express';

import mysql from '../../database/mysql';
import authenticate from '../../middleware/auth.middleware';
import {getLiveBannerById, listBanners} from '../admin/banner.service';

const router = Router();

let totalCountSettingEnsured = false;
const ensureTotalCountSettingTable = async () => {
  if (totalCountSettingEnsured) {
    return;
  }
  await mysql.query('SELECT 1');
  if (mysql.getEngineName() === 'mysql') {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS banner_total_count_settings (
        id INT NOT NULL PRIMARY KEY,
        show_total_japa_count TINYINT(1) NOT NULL DEFAULT 1,
        updated_at VARCHAR(40) NOT NULL
      )
    `);
  } else {
    await mysql.query(`
      CREATE TABLE IF NOT EXISTS banner_total_count_settings (
        id INTEGER PRIMARY KEY,
        show_total_japa_count INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    `);
  }
  totalCountSettingEnsured = true;
};

const getTotalJapaCountPayload = async () => {
  await ensureTotalCountSettingTable();
  const settingRows = await mysql.query<any[]>(
    `SELECT show_total_japa_count AS showTotal FROM banner_total_count_settings WHERE id = 1 LIMIT 1`,
  );
  // Default ON (true) when no row exists yet.
  const showTotalJapaCount =
    settingRows && settingRows.length > 0
      ? Number(settingRows[0].showTotal) !== 0
      : true;

  let totalJapaCount = 0;
  try {
    const sumRows = await mysql.query<any[]>(
      `SELECT COALESCE(SUM(session_count), 0) AS total FROM japa_sessions`,
    );
    totalJapaCount = Math.max(0, Math.round(Number(sumRows?.[0]?.total || 0)));
  } catch {
    totalJapaCount = 0;
  }
  return {showTotalJapaCount, totalJapaCount};
};

router.get('/total-japa-count', async (_req: Request, res: Response) => {
  try {
    const data = await getTotalJapaCountPayload();
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load total japa count.',
    });
  }
});

router.put(
  '/total-japa-count',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      const role = String((req as any).user?.role || '').toUpperCase();
      if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
        return res
          .status(403)
          .json({success: false, message: 'Admin access required.'});
      }
      await ensureTotalCountSettingTable();
      const enabled = req.body?.showTotalJapaCount ? 1 : 0;
      const now = new Date().toISOString();
      if (mysql.getEngineName() === 'mysql') {
        await mysql.query(
          `INSERT INTO banner_total_count_settings (id, show_total_japa_count, updated_at)
           VALUES (1, ?, ?)
           ON DUPLICATE KEY UPDATE show_total_japa_count = VALUES(show_total_japa_count), updated_at = VALUES(updated_at)`,
          [enabled, now],
        );
      } else {
        await mysql.query(
          `INSERT INTO banner_total_count_settings (id, show_total_japa_count, updated_at)
           VALUES (1, ?, ?)
           ON CONFLICT(id) DO UPDATE SET show_total_japa_count = excluded.show_total_japa_count, updated_at = excluded.updated_at`,
          [enabled, now],
        );
      }
      const data = await getTotalJapaCountPayload();
      return res.json({success: true, data});
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Unable to update total japa count setting.',
      });
    }
  },
);

router.get('/active', async (req: Request, res: Response) => {
  try {
    const moduleName = String(req.query.module || '').trim() || undefined;
    const lang = String(req.query.lang || '')
      .trim()
      .toLowerCase()
      .slice(0, 2);
    const data = await listBanners(true, moduleName, lang || 'en');
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load banners.',
    });
  }
});

/** Full banner (description, image, video, audio, link) for the detail screen. */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res
        .status(400)
        .json({success: false, message: 'Invalid banner id.'});
    }
    const lang = String(req.query.lang || '')
      .trim()
      .toLowerCase()
      .slice(0, 2);
    const data = await getLiveBannerById(id, lang || 'en');
    if (!data) {
      return res
        .status(404)
        .json({success: false, message: 'This banner is no longer available.'});
    }
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load banner.',
    });
  }
});

export default router;
