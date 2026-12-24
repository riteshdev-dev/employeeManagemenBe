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
 * Safely extend the attendance table with UTC timestamp and exact duration columns
 * without deleting or modifying any historical attendance records.
 */
async function upgradeAttendanceTable(): Promise<void> {
  await db.query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_in_at TIMESTAMPTZ NULL`);
  await db.query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS check_out_at TIMESTAMPTZ NULL`);
  await db.query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS working_seconds INTEGER NULL`);
  await db.query(`ALTER TABLE attendance ALTER COLUMN working_hours TYPE NUMERIC(5,2)`);

  // Check for existing duplicate records before enforcing the unique constraint.
  const dups = await db.query(`
    SELECT employee_id, date, COUNT(*) AS cnt
    FROM attendance
    GROUP BY employee_id, date
    HAVING COUNT(*) > 1
  `);
  if (dups.length > 0) {
    console.warn(
      `WARNING: Found ${dups.length} duplicate (employee_id, date) group(s) in attendance. ` +
      `Unique constraint NOT added automatically. Resolve duplicates manually first.`
    );
    return;
  }

  const existingUnique = await db.query(`
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'attendance'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) = 'UNIQUE (employee_id, date)'
  `);
  if (existingUnique.length === 0) {
    await db.query(`
      ALTER TABLE attendance
      ADD CONSTRAINT attendance_employee_id_date_key UNIQUE (employee_id, date)
    `);
    console.log('Added UNIQUE (employee_id, date) constraint to attendance');
  }
}

/**
 * Normalize legacy attendance statuses, add task completion note columns,
 * and restrict departments.create / designations.create away from admin (HR & Super Admin only).
 * Preserves all historical records without deleting any data.
 */
async function upgradeModulesAndData(): Promise<void> {
  // 1. Attendance: migrate existing 'late' records with valid check_in -> 'present'
  const lateUpdated = await db.query(
    `UPDATE attendance SET status = 'present' WHERE status = 'late' AND check_in IS NOT NULL RETURNING id`
  );
  if (lateUpdated.length > 0) {
    console.log(`Migrated ${lateUpdated.length} 'late' attendance record(s) to 'present'`);
  }
  const leaveUpdated = await db.query(
    `UPDATE attendance SET status = 'on_leave' WHERE status = 'leave' RETURNING id`
  );
  if (leaveUpdated.length > 0) {
    console.log(`Migrated ${leaveUpdated.length} 'leave' attendance record(s) to 'on_leave'`);
  }

  // 2. Tasks: add completion metadata columns
  await db.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completion_note TEXT NULL`);
  await db.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ NULL`);
  await db.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_by INTEGER NULL REFERENCES employees(id) ON DELETE SET NULL`);

  // 2b. Users: allow storing profile_photo even for accounts without an employee row (e.g., Super Admin)
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo VARCHAR(255) NULL`);

  // 3. RBAC: remove departments.create and designations.create from non-HR, non-super-admin 'admin' role
  await db.query(`
    UPDATE app_roles
    SET permissions = COALESCE((
      SELECT jsonb_agg(elem)
      FROM jsonb_array_elements(permissions) AS elem
      WHERE NOT (
        (elem->>'module_key' = 'departments' AND elem->>'action_key' = 'create')
        OR (elem->>'module_key' = 'designations' AND elem->>'action_key' = 'create')
      )
    ), '[]'::jsonb)
    WHERE slug = 'admin'
  `);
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
  await upgradeAttendanceTable();
  await upgradeModulesAndData();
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
