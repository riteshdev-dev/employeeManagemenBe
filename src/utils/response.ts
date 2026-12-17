import type { Response } from 'express';

export const successResponse = (
  res: Response,
  data: unknown,
  message = 'Success',
  statusCode = 200
) => {
  return res.status(statusCode).json({ success: true, message, data });
};

export const errorResponse = (
  res: Response,
  message = 'An error occurred',
  statusCode = 500
) => {
  return res.status(statusCode).json({ success: false, message });
};

export const paginatedResponse = (
  res: Response,
  data: unknown,
  pagination: unknown,
  message = 'Success'
) => {
  return res.status(200).json({ success: true, message, data, pagination });
};
