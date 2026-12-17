import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getReviews, getReview, createReview, updateReview, deleteReview } from '../controllers/performance.controller.js';

const router = express.Router();

router.get('/', authMiddleware, requirePermission('performance', 'view'), getReviews);
router.get('/:id', authMiddleware, requirePermission('performance', 'view'), getReview);
router.post('/', authMiddleware, requirePermission('performance', 'create'), createReview);
router.put('/:id', authMiddleware, requirePermission('performance', 'edit'), updateReview);
router.delete('/:id', authMiddleware, requirePermission('performance', 'delete'), deleteReview);

export default router;