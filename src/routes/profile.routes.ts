import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { upload } from '../middleware/upload.js';
import { getMe, updateProfile, getMyProfilePhoto, uploadProfilePhoto, changePassword } from '../controllers/profile.controller.js';

const router = express.Router();

router.get('/me', authMiddleware, requirePermission('profile', 'view'), getMe);
router.put('/me', authMiddleware, requirePermission('profile', 'edit'), updateProfile);
router.get('/me/photo', authMiddleware, requirePermission('profile', 'view'), getMyProfilePhoto);
router.post('/me/photo', authMiddleware, requirePermission('profile', 'edit'), upload.single('photo'), uploadProfilePhoto);
router.put('/me/password', authMiddleware, requirePermission('profile', 'edit'), changePassword);

export default router;
