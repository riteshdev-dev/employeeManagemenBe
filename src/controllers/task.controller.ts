import type { Request, Response } from 'express';
import { db, sqlArg } from '../config/db.js';
import { successResponse, errorResponse, paginatedResponse } from '../utils/response.js';
import { getPagination, buildPaginationMeta } from '../utils/pagination.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../utils/notification.js';

export async function getTasks(req: Request, res: Response) {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { status, priority, department_id, assigned_to } = req.query;

    let where = '1=1';
    const params = [];

    if (status) { where += ` AND t.status = ${sqlArg(params, status)}`; }
    if (priority) { where += ` AND t.priority = ${sqlArg(params, priority)}`; }
    if (department_id) { where += ` AND t.department_id = ${sqlArg(params, department_id)}`; }
    if (assigned_to) { where += ` AND t.assigned_to = ${sqlArg(params, assigned_to)}`; }

    const userRole = (req.user.role || '').toLowerCase();
    if (userRole === 'employee') {
      const emp = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (emp.length > 0) {
        where += ` AND t.assigned_to = ${sqlArg(params, emp[0].id)}`;
      } else {
        where += ' AND 1=0';
      }
    } else if (userRole === 'manager') {
      // Manager sees tasks they created OR tasks for their team
      const mgr = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (mgr.length > 0) {
        where += ` AND (t.created_by = ${sqlArg(params, req.user.id)} OR e.manager_id = ${sqlArg(params, mgr[0].id)} OR t.assigned_to = ${sqlArg(params, mgr[0].id)})`;
      } else {
        where += ` AND t.created_by = ${sqlArg(params, req.user.id)}`;
      }
    }

    const [{ total }] = await db.query(
      `SELECT COUNT(*) as total FROM tasks t LEFT JOIN employees e ON t.assigned_to = e.id WHERE ${where}`, params
    );

    const rows = await db.query(
      `SELECT t.*, CONCAT(e.first_name,' ',e.last_name) as assigned_name,
              CONCAT(cb.first_name,' ',cb.last_name) as completed_by_name,
              d.name as department_name, u.name as creator_name
       FROM tasks t
       LEFT JOIN employees e ON t.assigned_to = e.id
       LEFT JOIN employees cb ON t.completed_by = cb.id
       LEFT JOIN departments d ON t.department_id = d.id
       LEFT JOIN users u ON t.created_by = u.id
       WHERE ${where}
       ORDER BY t.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );

    return paginatedResponse(res, rows, buildPaginationMeta(total, page, limit));
  } catch (err) {
    return errorResponse(res, 'Failed to fetch tasks');
  }
}

export async function getTask(req: Request, res: Response) {
  try {
    const rows = await db.query(
      `SELECT t.*, CONCAT(e.first_name,' ',e.last_name) as assigned_name,
              CONCAT(cb.first_name,' ',cb.last_name) as completed_by_name,
              d.name as department_name, u.name as creator_name
       FROM tasks t
       LEFT JOIN employees e ON t.assigned_to = e.id
       LEFT JOIN employees cb ON t.completed_by = cb.id
       LEFT JOIN departments d ON t.department_id = d.id
       LEFT JOIN users u ON t.created_by = u.id
       WHERE t.id = $1`, [req.params.id]
    );
    if (rows.length === 0) return errorResponse(res, 'Task not found', 404);
    return successResponse(res, rows[0]);
  } catch (err) {
    return errorResponse(res, 'Failed to fetch task');
  }
}

export async function createTask(req: Request, res: Response) {
  try {
    const { title, description, assigned_to, department_id, priority, status, start_date, due_date } = req.body;
    if (!title) return errorResponse(res, 'Task title is required', 400);

    const userRole = (req.user.role || '').toLowerCase();
    if (userRole === 'manager' && assigned_to) {
      const mgr = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (mgr.length > 0) {
        const targetEmp = await db.query('SELECT id FROM employees WHERE id = $1 AND manager_id = $2', [assigned_to, mgr[0].id]);
        if (targetEmp.length === 0) {
          return errorResponse(res, 'You can only assign tasks to employees in your own team.', 403);
        }
      }
    } else if (userRole === 'employee') {
      return errorResponse(res, "Employees are not authorized to create or assign tasks.", 403);
    }

    const result = await db.query(
      'INSERT INTO tasks (title, description, assigned_to, department_id, created_by, priority, status, start_date, due_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [title, description||null, assigned_to||null, department_id||null, req.user.id, priority||'medium', status||'todo', start_date||null, due_date||null]
    );

    // Notify assigned employee
    if (assigned_to) {
      const emp = await db.query('SELECT user_id FROM employees WHERE id = $1', [assigned_to]);
      if (emp.length > 0 && emp[0].user_id) {
        const creatorName = (req.user as { name?: string } | undefined)?.name || 'Manager';
        await createNotification(
          emp[0].user_id,
          'New Task Assigned',
          `${creatorName} assigned you a new task: "${title}".`,
          'task',
          result[0].id
        );
      }
    }

    await logAudit(req.user.id, 'CREATE', 'tasks', result[0].id, `Created task "${title}"`, req.ip);
    return successResponse(res, { id: result[0].id }, 'Task created successfully', 201);
  } catch (err) {
    return errorResponse(res, 'Failed to create task');
  }
}

export async function updateTaskStatus(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const { status, completion_note } = req.body;
    const allowedStatuses = ['todo', 'in_progress', 'review', 'completed'];
    const nextStatus = String(status || '').toLowerCase();
    if (!allowedStatuses.includes(nextStatus)) {
      return errorResponse(res, 'Invalid task status', 400);
    }

    const userRole = (req.user.role || '').toLowerCase();
    const empRows = await db.query('SELECT id, first_name, last_name FROM employees WHERE user_id = $1', [req.user.id]);
    const currentEmpId = empRows[0]?.id ?? null;

    const conn = await db.getConnection();
    try {
      await conn.query('BEGIN');

      const existingRows = await conn.query('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [id]);
      if (existingRows.length === 0) {
        await conn.query('ROLLBACK');
        return errorResponse(res, 'Task not found', 404);
      }
      const task = existingRows[0];

      // Employees can ONLY update/complete tasks assigned to them
      if (userRole === 'employee') {
        if (!currentEmpId || Number(task.assigned_to) !== Number(currentEmpId)) {
          await conn.query('ROLLBACK');
          return errorResponse(res, 'You can only update tasks assigned to you', 403);
        }
      }

      // Prevent duplicate completion requests
      if (nextStatus === 'completed' && task.status === 'completed') {
        await conn.query('COMMIT');
        const fullRows = await db.query(
          `SELECT t.*, CONCAT(cb.first_name,' ',cb.last_name) as completed_by_name
           FROM tasks t LEFT JOIN employees cb ON t.completed_by = cb.id WHERE t.id = $1`,
          [id]
        );
        return successResponse(res, { ...fullRows[0], already_completed: true }, 'Task is already marked as done');
      }

      const trimmedNote = completion_note !== undefined && completion_note !== null
        ? String(completion_note).trim() || null
        : null;

      let updatedRows;
      if (nextStatus === 'completed') {
        const completedAt = new Date().toISOString();
        updatedRows = await conn.query(
          `UPDATE tasks
           SET status = 'completed',
               completion_note = $1,
               completed_at = $2,
               completed_by = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $4
           RETURNING *`,
          [trimmedNote, completedAt, currentEmpId, id]
        );
      } else {
        updatedRows = await conn.query(
          `UPDATE tasks
           SET status = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2
           RETURNING *`,
          [nextStatus, id]
        );
      }

      await conn.query('COMMIT');

      // Attach completed_by_name for immediate UI update
      const completedByName = nextStatus === 'completed' && empRows[0]
        ? `${empRows[0].first_name} ${empRows[0].last_name}`
        : null;

      await logAudit(
        req.user.id,
        nextStatus === 'completed' ? 'COMPLETE' : 'UPDATE_STATUS',
        'tasks',
        parseInt(String(id), 10),
        nextStatus === 'completed'
          ? `Completed task #${id}${trimmedNote ? ` — Note: ${trimmedNote}` : ''}`
          : `Updated task #${id} status to ${nextStatus}`,
        req.ip
      );

      // Notify task creator when assigned employee marks task as done
      if (nextStatus === 'completed' && task.created_by && Number(task.created_by) !== Number(req.user.id)) {
        const noteText = trimmedNote ? ` Note: "${trimmedNote}"` : '';
        await createNotification(
          task.created_by,
          'Task Completed',
          `"${task.title}" was marked as Done${completedByName ? ` by ${completedByName}` : ''}.${noteText}`,
          'task',
          parseInt(String(id), 10)
        );
      }

      return successResponse(
        res,
        {
          ...updatedRows[0],
          ...(completedByName ? { completed_by_name: completedByName } : {})
        },
        nextStatus === 'completed' ? 'Task marked as done' : 'Task status updated'
      );
    } catch (txErr) {
      await conn.query('ROLLBACK');
      throw txErr;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error('Update task status error:', err);
    return errorResponse(res, 'Failed to update task status');
  }
}

