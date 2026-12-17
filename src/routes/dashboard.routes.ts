import express from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getAdminDashboard, getHRDashboard, getManagerDashboard, getEmployeeDashboard } from '../controllers/dashboard.controller.js';

const router = express.Router();

router.get('/admin', authMiddleware, roleMiddleware('super_admin', 'admin'), getAdminDashboard);
router.get('/hr', authMiddleware, roleMiddleware('super_admin', 'admin', 'hr'), getHRDashboard);
router.get('/manager', authMiddleware, roleMiddleware('super_admin', 'admin', 'hr', 'manager'), getManagerDashboard);
router.get('/employee', authMiddleware, requirePermission('dashboard', 'view'), getEmployeeDashboard);

export default router;
