import fs from 'fs';
import mysql from 'mysql2/promise';
import type { ConnectionOptions } from 'mysql2/promise';
import 'dotenv/config';

/** Loose mysql2 pool typing so controllers can use rows like the original JS. */
export interface AppConn {
  query: (sql: string, values?: unknown) => Promise<[any, any]>;
  release: () => void;
}

export interface AppDb {
  query: (sql: string, values?: unknown) => Promise<[any, any]>;
  execute: (sql: string, values?: unknown) => Promise<[any, any]>;
  getConnection: () => Promise<AppConn>;
}

export let db: AppDb;

function sslRequested(): boolean {
  const flag = (process.env.DB_SSL || '').trim().toLowerCase();
  return flag === 'true' || flag === '1' || flag === 'require' || !!process.env.DB_SSL_CA?.trim();
}

/** PEM text, or a filesystem path to a CA file. */
function trustedCa(): string | undefined {
  const raw = process.env.DB_SSL_CA?.trim();
  if (!raw) return undefined;
  const pem = raw.includes('BEGIN CERTIFICATE') ? raw : (fs.existsSync(raw) ? fs.readFileSync(raw, 'utf8') : raw);
  return pem.replace(/\\n/g, '\n');
}

/** Shared options for the pool, migrate, and scripts. SSL stays off unless DB_SSL is enabled. */
export function mysqlConnectionOptions(extra: Partial<ConnectionOptions> = {}): ConnectionOptions {
  const options: ConnectionOptions = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ...extra
  };

  if (sslRequested()) {
    const ca = trustedCa();
    options.ssl = {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(ca ? { ca } : {})
    };
  }

  return options;
}

export async function testdbconnection(): Promise<void> {
  try {
    const pool = mysql.createPool(mysqlConnectionOptions());

    db = pool as unknown as AppDb;

    const dbConnection = await db.getConnection();
    console.log('My Sql Connected Successfully');
    dbConnection.release();
  } catch (error) {
    console.error('My Sql connection Error', error);
  }
}
