import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { getTasks, getTask, createTask, updateTask, updateTaskStatus, deleteTask, getTaskStats } from '../controllers/task.controller.js';

const router = express.Router();

router.get('/stats', authMiddleware, requirePermission('tasks', 'view'), getTaskStats);
router.get('/', authMiddleware, requirePermission('tasks', 'view'), getTasks);
router.get('/:id', authMiddleware, requirePermission('tasks', 'view'), getTask);
router.post('/', authMiddleware, requirePermission('tasks', 'create'), createTask);
// Allow assigned employees (with tasks.view) and authorized editors to update status / complete with optional note
router.patch('/:id/status', authMiddleware, requirePermission('tasks', 'view'), updateTaskStatus);
router.put('/:id', authMiddleware, requirePermission('tasks', 'edit'), updateTask);
router.delete('/:id', authMiddleware, requirePermission('tasks', 'delete'), deleteTask);

export default router;