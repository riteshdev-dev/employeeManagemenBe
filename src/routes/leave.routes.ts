import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import {
  getLeaveTypes, getLeaveBalance, getAllLeaveBalances, allocateSingleLeaveBalance,
  allocateBulkLeaveBalance, getLeaves, getLeave, applyLeave, approveLeave,
  rejectLeave, cancelLeave
} from '../controllers/leave.controller.js';

const router = express.Router();

router.get('/types', authMiddleware, requirePermission('leaves', 'view'), getLeaveTypes);
router.get('/balance', authMiddleware, requirePermission('leaves', 'view'), getLeaveBalance);
router.get('/balances/my', authMiddleware, requirePermission('leaves', 'view'), getLeaveBalance);
router.get('/balances', authMiddleware, requirePermission('leaves', 'manage_balances'), getAllLeaveBalances);
router.post('/balances/single', authMiddleware, requirePermission('leaves', 'manage_balances'), allocateSingleLeaveBalance);
router.post('/balances/bulk', authMiddleware, requirePermission('leaves', 'manage_balances'), allocateBulkLeaveBalance);

router.get('/', authMiddleware, requirePermission('leaves', 'view'), getLeaves);
router.get('/:id', authMiddleware, requirePermission('leaves', 'view'), getLeave);
router.post('/', authMiddleware, requirePermission('leaves', 'create'), applyLeave);
router.put('/:id/approve', authMiddleware, requirePermission('leaves', 'approve'), approveLeave);
router.put('/:id/reject', authMiddleware, requirePermission('leaves', 'reject'), rejectLeave);
router.put('/:id/cancel', authMiddleware, requirePermission('leaves', 'create'), cancelLeave);

export default router;