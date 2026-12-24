import type { Request, Response } from 'express';
import { db } from '../config/db.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { enrichAttendanceRecord, getIstDateParts, getIstDateString } from '../utils/attendanceTime.js';

export async function getAdminDashboard(req: Request, res: Response) {
  try {
    const istNow = getIstDateParts();
    const today = istNow.date;
    const currentMonth = istNow.month;
    const currentYear = istNow.year;

    // 1. Employee stats
    const [empStats] = await db.query(
      `SELECT
        COUNT(*) as "totalEmployees",
        COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) as "activeEmployees",
        COALESCE(SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END), 0) as "inactiveEmployees",
        COALESCE(SUM(CASE WHEN EXTRACT(MONTH FROM joining_date)::int = $1 AND EXTRACT(YEAR FROM joining_date)::int = $2 THEN 1 ELSE 0 END), 0) as "newJoinersThisMonth"
       FROM employees`,
      [currentMonth, currentYear]
    );

    // 2. Departments count
    const [deptRes] = await db.query(`SELECT COUNT(*) as "totalDepartments" FROM departments WHERE status = 'active'`);
    const totalDepartments = deptRes?.totalDepartments || 0;

    // 3. Managers count
    const [mgrRes] = await db.query(`SELECT COUNT(*) as "totalManagers" FROM users WHERE role = 'manager' AND is_active = 1`);
    const totalManagers = mgrRes?.totalManagers || 0;

    // 4. Attendance Stats for Today (Only present, absent, on_leave)
    const [attStats] = await db.query(
      `SELECT
        COALESCE(SUM(CASE WHEN status IN ('present','late') THEN 1 ELSE 0 END), 0) as present,
        COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) as absent,
        COALESCE(SUM(CASE WHEN status IN ('on_leave','leave') THEN 1 ELSE 0 END), 0) as "onLeave"
       FROM attendance WHERE date = $1`,
      [today]
    );

    // Approved leave today (pending/rejected leaves do NOT count as On Leave)
    const [leaveRes] = await db.query(
      `SELECT COUNT(DISTINCT employee_id) as "onLeave" FROM leave_requests
       WHERE status = 'approved' AND start_date <= $1 AND end_date >= $2`, [today, today]
    );
    const onLeaveToday = Math.max(Number(leaveRes?.onLeave || 0), Number(attStats?.onLeave || 0));

    // Only mark employees absent on a working day, non-holiday, after the cutoff hour (IST)
    const cutoffHour = Number(process.env.ATTENDANCE_ABSENT_CUTOFF_HOUR || 11);
    const istDateObj = new Date(`${today}T12:00:00+05:30`);
    const isWeekend = istDateObj.getUTCDay() === 0 || istDateObj.getUTCDay() === 6;
    const holidayCheck = await db.query(`SELECT 1 FROM holidays WHERE date = $1 LIMIT 1`, [today]);
    const isHoliday = holidayCheck.length > 0;
    const isAfterCutoff = istNow.hour >= cutoffHour;

    const totalActive = Number(empStats?.activeEmployees || 0);
    const totalPresent = Number(attStats?.present || 0);
    const computedAbsent = (!isWeekend && !isHoliday && isAfterCutoff)
      ? Math.max(Number(attStats?.absent || 0), Math.max(0, totalActive - totalPresent - onLeaveToday))
      : 0;
    const attendanceRate = totalActive > 0 ? parseFloat(((totalPresent / totalActive) * 100).toFixed(1)) : 0;

    // 5. Leave stats & Type breakdown
    const [pendingLeaveRes] = await db.query(
      `SELECT COUNT(*) as "pendingLeaveRequests" FROM leave_requests WHERE status = 'pending'`
    );
    const pendingLeaveRequests = pendingLeaveRes?.pendingLeaveRequests || 0;

    const [leaveStats] = await db.query(
      `SELECT
        COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END), 0) as approved,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) as pending,
        COALESCE(SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END), 0) as rejected,
        COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) as cancelled
       FROM leave_requests WHERE EXTRACT(YEAR FROM created_at)::int = $1`,
      [currentYear]
    );

    const leaveTypeBreakdown = await db.query(
      `SELECT lt.name as leave_type, COUNT(lr.id) as count
       FROM leave_types lt
       LEFT JOIN leave_requests lr ON lt.id = lr.leave_type_id AND EXTRACT(YEAR FROM lr.created_at)::int = $1
       GROUP BY lt.id, lt.name`,
      [currentYear]
    );

    // Pending Leave Requests List (for inline approval)
    const pendingLeavesList = await db.query(
      `SELECT lr.id, lr.employee_id, CONCAT(e.first_name, ' ', e.last_name) as employee_name,
              e.employee_code, d.name as department_name, lt.name as leave_type,
              lr.start_date, lr.end_date, lr.days, lr.reason, lr.status, lr.created_at
       FROM leave_requests lr
       JOIN employees e ON lr.employee_id = e.id
       LEFT JOIN departments d ON e.department_id = d.id
       JOIN leave_types lt ON lr.leave_type_id = lt.id
       WHERE lr.status = 'pending'
       ORDER BY lr.created_at DESC LIMIT 10`
    );

    // 6. Payroll stats (Current & Previous month)
    const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
    const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear;

    const [currentPayrollRes] = await db.query(
      `SELECT COALESCE(SUM(net_salary), 0) as "totalMonthlyPayroll",
              COALESCE(SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END), 0) as "paidCount",
              COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) as "pendingCount",
              COALESCE(SUM(CASE WHEN status = 'pending' THEN net_salary ELSE 0 END), 0) as "pendingAmount"
       FROM payroll WHERE month = $1 AND year = $2 AND status != 'draft'`,
      [currentMonth, currentYear]
    );

    const [prevPayrollRes] = await db.query(
      `SELECT COALESCE(SUM(net_salary), 0) as "prevMonthlyPayroll"
       FROM payroll WHERE month = $1 AND year = $2 AND status != 'draft'`,
      [prevMonth, prevYear]
    );

    const currAmount = parseFloat(currentPayrollRes?.totalMonthlyPayroll || 0);
    const prevAmount = parseFloat(prevPayrollRes?.prevMonthlyPayroll || 0);
    const payrollDifference = currAmount - prevAmount;

    const monthlyPayrollData = await db.query(
      `SELECT CONCAT(p.year, '-', LPAD(p.month::text, 2, '0')) as month,
              COALESCE(SUM(p.net_salary), 0) as amount
       FROM payroll p WHERE p.status != 'draft'
       AND (p.year * 100 + p.month) >= $1
       GROUP BY p.year, p.month ORDER BY p.year ASC, p.month ASC LIMIT 6`,
      [(currentYear * 100 + currentMonth - 5)]
    );

    // 7. Tasks
    const [taskStats] = await db.query(
      `SELECT
        COUNT(*) as total,
        COALESCE(SUM(CASE WHEN status = 'todo' THEN 1 ELSE 0 END), 0) as todo,
        COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0) as in_progress,
        COALESCE(SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END), 0) as review,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) as completed,
        COALESCE(SUM(CASE WHEN status != 'completed' AND due_date < CURRENT_DATE THEN 1 ELSE 0 END), 0) as overdue
       FROM tasks`
    );

    // 8. Employee growth trend (last 6 months employee registration)
    const employeeGrowth = await db.query(
      `SELECT TO_CHAR(joining_date, 'YYYY-MM') as month,
              COUNT(*) as count
       FROM employees
       WHERE joining_date >= (CURRENT_DATE - INTERVAL '6 months')
       GROUP BY TO_CHAR(joining_date, 'YYYY-MM')
       ORDER BY month ASC`
    );

    // 9. Department distribution
    const departmentDistribution = await db.query(
      `SELECT d.name, COUNT(e.id) as count
       FROM departments d
       LEFT JOIN employees e ON d.id = e.department_id AND e.status = 'active'
       WHERE d.status = 'active'
       GROUP BY d.id, d.name ORDER BY count DESC`
    );

    // 10. Performance avg rating
    const [perfStats] = await db.query(
      `SELECT AVG(overall_rating) as "avgRating" FROM performance_reviews`
    );

    // 11. Upcoming holidays
    const upcomingHolidays = await db.query(
      `SELECT id, name, date, type FROM holidays WHERE date >= CURRENT_DATE ORDER BY date ASC LIMIT 5`
    );

    // 12. Recent employees & leave requests & audit activities
    const recentEmployees = await db.query(
      `SELECT e.id, e.first_name, e.last_name, e.email, e.employee_code, e.profile_photo,
              d.name as department_name, e.joining_date
       FROM employees e LEFT JOIN departments d ON e.department_id = d.id
       ORDER BY e.created_at DESC LIMIT 5`
    );

    const recentActivities = await db.query(
      `SELECT a.*, u.name as user_name FROM audit_logs a LEFT JOIN users u ON a.user_id = u.id ORDER BY a.created_at DESC LIMIT 6`
    );

    const notifications = await db.query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, [req.user.id]
    );

    const announcements = await db.query(
      `SELECT a.*, u.name as created_by_name FROM announcements a JOIN users u ON a.created_by = u.id ORDER BY a.created_at DESC LIMIT 5`
    );

    return successResponse(res, {
      totalEmployees: empStats?.totalEmployees || 0,
      activeEmployees: empStats?.activeEmployees || 0,
      inactiveEmployees: empStats?.inactiveEmployees || 0,
      newJoinersThisMonth: empStats?.newJoinersThisMonth || 0,
      totalDepartments: totalDepartments || 0,
      totalManagers: totalManagers || 0,

      // Attendance
      presentToday: totalPresent,
      absentToday: computedAbsent,
      onLeaveToday: onLeaveToday,
      attendanceRate: attendanceRate,
      attendanceStats: {
        present: totalPresent,
        absent: computedAbsent,
        on_leave: onLeaveToday
      },

      // Leaves
      pendingLeaveRequests: pendingLeaveRequests || 0,
      leaveStats: {
        approved: leaveStats?.approved || 0,
        pending: leaveStats?.pending || 0,
        rejected: leaveStats?.rejected || 0,
        cancelled: leaveStats?.cancelled || 0
      },
      leaveTypeBreakdown: leaveTypeBreakdown || [],
      pendingLeavesList: pendingLeavesList || [],

      // Payroll
      totalMonthlyPayroll: currAmount,
      payrollSummary: {
        currentMonthAmount: currAmount,
        prevMonthAmount: prevAmount,
        difference: payrollDifference,
        paidEmployeesCount: currentPayrollRes?.paidCount || 0,
        pendingPayrollCount: currentPayrollRes?.pendingCount || 0,
        pendingPayrollAmount: parseFloat(currentPayrollRes?.pendingAmount || 0)
      },
      monthlyPayrollData: monthlyPayrollData || [],

      // Tasks
      overdueTasks: taskStats?.overdue || 0,
      taskSummary: {
        total: taskStats?.total || 0,
        todo: taskStats?.todo || 0,
        in_progress: taskStats?.in_progress || 0,
        review: taskStats?.review || 0,
        completed: taskStats?.completed || 0,
        overdue: taskStats?.overdue || 0
      },

      // Growth & Distribution
      employeeGrowth: employeeGrowth || [],
      departmentDistribution: departmentDistribution || [],
      performanceSummary: { avgRating: parseFloat(perfStats?.avgRating || 0).toFixed(1) },

      // Lists
      upcomingHolidays: upcomingHolidays || [],
      recentEmployees: recentEmployees || [],
      recentActivities: recentActivities || [],
      notifications: notifications || [],
      announcements: announcements || []
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    return errorResponse(res, 'Failed to load dashboard data', 500);
  }
}

export async function getHRDashboard(req: Request, res: Response) {
  try {
    const istNow = getIstDateParts();
    const today = istNow.date;
    const currentMonth = istNow.month;
    const currentYear = istNow.year;

    const [empStats] = await db.query(
      `SELECT
        COUNT(*) as "totalEmployees",
        COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) as "activeEmployees",
        COALESCE(SUM(CASE WHEN created_at >= (CURRENT_DATE - INTERVAL '30 days') THEN 1 ELSE 0 END), 0) as "newEmployees"
       FROM employees`
    );

    const [attStats] = await db.query(
      `SELECT
        COALESCE(SUM(CASE WHEN status IN ('present','late') THEN 1 ELSE 0 END), 0) as present,
        COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) as absent,
        COALESCE(SUM(CASE WHEN status IN ('on_leave','leave') THEN 1 ELSE 0 END), 0) as "onLeave"
       FROM attendance WHERE date = $1`,
      [today]
    );

    const [pendingLeaveRes] = await db.query(
      `SELECT COUNT(*) as "pendingLeaveRequests" FROM leave_requests WHERE status = 'pending'`
    );

    const recentLeaves = await db.query(
      `SELECT lr.id, CONCAT(e.first_name,' ',e.last_name) as employee_name,
              lt.name as leave_type_name, lr.start_date, lr.end_date, lr.days, lr.status
       FROM leave_requests lr
       JOIN employees e ON lr.employee_id = e.id
       JOIN leave_types lt ON lr.leave_type_id = lt.id
       WHERE lr.status = 'pending' ORDER BY lr.created_at DESC LIMIT 5`
    );

    const [payrollRes] = await db.query(
      `SELECT COALESCE(SUM(net_salary), 0) as "totalMonthlyPayroll" FROM payroll WHERE month = $1 AND year = $2 AND status != 'draft'`,
      [currentMonth, currentYear]
    );

    const departmentDistribution = await db.query(
      `SELECT d.name, COUNT(e.id) as count
       FROM departments d LEFT JOIN employees e ON d.id = e.department_id AND e.status = 'active'
       WHERE d.status = 'active' GROUP BY d.id, d.name ORDER BY count DESC`
    );

    const announcements = await db.query(
      `SELECT a.*, u.name as created_by_name FROM announcements a JOIN users u ON a.created_by = u.id ORDER BY a.created_at DESC LIMIT 5`
    );

    const notifications = await db.query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, [req.user.id]
    );

    const upcomingHolidays = await db.query(
      `SELECT name, date, type FROM holidays WHERE date >= CURRENT_DATE ORDER BY date ASC LIMIT 5`
    );

    return successResponse(res, {
      totalEmployees: empStats?.totalEmployees || 0,
      activeEmployees: empStats?.activeEmployees || 0,
      newEmployees: empStats?.newEmployees || 0,
      attendanceSummary: {
        present: attStats?.present || 0,
        absent: attStats?.absent || 0,
        on_leave: attStats?.onLeave || 0
      },
      pendingLeaveCount: pendingLeaveRes?.pendingLeaveRequests || 0,
      pendingLeaves: recentLeaves || [],
      totalMonthlyPayroll: parseFloat(payrollRes?.totalMonthlyPayroll || 0),
      departmentDistribution: departmentDistribution || [],
      announcements: announcements || [],
      notifications: notifications || [],
      upcomingHolidays: upcomingHolidays || []
    });
  } catch (err) {
    console.error('HR dashboard error:', err);
    return errorResponse(res, 'Failed to load HR dashboard', 500);
  }
}

