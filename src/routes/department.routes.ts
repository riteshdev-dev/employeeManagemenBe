import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getDepartments, getDepartment, createDepartment, updateDepartment, deleteDepartment, toggleDepartmentStatus } from '../controllers/department.controller.js';

const router = express.Router();

router.get('/', authMiddleware, requirePermission('departments', 'view'), getDepartments);
router.get('/:id', authMiddleware, requirePermission('departments', 'view'), getDepartment);
router.post('/', authMiddleware, requirePermission('departments', 'create'), createDepartment);
router.put('/:id', authMiddleware, requirePermission('departments', 'edit'), updateDepartment);
router.delete('/:id', authMiddleware, requirePermission('departments', 'delete'), deleteDepartment);
router.patch('/:id/toggle-status', authMiddleware, requirePermission('departments', 'edit'), toggleDepartmentStatus);

export default router;