export async function updateTask(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const existing = await db.query('SELECT id, assigned_to, created_by, status FROM tasks WHERE id = $1', [id]);
    if (existing.length === 0) return errorResponse(res, 'Task not found', 404);

    // Employees can only update status (delegates to updateTaskStatus for ownership + note persistence)
    if ((req.user.role || '').toLowerCase() === 'employee') {
      return updateTaskStatus(req, res);
    }

    const { title, description, assigned_to, department_id, priority, status, start_date, due_date, completion_note } = req.body;
    const nextStatus = status || existing[0].status || 'todo';

    if (nextStatus === 'completed' && existing[0].status !== 'completed') {
      const empRows = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      const completedBy = empRows[0]?.id ?? null;
      await db.query(
        `UPDATE tasks
         SET title=$1, description=$2, assigned_to=$3, department_id=$4, priority=$5, status=$6,
             start_date=$7, due_date=$8, completion_note=$9, completed_at=$10, completed_by=$11, updated_at=CURRENT_TIMESTAMP
         WHERE id=$12`,
        [
          title, description || null, assigned_to || null, department_id || null,
          priority || 'medium', nextStatus, start_date || null, due_date || null,
          completion_note ? String(completion_note).trim() : null,
          new Date().toISOString(), completedBy, id
        ]
      );
    } else {
      await db.query(
        `UPDATE tasks
         SET title=$1, description=$2, assigned_to=$3, department_id=$4, priority=$5, status=$6,
             start_date=$7, due_date=$8, updated_at=CURRENT_TIMESTAMP
         WHERE id=$9`,
        [title, description || null, assigned_to || null, department_id || null, priority || 'medium', nextStatus, start_date || null, due_date || null, id]
      );
    }

    await logAudit(req.user.id, 'UPDATE', 'tasks', parseInt(String(id), 10), `Updated task #${id}`, req.ip);
    return successResponse(res, null, 'Task updated successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to update task');
  }
}

