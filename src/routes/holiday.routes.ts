import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getHolidays, getHoliday, createHoliday, updateHoliday, deleteHoliday } from '../controllers/holiday.controller.js';

const router = express.Router();

router.get('/', authMiddleware, requirePermission('holidays', 'view'), getHolidays);
router.get('/:id', authMiddleware, requirePermission('holidays', 'view'), getHoliday);
router.post('/', authMiddleware, requirePermission('holidays', 'create'), createHoliday);
router.put('/:id', authMiddleware, requirePermission('holidays', 'edit'), updateHoliday);
router.delete('/:id', authMiddleware, requirePermission('holidays', 'delete'), deleteHoliday);

export default router;