import type { Request, Response } from 'express';
import { db } from '../config/db.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { sendSafePhoto } from '../utils/safePhoto.js';
import bcrypt from 'bcrypt';

export async function getMe(req: Request, res: Response) {
  try {
    const userRows = await db.query(
      'SELECT id, name, email, role, is_active, profile_photo, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (userRows.length === 0) return errorResponse(res, 'User not found', 404);

    const empRows = await db.query(
      `SELECT e.*, d.name as department_name, des.name as designation_name,
              CONCAT(m.first_name, ' ', m.last_name) as manager_name
       FROM employees e
       LEFT JOIN departments d ON e.department_id = d.id
       LEFT JOIN designations des ON e.designation_id = des.id
       LEFT JOIN employees m ON e.manager_id = m.id
       WHERE e.user_id = $1`, [req.user.id]
    );

    const user = userRows[0];
    const employee = empRows[0] || null;
    const profilePhoto = user.profile_photo || employee?.profile_photo || null;

    return successResponse(res, {
      user: { ...user, profile_photo: profilePhoto },
      employee: employee ? { ...employee, profile_photo: profilePhoto } : null
    });
  } catch (err) {
    return errorResponse(res, 'Failed to fetch profile');
  }
}

export async function updateProfile(req: Request, res: Response) {
  try {
    const { name, phone, address, city, state, emergency_contact } = req.body;
    const cleanName = String(name || '').trim();
    if (!cleanName) return errorResponse(res, 'Full name is required', 400);

    await db.query('UPDATE users SET name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [cleanName, req.user.id]);

    const empRows = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
    if (empRows.length > 0) {
      await db.query(
        'UPDATE employees SET phone=$1, address=$2, city=$3, state=$4, emergency_contact=$5, updated_at=CURRENT_TIMESTAMP WHERE user_id=$6',
        [phone || null, address || null, city || null, state || null, emergency_contact || null, req.user.id]
      );
    }

    return successResponse(res, null, 'Profile updated successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to update profile');
  }
}

export async function getMyProfilePhoto(req: Request, res: Response) {
  try {
    const userRows = await db.query('SELECT profile_photo FROM users WHERE id = $1', [req.user.id]);
    const empRows = await db.query('SELECT profile_photo FROM employees WHERE user_id = $1', [req.user.id]);
    const storedPath = userRows[0]?.profile_photo || empRows[0]?.profile_photo || null;

    if (!storedPath) {
      return errorResponse(res, 'Profile photo not found', 404);
    }

    const sent = sendSafePhoto(res, storedPath);
    if (!sent) {
      return errorResponse(res, 'Profile photo not available', 404);
    }
    return;
  } catch (err) {
    console.error('Get my profile photo error:', err);
    return errorResponse(res, 'Failed to load profile photo');
  }
}

export async function uploadProfilePhoto(req: Request, res: Response) {
  try {
    if (!req.file) {
      return errorResponse(res, 'Please select an image file (JPEG, PNG, or WEBP)', 400);
    }

    const photoPath = `/uploads/photos/${req.file.filename}`;
    await db.query('UPDATE users SET profile_photo = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [photoPath, req.user.id]);

    const empRows = await db.query('SELECT id FROM employees WHERE user_id = $1', [req.user.id]);
    if (empRows.length > 0) {
      await db.query('UPDATE employees SET profile_photo = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2', [photoPath, req.user.id]);
    }

    return successResponse(res, { profile_photo: photoPath }, 'Profile photo updated successfully');
  } catch (err) {
    console.error('Profile photo upload error:', err);
    return errorResponse(res, 'Failed to upload profile photo');
  }
}

export async function changePassword(req: Request, res: Response) {
  try {
    const { current_password, new_password, confirm_password } = req.body;
    if (!current_password || !new_password) return errorResponse(res, 'Current and new password are required', 400);
    if (new_password !== confirm_password) return errorResponse(res, 'Passwords do not match', 400);
    if (new_password.length < 6) return errorResponse(res, 'Password must be at least 6 characters', 400);

    const rows = await db.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
    if (rows.length === 0) return errorResponse(res, 'User not found', 404);

    const match = await bcrypt.compare(current_password, rows[0].password);
    if (!match) return errorResponse(res, 'Current password is incorrect', 400);

    const hashed = await bcrypt.hash(new_password, 10);
    await db.query('UPDATE users SET password = $1 WHERE id = $2', [hashed, req.user.id]);

    return successResponse(res, null, 'Password changed successfully');
  } catch (err) {
    return errorResponse(res, 'Failed to change password');
  }
}
