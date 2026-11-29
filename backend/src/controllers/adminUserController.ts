import { Request, Response, NextFunction } from 'express';
import {
  adminUserIdParamSchema,
  adminUsersListQuerySchema,
  updateUserRoleBodySchema,
  updateUserStatusBodySchema,
} from '../validators/adminUserValidators.js';
import { AdminUserService, adminUserService } from '../services/adminUserService.js';
import { ApiResponse, AppError } from '../types/index.js';

function getAdminUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated administrator context is missing.');
  }
  return req.user.id;
}

export function createAdminUserController(service: AdminUserService) {
  return {
    listUsers: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const query = adminUsersListQuerySchema.parse(req.query);
        const data = await service.listUsers(query);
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

    getUserDetails: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const { id } = adminUserIdParamSchema.parse(req.params);
        const data = await service.getUserDetails(id);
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

    updateUserStatus: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const adminUserId = getAdminUserId(req);
        const { id } = adminUserIdParamSchema.parse(req.params);
        const body = updateUserStatusBodySchema.parse(req.body);
        const data = await service.updateUserStatus(id, adminUserId, body);
        const response: ApiResponse<typeof data> = {
          success: true,
          message:
            body.action === 'SUSPEND'
              ? 'User account suspended successfully.'
              : 'User account reactivated successfully.',
          data,
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
      } catch (err) {
        next(err);
      }
    },

    updateUserRole: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const adminUserId = getAdminUserId(req);
        const { id } = adminUserIdParamSchema.parse(req.params);
        const body = updateUserRoleBodySchema.parse(req.body);
        const data = await service.updateUserRole(id, adminUserId, body);
        const response: ApiResponse<typeof data> = {
          success: true,
          message: 'User role updated successfully.',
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

export const adminUserController = createAdminUserController(adminUserService);
