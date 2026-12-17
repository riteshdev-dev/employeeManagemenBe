import type { QueryResultRow } from 'pg';
import { types } from 'pg';
import 'dotenv/config';
import { pgPool } from './postgres.js';

types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1083, (value) => value);

type Runner = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: QueryResultRow[] }>;
};

/** Push a value and return its PostgreSQL placeholder (`$1`, `$2`, ...). */
export function sqlArg(params: unknown[], value: unknown): string {
  params.push(value);
  return `$${params.length}`;
}

async function rows(runner: Runner, sql: string, params?: unknown[]): Promise<any[]> {
  const result = await runner.query(sql, params ?? []);
  return result.rows;
}

export const db = {
  query: (sql: string, params?: unknown[]) => rows(pgPool, sql, params),
  async getConnection() {
    const client = await pgPool.connect();
    return {
      query: (sql: string, params?: unknown[]) => rows(client, sql, params),
      release: () => client.release()
    };
  }
};

export async function testdbconnection(): Promise<void> {
  try {
    if (!process.env.DATABASE_URL?.trim() && String(process.env.DB_PORT || '') === '3306') {
      console.error('DB_PORT is 3306. Set DATABASE_URL or DB_PORT=5432 before starting.');
    }
    await db.query('SELECT 1');
    console.log('PostgreSQL connected successfully');
  } catch (error) {
    console.error('PostgreSQL connection error', error);
  }
}
