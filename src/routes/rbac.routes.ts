import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requireSuperAdmin } from '../middleware/permission.middleware.js';
import {
  assignUserRole,
  createRole,
  deleteRole,
  getMyPermissions,
  getPermissionCatalog,
  getRolePermissions,
  listRoles,
  listUsersForRoleAssign,
  saveRolePermissions,
  toggleRole,
  updateRole
} from '../controllers/rbac.controller.js';

const router = express.Router();

router.get('/me/permissions', authMiddleware, getMyPermissions);

const superOnly = [authMiddleware, requireSuperAdmin()];

router.get('/catalog', ...superOnly, getPermissionCatalog);
router.get('/roles', ...superOnly, listRoles);
router.post('/roles', ...superOnly, createRole);
router.put('/roles/:id', ...superOnly, updateRole);
router.patch('/roles/:id/toggle', ...superOnly, toggleRole);
router.delete('/roles/:id', ...superOnly, deleteRole);
router.get('/roles/:id/permissions', ...superOnly, getRolePermissions);
router.put('/roles/:id/permissions', ...superOnly, saveRolePermissions);
router.get('/users', ...superOnly, listUsersForRoleAssign);
router.patch('/users/:userId/role', ...superOnly, assignUserRole);

export default router;