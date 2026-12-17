import type { Request, Response } from 'express';
import { db } from '../config/db.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { PERMISSION_CATALOG } from '../constants/permissionCatalog.js';
import { bumpPermissionCache, getPermissionsForRole, resolveUserRbac } from '../services/rbac.service.js';

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'role';
}

async function auditPermissionChange(
  actorUserId: number,
  targetRoleId: number,
  previous: string[],
  updated: string[],
  ip?: string
) {
  await db.query(
    `INSERT INTO permission_audit_logs
     (actor_user_id, target_role_id, previous_permissions, new_permissions, ip_address)
     VALUES (?,?,?,?,?)`,
    [
      actorUserId,
      targetRoleId,
      JSON.stringify(previous),
      JSON.stringify(updated),
      ip || null
    ]
  );
}

export async function getMyPermissions(req: Request, res: Response) {
  try {
    const resolved = await resolveUserRbac(req.user!.id, req.user!.role);
    if (resolved.isSuperAdmin) {
      const all: string[] = [];
      for (const mod of PERMISSION_CATALOG) {
        for (const act of mod.actions) {
          all.push(`${mod.module_key}.${act.action_key}`);
        }
      }
      return successResponse(res, {
        roleId: resolved.roleId,
        roleSlug: resolved.roleSlug,
        isSuperAdmin: true,
        permissions: all
      });
    }
    if (!resolved.roleId) {
      return successResponse(res, {
        roleId: null,
        roleSlug: resolved.roleSlug,
        isSuperAdmin: false,
        permissions: []
      });
    }
    const perms = await getPermissionsForRole(resolved.roleId);
    return successResponse(res, {
      roleId: resolved.roleId,
      roleSlug: resolved.roleSlug,
      isSuperAdmin: false,
      permissions: Array.from(perms)
    });
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to load permissions');
  }
}

export async function getPermissionCatalog(_req: Request, res: Response) {
  try {
    return successResponse(res, { modules: PERMISSION_CATALOG });
  } catch {
    return errorResponse(res, 'Failed to load permission catalog');
  }
}

export async function listRoles(_req: Request, res: Response) {
  try {
    const [rows] = await db.query(
      `SELECT r.*,
        (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id OR (u.role_id IS NULL AND u.role = r.slug)) AS user_count
       FROM app_roles r
       ORDER BY r.is_super_admin DESC, r.name ASC`
    );
    return successResponse(res, rows);
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to fetch roles');
  }
}

export async function createRole(req: Request, res: Response) {
  try {
    const { name, description } = req.body;
    if (!name?.trim()) return errorResponse(res, 'Role name is required', 400);
    let slug = slugify(name);
    const [existing] = await db.query('SELECT id FROM app_roles WHERE slug = ?', [slug]);
    if (existing.length) slug = `${slug}_${Date.now()}`;

    const [result] = await db.query(
      `INSERT INTO app_roles (slug, name, description, is_system, is_super_admin, is_active)
       VALUES (?,?,?,0,0,1)`,
      [slug, name.trim(), description || null]
    );
    bumpPermissionCache();
    return successResponse(res, { id: result.insertId, slug }, 'Role created', 201);
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to create role');
  }
}

export async function updateRole(req: Request, res: Response) {
  try {
    const id = Number(req.params.id);
    const { name, description } = req.body;
    const [roles] = await db.query('SELECT * FROM app_roles WHERE id = ?', [id]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin) {
      return errorResponse(res, 'Super Admin role cannot be modified', 403);
    }
    if (!name?.trim()) return errorResponse(res, 'Role name is required', 400);

    await db.query(
      'UPDATE app_roles SET name = ?, description = ? WHERE id = ?',
      [name.trim(), description || null, id]
    );
    return successResponse(res, null, 'Role updated');
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to update role');
  }
}

export async function toggleRole(req: Request, res: Response) {
  try {
    const id = Number(req.params.id);
    const [roles] = await db.query('SELECT * FROM app_roles WHERE id = ?', [id]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin) {
      return errorResponse(res, 'Super Admin role cannot be deactivated', 403);
    }
    const newStatus = role.is_active ? 0 : 1;
    await db.query('UPDATE app_roles SET is_active = ? WHERE id = ?', [newStatus, id]);
    bumpPermissionCache();
    return successResponse(res, { is_active: newStatus }, `Role ${newStatus ? 'activated' : 'deactivated'}`);
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to update role status');
  }
}

export async function deleteRole(req: Request, res: Response) {
  try {
    const id = Number(req.params.id);
    const [roles] = await db.query('SELECT * FROM app_roles WHERE id = ?', [id]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin || role.is_system) {
      return errorResponse(res, 'This role cannot be deleted', 403);
    }
    const [users] = await db.query(
      'SELECT COUNT(*) AS c FROM users WHERE role_id = ? OR (role_id IS NULL AND role = ?)',
      [id, role.slug]
    );
    if (users[0]?.c > 0) {
      return errorResponse(res, 'Role is assigned to users and cannot be deleted', 400);
    }
    await db.query('DELETE FROM role_permissions WHERE role_id = ?', [id]);
    await db.query('DELETE FROM app_roles WHERE id = ?', [id]);
    bumpPermissionCache();
    return successResponse(res, null, 'Role deleted');
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to delete role');
  }
}

