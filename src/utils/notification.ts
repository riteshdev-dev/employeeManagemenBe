import { db } from '../config/db.js';

export const createNotification = async (
  userId: number,
  title: string,
  message: string,
  type = 'info',
  referenceId: number | null = null
): Promise<void> => {
  try {
    await db.query(
      `INSERT INTO notifications (user_id, title, message, type, reference_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [userId, title, message, type, referenceId]
    );
  } catch {
    /* non-blocking */
  }
};
