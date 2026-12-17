import express from 'express';
import { authMiddleware } from '../middleware/authmiddleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { checkIn, checkOut, getTodayAttendance, getAttendance, getEmployeeAttendance, updateAttendance } from '../controllers/attendance.controller.js';

const router = express.Router();

// Personal attendance — any staff role except Super Admin (enforced in controller).
// Separate from attendance.view / attendance.edit used to manage other people.
router.post('/check-in', authMiddleware, checkIn);
router.post('/check-out', authMiddleware, checkOut);
router.get('/today', authMiddleware, getTodayAttendance);
router.get('/employee/:id', authMiddleware, requirePermission('attendance', 'view'), getEmployeeAttendance);
router.get('/', authMiddleware, requirePermission('attendance', 'view'), getAttendance);
router.put('/:id', authMiddleware, requirePermission('attendance', 'edit'), updateAttendance);

export default router;