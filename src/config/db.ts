import mysql from 'mysql2/promise';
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

export async function testdbconnection(): Promise<void> {
  try {
    const pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      ssl: process.env.DB_SSL_CA
        ? {
            ca: process.env.DB_SSL_CA,
            rejectUnauthorized: true
          }
        : undefined
    });

    db = pool as unknown as AppDb;

    const dbConnection = await db.getConnection();
    console.log('My Sql Connected Successfully');
    dbConnection.release();
  } catch (error) {
    console.error('My Sql connection Error', error);
  }
}
