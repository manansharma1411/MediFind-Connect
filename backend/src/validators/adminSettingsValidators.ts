import { z } from 'zod';

export const PLATFORM_STATUS_VALUES = ['OPERATIONAL', 'DEGRADED', 'MAINTENANCE'] as const;
export const SHORTAGE_ALERT_LEVELS = ['HIGH_ONLY', 'MEDIUM_AND_HIGH', 'ALL'] as const;

const pharmacyVerificationPatchSchema = z
  .object({
    requireManualVerification: z.boolean().optional(),
    allowPendingPharmacyCollaboration: z.boolean().optional(),
  })
  .strict();

const platformOperationsPatchSchema = z
  .object({
    maintenanceMode: z.boolean().optional(),
    maintenanceMessage: z.string().trim().max(300).nullable().optional(),
    platformStatus: z.enum(PLATFORM_STATUS_VALUES).optional(),
  })
  .strict();

const notificationsPatchSchema = z
  .object({
    adminAlertsEnabled: z.boolean().optional(),
    newPharmacyRegistrationAlert: z.boolean().optional(),
    shortageAlertThresholdLevel: z.enum(SHORTAGE_ALERT_LEVELS).optional(),
  })
  .strict();

const sessionAndAccessPatchSchema = z
  .object({
    adminSessionTimeoutMinutes: z
      .number()
      .int()
      .min(15, 'adminSessionTimeoutMinutes must be at least 15 minutes')
      .max(480, 'adminSessionTimeoutMinutes cannot exceed 480 minutes')
      .optional(),
    enforceStrictAdminRbac: z.boolean().optional(),
    requireAuditReasonOnSensitiveActions: z.boolean().optional(),
  })
  .strict();

export const updateAdminSettingsBodySchema = z
  .object({
    pharmacyVerification: pharmacyVerificationPatchSchema.optional(),
    platformOperations: platformOperationsPatchSchema.optional(),
    notifications: notificationsPatchSchema.optional(),
    sessionAndAccess: sessionAndAccessPatchSchema.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasSection =
      (data.pharmacyVerification && Object.keys(data.pharmacyVerification).length > 0) ||
      (data.platformOperations && Object.keys(data.platformOperations).length > 0) ||
      (data.notifications && Object.keys(data.notifications).length > 0) ||
      (data.sessionAndAccess && Object.keys(data.sessionAndAccess).length > 0);

    if (!hasSection) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one editable setting must be provided.',
      });
    }
  });
