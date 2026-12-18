import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { db } from '../config/db.js';
import { generateToken } from '../utils/jwt.js';

export async function register(req: Request, res: Response) {
  try {
    const { name, email, password, confirmPassword, role } = req.body;

    // Validate required fields
    if (!name || !email || !password) {
      return res.status(400).json({
        message: 'Name, email and password are required'
      });
    }

    if (confirmPassword && password !== confirmPassword) {
      return res.status(400).json({
        message: 'Passwords do not match'
      });
    }

    // Check existing email
    const existingUser = await db.query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.length > 0) {
      return res.status(409).json({
        message: 'Email already registered'
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    const userRole = ['admin', 'hr', 'manager', 'employee'].includes(role) ? role : 'admin';

    const conn = await db.getConnection();
    let userId = 0;
    try {
      await conn.query('BEGIN');
      const result = await conn.query(
        `INSERT INTO users (name, email, password, role, role_id, is_active)
         VALUES ($1, $2, $3, $4::varchar, (SELECT id FROM app_roles WHERE slug = $4::varchar), 1) RETURNING id`,
        [name, email, hashedPassword, userRole]
      );
      userId = result[0].id;

      const existingEmp = await conn.query('SELECT id FROM employees WHERE email = $1', [email]);
      if (existingEmp.length === 0) {
        const nameParts = name.trim().split(' ');
        const firstName = nameParts[0] || 'User';
        const lastName = nameParts.slice(1).join(' ') || 'Employee';

        const [{ maxCode }] = await conn.query(`SELECT MAX(CAST(SUBSTRING(employee_code FROM 4) AS INTEGER)) AS "maxCode" FROM employees WHERE employee_code LIKE 'EMP%'`);
        const empCode = `EMP${String((Number(maxCode) || 0) + 1).padStart(3, '0')}`;

        await conn.query(
          `INSERT INTO employees (user_id, employee_code, first_name, last_name, email, status, joining_date)
           VALUES ($1, $2, $3, $4, $5, 'active', CURRENT_DATE) RETURNING id`,
          [userId, empCode, firstName, lastName, email]
        );
      } else {
        await conn.query('UPDATE employees SET user_id = $1 WHERE email = $2', [userId, email]);
      }
      await conn.query('COMMIT');
    } catch (error) {
      await conn.query('ROLLBACK');
      throw error;
    } finally {
      conn.release();
    }

    // Also update existing user if registering with user email
    return res.status(201).json({
      message: 'User registered successfully',
      userId
    });

  } catch (error) {
    console.error('Register error:', error);
    return res.status(500).json({
      message: 'Internal server error'
    });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: 'Email and password are required'
      });
    }

    const users = await db.query(
      `SELECT u.id, u.name, u.email, u.password, u.role, u.role_id, u.is_active,
              r.slug AS role_slug, r.id AS resolved_role_id, r.is_super_admin
       FROM users u
       LEFT JOIN app_roles r ON r.id = COALESCE(
         u.role_id,
         (SELECT id FROM app_roles ar WHERE ar.slug = u.role LIMIT 1)
       )
       WHERE u.email = $1`,
      [email]
    );

    if (users.length === 0) {
      return res.status(401).json({
        message: 'Invalid email or password'
      });
    }

    const user = users[0];

    // Check account status
    if (user.is_active !== 1) {
      return res.status(403).json({
        message: 'Your account is inactive'
      });
    }

    // Check password
    const passwordMatch = await bcrypt.compare(
      password,
      user.password
    );

    if (!passwordMatch) {
      return res.status(401).json({
        message: 'Invalid email or password'
      });
    }

    const roleSlug = (user.role_slug || user.role || 'employee').toLowerCase();
    const roleId = user.resolved_role_id ?? user.role_id ?? undefined;
    const isSuperAdmin = !!user.is_super_admin;

    if (roleId && !user.role_id) {
      await db.query('UPDATE users SET role_id = $1, role = $2 WHERE id = $3', [roleId, roleSlug, user.id]);
    }

    const token = generateToken({
      id: user.id,
      email: user.email,
      role: roleSlug,
      roleId,
      isSuperAdmin
    });

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: roleSlug,
        roleId,
        isSuperAdmin
      }
    });

  } catch (error) {
    console.log('rrrrr', error)
    console.error('Login error:', error);
    return res.status(500).json({
      message: 'Internal server error'
    });
  }
}

export async function getManagers(req: Request, res: Response) {
  try {
    const rows = await db.query(
      `SELECT e.id, e.user_id, CONCAT(e.first_name, ' ', e.last_name) as name, e.email, u.role
       FROM employees e
       JOIN users u ON e.user_id = u.id
       WHERE LOWER(u.role) = 'manager' AND e.status = 'active'
       ORDER BY e.first_name ASC`
    );
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    console.error('Get managers error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch managers' });
  }
}