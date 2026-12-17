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
  const rows = await db.query(
    `SELECT u.role AS legacy_role, u.role_id,
            r.id AS rid, r.slug, r.is_super_admin, r.is_active AS role_active
     FROM users u
     LEFT JOIN app_roles r ON r.id = COALESCE(
       u.role_id,
       (SELECT id FROM app_roles WHERE slug = u.role LIMIT 1)
     )
     WHERE u.id = $1`,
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

export function permissionKeysFromJson(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const keys: string[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as { module_key?: string; action_key?: string };
    if (row.module_key && row.action_key) keys.push(`${row.module_key}.${row.action_key}`);
  }
  return keys;
}

export function permissionJsonFromKeys(keys: string[]): { module_key: string; action_key: string }[] {
  return keys.map((key) => {
    const dot = key.indexOf('.');
    return { module_key: key.slice(0, dot), action_key: key.slice(dot + 1) };
  });
}

export async function getPermissionsForRole(roleId: number): Promise<Set<string>> {
  if (rolePermissionCache.has(roleId)) {
    return rolePermissionCache.get(roleId)!;
  }
  const rows = await db.query(
    'SELECT permissions FROM app_roles WHERE id = $1 AND is_active = 1',
    [roleId]
  );
  const set = new Set(permissionKeysFromJson(rows[0]?.permissions));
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