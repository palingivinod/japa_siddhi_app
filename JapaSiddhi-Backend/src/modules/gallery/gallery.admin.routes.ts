import {Router, Request, Response} from 'express';

import {
  createGalleryCategory,
  createGalleryPost,
  deleteGalleryCategory,
  deleteGalleryPost,
  loadGalleryCatalog,
  updateGalleryPost,
} from './gallery.service';

const router = Router();

const filesOf = (req: Request) =>
  ((req as any).files || {}) as Record<string, Express.Multer.File[]>;

router.get('/', async (_req: Request, res: Response) => {
  try {
    const data = await loadGalleryCatalog();
    return res.json({success: true, data});
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not load gallery.',
    });
  }
});

router.post('/categories', async (req: Request, res: Response, next) => {
  const {handleGalleryCategoryUpload} = await import(
    '../../middleware/upload.middleware'
  );
  handleGalleryCategoryUpload(req, res, async err => {
    if (err) {
      next(err);
      return;
    }
    try {
      const files = filesOf(req);
      const data = await createGalleryCategory({
        title: req.body?.title,
        description: req.body?.description,
        parentId: req.body?.parentId,
        iconFile: files.icon?.[0],
        imageFile: files.image?.[0],
      });
      return res.json({
        success: true,
        message: req.body?.parentId ? 'Subcategory added.' : 'Category added.',
        data,
      });
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Could not add category.',
      });
    }
  });
});

router.delete('/categories/:id', async (req: Request, res: Response) => {
  try {
    const data = await deleteGalleryCategory(String(req.params.id || ''));
    return res.json({
      success: true,
      message: 'Category removed.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not remove category.',
    });
  }
});

router.post('/posts', async (req: Request, res: Response, next) => {
  const {handleGalleryPostUpload} = await import(
    '../../middleware/upload.middleware'
  );
  handleGalleryPostUpload(req, res, async err => {
    if (err) {
      next(err);
      return;
    }
    try {
      const uploaded = filesOf(req);
      const data = await createGalleryPost({
        categoryId: req.body?.categoryId,
        title: req.body?.title,
        description: req.body?.description,
        linkUrl: req.body?.linkUrl,
        linkLabel: req.body?.linkLabel,
        links: req.body?.links,
        kind: req.body?.kind,
        kinds: req.body?.kinds,
        files: [
          ...(uploaded.files || []),
          ...(uploaded.media || []),
          ...(uploaded.documents || []),
        ],
      });
      return res.json({
        success: true,
        message: 'Gallery post added.',
        data,
      });
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Could not add gallery post.',
      });
    }
  });
});

router.put('/posts/:id', async (req: Request, res: Response, next) => {
  const {handleGalleryPostUpload} = await import(
    '../../middleware/upload.middleware'
  );
  handleGalleryPostUpload(req, res, async err => {
    if (err) {
      next(err);
      return;
    }
    try {
      const uploaded = filesOf(req);
      const data = await updateGalleryPost({
        postId: String(req.params.id || ''),
        title: req.body?.title,
        description: req.body?.description,
        linkUrl: req.body?.linkUrl,
        linkLabel: req.body?.linkLabel,
        links: req.body?.links,
        kind: req.body?.kind,
        kinds: req.body?.kinds,
        removeUrls: req.body?.removeUrls,
        files: [
          ...(uploaded.files || []),
          ...(uploaded.media || []),
          ...(uploaded.documents || []),
        ],
      });
      return res.json({
        success: true,
        message: 'Gallery post updated.',
        data,
      });
    } catch (error: any) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || 'Could not update gallery post.',
      });
    }
  });
});

router.delete('/posts/:id', async (req: Request, res: Response) => {
  try {
    const data = await deleteGalleryPost(String(req.params.id || ''));
    return res.json({
      success: true,
      message: 'Post removed.',
      data,
    });
  } catch (error: any) {
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || 'Could not remove post.',
    });
  }
});

export default router;