export async function listUsersForRoleAssign(_req: Request, res: Response) {
  try {
    const [rows] = await db.query(
      `SELECT u.id, u.name, u.email, u.role AS legacy_role, u.role_id,
              COALESCE(r.slug, u.role) AS role_slug,
              COALESCE(r.name, u.role) AS role_name
       FROM users u
       LEFT JOIN app_roles r ON r.id = COALESCE(
         u.role_id,
         (SELECT id FROM app_roles ar WHERE ar.slug = u.role LIMIT 1)
       )
       ORDER BY u.name`
    );
    return successResponse(res, rows);
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to fetch users');
  }
}

export async function assignUserRole(req: Request, res: Response) {
  try {
    const userId = Number(req.params.userId);
    const { role_id: roleId } = req.body;
    if (!roleId) return errorResponse(res, 'role_id is required', 400);

    if (userId === req.user!.id) {
      return errorResponse(res, 'You cannot change your own role', 403);
    }

    const [roles] = await db.query('SELECT * FROM app_roles WHERE id = ? AND is_active = 1', [roleId]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found or inactive', 404);
    if (role.is_super_admin && !req.user!.isSuperAdmin) {
      return errorResponse(res, 'Cannot assign Super Admin role', 403);
    }

    await db.query(
      'UPDATE users SET role_id = ?, role = ? WHERE id = ?',
      [roleId, role.slug, userId]
    );
    bumpPermissionCache();
    return successResponse(res, { role_id: roleId, role: role.slug }, 'User role updated');
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to assign role');
  }
}

export async function getRolePermissions(req: Request, res: Response) {
  try {
    const roleId = Number(req.params.id);
    const [roles] = await db.query('SELECT * FROM app_roles WHERE id = ?', [roleId]);
    if (!roles?.length) return errorResponse(res, 'Role not found', 404);

    const [rows] = await db.query(
      `SELECT m.module_key, p.action_key
       FROM role_permissions rp
       JOIN app_permissions p ON p.id = rp.permission_id
       JOIN app_modules m ON m.module_key = p.module_key
       WHERE rp.role_id = ?`,
      [roleId]
    );
    const granted = (rows || []).map((r: { module_key: string; action_key: string }) =>
      `${r.module_key}.${r.action_key}`
    );
    return successResponse(res, { role: roles[0], permissions: granted });
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to load role permissions');
  }
}

export async function saveRolePermissions(req: Request, res: Response) {
  try {
    const roleId = Number(req.params.id);
    const { permissions } = req.body as { permissions: string[] };
    if (!Array.isArray(permissions)) {
      return errorResponse(res, 'permissions array is required', 400);
    }

    const [roles] = await db.query('SELECT * FROM app_roles WHERE id = ?', [roleId]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin) {
      return errorResponse(res, 'Super Admin permissions cannot be modified', 403);
    }

    const resolved = await resolveUserRbac(req.user!.id, req.user!.role);
    if (resolved.roleId === roleId) {
      return errorResponse(res, 'You cannot modify permissions of your own role', 403);
    }

    const [existingRows] = await db.query(
      `SELECT m.module_key, p.action_key FROM role_permissions rp
       JOIN app_permissions p ON p.id = rp.permission_id
       JOIN app_modules m ON m.module_key = p.module_key
       WHERE rp.role_id = ?`,
      [roleId]
    );
    const previous = (existingRows || []).map(
      (r: { module_key: string; action_key: string }) => `${r.module_key}.${r.action_key}`
    );

    const validKeys = new Set<string>();
    for (const mod of PERMISSION_CATALOG) {
      for (const act of mod.actions) {
        validKeys.add(`${mod.module_key}.${act.action_key}`);
      }
    }
    const normalized = [...new Set(permissions.filter((p) => validKeys.has(p)))];

    const conn = await db.getConnection();
    try {
      await conn.query('DELETE FROM role_permissions WHERE role_id = ?', [roleId]);
      if (normalized.length) {
        const placeholders = normalized.map(() => '?').join(',');
        const [permRows] = await conn.query(
          `SELECT id, CONCAT(module_key, '.', action_key) AS perm_key
           FROM app_permissions
           WHERE CONCAT(module_key, '.', action_key) IN (${placeholders})`,
          normalized
        );
        for (const pr of permRows || []) {
          await conn.query(
            'INSERT INTO role_permissions (role_id, permission_id) VALUES (?,?)',
            [roleId, pr.id]
          );
        }
      }
    } finally {
      conn.release();
    }

    await auditPermissionChange(
      req.user!.id,
      roleId,
      previous,
      normalized,
      req.ip
    );
    bumpPermissionCache();

    return successResponse(res, { permissions: normalized }, 'Permissions saved');
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to save permissions');
  }
}