export async function getManagerDashboard(req: Request, res: Response) {
  try {
    const today = getIstDateString();

    const managerRow = await db.query('SELECT id, first_name, last_name FROM employees WHERE user_id = $1', [req.user.id]);
    const managerId = managerRow[0]?.id || null;

    let teamSize = 0;
    let presentToday = 0;
    let absentToday = 0;
    let pendingLeaves = 0;
    let teamAttendance = [];
    let pendingLeaveRequests = [];
    let teamTasks = [];
    let pendingTasks = 0;
    let overdueTasks = 0;
    let teamPerformance = [];

    if (managerId) {
      const [tsRes] = await db.query(
        `SELECT COUNT(*) as "teamSize" FROM employees WHERE manager_id = $1 AND status = 'active'`, [managerId]
      );
      teamSize = tsRes?.teamSize || 0;

      const [ptRes] = await db.query(
        `SELECT
          COALESCE(SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END), 0) as "presentToday",
          COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) as "absentToday"
         FROM attendance a
         JOIN employees e ON a.employee_id = e.id
         WHERE e.manager_id = $1 AND a.date = $2`,
        [managerId, today]
      );
      presentToday = ptRes?.presentToday || 0;
      absentToday = (teamSize - presentToday);

      const ta = await db.query(
        `SELECT a.*, CONCAT(e.first_name,' ',e.last_name) as employee_name, e.employee_code, e.profile_photo
         FROM employees e
         LEFT JOIN attendance a ON e.id = a.employee_id AND a.date = $1
         WHERE e.manager_id = $2 AND e.status = 'active'`,
        [today, managerId]
      );
      teamAttendance = ta || [];

      const [plRes] = await db.query(
        `SELECT COUNT(*) as "pendingLeaves" FROM leave_requests lr
         JOIN employees e ON lr.employee_id = e.id
         WHERE e.manager_id = $1 AND lr.status = 'pending'`, [managerId]
      );
      pendingLeaves = plRes?.pendingLeaves || 0;

      const plr = await db.query(
        `SELECT lr.id, CONCAT(e.first_name,' ',e.last_name) as employee_name,
                lt.name as leave_type_name, lr.start_date, lr.end_date, lr.days, lr.reason, lr.status
         FROM leave_requests lr
         JOIN employees e ON lr.employee_id = e.id
         JOIN leave_types lt ON lr.leave_type_id = lt.id
         WHERE e.manager_id = $1 AND lr.status = 'pending' ORDER BY lr.created_at DESC`, [managerId]
      );
      pendingLeaveRequests = plr || [];

      const tt = await db.query(
        `SELECT t.*, CONCAT(e.first_name,' ',e.last_name) as assigned_name, u.name as assigned_by_name
         FROM tasks t
         LEFT JOIN employees e ON t.assigned_to = e.id
         LEFT JOIN users u ON t.created_by = u.id
         WHERE (e.manager_id = $1 OR t.created_by = $2)
         ORDER BY t.created_at DESC LIMIT 10`,
        [managerId, req.user.id]
      );
      teamTasks = tt || [];

      const [ptkRes] = await db.query(
        `SELECT
          COALESCE(SUM(CASE WHEN t.status IN ('todo','in_progress') THEN 1 ELSE 0 END), 0) as "pendingTasks",
          COALESCE(SUM(CASE WHEN t.status != 'completed' AND t.due_date < CURRENT_DATE THEN 1 ELSE 0 END), 0) as "overdueTasks"
         FROM tasks t
         LEFT JOIN employees e ON t.assigned_to = e.id
         WHERE (e.manager_id = $1 OR t.created_by = $2)`,
        [managerId, req.user.id]
      );
      pendingTasks = ptkRes?.pendingTasks || 0;
      overdueTasks = ptkRes?.overdueTasks || 0;

      const tp = await db.query(
        `SELECT pr.*, CONCAT(e.first_name,' ',e.last_name) as employee_name
         FROM performance_reviews pr
         JOIN employees e ON pr.employee_id = e.id
         WHERE e.manager_id = $1 ORDER BY pr.created_at DESC LIMIT 5`, [managerId]
      );
      teamPerformance = tp || [];
    }

    const notifications = await db.query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, [req.user.id]
    );

    const upcomingHolidays = await db.query(
      `SELECT name, date, type FROM holidays WHERE date >= CURRENT_DATE ORDER BY date ASC LIMIT 5`
    );

    return successResponse(res, {
      teamSize,
      presentToday,
      absentToday: Math.max(0, absentToday),
      teamAttendance,
      pendingLeaves,
      pendingLeaveRequests,
      teamTasks,
      pendingTasks,
      overdueTasks,
      teamPerformance,
      notifications: notifications || [],
      upcomingHolidays: upcomingHolidays || []
    });
  } catch (err) {
    console.error('Manager dashboard error:', err);
    return errorResponse(res, 'Failed to load manager dashboard', 500);
  }
}

