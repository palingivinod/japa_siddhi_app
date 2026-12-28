import {Router, Request, Response} from 'express';

import {
  getActivity,
  getActivitySummaries,
  isActivityKey,
} from '../admin/activity.service';
import {
  getHomamSummary,
  getOtherSummary,
  listHomamPosts,
  listOtherPosts,
} from '../admin/otherActivities.service';
import {activityExtraMedia} from '../admin/notificationTemplates.service';

const router = Router();

const langOf = (req: Request) =>
  String(req.query.lang || '')
    .trim()
    .toLowerCase()
    .slice(0, 2) || 'en';

/** Home Daily Activities cards: date + whether the admin has added anything yet. */
router.get('/summary', async (req: Request, res: Response) => {
  try {
    const data = await getActivitySummaries(langOf(req));
    // Homam + Other Spiritual are multi-post feeds (latest 4).
    let homam = null;
    let other = null;
    try {
      homam = await getHomamSummary();
    } catch (homamError) {
      console.warn('[activities] homam summary failed:', homamError);
    }
    try {
      other = await getOtherSummary();
    } catch (otherError) {
      console.warn('[activities] other summary failed:', otherError);
    }
    const out = [...(data || [])];
    if (homam) {
      out.push(homam);
    }
    if (other) {
      out.push(other);
    }
    return res.json({success: true, data: out});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load activities.',
    });
  }
});

/** Latest posts for "Other Spiritual Activities", newest first. */
router.get('/other', async (_req: Request, res: Response) => {
  try {
    const posts = await listOtherPosts();
    return res.json({success: true, data: {posts}});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load these activities.',
    });
  }
});

/** Latest posts for the Homam Daily Activities card, newest first. */
router.get('/homam', async (_req: Request, res: Response) => {
  try {
    const posts = await listHomamPosts();
    return res.json({success: true, data: {posts}});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load these activities.',
    });
  }
});

/** Full content of one single-entry card (Anna Santharpana). */
router.get('/:key', async (req: Request, res: Response) => {
  try {
    const key = String(req.params.key || '').toLowerCase();
    if (!isActivityKey(key)) {
      return res
        .status(400)
        .json({success: false, message: 'Unknown activity.'});
    }
    const data = await getActivity(key, langOf(req));
    const extra = await activityExtraMedia(key, data.version);
    return res.json({
      success: true,
      data: extra.length ? {...data, media: [...data.media, ...extra]} : data,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load this activity.',
    });
  }
});

export default router;
