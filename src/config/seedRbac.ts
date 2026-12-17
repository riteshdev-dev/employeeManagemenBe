import { PERMISSION_CATALOG, LEGACY_DEFAULT_GRANTS } from '../constants/permissionCatalog.js';

type Queryable = {
  query: (sql: string, values?: unknown) => Promise<[unknown[], unknown]>;
};

export async function seedRbac(conn: Queryable): Promise<void> {
  for (const mod of PERMISSION_CATALOG) {
    await conn.query(
      `INSERT INTO app_modules (module_key, name, route, nav_group, sort_order)
       VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), route=VALUES(route), nav_group=VALUES(nav_group), sort_order=VALUES(sort_order)`,
      [mod.module_key, mod.name, mod.route, mod.nav_group, mod.sort_order]
    );
    for (const act of mod.actions) {
      await conn.query(
        `INSERT INTO app_permissions (module_key, action_key, label)
         VALUES (?,?,?)
         ON DUPLICATE KEY UPDATE label=VALUES(label)`,
        [mod.module_key, act.action_key, act.label]
      );
    }
  }

  const systemRoles = [
    { slug: 'super_admin', name: 'Super Admin', is_super_admin: 1 },
    { slug: 'admin', name: 'Administrator', is_super_admin: 0 },
    { slug: 'hr', name: 'HR Manager', is_super_admin: 0 },
    { slug: 'manager', name: 'Manager', is_super_admin: 0 },
    { slug: 'employee', name: 'Employee', is_super_admin: 0 }
  ];

  for (const r of systemRoles) {
    await conn.query(
      `INSERT INTO app_roles (slug, name, description, is_system, is_super_admin, is_active)
       VALUES (?,?,?,1,?,1)
       ON DUPLICATE KEY UPDATE name=VALUES(name), is_super_admin=VALUES(is_super_admin)`,
      [r.slug, r.name, `${r.name} system role`, r.is_super_admin]
    );
  }

  const [roleRows] = await conn.query('SELECT id, slug FROM app_roles');
  const roleIdBySlug = new Map<string, number>();
  for (const row of roleRows as { id: number; slug: string }[]) {
    roleIdBySlug.set(row.slug, row.id);
  }

  const [permRows] = await conn.query('SELECT id, module_key, action_key FROM app_permissions');
  const permIdByKey = new Map<string, number>();
  for (const row of permRows as { id: number; module_key: string; action_key: string }[]) {
    permIdByKey.set(`${row.module_key}.${row.action_key}`, row.id);
  }

  for (const [slug, grants] of Object.entries(LEGACY_DEFAULT_GRANTS)) {
    const roleId = roleIdBySlug.get(slug);
    if (!roleId) continue;
    const [existing] = await conn.query(
      'SELECT COUNT(*) AS c FROM role_permissions WHERE role_id = ?',
      [roleId]
    );
    if ((existing as { c: number }[])[0]?.c > 0) continue;

    for (const key of grants) {
      const pid = permIdByKey.get(key);
      if (pid) {
        await conn.query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?,?)', [
          roleId,
          pid
        ]);
      }
    }
  }
}