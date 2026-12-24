import type { Request, Response } from 'express';
import { db } from '../config/db.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { logAudit } from '../utils/audit.js';

export async function getDepartments(req: Request, res: Response) {
  try {
    const rows = await db.query(
      `SELECT d.*, u.name as head_name,
              (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id AND e.status = 'active') AS employee_count
       FROM departments d
       LEFT JOIN users u ON d.head_id = u.id
       ORDER BY d.name ASC`
    );
    return successResponse(res, rows);
  } catch (err) {
    return errorResponse(res, 'Failed to fetch departments');
  }
}

export async function getDepartment(req: Request, res: Response) {
  try {
    const rows = await db.query(
      `SELECT d.*, u.name as head_name FROM departments d LEFT JOIN users u ON d.head_id = u.id WHERE d.id = $1`,
      [req.params.id]
    );
    if (rows.length === 0) return errorResponse(res, 'Department not found', 404);
    return successResponse(res, rows[0]);
  } catch (err) {
    return errorResponse(res, 'Failed to fetch department');
  }
}

function isHrOrSuperAdmin(req: Request): boolean {
  const role = (req.user?.role || '').toLowerCase();
  return !!req.user?.isSuperAdmin || role === 'super_admin' || role === 'hr';
}

export async function createDepartment(req: Request, res: Response) {
  try {
    if (!isHrOrSuperAdmin(req)) {
      return errorResponse(res, 'Only HR and Super Admin can add departments', 403);
    }
    const name = String(req.body?.name || '').trim();
    const { description, head_id } = req.body;
    if (!name) return errorResponse(res, 'Department name is required', 400);

    const existing = await db.query('SELECT id FROM departments WHERE LOWER(TRIM(name)) = LOWER(TRIM($1))', [name]);
    if (existing.length > 0) return errorResponse(res, 'Department name already exists', 409);

    const result = await db.query(
      'INSERT INTO departments (name, description, head_id) VALUES ($1,$2,$3) RETURNING *',
      [name, description || null, head_id || null]
    );
    await logAudit(req.user.id, 'CREATE', 'departments', result[0].id, `Created department ${name}`, req.ip);
    return successResponse(res, result[0], 'Department created successfully', 201);
  } catch (err) {
    return errorResponse(res, 'Failed to create department');
  }
}

export async function updateDepartment(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : '';
    const { description, head_id, status } = req.body;

    const existing = await db.query('SELECT id FROM departments WHERE id = $1', [id]);
    if (existing.length === 0) return errorResponse(res, 'Department not found', 404);
    if (!name) return errorResponse(res, 'Department name is required', 400);

    // Case-insensitive name uniqueness check (excluding current)
    const dup = await db.query('SELECT id FROM departments WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) AND id != $2', [name, id]);
    if (dup.length > 0) return errorResponse(res, 'Department name already exists', 409);

    await db.query(
      'UPDATE departments SET name=$1, description=$2, head_id=$3, status=$4 WHERE id=$5',
      [name, description || null, head_id || null, status || 'active', id]
    );
    await logAudit(req.user.id, 'UPDATE', 'departments', parseInt(String(id), 10), `Updated department ${name}`, req.ip);
    return successResponse(res, null, 'Department updated successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to update department');
  }
}

export async function deleteDepartment(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const [{ count }] = await db.query(
      "SELECT COUNT(*) as count FROM employees WHERE department_id = $1 AND status = 'active'", [id]
    );
    if (count > 0) return errorResponse(res, 'Cannot delete department with active employees', 400);

    await db.query('DELETE FROM departments WHERE id = $1', [id]);
    await logAudit(req.user.id, 'DELETE', 'departments', parseInt(String(id), 10), `Deleted department #${id}`, req.ip);
    return successResponse(res, null, 'Department deleted successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to delete department');
  }
}

export async function toggleDepartmentStatus(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const rows = await db.query('SELECT id, status FROM departments WHERE id = $1', [id]);
    if (rows.length === 0) return errorResponse(res, 'Department not found', 404);

    const newStatus = rows[0].status === 'active' ? 'inactive' : 'active';
    await db.query('UPDATE departments SET status = $1 WHERE id = $2', [newStatus, id]);
    return successResponse(res, { status: newStatus }, `Department ${newStatus}`);
  } catch (err) {
    return errorResponse(res, 'Failed to update status');
  }
}
