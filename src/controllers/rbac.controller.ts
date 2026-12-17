import type { Request, Response } from 'express';
import { db } from '../config/db.js';
import { successResponse, errorResponse } from '../utils/response.js';
import { PERMISSION_CATALOG } from '../constants/permissionCatalog.js';
import { bumpPermissionCache, getPermissionsForRole, permissionJsonFromKeys, permissionKeysFromJson, resolveUserRbac } from '../services/rbac.service.js';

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
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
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
    const rows = await db.query(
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
    const existing = await db.query('SELECT id FROM app_roles WHERE slug = $1', [slug]);
    if (existing.length) slug = `${slug}_${Date.now()}`;

    const result = await db.query(
      `INSERT INTO app_roles (slug, name, description, is_system, is_super_admin, is_active)
       VALUES ($1,$2,$3,0,0,1) RETURNING id`,
      [slug, name.trim(), description || null]
    );
    bumpPermissionCache();
    return successResponse(res, { id: result[0].id, slug }, 'Role created', 201);
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to create role');
  }
}

export async function updateRole(req: Request, res: Response) {
  try {
    const id = Number(req.params.id);
    const { name, description } = req.body;
    const roles = await db.query('SELECT * FROM app_roles WHERE id = $1', [id]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin) {
      return errorResponse(res, 'Super Admin role cannot be modified', 403);
    }
    if (!name?.trim()) return errorResponse(res, 'Role name is required', 400);

    await db.query(
      'UPDATE app_roles SET name = $1, description = $2 WHERE id = $3',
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
    const roles = await db.query('SELECT * FROM app_roles WHERE id = $1', [id]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin) {
      return errorResponse(res, 'Super Admin role cannot be deactivated', 403);
    }
    const newStatus = role.is_active ? 0 : 1;
    await db.query('UPDATE app_roles SET is_active = $1 WHERE id = $2', [newStatus, id]);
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
    const roles = await db.query('SELECT * FROM app_roles WHERE id = $1', [id]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin || role.is_system) {
      return errorResponse(res, 'This role cannot be deleted', 403);
    }
    const users = await db.query(
      'SELECT COUNT(*) AS c FROM users WHERE role_id = $1 OR (role_id IS NULL AND role = $2)',
      [id, role.slug]
    );
    if (users[0]?.c > 0) {
      return errorResponse(res, 'Role is assigned to users and cannot be deleted', 400);
    }
    await db.query('DELETE FROM app_roles WHERE id = $1', [id]);
    bumpPermissionCache();
    return successResponse(res, null, 'Role deleted');
  } catch (err) {
    console.error(err);
    return errorResponse(res, 'Failed to delete role');
  }
}

export async function listUsersForRoleAssign(_req: Request, res: Response) {
  try {
    const rows = await db.query(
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

    const roles = await db.query('SELECT * FROM app_roles WHERE id = $1 AND is_active = 1', [roleId]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found or inactive', 404);
    if (role.is_super_admin && !req.user!.isSuperAdmin) {
      return errorResponse(res, 'Cannot assign Super Admin role', 403);
    }

    await db.query(
      'UPDATE users SET role_id = $1, role = $2 WHERE id = $3',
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
    const roles = await db.query('SELECT * FROM app_roles WHERE id = $1', [roleId]);
    if (!roles?.length) return errorResponse(res, 'Role not found', 404);

    const granted = permissionKeysFromJson(roles[0].permissions);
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

    const roles = await db.query('SELECT * FROM app_roles WHERE id = $1', [roleId]);
    const role = roles?.[0];
    if (!role) return errorResponse(res, 'Role not found', 404);
    if (role.is_super_admin) {
      return errorResponse(res, 'Super Admin permissions cannot be modified', 403);
    }

    const resolved = await resolveUserRbac(req.user!.id, req.user!.role);
    if (resolved.roleId === roleId) {
      return errorResponse(res, 'You cannot modify permissions of your own role', 403);
    }

    const previous = permissionKeysFromJson(role.permissions);

    const validKeys = new Set<string>();
    for (const mod of PERMISSION_CATALOG) {
      for (const act of mod.actions) {
        validKeys.add(`${mod.module_key}.${act.action_key}`);
      }
    }
    const normalized = [...new Set(permissions.filter((p) => validKeys.has(p)))];

    await db.query(
      'UPDATE app_roles SET permissions = $1::jsonb, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [JSON.stringify(permissionJsonFromKeys(normalized)), roleId]
    );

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
