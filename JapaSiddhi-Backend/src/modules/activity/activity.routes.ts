import {Router, Request, Response} from 'express';

import {
  getActivity,
  getActivitySummaries,
  isActivityKey,
} from '../admin/activity.service';
import {getOtherSummary, listOtherPosts} from '../admin/otherActivities.service';

const router = Router();

const langOf = (req: Request) =>
  String(req.query.lang || '')
    .trim()
    .toLowerCase()
    .slice(0, 2) || 'en';

/** Both Home cards: date + whether the admin has added anything yet. */
router.get('/summary', async (req: Request, res: Response) => {
  try {
    const data = await getActivitySummaries(langOf(req));
    // Third card ("Other Spiritual Activities"). Older app versions only read
    // the two keys they know and ignore this one.
    let other = null;
    try {
      other = await getOtherSummary();
    } catch (otherError) {
      console.warn('[activities] other summary failed:', otherError);
    }
    return res.json({success: true, data: other ? [...data, other] : data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load activities.',
    });
  }
});

/** The latest posts of the "Other Spiritual Activities" card, newest first. */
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

/** Full content of one card (photo, video, audio, description, link). */
router.get('/:key', async (req: Request, res: Response) => {
  try {
    const key = String(req.params.key || '').toLowerCase();
    if (!isActivityKey(key)) {
      return res
        .status(400)
        .json({success: false, message: 'Unknown activity.'});
    }
    const data = await getActivity(key, langOf(req));
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load this activity.',
    });
  }
});

export default router;
