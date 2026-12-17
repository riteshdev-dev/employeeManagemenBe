import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getEmployeeReport, getAttendanceReport, getLeaveReport, getPayrollReport } from '../controllers/report.controller.js';

const router = express.Router();

router.get('/employees', authMiddleware, requirePermission('reports', 'export'), getEmployeeReport);
router.get('/attendance', authMiddleware, requirePermission('reports', 'export'), getAttendanceReport);
router.get('/leaves', authMiddleware, requirePermission('reports', 'export'), getLeaveReport);
router.get('/payroll', authMiddleware, requirePermission('reports', 'export'), getPayrollReport);

export default router;