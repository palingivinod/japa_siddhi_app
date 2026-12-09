import {Router, Request, Response} from 'express';
import HomeController from './home.controller';
import authenticate from '../../middleware/auth.middleware';
import appSettingsService from '../admin/appSettings.service';

const router = Router();

router.get('/', authenticate, HomeController.getHome);

router.get('/meeting', async (_req: Request, res: Response) => {
  try {
    // After 8:30 PM IST the class card auto-toggles off for app + website users.
    const meeting = await appSettingsService.getPublicMeetingConfig();
    return res.json({
      success: true,
      data: meeting,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to fetch meeting.',
    });
  }
});

router.get('/seva-offerings-stock', async (_req: Request, res: Response) => {
  try {
    const stock = await appSettingsService.getSevaOfferingsStockMerged();
    return res.json({
      success: true,
      data: stock,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to fetch seva offering stock.',
    });
  }
});

/** Yantras subcategories for Seva Hub (image, title, desc, stock). */
router.get('/yantra-products', async (_req: Request, res: Response) => {
  try {
    const {listYantraProductsForMembers} = await import(
      '../admin/yantraProducts.service'
    );
    return res.json({
      success: true,
      data: await listYantraProductsForMembers(),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load yantras.',
    });
  }
});

/** Admin-created Seva Hub categories for devotee tiles. */
router.get('/seva-hub-categories', async (_req: Request, res: Response) => {
  try {
    const {listSevaHubCategories} = await import(
      '../admin/sevaHubCategories.service'
    );
    return res.json({
      success: true,
      data: await listSevaHubCategories(),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Unable to load seva categories.',
    });
  }
});

router.get(
  '/seva-hub-categories/:id/products',
  async (req: Request, res: Response) => {
    try {
      const {listSevaHubProducts, getSevaHubCategory} = await import(
        '../admin/sevaHubCategories.service'
      );
      const category = await getSevaHubCategory(String(req.params.id || ''));
      if (!category) {
        return res.status(404).json({
          success: false,
          message: 'Seva category not found.',
        });
      }
      return res.json({
        success: true,
        data: {
          category,
          products: await listSevaHubProducts(category.id),
        },
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Unable to load subcategory items.',
      });
    }
  },
);

export default router;