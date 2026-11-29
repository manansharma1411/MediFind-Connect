import { Request, Response, NextFunction } from 'express';
import { updateAdminSettingsBodySchema } from '../validators/adminSettingsValidators.js';
import { AdminSettingsService, adminSettingsService } from '../services/adminSettingsService.js';
import { ApiResponse, AppError } from '../types/index.js';

function getAdminUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated administrator context is missing.');
  }
  return req.user.id;
}

export function createAdminSettingsController(service: AdminSettingsService) {
  return {
    getSettings: async (
      _req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const settings = await service.getSettings();
        const response: ApiResponse<{ settings: typeof settings }> = {
          success: true,
          data: { settings },
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
      } catch (err) {
        next(err);
      }
    },

    updateSettings: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const adminUserId = getAdminUserId(req);
        const body = updateAdminSettingsBodySchema.parse(req.body);
        const settings = await service.updateSettings(adminUserId, body);
        const response: ApiResponse<{ settings: typeof settings }> = {
          success: true,
          message: 'Settings updated successfully',
          data: { settings },
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const adminSettingsController = createAdminSettingsController(adminSettingsService);
