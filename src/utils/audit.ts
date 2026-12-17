import { db } from '../config/db.js';

export const logAudit = async (
  userId: number | null | undefined,
  action: string,
  module: string,
  recordId: number | null | undefined,
  description: string,
  ip: string | null = null
): Promise<void> => {
  try {
    await db.query(
      `INSERT INTO audit_logs (user_id, action, module, record_id, description, ip_address) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [userId, action, module, recordId || null, description, ip]
    );
  } catch {
    /* non-blocking */
  }
};
