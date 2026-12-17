import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getMe, updateProfile, changePassword } from '../controllers/profile.controller.js';

const router = express.Router();

router.get('/me', authMiddleware, requirePermission('profile', 'view'), getMe);
router.put('/me', authMiddleware, requirePermission('profile', 'edit'), updateProfile);
router.put('/me/password', authMiddleware, requirePermission('profile', 'edit'), changePassword);

export default router;