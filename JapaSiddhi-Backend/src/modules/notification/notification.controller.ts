import {
  Request,
  Response,
  NextFunction,
} from 'express';

import notificationService from './notification.service';

import apiResponse from '../../utils/apiResponse';

class NotificationController {

  async getAll(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {

      const userId =
        req.user?.id;

      if (!userId) {

        return apiResponse.error(
          res,
          'User not authenticated',
          401,
        );

      }

      import('../notification/notificationReminder.service')
        .then(mod => mod.runReminderSweep())
        .catch(() => undefined);

      const limitRaw = Number(req.query?.limit);
      const result =
        await notificationService.getUserNotifications(
          userId,
          Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 15,
          String(req.query?.actionType || '').trim() || undefined,
        );

      const {withNotificationMedia} = await import(
        '../admin/notificationTemplates.service'
      );
      return apiResponse.success(
        res,
        'Notifications fetched successfully',
        await withNotificationMedia(result),
      );

    } catch (error) {

      next(error);

    }

  }

  async markAllAsRead(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return apiResponse.error(
          res,
          'User not authenticated',
          401,
        );
      }
      await notificationService.markAllAsRead(userId);
      return apiResponse.success(
        res,
        'All notifications marked as read',
      );
    } catch (error) {
      next(error);
    }
  }

  async markActionAsRead(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return apiResponse.error(
          res,
          'User not authenticated',
          401,
        );
      }
      const actionType = String(req.body?.actionType || req.query?.actionType || '').trim();
      const actionId = req.body?.actionId ? Number(req.body.actionId) : undefined;
      const broadcastId = req.body?.broadcastId ? Number(req.body.broadcastId) : undefined;
      await notificationService.markMatchingAsRead(userId, { actionType, actionId, broadcastId });
      return apiResponse.success(
        res,
        'Notifications marked as read',
      );
    } catch (error) {
      next(error);
    }
  }

  async markAsRead(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {

      const userId =
        req.user?.id;

      if (!userId) {

        return apiResponse.error(
          res,
          'User not authenticated',
          401,
        );

      }

      await notificationService.markAsRead(
        Number(req.params.id),
        userId,
      );

      return apiResponse.success(
        res,
        'Notification marked as read',
      );

    } catch (error) {

      next(error);

    }

  }

  async markMilestonesRead(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return apiResponse.error(res, 'User not authenticated', 401);
      }
      const result = await notificationService.markActionAsRead(
        userId,
        'JAPA_MILESTONE',
      );
      return apiResponse.success(
        res,
        'Milestone notifications marked as read',
        result,
      );
    } catch (error) {
      next(error);
    }
  }

  async unreadCount(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {

      const userId =
        req.user?.id;

      if (!userId) {

        return apiResponse.error(
          res,
          'User not authenticated',
          401,
        );

      }

      import('../notification/notificationReminder.service')
        .then(mod => mod.runReminderSweep())
        .catch(() => undefined);

      const result =
        await notificationService.getUnreadCount(
          userId,
          String(req.query?.actionType || '').trim() || undefined,
        );

      return apiResponse.success(
        res,
        'Unread count fetched successfully',
        result,
      );

    } catch (error) {

      next(error);

    }

  }

  async create(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {

    try {

      const {

        userId,

        title,

        message,

        notificationType,

        actionType,

        actionId,

        extraData,

      } = req.body;

      if (
        !userId ||
        !title ||
        !message ||
        !notificationType
      ) {

        return apiResponse.error(
          res,
          'Missing required fields',
          400,
        );

      }

      const result =
        await notificationService.create(
          {
            userId,
            title,
            message,
            notificationType,
            actionType,
            actionId,
            extraData,
          },
        );

      return apiResponse.success(
        res,
        'Notification created successfully',
        result,
      );

    } catch (error) {

      next(error);

    }

  }

  async deleteById(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return apiResponse.error(res, 'User not authenticated', 401);
      }
      const notificationId = Number(req.params.id);
      if (!notificationId) {
        return apiResponse.error(res, 'Invalid notification ID', 400);
      }
      await notificationService.deleteById(notificationId, userId);
      return apiResponse.success(res, 'Notification deleted successfully');
    } catch (error) {
      next(error);
    }
  }

  async clearAll(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return apiResponse.error(res, 'User not authenticated', 401);
      }
      await notificationService.clearAll(userId);
      return apiResponse.success(res, 'All notifications cleared successfully');
    } catch (error) {
      next(error);
    }
  }

}

export default new NotificationController();