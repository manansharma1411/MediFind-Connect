import { z } from 'zod';

export const DOSAGE_FORMS = [
  'Tablet',
  'Capsule',
  'Syrup',
  'Injection',
  'Ointment',
  'Inhaler',
  'Drops',
  'Other',
] as const;

export const STORAGE_CONDITIONS = [
  'Ambient',
  'Refrigerated (2-8C)',
  'Cold Storage',
  'Controlled Substance',
] as const;

export type DosageForm = (typeof DOSAGE_FORMS)[number];
export type StorageCondition = (typeof STORAGE_CONDITIONS)[number];

const brandAliasItemSchema = z.union([
  z
    .string()
    .trim()
    .min(1, 'Brand alias cannot be empty')
    .max(200)
    .transform((brandName) => ({
      brandName,
      manufacturer: 'Generic / Unspecified',
    })),
  z.object({
    brandName: z.string().trim().min(1, 'Brand name is required').max(200),
    manufacturer: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .transform((v) => v || 'Generic / Unspecified'),
  }),
]);

export const adminMedicineIdParamSchema = z.object({
  id: z.string().uuid('Medicine ID must be a valid UUID'),
});

export const adminMedicinesListQuerySchema = z.object({
  q: z.string().trim().max(150).optional(),
  search: z.string().trim().max(150).optional(),
  dosageForm: z.enum(['ALL', ...DOSAGE_FORMS]).optional(),
  form: z.enum(['ALL', ...DOSAGE_FORMS]).optional(),
  status: z.enum(['ALL', 'ACTIVE', 'INACTIVE']).default('ALL'),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  sortBy: z
    .enum(['displayName', 'canonicalName', 'genericName', 'dosageForm', 'createdAt', 'updatedAt'])
    .default('displayName'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createAdminMedicineBodySchema = z
  .object({
    genericName: z.string().trim().min(2, 'genericName must be at least 2 characters').max(250),
    displayName: z.string().trim().min(2).max(250).optional(),
    canonicalName: z.string().trim().min(2).max(250).optional(),
    therapeuticClass: z.string().trim().max(150).nullable().optional(),
    dosageForm: z.enum(DOSAGE_FORMS).optional(),
    form: z.enum(DOSAGE_FORMS).optional(),
    strength: z.string().trim().min(1, 'strength is required').max(100),
    packSize: z.string().trim().min(1).max(100).default('Standard Pack'),
    isPrescriptionRequired: z.boolean().default(false),
    storageCondition: z.enum(STORAGE_CONDITIONS).default('Ambient'),
    isActive: z.boolean().default(true),
    brands: z.array(brandAliasItemSchema).max(50).optional(),
    brandAliases: z.array(brandAliasItemSchema).max(50).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.displayName && !data.canonicalName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['displayName'],
        message: 'Either displayName or canonicalName is required.',
      });
    }
    if (!data.dosageForm && !data.form) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dosageForm'],
        message: 'dosageForm is required.',
      });
    }
  });

export const updateAdminMedicineBodySchema = z
  .object({
    genericName: z.string().trim().min(2).max(250).optional(),
    displayName: z.string().trim().min(2).max(250).optional(),
    canonicalName: z.string().trim().min(2).max(250).optional(),
    therapeuticClass: z.string().trim().max(150).nullable().optional(),
    dosageForm: z.enum(DOSAGE_FORMS).optional(),
    form: z.enum(DOSAGE_FORMS).optional(),
    strength: z.string().trim().min(1).max(100).optional(),
    packSize: z.string().trim().min(1).max(100).optional(),
    isPrescriptionRequired: z.boolean().optional(),
    storageCondition: z.enum(STORAGE_CONDITIONS).optional(),
    isActive: z.boolean().optional(),
    brands: z.array(brandAliasItemSchema).max(50).optional(),
    brandAliases: z.array(brandAliasItemSchema).max(50).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    const hasField =
      data.genericName !== undefined ||
      data.displayName !== undefined ||
      data.canonicalName !== undefined ||
      data.therapeuticClass !== undefined ||
      data.dosageForm !== undefined ||
      data.form !== undefined ||
      data.strength !== undefined ||
      data.packSize !== undefined ||
      data.isPrescriptionRequired !== undefined ||
      data.storageCondition !== undefined ||
      data.isActive !== undefined ||
      data.brands !== undefined ||
      data.brandAliases !== undefined;
    if (!hasField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one medicine field must be provided for update.',
      });
    }
  });

export const updateAdminMedicineStatusBodySchema = z
  .object({
    isActive: z.boolean().optional(),
    action: z.enum(['ACTIVATE', 'REACTIVATE', 'DEACTIVATE']).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.isActive === undefined && data.action === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Either isActive or action (ACTIVATE/REACTIVATE/DEACTIVATE) is required.',
      });
    }
  });