export async function deleteTask(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const rows = await db.query('SELECT id FROM tasks WHERE id = $1', [id]);
    if (rows.length === 0) return errorResponse(res, 'Task not found', 404);

    await db.query('DELETE FROM tasks WHERE id = $1', [id]);
    await logAudit(req.user.id, 'DELETE', 'tasks', parseInt(String(id), 10), `Deleted task #${id}`, req.ip);
    return successResponse(res, null, 'Task deleted');
  } catch (err) {
    return errorResponse(res, 'Failed to delete task');
  }
}

export async function getTaskStats(req: Request, res: Response) {
  try {
    let where = '1=1';
    const params = [];

    if (req.user.role === 'employee') {
      const emp = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
      if (emp.length > 0) { where += ` AND assigned_to = ${sqlArg(params, emp[0].id)}`; }
    } else if (req.user.role === 'manager') {
      where += ` AND created_by = ${sqlArg(params, req.user.id)}`;
    }

    const today = new Date().toISOString().split('T')[0];
    const [stats] = await db.query(
      `SELECT
        SUM(CASE WHEN status = 'todo' THEN 1 ELSE 0 END) as todo,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END) as review,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status != 'completed' AND due_date < $1 THEN 1 ELSE 0 END) as overdue
       FROM tasks WHERE ${where}`,
      [...params, today]
    );

    return successResponse(res, stats);
  } catch (err) {
    return errorResponse(res, 'Failed to get task stats');
  }
}
