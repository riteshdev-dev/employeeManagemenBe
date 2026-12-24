import type { Request, Response } from 'express';
import { db, sqlArg } from '../config/db.js';
import { successResponse, errorResponse, paginatedResponse } from '../utils/response.js';
import { getPagination, buildPaginationMeta } from '../utils/pagination.js';
import {
  enrichAttendanceRecord,
  formatDurationHMS,
  getIstDateParts,
  getIstDateString,
  parseIstDateTimeToDate,
  resolveAttendanceTimestamp
} from '../utils/attendanceTime.js';

function isSuperAdminUser(req: Request): boolean {
  const role = (req.user?.role || '').toLowerCase();
  return !!req.user?.isSuperAdmin || role === 'super_admin';
}

export async function checkIn(req: Request, res: Response) {
  try {
    if (isSuperAdminUser(req)) {
      return errorResponse(res, 'Super Admin cannot mark personal attendance', 403);
    }
    const empRows = await db.query('SELECT id, status FROM employees WHERE user_id = $1', [req.user.id]);
    if (empRows.length === 0) return errorResponse(res, 'Employee record not found', 404);
    if (empRows[0].status === 'inactive') return errorResponse(res, 'Inactive employee account cannot check in', 403);
    const empId = empRows[0].id;

    // Server timestamp in UTC; attendance date & wall-clock time in Asia/Kolkata (IST)
    const now = new Date();
    const ist = getIstDateParts(now);
    const today = ist.date;
    const timeStr = ist.time;

    const workMode = req.body?.work_mode || 'Office';
    const validModes = ['Office', 'Work From Home', 'Hybrid'];
    const finalWorkMode = validModes.includes(workMode) ? workMode : 'Office';

    // Attendance status only uses present, absent, or on_leave.
    // Every valid check-in is marked as present regardless of check-in time.
    const status = 'present';

    const conn = await db.getConnection();
    try {
      await conn.query('BEGIN');

      // 1. If the employee already has an active open session (including across midnight), return it
      const openSessions = await conn.query(
        `SELECT * FROM attendance
         WHERE employee_id = $1 AND check_in IS NOT NULL AND check_out IS NULL
         ORDER BY date DESC, id DESC
         LIMIT 1
         FOR UPDATE`,
        [empId]
      );
      if (openSessions.length > 0) {
        await conn.query('COMMIT');
        return successResponse(
          res,
          { ...enrichAttendanceRecord(openSessions[0], now), already_checked_in: true },
          'Already checked in'
        );
      }

      // 2. Atomically insert today's record; on conflict (race condition or existing record), do nothing
      const inserted = await conn.query(
        `INSERT INTO attendance (employee_id, date, check_in, check_in_at, status, work_mode)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (employee_id, date) DO NOTHING
         RETURNING *`,
        [empId, today, timeStr, now.toISOString(), status, finalWorkMode]
      );

      if (inserted.length > 0) {
        await conn.query('COMMIT');
        return successResponse(
          res,
          { ...enrichAttendanceRecord(inserted[0], now), already_checked_in: false },
          'Checked in successfully'
        );
      }

      // 3. A row already exists for today (either pre-created without check_in, already checked in, or completed)
      const existingRows = await conn.query(
        'SELECT * FROM attendance WHERE employee_id = $1 AND date = $2 FOR UPDATE',
        [empId, today]
      );
      const existing = existingRows[0];

      if (existing && !existing.check_in) {
        const updated = await conn.query(
          `UPDATE attendance
           SET check_in = $1, check_in_at = $2, status = $3, work_mode = $4
           WHERE id = $5
           RETURNING *`,
          [timeStr, now.toISOString(), status, finalWorkMode, existing.id]
        );
        await conn.query('COMMIT');
        return successResponse(
          res,
          { ...enrichAttendanceRecord(updated[0], now), already_checked_in: false },
          'Checked in successfully'
        );
      }

      await conn.query('COMMIT');

      if (existing?.check_out) {
        return successResponse(
          res,
          { ...enrichAttendanceRecord(existing, now), already_checked_in: true, already_checked_out: true },
          'Attendance for today is already completed'
        );
      }

      return successResponse(
        res,
        { ...enrichAttendanceRecord(existing, now), already_checked_in: true },
        'Already checked in for today'
      );
    } catch (txErr) {
      await conn.query('ROLLBACK');
      throw txErr;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('Check in error:', err);
    return errorResponse(res, 'Failed to check in');
  }
}

export async function checkOut(req: Request, res: Response) {
  try {
    if (isSuperAdminUser(req)) {
      return errorResponse(res, 'Super Admin cannot mark personal attendance', 403);
    }
    const empRows = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
    if (empRows.length === 0) return errorResponse(res, 'Employee record not found', 404);
    const empId = empRows[0].id;

    // Server timestamp in UTC; IST wall-clock time for check_out display column
    const now = new Date();
    const ist = getIstDateParts(now);
    const today = ist.date;
    const timeStr = ist.time;

    const conn = await db.getConnection();
    try {
      await conn.query('BEGIN');

      // Find any active (un-checked-out) session — handles both today and sessions crossing midnight
      const openRows = await conn.query(
        `SELECT * FROM attendance
         WHERE employee_id = $1 AND check_in IS NOT NULL AND check_out IS NULL
         ORDER BY date DESC, id DESC
         LIMIT 1
         FOR UPDATE`,
        [empId]
      );

      if (openRows.length === 0) {
        const todayRows = await conn.query(
          'SELECT * FROM attendance WHERE employee_id = $1 AND date = $2',
          [empId, today]
        );
        await conn.query('COMMIT');
        if (todayRows.length > 0 && todayRows[0].check_out) {
          return errorResponse(res, 'Already checked out for today', 409);
        }
        return errorResponse(res, 'You must check in before checking out', 400);
      }

      const active = openRows[0];
      const checkInDate = resolveAttendanceTimestamp(active.check_in_at, active.date, active.check_in) || now;
      const workingSeconds = Math.max(0, Math.floor((now.getTime() - checkInDate.getTime()) / 1000));
      const workingHoursNum = Number((workingSeconds / 3600).toFixed(2));

      const updatedRows = await conn.query(
        `UPDATE attendance
         SET check_out = $1,
             check_out_at = $2,
             working_hours = $3,
             working_seconds = $4
         WHERE id = $5
         RETURNING *`,
        [timeStr, now.toISOString(), workingHoursNum, workingSeconds, active.id]
      );

      await conn.query('COMMIT');

      return successResponse(
        res,
        enrichAttendanceRecord(updatedRows[0], now),
        'Checked out successfully'
      );
    } catch (txErr) {
      await conn.query('ROLLBACK');
      throw txErr;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('Check out error:', err);
    return errorResponse(res, 'Failed to check out');
  }
}

export async function getTodayAttendance(req: Request, res: Response) {
  try {
    if (isSuperAdminUser(req)) {
      return successResponse(res, null);
    }
    const empRows = await db.query('SELECT id, first_name, last_name FROM employees WHERE user_id = $1', [req.user.id]);
    if (empRows.length === 0) return errorResponse(res, 'Employee not found', 404);

    const empId = empRows[0].id;
    const now = new Date();
    const today = getIstDateString(now);

    // 1. Prefer an active open session (so sessions crossing midnight stay checked in until checkout)
    const openRows = await db.query(
      `SELECT * FROM attendance
       WHERE employee_id = $1 AND check_in IS NOT NULL AND check_out IS NULL
       ORDER BY date DESC, id DESC
       LIMIT 1`,
      [empId]
    );
    if (openRows.length > 0) {
      return successResponse(res, enrichAttendanceRecord(openRows[0], now));
    }

    // 2. Otherwise return today's IST attendance record (e.g. completed or leave/absent)
    const rows = await db.query(
      'SELECT * FROM attendance WHERE employee_id = $1 AND date = $2',
      [empId, today]
    );

    if (rows.length === 0) {
      return successResponse(res, null);
    }

    return successResponse(res, enrichAttendanceRecord(rows[0], now));
  } catch (err) {
    console.error('Get today attendance error:', err);
    return errorResponse(res, 'Failed to fetch attendance');
  }
}

export async function getAttendance(req: Request, res: Response) {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { employee_id, department_id, status, work_mode, from_date, to_date, search } = req.query;

    let where = '1=1';
    const params: unknown[] = [];

    if (employee_id) { where += ` AND a.employee_id = ${sqlArg(params, employee_id)}`; }
    if (department_id) { where += ` AND e.department_id = ${sqlArg(params, department_id)}`; }
    if (status) {
      const normalizedStatus = String(status).toLowerCase();
      if (normalizedStatus === 'on_leave' || normalizedStatus === 'leave') {
        where += ` AND a.status IN ('on_leave', 'leave')`;
      } else {
        where += ` AND a.status = ${sqlArg(params, normalizedStatus)}`;
      }
    }
    if (work_mode) { where += ` AND a.work_mode = ${sqlArg(params, work_mode)}`; }
    if (from_date) { where += ` AND a.date >= ${sqlArg(params, String(from_date))}`; }
    if (to_date) { where += ` AND a.date <= ${sqlArg(params, String(to_date))}`; }

    // Role-based scoping: non-admin/non-hr only sees own records or team records
    const userRole = (req.user.role || '').toLowerCase();
    if (userRole === 'employee') {
      const emp = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (emp.length > 0) {
        where += ` AND a.employee_id = ${sqlArg(params, emp[0].id)}`;
      } else {
        where += ' AND 1=0';
      }
    } else if (userRole === 'manager') {
      const mgr = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (mgr.length > 0) {
        where += ` AND (e.manager_id = ${sqlArg(params, mgr[0].id)} OR a.employee_id = ${sqlArg(params, mgr[0].id)})`;
      } else {
        where += ' AND 1=0';
      }
    }

    if (search && userRole !== 'employee') {
      where += ` AND (e.first_name LIKE ${sqlArg(params, `%${search}%`)} OR e.last_name LIKE ${sqlArg(params, `%${search}%`)} OR e.employee_code LIKE ${sqlArg(params, `%${search}%`)})`;
    }

    const [{ total }] = await db.query(
      `SELECT COUNT(*) as total FROM attendance a JOIN employees e ON a.employee_id = e.id WHERE ${where}`, params
    );

    const rows = await db.query(
      `SELECT a.*, CONCAT(e.first_name,' ',e.last_name) as employee_name, e.employee_code,
              d.name as department_name
       FROM attendance a
       JOIN employees e ON a.employee_id = e.id
       LEFT JOIN departments d ON e.department_id = d.id
       WHERE ${where}
       ORDER BY a.date DESC, e.first_name ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    const now = new Date();
    const formattedRows = rows.map((r) => {
      const enriched = enrichAttendanceRecord(r, now);
      if (enriched.status === 'late' && enriched.check_in) enriched.status = 'present';
      if (enriched.status === 'leave') enriched.status = 'on_leave';
      if (!r.check_in) {
        enriched.formatted_working_hours = '-';
      }
      return enriched;
    });

    return paginatedResponse(res, formattedRows, buildPaginationMeta(total, page, limit));
  } catch (err) {
    console.error('Get attendance error:', err);
    return errorResponse(res, 'Failed to fetch attendance');
  }
}

export async function getEmployeeAttendance(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const { from_date, to_date } = req.query;
    const userRole = (req.user.role || '').toLowerCase();

    if (userRole === 'employee') {
      const self = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (!self.length || String(self[0].id) !== String(id)) {
        return errorResponse(res, "You don't have permission to view other employees' attendance", 403);
      }
    }

    let where = 'a.employee_id = $1';
    const params: unknown[] = [id];
    if (from_date) { where += ` AND a.date >= ${sqlArg(params, String(from_date))}`; }
    if (to_date) { where += ` AND a.date <= ${sqlArg(params, String(to_date))}`; }

    const rows = await db.query(
      `SELECT a.* FROM attendance a WHERE ${where} ORDER BY a.date DESC LIMIT 60`, params
    );

    const now = new Date();
    const enrichedRows = rows.map((r) => {
      const enriched = enrichAttendanceRecord(r, now);
      if (enriched.status === 'late' && enriched.check_in) enriched.status = 'present';
      if (enriched.status === 'leave') enriched.status = 'on_leave';
      return {
        ...enriched,
        formatted_working_hours: r.check_in
          ? formatDurationHMS(enriched.working_seconds)
          : '-'
      };
    });

    const summary = {
      present: enrichedRows.filter(r => r.status === 'present').length,
      absent: enrichedRows.filter(r => r.status === 'absent').length,
      on_leave: enrichedRows.filter(r => r.status === 'on_leave').length,
    };

    return successResponse(res, { records: enrichedRows, summary });
  } catch (err) {
    return errorResponse(res, 'Failed to fetch attendance');
  }
}

export async function updateAttendance(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const { check_in, check_out, status, work_mode, remarks } = req.body;

    const existing = await db.query('SELECT * FROM attendance WHERE id = $1', [id]);
    if (existing.length === 0) return errorResponse(res, 'Attendance record not found', 404);

    const recordDate = String(existing[0].date).slice(0, 10);
    const checkInDate = check_in ? parseIstDateTimeToDate(recordDate, check_in) : null;
    const checkOutDate = check_out ? parseIstDateTimeToDate(recordDate, check_out) : null;

    let working_hours: number | null = null;
    let working_seconds: number | null = null;
    if (checkInDate && checkOutDate) {
      let diffSeconds = Math.floor((checkOutDate.getTime() - checkInDate.getTime()) / 1000);
      if (diffSeconds < 0) diffSeconds = 0;
      working_seconds = diffSeconds;
      working_hours = Number((diffSeconds / 3600).toFixed(2));
    }

    let normalizedStatus = String(status || 'present').toLowerCase();
    if (normalizedStatus === 'late') normalizedStatus = 'present';
    if (normalizedStatus === 'leave') normalizedStatus = 'on_leave';
    if (!['present', 'absent', 'on_leave'].includes(normalizedStatus)) {
      return errorResponse(res, 'Invalid attendance status. Allowed values: present, absent, on_leave', 400);
    }

    await db.query(
      `UPDATE attendance
       SET check_in=$1, check_out=$2, check_in_at=$3, check_out_at=$4,
           working_hours=$5, working_seconds=$6, status=$7, work_mode=$8, remarks=$9
       WHERE id=$10`,
      [
        check_in || null,
        check_out || null,
        checkInDate ? checkInDate.toISOString() : null,
        checkOutDate ? checkOutDate.toISOString() : null,
        working_hours,
        working_seconds,
        normalizedStatus,
        work_mode || 'Office',
        remarks || null,
        id
      ]
    );

    return successResponse(res, null, 'Attendance updated successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to update attendance');
  }
}
