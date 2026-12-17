import { db } from '../config/db.js';

export async function createUser(name: string, email: string, password: string) {
  const [result] = await db.execute(
    `INSERT INTO users (name, email, password)
     VALUES (?, ?, ?)`,
    [name, email, password]
  );

  return result;
}

export async function findUserByEmail(email: string) {
  const [rows] = await db.execute(
    `SELECT * FROM users WHERE email = ?`,
    [email]
  );

  return rows[0];
}