export async function getEmployeeDashboard(req: Request, res: Response) {
  try {
    const now = new Date();
    const istNow = getIstDateParts(now);
    const today = istNow.date;
    const currentYear = istNow.year;

    const empRows = await db.query(
      `SELECT e.*, d.name as department_name, des.name as designation_name
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       WHERE e.user_id = $1`, [req.user.id]
    );
    const profile = empRows[0] || null;
    const empId = profile?.id || null;

    let todayAttendance = null;
    let leaveBalances = [];
    let pendingLeaveRequests = [];
    let myTasks = [];
    let upcomingTaskDeadlines = [];
    let performanceSummary = null;
    let latestPayslip = null;

    if (empId) {
      const [
        attRows,
        lb,
        plr,
        tasks,
        deadlines,
        perfRows,
        payslipRows,
        upcomingHolidays,
        notifications,
        notifCountRows
      ] = await Promise.all([
        db.query(
          `SELECT * FROM attendance
           WHERE employee_id = $1 AND ((check_in IS NOT NULL AND check_out IS NULL) OR date = $2)
           ORDER BY (CASE WHEN check_in IS NOT NULL AND check_out IS NULL THEN 0 ELSE 1 END), date DESC, id DESC
           LIMIT 1`,
          [empId, today]
        ),
        db.query(
          `SELECT lt.name as leave_type_name, lb.total_days, lb.used_days, lb.remaining_days
           FROM leave_balances lb JOIN leave_types lt ON lb.leave_type_id = lt.id
           WHERE lb.employee_id = $1 AND lb.year = $2`, [empId, currentYear]
        ),
        db.query(
          `SELECT lr.*, lt.name as leave_type_name
           FROM leave_requests lr JOIN leave_types lt ON lr.leave_type_id = lt.id
           WHERE lr.employee_id = $1 AND lr.status = 'pending' ORDER BY lr.created_at DESC`, [empId]
        ),
        db.query(
          `SELECT t.*, u.name as assigned_by_name
           FROM tasks t
           LEFT JOIN users u ON t.created_by = u.id
           WHERE t.assigned_to = $1
           ORDER BY t.created_at DESC LIMIT 10`, [empId]
        ),
        db.query(
          `SELECT t.*, u.name as assigned_by_name
           FROM tasks t
           LEFT JOIN users u ON t.created_by = u.id
           WHERE t.assigned_to = $1 AND t.status IN ('todo','in_progress') AND t.due_date >= CURRENT_DATE
           ORDER BY t.due_date ASC LIMIT 5`, [empId]
        ),
        db.query(
          `SELECT * FROM performance_reviews WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 1`, [empId]
        ),
        db.query(
          `SELECT * FROM payroll WHERE employee_id = $1 AND status IN ('processed','paid') ORDER BY year DESC, month DESC LIMIT 1`, [empId]
        ),
        db.query(
          `SELECT name, date, type FROM holidays WHERE date >= CURRENT_DATE ORDER BY date ASC LIMIT 5`
        ),
        db.query(
          `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, [req.user.id]
        ),
        db.query(
          `SELECT COUNT(*) as "unreadNotifications" FROM notifications WHERE user_id = $1 AND is_read = 0`,
          [req.user.id]
        )
      ]);

      todayAttendance = attRows?.[0] ? enrichAttendanceRecord(attRows[0], now) : null;
      leaveBalances = lb || [];
      pendingLeaveRequests = plr || [];
      myTasks = tasks || [];
      upcomingTaskDeadlines = deadlines || [];
      performanceSummary = perfRows?.[0] || null;
      latestPayslip = payslipRows?.[0] || null;

      return successResponse(res, {
        profile,
        todayAttendance,
        leaveBalances,
        pendingLeaveRequests,
        myTasks,
        upcomingTaskDeadlines,
        performanceSummary,
        latestNotifications: notifications || [],
        unreadNotifications: notifCountRows?.[0]?.unreadNotifications || 0,
        upcomingHolidays: upcomingHolidays || [],
        latestPayslip
      });
    }

    const [upcomingHolidays, notifications, notifCountRows] = await Promise.all([
      db.query(`SELECT name, date, type FROM holidays WHERE date >= CURRENT_DATE ORDER BY date ASC LIMIT 5`),
      db.query(`SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, [req.user.id]),
      db.query(`SELECT COUNT(*) as "unreadNotifications" FROM notifications WHERE user_id = $1 AND is_read = 0`, [req.user.id])
    ]);

    return successResponse(res, {
      profile,
      todayAttendance,
      leaveBalances,
      pendingLeaveRequests,
      myTasks,
      upcomingTaskDeadlines,
      performanceSummary,
      latestNotifications: notifications || [],
      unreadNotifications: notifCountRows?.[0]?.unreadNotifications || 0,
      upcomingHolidays: upcomingHolidays || [],
      latestPayslip
    });
  } catch (err) {
    console.error('Employee dashboard error:', err);
    return errorResponse(res, 'Failed to load employee dashboard', 500);
  }
}
