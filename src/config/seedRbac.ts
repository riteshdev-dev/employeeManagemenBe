import { LEGACY_DEFAULT_GRANTS } from '../constants/permissionCatalog.js';
import { permissionJsonFromKeys } from '../services/rbac.service.js';

type Queryable = {
  query: (sql: string, values?: unknown[]) => Promise<any[]>;
};

export async function seedRbac(conn: Queryable): Promise<void> {
  const systemRoles = [
    { slug: 'super_admin', name: 'Super Admin', is_super_admin: 1 },
    { slug: 'admin', name: 'Administrator', is_super_admin: 0 },
    { slug: 'hr', name: 'HR Manager', is_super_admin: 0 },
    { slug: 'manager', name: 'Manager', is_super_admin: 0 },
    { slug: 'employee', name: 'Employee', is_super_admin: 0 }
  ];

  for (const r of systemRoles) {
    await conn.query(
      `INSERT INTO app_roles (slug, name, description, is_system, is_super_admin, is_active, permissions)
       VALUES ($1,$2,$3,1,$4,1,'[]'::jsonb)
       ON CONFLICT (slug) DO UPDATE
       SET name = EXCLUDED.name, is_super_admin = EXCLUDED.is_super_admin`,
      [r.slug, r.name, `${r.name} system role`, r.is_super_admin]
    );
  }

  for (const [slug, grants] of Object.entries(LEGACY_DEFAULT_GRANTS)) {
    await conn.query(
      `UPDATE app_roles
       SET permissions = $2::jsonb
       WHERE slug = $1 AND permissions = '[]'::jsonb`,
      [slug, JSON.stringify(permissionJsonFromKeys(grants))]
    );
  }
}
