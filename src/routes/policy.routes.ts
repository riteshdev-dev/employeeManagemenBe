import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import {
  getPolicies, getPolicy, createPolicy, updatePolicy, deletePolicy,
  previewPolicy, syncAllBalancesEndpoint, getEmployeeCurrentPolicy
} from '../controllers/policy.controller.js';

const router = express.Router();

const manage = requirePermission('leaves', 'manage_balances');

router.get('/', authMiddleware, manage, getPolicies);
router.get('/current-policy/:employeeId', authMiddleware, manage, getEmployeeCurrentPolicy);
router.get('/:id', authMiddleware, manage, getPolicy);
router.post('/', authMiddleware, manage, createPolicy);
router.put('/:id', authMiddleware, manage, updatePolicy);
router.delete('/:id', authMiddleware, manage, deletePolicy);
router.post('/preview', authMiddleware, manage, previewPolicy);
router.post('/sync-all', authMiddleware, manage, syncAllBalancesEndpoint);

export default router;