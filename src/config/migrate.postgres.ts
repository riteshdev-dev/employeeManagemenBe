import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { db } from './db.js';
import { seedRbac } from './seedRbac.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function splitSql(sql: string): string[] {
  const out: string[] = [];
  let buf = '';
  let dollar = false;
  for (let i = 0; i < sql.length; i++) {
    if (sql.startsWith('$$', i)) {
      dollar = !dollar;
      buf += '$$';
      i += 1;
      continue;
    }
    if (sql[i] === ';' && !dollar) {
      const part = buf.trim();
      if (part && !part.split('\n').every((line) => !line.trim() || line.trim().startsWith('--'))) {
        out.push(part);
      }
      buf = '';
      continue;
    }
    buf += sql[i];
  }
  const last = buf.trim();
  if (last && !last.split('\n').every((line) => !line.trim() || line.trim().startsWith('--'))) {
    out.push(last);
  }
  return out;
}

/** Move grants from the old module/permission tables onto app_roles.permissions. */
async function collapseRbacTables(): Promise<void> {
  await db.query(`ALTER TABLE app_roles ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '[]'::jsonb`);
  const tables = await db.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'role_permissions'`
  );
  if (!tables.length) return;

  await db.query(`
    UPDATE app_roles r
    SET permissions = COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('module_key', p.module_key, 'action_key', p.action_key)
        ORDER BY p.module_key, p.action_key
      )
      FROM role_permissions rp
      JOIN app_permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = r.id
    ), '[]'::jsonb)
    WHERE EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
  `);
  await db.query('DROP TABLE IF EXISTS role_permissions');
  await db.query('DROP TABLE IF EXISTS app_permissions');
  await db.query('DROP TABLE IF EXISTS app_modules');
  console.log('Role permissions now live on app_roles');
}

/**
 * Creates the PostgreSQL schema if missing, then seeds RBAC defaults.
 * Does not touch MySQL.
 */
async function migratePostgres(): Promise<void> {
  const file = path.join(__dirname, 'schema.postgres.sql');
  const sql = fs.readFileSync(file, 'utf8');
  const statements = splitSql(sql);

  for (const statement of statements) {
    await db.query(statement);
  }
  console.log('PostgreSQL schema is ready');
  await collapseRbacTables();
  await seedRbac(db);
  console.log('RBAC defaults seeded');
}

migratePostgres()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('PostgreSQL migrate failed', error);
    process.exit(1);
  });
