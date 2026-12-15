import {NextFunction, Request, Response} from 'express';

import apiResponse from '../../utils/apiResponse';
import calendarTaskService from './calendarTask.service';

class CalendarTaskController {
  async sync(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return apiResponse.error(res, 'User not authenticated', 401);
      }
      const result = await calendarTaskService.sync(userId, req.body);
      return apiResponse.success(res, 'Calendar tasks synced', result);
    } catch (error) {
      next(error);
    }
  }
}

export default new CalendarTaskController();
