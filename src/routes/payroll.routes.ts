import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getPayrolls, getPayroll, createPayroll, updatePayroll, processPayroll, markAsPaid, deletePayroll } from '../controllers/payroll.controller.js';

const router = express.Router();

router.get('/', authMiddleware, requirePermission('payroll', 'view'), getPayrolls);
router.get('/:id', authMiddleware, requirePermission('payroll', 'view'), getPayroll);
router.post('/', authMiddleware, requirePermission('payroll', 'create'), createPayroll);
router.put('/:id', authMiddleware, requirePermission('payroll', 'edit'), updatePayroll);
router.patch('/:id/process', authMiddleware, requirePermission('payroll', 'process'), processPayroll);
router.patch('/:id/paid', authMiddleware, requirePermission('payroll', 'mark_paid'), markAsPaid);
router.delete('/:id', authMiddleware, requirePermission('payroll', 'delete'), deletePayroll);

export default router;