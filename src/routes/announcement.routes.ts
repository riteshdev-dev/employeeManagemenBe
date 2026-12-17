import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getAnnouncements, getAllAnnouncements, getAnnouncement, createAnnouncement, updateAnnouncement, deleteAnnouncement } from '../controllers/announcement.controller.js';

const router = express.Router();

router.get('/all', authMiddleware, requirePermission('announcements', 'view'), getAllAnnouncements);
router.get('/', authMiddleware, requirePermission('announcements', 'view'), getAnnouncements);
router.get('/:id', authMiddleware, requirePermission('announcements', 'view'), getAnnouncement);
router.post('/', authMiddleware, requirePermission('announcements', 'create'), createAnnouncement);
router.put('/:id', authMiddleware, requirePermission('announcements', 'edit'), updateAnnouncement);
router.delete('/:id', authMiddleware, requirePermission('announcements', 'delete'), deleteAnnouncement);

export default router;