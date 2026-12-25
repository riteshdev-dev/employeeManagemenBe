import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { upload } from '../middleware/upload.js';
import { getManagers } from '../controllers/auth.controller.js';
import {
  getEmployees, getEmployee, getEmployeeProfile,
  createEmployee, updateEmployee, deleteEmployee,
  toggleEmployeeStatus, getEmployeePhoto, uploadProfilePhoto
} from '../controllers/employee.controller.js';

const router = express.Router();

router.get('/profile', authMiddleware, getEmployeeProfile);
router.get('/managers', authMiddleware, getManagers);
router.get('/', authMiddleware, requirePermission('employees', 'view'), getEmployees);
router.get('/:id/photo', authMiddleware, getEmployeePhoto);
router.get('/:id', authMiddleware, getEmployee);
router.post('/', authMiddleware, requirePermission('employees', 'create'), createEmployee);
router.put('/:id', authMiddleware, requirePermission('employees', 'edit'), updateEmployee);
router.delete('/:id', authMiddleware, requirePermission('employees', 'delete'), deleteEmployee);
router.patch('/:id/toggle-status', authMiddleware, requirePermission('employees', 'edit'), toggleEmployeeStatus);
router.post('/:id/photo', authMiddleware, requirePermission('employees', 'edit'), upload.single('photo'), uploadProfilePhoto);

export default router;
