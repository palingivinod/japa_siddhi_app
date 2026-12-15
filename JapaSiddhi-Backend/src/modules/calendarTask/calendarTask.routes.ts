import {Router} from 'express';

import authenticate from '../../middleware/auth.middleware';
import calendarTaskController from './calendarTask.controller';

const router = Router();

// One round trip: push queued phone changes, pull everything changed since.
router.post('/sync', authenticate, calendarTaskController.sync);

export default router;
