import { db } from '../config/db.js';

export interface ResolvedUserRbac {
  roleId: number | null;
  roleSlug: string;
  isSuperAdmin: boolean;
  isRoleActive: boolean;
}

const rolePermissionCache = new Map<number, Set<string>>();
let cacheVersion = 0;

export function bumpPermissionCache(): void {
  cacheVersion += 1;
  rolePermissionCache.clear();
}

export async function resolveUserRbac(userId: number, legacyRole?: string): Promise<ResolvedUserRbac> {
  const [rows] = await db.query(
    `SELECT u.role AS legacy_role, u.role_id,
            r.id AS rid, r.slug, r.is_super_admin, r.is_active AS role_active
     FROM users u
     LEFT JOIN app_roles r ON r.id = COALESCE(
       u.role_id,
       (SELECT id FROM app_roles WHERE slug = u.role LIMIT 1)
     )
     WHERE u.id = ?`,
    [userId]
  );
  const row = rows?.[0];
  if (!row) {
    return {
      roleId: null,
      roleSlug: (legacyRole || 'employee').toLowerCase(),
      isSuperAdmin: false,
      isRoleActive: true
    };
  }
  const slug = (row.slug || row.legacy_role || 'employee').toLowerCase();
  return {
    roleId: row.rid ?? null,
    roleSlug: slug,
    isSuperAdmin: !!row.is_super_admin,
    isRoleActive: row.role_active !== 0
  };
}

export async function getPermissionsForRole(roleId: number): Promise<Set<string>> {
  if (rolePermissionCache.has(roleId)) {
    return rolePermissionCache.get(roleId)!;
  }
  const [rows] = await db.query(
    `SELECT m.module_key, p.action_key
     FROM role_permissions rp
     JOIN app_permissions p ON p.id = rp.permission_id
     JOIN app_modules m ON m.module_key = p.module_key
     JOIN app_roles r ON r.id = rp.role_id AND r.is_active = 1
     WHERE rp.role_id = ?`,
    [roleId]
  );
  const set = new Set<string>();
  for (const row of rows || []) {
    set.add(`${row.module_key}.${row.action_key}`);
  }
  rolePermissionCache.set(roleId, set);
  return set;
}

export async function userHasPermission(
  userId: number,
  jwtRole: string,
  isSuperAdminJwt: boolean | undefined,
  roleIdJwt: number | undefined,
  moduleKey: string,
  actionKey: string
): Promise<boolean> {
  if (isSuperAdminJwt) return true;

  let roleId = roleIdJwt;
  let isSuperAdmin = !!isSuperAdminJwt;
  let roleActive = true;

  if (!roleId) {
    const resolved = await resolveUserRbac(userId, jwtRole);
    roleId = resolved.roleId ?? undefined;
    isSuperAdmin = resolved.isSuperAdmin;
    roleActive = resolved.isRoleActive;
    if (isSuperAdmin) return true;
    if (!roleActive) return false;
  }

  if (!roleId) return false;

  const perms = await getPermissionsForRole(roleId);
  return perms.has(`${moduleKey}.${actionKey}`);
}