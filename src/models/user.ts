import { db } from '../config/db.js';

export async function createUser(name: string, email: string, password: string) {
  const result = await db.query(
    `INSERT INTO users (name, email, password)
     VALUES ($1, $2, $3) RETURNING id`,
    [name, email, password]
  );

  return result;
}

export async function findUserByEmail(email: string) {
  const rows = await db.query(
    `SELECT * FROM users WHERE email = $1`,
    [email]
  );

  return rows[0];
}
