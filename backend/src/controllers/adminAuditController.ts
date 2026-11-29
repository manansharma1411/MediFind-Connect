import { Request, Response, NextFunction } from 'express';
import { adminAuditLogsQuerySchema } from '../validators/adminAuditValidators.js';
import { AdminAuditService, adminAuditService } from '../services/adminAuditService.js';
import { ApiResponse } from '../types/index.js';

export function createAdminAuditController(service: AdminAuditService) {
  return {
    listAuditLogs: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const query = adminAuditLogsQuerySchema.parse(req.query);
        const data = await service.listAuditLogs(query);
        const response: ApiResponse<typeof data> = {
          success: true,
          data,
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
      } catch (err) {
        next(err);
      }
    },
  };
}

export const adminAuditController = createAdminAuditController(adminAuditService);
