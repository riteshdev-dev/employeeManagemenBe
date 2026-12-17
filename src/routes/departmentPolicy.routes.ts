import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import {
  getDepartmentPolicies, getDepartmentPolicy, createDepartmentPolicy,
  updateDepartmentPolicy, deactivateDepartmentPolicy
} from '../controllers/departmentPolicy.controller.js';

const router = express.Router();

const manage = requirePermission('leaves', 'manage_balances');

router.get('/', authMiddleware, manage, getDepartmentPolicies);
router.get('/:id', authMiddleware, manage, getDepartmentPolicy);
router.post('/', authMiddleware, manage, createDepartmentPolicy);
router.put('/:id', authMiddleware, manage, updateDepartmentPolicy);
router.patch('/:id/deactivate', authMiddleware, manage, deactivateDepartmentPolicy);

export default router;