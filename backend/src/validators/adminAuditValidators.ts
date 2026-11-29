import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const AUDIT_ACTION_TYPES = [
  'ALL',
  'APPROVE',
  'REJECT',
  'SUSPEND',
  'REACTIVATE',
  'REOPEN',
  'ROLE_CHANGE',
  'CREATE',
  'UPDATE',
  'DEACTIVATE',
] as const;

export const AUDIT_TARGET_TYPES = ['ALL', 'PHARMACY', 'USER', 'MEDICINE', 'SETTINGS'] as const;

export const adminAuditLogsQuerySchema = z
  .object({
    q: z.string().trim().max(150).optional(),
    search: z.string().trim().max(150).optional(),
    action: z.enum(AUDIT_ACTION_TYPES).default('ALL'),
    targetType: z.enum(AUDIT_TARGET_TYPES).optional(),
    entityType: z.enum(AUDIT_TARGET_TYPES).optional(),
    adminId: z.string().uuid('adminId must be a valid UUID').optional(),
    actorId: z.string().uuid('actorId must be a valid UUID').optional(),
    from: z
      .string()
      .trim()
      .regex(ISO_DATE_REGEX, 'from must be a valid YYYY-MM-DD date')
      .optional(),
    to: z
      .string()
      .trim()
      .regex(ISO_DATE_REGEX, 'to must be a valid YYYY-MM-DD date')
      .optional(),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .superRefine((data, ctx) => {
    if (data.from && Number.isNaN(Date.parse(`${data.from}T00:00:00Z`))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'from is not a valid calendar date.',
      });
    }
    if (data.to && Number.isNaN(Date.parse(`${data.to}T00:00:00Z`))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'to is not a valid calendar date.',
      });
    }
    if (data.from && data.to) {
      if (Date.parse(`${data.from}T00:00:00Z`) > Date.parse(`${data.to}T00:00:00Z`)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['from'],
          message: 'from date must not be after to date.',
        });
      }
    }
  });
