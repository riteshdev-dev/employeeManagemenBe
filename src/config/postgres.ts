import fs from 'fs';
import { Pool, type PoolConfig } from 'pg';
import 'dotenv/config';

/**
 * PostgreSQL pool for local Postgres and Supabase.
 * Controllers use this pool through the MySQL-compatible adapter in db.ts.
 */

function sslRequested(): boolean {
  const flag = (process.env.DB_SSL || '').trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'disable') return false;
  return flag === 'true' || flag === '1' || flag === 'require' || !!process.env.DB_SSL_CA?.trim();
}

function trustedCa(): string | undefined {
  const raw = process.env.DB_SSL_CA?.trim();
  if (!raw) return undefined;
  const pem = raw.includes('BEGIN CERTIFICATE')
    ? raw
    : (fs.existsSync(raw) ? fs.readFileSync(raw, 'utf8') : raw);
  return pem.replace(/\\n/g, '\n');
}

export function postgresPoolConfig(): PoolConfig {
  const ssl = sslRequested()
    ? {
        rejectUnauthorized: true,
        ...(trustedCa() ? { ca: trustedCa() } : {})
      }
    : undefined;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString && String(process.env.DB_PORT || '') === '3306') {
    throw new Error('DB_PORT=3306 is MySQL. Point DB_PORT at PostgreSQL (5432) or set DATABASE_URL before migrate:pg.');
  }
  if (connectionString) {
    return {
      connectionString,
      ssl,
      max: Number(process.env.DB_POOL_MAX) || 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000
    };
  }

  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl,
    max: Number(process.env.DB_POOL_MAX) || 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000
  };
}

export const pgPool = new Pool(postgresPoolConfig());

pgPool.on('error', (error) => {
  console.error('PostgreSQL pool error', error);
});

export async function testPostgresConnection(): Promise<void> {
  const client = await pgPool.connect();
  try {
    await client.query('SELECT 1');
    console.log('PostgreSQL connected successfully');
  } finally {
    client.release();
  }
}
