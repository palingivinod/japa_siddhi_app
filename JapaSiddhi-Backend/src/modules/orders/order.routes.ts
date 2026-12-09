import { Router } from 'express';

import orderController from './order.controller';

import authenticate from '../../middleware/auth.middleware';

const router = Router();

router.post(
  '/',
  authenticate,
  orderController.create,
);

router.get(
  '/',
  authenticate,
  orderController.getMyOrders,
);

/** Active admin order-block for the logged-in user (if any). */
router.get('/order-block-status', authenticate, async (req, res) => {
  try {
    const userId = Number(req.user?.id || 0);
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'User not authenticated',
      });
    }
    const {getActiveOrderBlockForUser} = await import(
      '../admin/orderBlockedUsers.service'
    );
    const block = await getActiveOrderBlockForUser(userId);
    return res.json({
      success: true,
      data: block
        ? {
            blocked: true,
            orderName: block.orderName,
            orderId: block.orderId,
          }
        : {blocked: false},
    });
  } catch (error: any) {
    return res.status(Number(error?.statusCode) || 500).json({
      success: false,
      message: error?.message || 'Unable to check order block status.',
    });
  }
});

router.put(
  '/:id/cancel',
  authenticate,
  orderController.cancel,
);

router.delete(
  '/:id',
  authenticate,
  orderController.deleteMyOrder,
);

router.put(
  '/:id/received',
  authenticate,
  orderController.markReceived,
);

router.get(
  '/:id/tracking',
  authenticate,
  orderController.getTracking,
);

router.get(
  '/:id',
  authenticate,
  orderController.getById,
);

router.put(
  '/:id/order-status',
  authenticate,
  orderController.updateOrderStatus,
);

router.put(
  '/:id/payment-status',
  authenticate,
  orderController.updatePaymentStatus,
);

export default router;