import type { Request, Response } from 'express';
import { db, sqlArg } from '../config/db.js';
import { successResponse, errorResponse, paginatedResponse } from '../utils/response.js';
import { sendSafePhoto } from '../utils/safePhoto.js';
import { getPagination, buildPaginationMeta } from '../utils/pagination.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../utils/notification.js';
import { syncEmployeeBalances } from './policy.controller.js';
import bcrypt from 'bcrypt';

export async function getEmployees(req: Request, res: Response) {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { search, department_id, designation_id, status, sort = 'e.created_at', order = 'DESC' } = req.query;

    let where = '1=1';
    const params = [];

    if (search) {
      const s = `%${search}%`;
      where += ` AND (e.first_name LIKE ${sqlArg(params, s)} OR e.last_name LIKE ${sqlArg(params, s)} OR e.email LIKE ${sqlArg(params, s)} OR e.employee_code LIKE ${sqlArg(params, s)} OR e.phone LIKE ${sqlArg(params, s)})`;
    }
    if (department_id) { where += ` AND e.department_id = ${sqlArg(params, department_id)}`; }
    if (designation_id) { where += ` AND e.designation_id = ${sqlArg(params, designation_id)}`; }
    if (status) { where += ` AND e.status = ${sqlArg(params, status)}`; }

    // For manager or employee roles, scope results
    const userRole = (req.user.role || '').toLowerCase();
    if (userRole === 'manager') {
      const mgr = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (mgr.length > 0) {
        where += ` AND e.manager_id = ${sqlArg(params, mgr[0].id)}`;
      }
    } else if (userRole === 'employee') {
      where += ` AND e.user_id = ${sqlArg(params, req.user.id)}`;
    }

    const allowedSorts = ['e.created_at', 'e.first_name', 'e.last_name', 'e.joining_date', 'e.salary', 'e.employee_code'];
    const sortStr = String(sort ?? 'e.created_at');
    const safeSort = allowedSorts.includes(sortStr) ? sortStr : 'e.created_at';
    const safeOrder = String(order ?? 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const [{ total }] = await db.query(`SELECT COUNT(*) as total FROM employees e WHERE ${where}`, params);

    const employees = await db.query(
      `SELECT e.id, e.employee_code, e.first_name, e.last_name, e.email, e.phone,
              e.department_id, d.name as department_name,
              e.designation_id, des.name as designation_name,
              e.manager_id, CONCAT(m.first_name, ' ', m.last_name) as manager_name,
              e.joining_date, e.employment_type, e.status, e.profile_photo, e.created_at
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       LEFT JOIN employees m ON e.manager_id = m.id
       WHERE ${where}
       ORDER BY ${safeSort} ${safeOrder}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    return paginatedResponse(res, employees, buildPaginationMeta(total, page, limit));
  } catch (err) {
    console.error('Get employees error:', err);
    return errorResponse(res, 'Failed to fetch employees');
  }
}

export async function getEmployee(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const userRole = (req.user.role || '').toLowerCase();

    if (userRole === 'manager') {
      const mgr = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (mgr.length > 0) {
        const teamCheck = await db.query('SELECT id FROM employees WHERE id = $1 AND (manager_id = $2 OR id = $3)', [id, mgr[0].id, mgr[0].id]);
        if (teamCheck.length === 0) {
          return errorResponse(res, "You don't have permission to view this employee profile.", 403);
        }
      }
    } else if (userRole === 'employee') {
      const emp = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (emp.length === 0 || emp[0].id !== parseInt(String(id), 10)) {
        return errorResponse(res, "You don't have permission to view this employee profile.", 403);
      }
    }

    const rows = await db.query(
      `SELECT e.*, d.name as department_name, des.name as designation_name,
              CONCAT(m.first_name,' ',m.last_name) as manager_name,
              u.email as user_email, u.role
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       LEFT JOIN employees m ON e.manager_id = m.id
       LEFT JOIN users u ON e.user_id = u.id
       WHERE e.id = $1`, [id]
    );
    if (rows.length === 0) return errorResponse(res, 'Employee not found', 404);
    return successResponse(res, rows[0]);
  } catch (err) {
    console.error('Get employee error:', err);
    return errorResponse(res, 'Failed to fetch employee');
  }
}

export async function getEmployeeProfile(req: Request, res: Response) {
  try {
    const rows = await db.query(
      `SELECT e.*, d.name as department_name, des.name as designation_name,
              CONCAT(m.first_name,' ',m.last_name) as manager_name
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       LEFT JOIN employees m ON e.manager_id = m.id
       WHERE e.user_id = $1`, [req.user.id]
    );
    if (rows.length === 0) return errorResponse(res, 'Employee profile not found', 404);
    return successResponse(res, rows[0]);
  } catch (err) {
    return errorResponse(res, 'Failed to fetch profile');
  }
}

export async function createEmployee(req: Request, res: Response) {
  try {
    const {
      first_name, last_name, email, phone, dob, gender, address, city, state,
      department_id, designation_id, manager_id, joining_date, employment_type,
      salary, bank_account, bank_name, ifsc_code, emergency_contact, status = 'active',
      password
    } = req.body;

    if (!first_name || !last_name || !email) {
      return errorResponse(res, 'First name, last name and email are required', 400);
    }

    // Check email uniqueness
    const existing = await db.query('SELECT id FROM employees WHERE email = $1', [email]);
    if (existing.length > 0) return errorResponse(res, 'Email already exists', 409);

    // Validate manager if specified
    if (manager_id) {
      const validMgr = await db.query(
        `SELECT e.id FROM employees e JOIN users u ON e.user_id = u.id WHERE e.id = $1 AND LOWER(u.role) = 'manager' AND e.status = 'active'`,
        [manager_id]
      );
      if (validMgr.length === 0) {
        return errorResponse(res, 'Selected manager is invalid, inactive, or does not have the Manager role.', 400);
      }
    }

    // Generate employee code
    const [{ maxCode }] = await db.query(`SELECT MAX(CAST(SUBSTRING(employee_code FROM 4) AS INTEGER)) AS "maxCode" FROM employees WHERE employee_code LIKE 'EMP%'`);
    const empCode = `EMP${String((maxCode || 0) + 1).padStart(3, '0')}`;

    // Create user account
    const hashedPw = await bcrypt.hash(password || 'Emp@123', 10);
    const userResult = await db.query(
      'INSERT INTO users (name, email, password, role, is_active) VALUES ($1,$2,$3,$4,1) RETURNING id',
      [`${first_name} ${last_name}`, email, hashedPw, 'employee']
    );
    const userId = userResult[0].id;

    // Create employee
    const empResult = await db.query(
      `INSERT INTO employees (user_id, employee_code, first_name, last_name, email, phone, dob, gender, address, city, state,
        department_id, designation_id, manager_id, joining_date, employment_type, salary, bank_account, bank_name, ifsc_code, emergency_contact, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING id`,
      [userId, empCode, first_name, last_name, email, phone||null, dob||null, gender||null, address||null, city||null, state||null,
       department_id||null, designation_id||null, manager_id||null, joining_date||null, employment_type||'full_time',
       salary||0, bank_account||null, bank_name||null, ifsc_code||null, emergency_contact||null, status]
    );
    const empId = empResult[0].id;

    // Initialize leave balances based on highest priority active leave policy
    const year = new Date().getFullYear();
    await syncEmployeeBalances(empId, year);

    await createNotification(userId, 'Welcome to EMS', 'Your employee account has been created. Welcome aboard!', 'info');
    await logAudit(req.user.id, 'CREATE', 'employees', empId, `Created employee ${first_name} ${last_name} (${empCode})`, req.ip);

    return successResponse(res, { id: empId, employee_code: empCode }, 'Employee created successfully', 201);
  } catch (err) {
    console.error('Create employee error:', err);
    return errorResponse(res, 'Failed to create employee');
  }
}

export async function updateEmployee(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const {
      first_name, last_name, phone, dob, gender, address, city, state,
      department_id, designation_id, manager_id, joining_date, employment_type,
      salary, bank_account, bank_name, ifsc_code, emergency_contact, status
    } = req.body;

    const existing = await db.query('SELECT id, user_id, first_name, last_name FROM employees WHERE id = $1', [id]);
    if (existing.length === 0) return errorResponse(res, 'Employee not found', 404);

    if (manager_id) {
      const validMgr = await db.query(
        `SELECT e.id FROM employees e JOIN users u ON e.user_id = u.id WHERE e.id = $1 AND LOWER(u.role) = 'manager' AND e.status = 'active'`,
        [manager_id]
      );
      if (validMgr.length === 0) {
        return errorResponse(res, 'Selected manager is invalid, inactive, or does not have the Manager role.', 400);
      }
    }

    await db.query(
      `UPDATE employees SET first_name=$1, last_name=$2, phone=$3, dob=$4, gender=$5, address=$6, city=$7, state=$8,
        department_id=$9, designation_id=$10, manager_id=$11, joining_date=$12, employment_type=$13,
        salary=$14, bank_account=$15, bank_name=$16, ifsc_code=$17, emergency_contact=$18, status=$19
       WHERE id = $20`,
      [first_name, last_name, phone||null, dob||null, gender||null, address||null, city||null, state||null,
       department_id||null, designation_id||null, manager_id||null, joining_date||null, employment_type||'full_time',
       salary||0, bank_account||null, bank_name||null, ifsc_code||null, emergency_contact||null, status||'active', id]
    );

    // Update user name too
    if (existing[0].user_id) {
      await db.query('UPDATE users SET name = $1 WHERE id = $2', [`${first_name} ${last_name}`, existing[0].user_id]);
    }

    await logAudit(req.user.id, 'UPDATE', 'employees', parseInt(String(id), 10), `Updated employee ${first_name} ${last_name}`, req.ip);
    return successResponse(res, null, 'Employee updated successfully');
  } catch (err) {
    console.error('Update employee error:', err);
    return errorResponse(res, 'Failed to update employee');
  }
}

export async function deleteEmployee(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const existing = await db.query('SELECT id, first_name, last_name FROM employees WHERE id = $1', [id]);
    if (existing.length === 0) return errorResponse(res, 'Employee not found', 404);

    // Soft delete - just deactivate
    await db.query("UPDATE employees SET status = 'inactive' WHERE id = $1", [id]);
    await logAudit(req.user.id, 'DELETE', 'employees', parseInt(String(id), 10), `Deactivated employee ${existing[0].first_name} ${existing[0].last_name}`, req.ip);
    return successResponse(res, null, 'Employee deactivated successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to delete employee');
  }
}

export async function toggleEmployeeStatus(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const rows = await db.query('SELECT id, status, first_name, last_name FROM employees WHERE id = $1', [id]);
    if (rows.length === 0) return errorResponse(res, 'Employee not found', 404);

    const newStatus = rows[0].status === 'active' ? 'inactive' : 'active';
    await db.query('UPDATE employees SET status = $1 WHERE id = $2', [newStatus, id]);
    await logAudit(req.user.id, 'UPDATE', 'employees', parseInt(String(id), 10), `Set employee ${rows[0].first_name} ${rows[0].last_name} status to ${newStatus}`, req.ip);
    return successResponse(res, { status: newStatus }, `Employee ${newStatus === 'active' ? 'activated' : 'deactivated'} successfully`);
  } catch (err) {
    return errorResponse(res, 'Failed to toggle status');
  }
}

export async function getEmployeePhoto(req: Request, res: Response) {
  try {
    const rawId = String(req.params.id || '').trim();
    if (!/^\d+$/.test(rawId)) {
      return errorResponse(res, 'Invalid employee ID', 400);
    }

    const empRows = await db.query(
      'SELECT id, user_id, manager_id, profile_photo FROM employees WHERE id = $1',
      [rawId]
    );
    if (empRows.length === 0) {
      return errorResponse(res, 'Employee not found', 404);
    }

    const target = empRows[0];
    const userRole = (req.user?.role || '').toLowerCase();
    const isPrivileged = !!req.user?.isSuperAdmin || ['super_admin', 'admin', 'hr'].includes(userRole);
    const isSelf = target.user_id !== null && Number(target.user_id) === Number(req.user.id);

    let allowed = isPrivileged || isSelf;
    if (!allowed && userRole === 'manager') {
      const mgrRows = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (mgrRows.length > 0 && Number(target.manager_id) === Number(mgrRows[0].id)) {
        allowed = true;
      }
    }

    if (!allowed) {
      return errorResponse(res, "You don't have permission to view this employee's photo", 403);
    }

    if (!target.profile_photo) {
      return errorResponse(res, 'Employee photo not found', 404);
    }

    const sent = sendSafePhoto(res, target.profile_photo);
    if (!sent) {
      return errorResponse(res, 'Employee photo not available', 404);
    }
    return;
  } catch (err) {
    console.error('Get employee photo error:', err);
    return errorResponse(res, 'Failed to load employee photo');
  }
}

export async function uploadProfilePhoto(req: Request, res: Response) {
  try {
    const { id } = req.params;
    if (!req.file) return errorResponse(res, 'No file uploaded', 400);

    const photoPath = `/uploads/photos/${req.file.filename}`;
    await db.query('UPDATE employees SET profile_photo = $1 WHERE id = $2', [photoPath, id]);
    return successResponse(res, { profile_photo: photoPath }, 'Photo uploaded successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to upload photo');
  }
}
