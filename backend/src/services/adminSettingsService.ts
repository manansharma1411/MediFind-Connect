import {
  adminSettingsRepository,
  IAdminSettingsRepository,
  PlatformSettingsDto,
  PlatformStatusValue,
  ShortageAlertThresholdLevel,
} from '../repositories/adminSettingsRepository.js';
import { AppError } from '../types/index.js';

export interface UpdateAdminSettingsInput {
  pharmacyVerification?: {
    requireManualVerification?: boolean;
    allowPendingPharmacyCollaboration?: boolean;
  };
  platformOperations?: {
    maintenanceMode?: boolean;
    maintenanceMessage?: string | null;
    platformStatus?: PlatformStatusValue;
  };
  notifications?: {
    adminAlertsEnabled?: boolean;
    newPharmacyRegistrationAlert?: boolean;
    shortageAlertThresholdLevel?: ShortageAlertThresholdLevel;
  };
  sessionAndAccess?: {
    adminSessionTimeoutMinutes?: number;
    enforceStrictAdminRbac?: boolean;
    requireAuditReasonOnSensitiveActions?: boolean;
  };
  reason?: string;
}

export class AdminSettingsService {
  constructor(private readonly repo: IAdminSettingsRepository = adminSettingsRepository) {}

  async getSettings(): Promise<PlatformSettingsDto> {
    return this.repo.getSettings();
  }

  async updateSettings(
    adminUserId: string,
    input: UpdateAdminSettingsInput
  ): Promise<PlatformSettingsDto> {
    if (input.sessionAndAccess?.enforceStrictAdminRbac === false) {
      throw new AppError(
        403,
        'SECURITY_POLICY_VIOLATION',
        'Mandatory strict administrator RBAC cannot be disabled.'
      );
    }

    if (input.sessionAndAccess?.requireAuditReasonOnSensitiveActions === false) {
      throw new AppError(
        403,
        'SECURITY_POLICY_VIOLATION',
        'Mandatory audit reason enforcement cannot be disabled.'
      );
    }

    const current = await this.repo.getSettings();

    let nextPlatformStatus = input.platformOperations?.platformStatus;
    if (
      input.platformOperations?.maintenanceMode !== undefined &&
      nextPlatformStatus === undefined
    ) {
      if (input.platformOperations.maintenanceMode) {
        nextPlatformStatus = 'MAINTENANCE';
      } else if (current.platformOperations.platformStatus === 'MAINTENANCE') {
        nextPlatformStatus = 'OPERATIONAL';
      }
    }

    const clearMaintenanceMessage =
      input.platformOperations?.maintenanceMessage === null;

    const changes: Record<string, unknown> = {};
    if (input.pharmacyVerification) {
      changes.pharmacyVerification = input.pharmacyVerification;
    }
    if (input.platformOperations) {
      changes.platformOperations = {
        ...input.platformOperations,
        ...(nextPlatformStatus ? { platformStatus: nextPlatformStatus } : {}),
      };
    }
    if (input.notifications) {
      changes.notifications = input.notifications;
    }
    if (input.sessionAndAccess) {
      changes.sessionAndAccess = input.sessionAndAccess;
    }

    return this.repo.updateSettings({
      adminUserId,
      requireManualVerification: input.pharmacyVerification?.requireManualVerification,
      allowPendingPharmacyCollaboration:
        input.pharmacyVerification?.allowPendingPharmacyCollaboration,
      maintenanceMode: input.platformOperations?.maintenanceMode,
      maintenanceMessage:
        input.platformOperations?.maintenanceMessage === undefined
          ? undefined
          : input.platformOperations.maintenanceMessage,
      clearMaintenanceMessage,
      platformStatus: nextPlatformStatus,
      adminAlertsEnabled: input.notifications?.adminAlertsEnabled,
      newPharmacyRegistrationAlert: input.notifications?.newPharmacyRegistrationAlert,
      shortageAlertThresholdLevel: input.notifications?.shortageAlertThresholdLevel,
      adminSessionTimeoutMinutes: input.sessionAndAccess?.adminSessionTimeoutMinutes,
      reason: input.reason?.trim() || 'Platform settings updated',
      changes,
    });
  }
}

export const adminSettingsService = new AdminSettingsService();
