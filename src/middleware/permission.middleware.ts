import type { Request, Response, NextFunction } from 'express';
import { resolveUserRbac, userHasPermission } from '../services/rbac.service.js';

export function requireSuperAdmin() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    if (req.user.isSuperAdmin) return next();
    try {
      const resolved = await resolveUserRbac(req.user.id, req.user.role);
      if (resolved.isSuperAdmin) return next();
    } catch (e) {
      console.error(e);
    }
    return res.status(403).json({
      success: false,
      message: "You don't have permission to perform this action."
    });
  };
}

export function requirePermission(moduleKey: string, actionKey: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    try {
      const allowed = await userHasPermission(
        req.user.id,
        req.user.role,
        req.user.isSuperAdmin,
        req.user.roleId,
        moduleKey,
        actionKey
      );
      if (allowed) return next();
      return res.status(403).json({
        success: false,
        message: "You don't have permission to perform this action."
      });
    } catch (err) {
      console.error('Permission check error:', err);
      return res.status(500).json({ success: false, message: 'Permission validation failed' });
    }
  };
}