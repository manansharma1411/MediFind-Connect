import { Request, Response, NextFunction } from 'express';
import { adminAnalyticsQuerySchema } from '../validators/adminAnalyticsValidators.js';
import {
  AdminAnalyticsService,
  adminAnalyticsService,
} from '../services/adminAnalyticsService.js';
import { ApiResponse } from '../types/index.js';

export function createAdminAnalyticsController(service: AdminAnalyticsService) {
  return {
    getPlatformAnalytics: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const query = adminAnalyticsQuerySchema.parse(req.query);
        const data = await service.getPlatformAnalytics(query);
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

export const adminAnalyticsController = createAdminAnalyticsController(adminAnalyticsService);
