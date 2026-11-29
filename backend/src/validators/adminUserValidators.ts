import { z } from 'zod';

export const USER_ROLES = [
  'super_admin',
  'network_admin',
  'admin',
  'pharmacy_owner',
  'pharmacy_staff',
  'patient',
] as const;

export const adminUsersListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  search: z.string().trim().max(120).optional(),
  role: z.enum(['ALL', ...USER_ROLES]).default('ALL'),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED']).default('ALL'),
  sortBy: z.enum(['createdAt', 'name', 'email', 'role']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const adminUserIdParamSchema = z.object({
  id: z.string().uuid('User ID must be a valid UUID'),
});

export const updateUserStatusBodySchema = z.object({
  action: z.enum(['SUSPEND', 'REACTIVATE']),
  reason: z.string().trim().min(5, 'A reason of at least 5 characters is required.').max(500),
});

export const updateUserRoleBodySchema = z.object({
  role: z.enum(['super_admin', 'network_admin', 'admin', 'user']),
  reason: z.string().trim().min(5, 'A reason of at least 5 characters is required.').max(500),
});
