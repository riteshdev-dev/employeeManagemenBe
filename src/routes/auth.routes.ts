import express from 'express';
import { register, login, getManagers } from '../controllers/auth.controller.js';
import { authMiddleware, roleMiddleware } from '../middleware/authmiddleware.js';
import { getMe } from '../controllers/profile.controller.js';

const router = express.Router();

router.post(
    '/register',
    authMiddleware,
    roleMiddleware('super_admin'),
    register
);
router.post('/login', login);
router.get('/me', authMiddleware, getMe);
router.get('/managers', authMiddleware, getManagers);

export default router;