import {Router, Request, Response} from 'express';

import {loadGalleryCatalog} from './gallery.service';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  try {
    const data = await loadGalleryCatalog();
    return res.json({
      success: true,
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not load gallery.',
    });
  }
});

export default router;
