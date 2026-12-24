import type { Request, Response } from 'express';
import { db, sqlArg } from '../config/db.js';
import { successResponse, errorResponse } from '../utils/response.js';

export async function getEmployeeReport(req: Request, res: Response) {
  try {
    const { department_id, designation_id, status, employment_type } = req.query;
    let where = '1=1';
    const params = [];
    if (department_id) { where += ` AND e.department_id = ${sqlArg(params, department_id)}`; }
    if (designation_id) { where += ` AND e.designation_id = ${sqlArg(params, designation_id)}`; }
    if (status) { where += ` AND e.status = ${sqlArg(params, status)}`; }
    if (employment_type) { where += ` AND e.employment_type = ${sqlArg(params, employment_type)}`; }

    const rows = await db.query(
      `SELECT e.employee_code, CONCAT(e.first_name,' ',e.last_name) as name, e.email, e.phone,
              d.name as department, des.name as designation, e.joining_date, e.employment_type, e.status, e.salary
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       WHERE ${where}
       ORDER BY d.name, e.first_name`,
      params
    );
    return successResponse(res, rows);
  } catch (err) {
    return errorResponse(res, 'Failed to generate employee report');
  }
}

export async function getAttendanceReport(req: Request, res: Response) {
  try {
    const { from_date, to_date, employee_id, department_id, status } = req.query;
    let where = '1=1';
    const params = [];
    if (from_date) { where += ` AND a.date >= ${sqlArg(params, from_date)}`; }
    if (to_date) { where += ` AND a.date <= ${sqlArg(params, to_date)}`; }
    if (employee_id) { where += ` AND a.employee_id = ${sqlArg(params, employee_id)}`; }
    if (department_id) { where += ` AND e.department_id = ${sqlArg(params, department_id)}`; }
    if (status) {
      const s = String(status).toLowerCase();
      if (s === 'on_leave' || s === 'leave') {
        where += ` AND a.status IN ('on_leave', 'leave')`;
      } else {
        where += ` AND a.status = ${sqlArg(params, s)}`;
      }
    }

    const rows = await db.query(
      `SELECT a.date, e.employee_code, CONCAT(e.first_name,' ',e.last_name) as employee_name,
              d.name as department, a.check_in, a.check_out, a.working_hours,
              CASE
                WHEN a.status = 'late' THEN 'present'
                WHEN a.status = 'leave' THEN 'on_leave'
                ELSE a.status
              END as status,
              a.remarks
       FROM attendance a
       JOIN employees e ON a.employee_id = e.id
       LEFT JOIN departments d ON e.department_id = d.id
       WHERE ${where}
       ORDER BY a.date DESC, e.first_name ASC`,
      params
    );
    return successResponse(res, rows);
  } catch (err) {
    return errorResponse(res, 'Failed to generate attendance report');
  }
}

export async function getLeaveReport(req: Request, res: Response) {
  try {
    const { from_date, to_date, employee_id, department_id, status, leave_type_id } = req.query;
    let where = '1=1';
    const params = [];
    if (from_date) { where += ` AND lr.start_date >= ${sqlArg(params, from_date)}`; }
    if (to_date) { where += ` AND lr.end_date <= ${sqlArg(params, to_date)}`; }
    if (employee_id) { where += ` AND lr.employee_id = ${sqlArg(params, employee_id)}`; }
    if (department_id) { where += ` AND e.department_id = ${sqlArg(params, department_id)}`; }
    if (status) { where += ` AND lr.status = ${sqlArg(params, status)}`; }
    if (leave_type_id) { where += ` AND lr.leave_type_id = ${sqlArg(params, leave_type_id)}`; }

    const rows = await db.query(
      `SELECT e.employee_code, CONCAT(e.first_name,' ',e.last_name) as employee_name,
              d.name as department, lt.name as leave_type, lr.start_date, lr.end_date,
              lr.days, lr.status, lr.reason, lr.created_at
       FROM leave_requests lr
       JOIN employees e ON lr.employee_id = e.id
       JOIN leave_types lt ON lr.leave_type_id = lt.id
       LEFT JOIN departments d ON e.department_id = d.id
       WHERE ${where}
       ORDER BY lr.created_at DESC`,
      params
    );
    return successResponse(res, rows);
  } catch (err) {
    return errorResponse(res, 'Failed to generate leave report');
  }
}

export async function getPayrollReport(req: Request, res: Response) {
  try {
    const { month, year, employee_id, department_id, status } = req.query;
    let where = '1=1';
    const params = [];
    if (month) { where += ` AND p.month = ${sqlArg(params, month)}`; }
    if (year) { where += ` AND p.year = ${sqlArg(params, year)}`; }
    if (employee_id) { where += ` AND p.employee_id = ${sqlArg(params, employee_id)}`; }
    if (department_id) { where += ` AND e.department_id = ${sqlArg(params, department_id)}`; }
    if (status) { where += ` AND p.status = ${sqlArg(params, status)}`; }

    const rows = await db.query(
      `SELECT e.employee_code, CONCAT(e.first_name,' ',e.last_name) as employee_name,
              d.name as department, p.month, p.year, p.basic, p.hra, p.allowances, p.bonus,
              p.gross_salary, p.tax, p.deductions, p.net_salary, p.status, p.paid_on
       FROM payroll p
       JOIN employees e ON p.employee_id = e.id
       LEFT JOIN departments d ON e.department_id = d.id
       WHERE ${where}
       ORDER BY p.year DESC, p.month DESC, e.first_name ASC`,
      params
    );
    return successResponse(res, rows);
  } catch (err) {
    return errorResponse(res, 'Failed to generate payroll report');
  }
}
