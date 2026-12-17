import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getDesignations, getDesignation, createDesignation, updateDesignation, deleteDesignation, toggleDesignationStatus } from '../controllers/designation.controller.js';

const router = express.Router();

router.get('/', authMiddleware, requirePermission('designations', 'view'), getDesignations);
router.get('/:id', authMiddleware, requirePermission('designations', 'view'), getDesignation);
router.post('/', authMiddleware, requirePermission('designations', 'create'), createDesignation);
router.put('/:id', authMiddleware, requirePermission('designations', 'edit'), updateDesignation);
router.delete('/:id', authMiddleware, requirePermission('designations', 'delete'), deleteDesignation);
router.patch('/:id/toggle-status', authMiddleware, requirePermission('designations', 'edit'), toggleDesignationStatus);

export default router;
