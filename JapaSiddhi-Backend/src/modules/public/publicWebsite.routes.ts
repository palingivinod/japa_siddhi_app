import {Router, Request, Response} from 'express';

import mysql from '../../database/mysql';
import challengeRepository from '../challenge/challenge.repository';
import challengeService from '../challenge/challenge.service';
import {demoUserSql} from '../../utils/demoData';

const router = Router();

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The website numbers are expensive to compute (full scan of japa_sessions),
 * so they are loaded in the background and served from memory.
 * Visitors never wait on the scan after the first load of an instance.
 */
const WEBSITE_REFRESH_MS = 30 * 60 * 1000;

type WebsiteRaw = {
  challenges: any[];
  rewardRows: any[];
  users: number;
  globalJapa: number;
  sessionJapa: number;
  fetchedAt: string;
};

let websiteCache: WebsiteRaw | null = null;
let websiteRefresh: Promise<WebsiteRaw> | null = null;

const loadWebsiteRaw = async (): Promise<WebsiteRaw> => {
  const [challengeRows, rewardRows, usersRows, japaGlobal, japaSessions] =
    await Promise.all([
      challengeService.getActiveChallenges(undefined),
      challengeRepository.listRewards(),
      mysql.query<any[]>(`
        SELECT COUNT(*) AS totalUsers
        FROM users u
        WHERE u.deleted_at IS NULL
        ${demoUserSql('u')}
      `),
      mysql.query<any[]>(`
        SELECT total_japa_count AS totalJapa
        FROM global_japa_counter
        WHERE id = 1
      `),
      mysql.query<any[]>(`
        SELECT IFNULL(SUM(session_count), 0) AS totalJapa
        FROM japa_sessions
        WHERE (
          remarks IS NULL
          OR TRIM(remarks) = ''
          OR (
            lower(remarks) NOT LIKE 'challenge%'
            AND lower(remarks) NOT LIKE '%challenge japa%'
          )
        )
      `),
    ]);

  return {
    challenges: (challengeRows || []).map((row: any) => ({
      id: Number(row.id),
      title: String(row.title || ''),
      description: String(row.description || ''),
      challengeType: String(row.challengeType || ''),
      targetValue: num(row.targetValue),
      startDate: row.startDate || null,
      endDate: row.endDate || null,
      mantra: String(row.mantra || ''),
      rewardName: String(row.rewardName || ''),
    })),
    rewardRows: rewardRows || [],
    users: num(usersRows?.[0]?.totalUsers),
    globalJapa: num(japaGlobal?.[0]?.totalJapa),
    sessionJapa: num(japaSessions?.[0]?.totalJapa),
    fetchedAt: new Date().toISOString(),
  };
};

/**
 * One refresh at a time per instance. If a refresh fails and an older copy
 * exists, the older copy keeps being served.
 */
const refreshWebsiteRaw = (): Promise<WebsiteRaw> => {
  if (!websiteRefresh) {
    websiteRefresh = loadWebsiteRaw()
      .then(data => {
        websiteCache = data;
        return data;
      })
      .catch(error => {
        if (websiteCache) {
          console.warn('Website stats refresh failed; serving last copy.', error);
          return websiteCache;
        }
        throw error;
      })
      .finally(() => {
        websiteRefresh = null;
      });
  }
  return websiteRefresh;
};

/**
 * Public read-only payload for japasiddhi.com.
 * Safe fields only — no auth, no PII, no admin actions.
 */
router.get('/website', async (req: Request, res: Response) => {
  try {
    let raw: WebsiteRaw;
    if (websiteCache) {
      raw = websiteCache;
      const ageMs = Date.now() - Date.parse(raw.fetchedAt);
      if (ageMs >= WEBSITE_REFRESH_MS) {
        void refreshWebsiteRaw();
      }
    } else {
      raw = await refreshWebsiteRaw();
    }

    const {absoluteMediaUrl} = await import('../../utils/mediaUrl');
    const rewards = raw.rewardRows.map((row: any) => {
      const adminMarkedOos =
        Number(row.adminMarkedOos ?? row.admin_marked_oos ?? 0) === 1;
      const rawImage = String(row.imageUrl || row.image_url || '').trim();
      return {
        id: Number(row.id),
        // Exact admin title — do not remap to catalog names.
        name: String(row.name || ''),
        description: String(row.description || ''),
        imageUrl: rawImage ? absoluteMediaUrl(req, rawImage) : null,
        // Availability = admin In/Out toggle (qty is label only).
        inStock: !adminMarkedOos,
      };
    });

    return res.json({
      success: true,
      message: 'Website data fetched',
      data: {
        updatedAt: raw.fetchedAt,
        stats: {
          users: raw.users,
          japas: Math.max(raw.globalJapa, raw.sessionJapa),
          challenges: raw.challenges.length,
          rewardsInStock: rewards.filter(item => item.inStock).length,
        },
        challenges: raw.challenges,
        rewards,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load website data.',
    });
  }
});

export default router;
