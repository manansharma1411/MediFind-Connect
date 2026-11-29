import { getServiceSupabaseClient } from '../config/supabase.js';
import { AppError } from '../types/index.js';

export type PlatformStatusValue = 'OPERATIONAL' | 'DEGRADED' | 'MAINTENANCE';
export type ShortageAlertThresholdLevel = 'HIGH_ONLY' | 'MEDIUM_AND_HIGH' | 'ALL';

export interface PlatformSettingsDto {
  pharmacyVerification: {
    requireManualVerification: boolean;
    allowPendingPharmacyCollaboration: boolean;
  };
  platformOperations: {
    maintenanceMode: boolean;
    maintenanceMessage: string | null;
    platformStatus: PlatformStatusValue;
  };
  notifications: {
    adminAlertsEnabled: boolean;
    newPharmacyRegistrationAlert: boolean;
    shortageAlertThresholdLevel: ShortageAlertThresholdLevel;
  };
  sessionAndAccess: {
    adminSessionTimeoutMinutes: number;
    enforceStrictAdminRbac: boolean;
    requireAuditReasonOnSensitiveActions: boolean;
  };
  updatedAt: string;
  updatedBy: string | null;
}

export interface UpdatePlatformSettingsRepoInput {
  adminUserId: string;
  requireManualVerification?: boolean;
  allowPendingPharmacyCollaboration?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string | null;
  clearMaintenanceMessage?: boolean;
  platformStatus?: PlatformStatusValue;
  adminAlertsEnabled?: boolean;
  newPharmacyRegistrationAlert?: boolean;
  shortageAlertThresholdLevel?: ShortageAlertThresholdLevel;
  adminSessionTimeoutMinutes?: number;
  reason: string;
  changes: Record<string, unknown>;
}

export interface IAdminSettingsRepository {
  getSettings(): Promise<PlatformSettingsDto>;
  updateSettings(input: UpdatePlatformSettingsRepoInput): Promise<PlatformSettingsDto>;
}

function mapSettingsRow(row: Record<string, unknown>): PlatformSettingsDto {
  return {
    pharmacyVerification: {
      requireManualVerification: Boolean(row.require_manual_verification),
      allowPendingPharmacyCollaboration: Boolean(row.allow_pending_pharmacy_collaboration),
    },
    platformOperations: {
      maintenanceMode: Boolean(row.maintenance_mode),
      maintenanceMessage: row.maintenance_message ? String(row.maintenance_message) : null,
      platformStatus: String(row.platform_status) as PlatformStatusValue,
    },
    notifications: {
      adminAlertsEnabled: Boolean(row.admin_alerts_enabled),
      newPharmacyRegistrationAlert: Boolean(row.new_pharmacy_registration_alert),
      shortageAlertThresholdLevel: String(
        row.shortage_alert_threshold_level
      ) as ShortageAlertThresholdLevel,
    },
    sessionAndAccess: {
      adminSessionTimeoutMinutes: Number(row.admin_session_timeout_minutes ?? 60),
      enforceStrictAdminRbac: Boolean(row.enforce_strict_admin_rbac ?? true),
      requireAuditReasonOnSensitiveActions: Boolean(
        row.require_audit_reason_on_sensitive_actions ?? true
      ),
    },
    updatedAt: String(row.updated_at),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  };
}

export class SupabaseAdminSettingsRepository implements IAdminSettingsRepository {
  private getClient() {
    const client = getServiceSupabaseClient();
    if (!client) {
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection is not configured.');
    }
    return client;
  }

  async getSettings(): Promise<PlatformSettingsDto> {
    const client = this.getClient();
    const { data, error } = await client
      .from('platform_settings')
      .select(
        `
        id,
        require_manual_verification,
        allow_pending_pharmacy_collaboration,
        maintenance_mode,
        maintenance_message,
        platform_status,
        admin_alerts_enabled,
        new_pharmacy_registration_alert,
        shortage_alert_threshold_level,
        admin_session_timeout_minutes,
        enforce_strict_admin_rbac,
        require_audit_reason_on_sensitive_actions,
        updated_by,
        updated_at
      `
      )
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', `Failed to load platform settings: ${error.message}`);
    }
    if (!data) {
      throw new AppError(
        503,
        'SETTINGS_NOT_INITIALIZED',
        'Platform settings row has not been initialized in database.'
      );
    }

    return mapSettingsRow(data as Record<string, unknown>);
  }

  async updateSettings(input: UpdatePlatformSettingsRepoInput): Promise<PlatformSettingsDto> {
    const client = this.getClient();
    const { data, error } = await client.rpc('update_platform_settings_atomic', {
      p_admin_user_id: input.adminUserId,
      p_require_manual_verification: input.requireManualVerification ?? null,
      p_allow_pending_pharmacy_collaboration: input.allowPendingPharmacyCollaboration ?? null,
      p_maintenance_mode: input.maintenanceMode ?? null,
      p_maintenance_message: input.maintenanceMessage ?? null,
      p_clear_maintenance_message: Boolean(input.clearMaintenanceMessage),
      p_platform_status: input.platformStatus ?? null,
      p_admin_alerts_enabled: input.adminAlertsEnabled ?? null,
      p_new_pharmacy_registration_alert: input.newPharmacyRegistrationAlert ?? null,
      p_shortage_alert_threshold_level: input.shortageAlertThresholdLevel ?? null,
      p_admin_session_timeout_minutes: input.adminSessionTimeoutMinutes ?? null,
      p_reason: input.reason,
      p_changes: input.changes,
    });

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to update platform settings: ${error.message}`
      );
    }

    return mapSettingsRow(data as Record<string, unknown>);
  }
}

export const adminSettingsRepository = new SupabaseAdminSettingsRepository();
