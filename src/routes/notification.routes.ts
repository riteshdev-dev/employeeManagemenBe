import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getNotifications, getUnreadCount, markAsRead, markAllAsRead } from '../controllers/notification.controller.js';

const router = express.Router();

router.get('/', authMiddleware, requirePermission('notifications', 'view'), getNotifications);
router.get('/unread-count', authMiddleware, requirePermission('notifications', 'view'), getUnreadCount);

router.put('/read-all', authMiddleware, requirePermission('notifications', 'view'), markAllAsRead);
router.patch('/read-all', authMiddleware, requirePermission('notifications', 'view'), markAllAsRead);

router.put('/:id/read', authMiddleware, requirePermission('notifications', 'view'), markAsRead);
router.patch('/:id/read', authMiddleware, requirePermission('notifications', 'view'), markAsRead);

export default router;