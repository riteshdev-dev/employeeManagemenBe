import 'dotenv/config';
import { testdbconnection } from './src/config/db.js';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import morgan from 'morgan';

// Route imports
import authRoutes from './src/routes/auth.routes.js';
import employeeRoutes from './src/routes/employee.routes.js';
import departmentRoutes from './src/routes/department.routes.js';
import designationRoutes from './src/routes/designation.routes.js';
import attendanceRoutes from './src/routes/attendance.routes.js';
import leaveRoutes from './src/routes/leave.routes.js';
import payrollRoutes from './src/routes/payroll.routes.js';
import taskRoutes from './src/routes/task.routes.js';
import performanceRoutes from './src/routes/performance.routes.js';
import holidayRoutes from './src/routes/holiday.routes.js';
import announcementRoutes from './src/routes/announcement.routes.js';
import notificationRoutes from './src/routes/notification.routes.js';
import reportRoutes from './src/routes/report.routes.js';
import dashboardRoutes from './src/routes/dashboard.routes.js';
import profileRoutes from './src/routes/profile.routes.js';
import policyRoutes from './src/routes/policy.routes.js';
import departmentPolicyRoutes from './src/routes/departmentPolicy.routes.js';
import rbacRoutes from './src/routes/rbac.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

await testdbconnection();

app.use(cors({
  origin: [
    'http://localhost:4200',
    'http://localhost:4000',
     process.env.FRONTEND_URL || ''
  ],
  credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// /uploads is intentionally NOT mounted publicly. Employee photos are served only via
// authenticated API endpoints (/api/profile/me/photo and /api/employees/:id/photo).

// Prevent 304 empty responses that break the Angular UI
app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Always log every request (visible even when terminal is not a TTY)
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`➡️  [${new Date().toLocaleTimeString()}] ${req.method} ${req.originalUrl}`);
  next();
});

// Morgan HTTP logger
app.use(
  morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev', {
    stream: {
      write: (message: string) => {
        console.log(message.trim());
      }
    }
  })
);

import { getLeaveBalance, getAllLeaveBalances } from './src/controllers/leave.controller.js';
import { authMiddleware } from './src/middleware/authmiddleware.js';

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/designations', designationRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leaves', leaveRoutes);
app.get('/api/leave-balances/my', authMiddleware, getLeaveBalance);
app.get('/api/leave-balances', authMiddleware, getAllLeaveBalances);
app.use('/api/leave-policies', policyRoutes);
app.use('/api/department-leave-policies', departmentPolicyRoutes);
app.use('/api/payroll', payrollRoutes);

app.use('/api/tasks', taskRoutes);
app.use('/api/performance', performanceRoutes);
app.use('/api/holidays', holidayRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/rbac', rbacRoutes);

// Health check
app.get('/', (_req: Request, res: Response) => {
  res.json({ message: 'Employee Management API', status: 'OK', timestamp: new Date() });
});

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ success: false, message: `Route ${req.method} ${req.originalUrl} not found` });
});

// Global error handler
app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal server error'
  });
});

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => console.log(`✅ Server running on http://localhost:${PORT}`));
