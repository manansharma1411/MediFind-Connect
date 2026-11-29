import { Request, Response, NextFunction } from 'express';
import {
  adminMedicineIdParamSchema,
  adminMedicinesListQuerySchema,
  createAdminMedicineBodySchema,
  updateAdminMedicineBodySchema,
  updateAdminMedicineStatusBodySchema,
} from '../validators/adminMedicineValidators.js';
import {
  AdminMedicineService,
  adminMedicineService,
} from '../services/adminMedicineService.js';
import { ApiResponse, AppError } from '../types/index.js';

function getAdminUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated administrator context is missing.');
  }
  return req.user.id;
}

export function createAdminMedicineController(service: AdminMedicineService) {
  return {
    listMedicines: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const query = adminMedicinesListQuerySchema.parse(req.query);
        const data = await service.listMedicines(query);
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

    getMedicineDetails: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const { id } = adminMedicineIdParamSchema.parse(req.params);
        const data = await service.getMedicineDetails(id);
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

    createMedicine: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const adminUserId = getAdminUserId(req);
        const body = createAdminMedicineBodySchema.parse(req.body);
        const data = await service.createMedicine(adminUserId, body);
        const response: ApiResponse<typeof data> = {
          success: true,
          message: 'Canonical medicine created successfully.',
          data,
          timestamp: new Date().toISOString(),
        };
        res.status(201).json(response);
      } catch (err) {
        next(err);
      }
    },

    updateMedicine: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const adminUserId = getAdminUserId(req);
        const { id } = adminMedicineIdParamSchema.parse(req.params);
        const body = updateAdminMedicineBodySchema.parse(req.body);
        const data = await service.updateMedicine(id, adminUserId, body);
        const response: ApiResponse<typeof data> = {
          success: true,
          message: 'Canonical medicine updated successfully.',
          data,
          timestamp: new Date().toISOString(),
        };
        res.status(200).json(response);
      } catch (err) {
        next(err);
      }
    },

    updateMedicineStatus: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const adminUserId = getAdminUserId(req);
        const { id } = adminMedicineIdParamSchema.parse(req.params);
        const body = updateAdminMedicineStatusBodySchema.parse(req.body);
        const data = await service.updateMedicineStatus(id, adminUserId, body);
        const response: ApiResponse<typeof data> = {
          success: true,
          message: data.isActive
            ? 'Canonical medicine reactivated successfully.'
            : 'Canonical medicine deactivated successfully.',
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

export const adminMedicineController = createAdminMedicineController(adminMedicineService);
