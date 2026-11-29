import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  IAdminSettingsRepository,
  PlatformSettingsDto,
  UpdatePlatformSettingsRepoInput,
} from '../src/repositories/adminSettingsRepository.js';
import { AdminSettingsService } from '../src/services/adminSettingsService.js';
import {
  AdminAuditLogItem,
  AdminAuditLogQueryParams,
  IAdminAuditRepository,
} from '../src/repositories/adminAuditRepository.js';
import { AdminAuditService } from '../src/services/adminAuditService.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PATIENT_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

class InMemorySettingsAndAuditStore
  implements IAdminSettingsRepository, IAdminAuditRepository
{
  settings!: PlatformSettingsDto;
  auditEvents: AdminAuditLogItem[] = [];
  private seq = 1;

  reset() {
    this.seq = 1;
    this.auditEvents = [];
    this.settings = {
      pharmacyVerification: {
        requireManualVerification: true,
        allowPendingPharmacyCollaboration: false,
      },
      platformOperations: {
        maintenanceMode: false,
        maintenanceMessage: null,
        platformStatus: 'OPERATIONAL',
      },
      notifications: {
        adminAlertsEnabled: true,
        newPharmacyRegistrationAlert: true,
        shortageAlertThresholdLevel: 'MEDIUM_AND_HIGH',
      },
      sessionAndAccess: {
        adminSessionTimeoutMinutes: 60,
        enforceStrictAdminRbac: true,
        requireAuditReasonOnSensitiveActions: true,
      },
      updatedAt: '2026-11-29T00:00:00.000Z',
      updatedBy: ADMIN_ID,
    };
  }

  async getSettings(): Promise<PlatformSettingsDto> {
    return structuredClone(this.settings);
  }

  async updateSettings(input: UpdatePlatformSettingsRepoInput): Promise<PlatformSettingsDto> {
    const now = new Date().toISOString();
    this.settings = {
      pharmacyVerification: {
        requireManualVerification:
          input.requireManualVerification ??
          this.settings.pharmacyVerification.requireManualVerification,
        allowPendingPharmacyCollaboration:
          input.allowPendingPharmacyCollaboration ??
          this.settings.pharmacyVerification.allowPendingPharmacyCollaboration,
      },
      platformOperations: {
        maintenanceMode:
          input.maintenanceMode ?? this.settings.platformOperations.maintenanceMode,
        maintenanceMessage: input.clearMaintenanceMessage
          ? null
          : input.maintenanceMessage !== undefined
          ? input.maintenanceMessage
          : this.settings.platformOperations.maintenanceMessage,
        platformStatus:
          input.platformStatus ?? this.settings.platformOperations.platformStatus,
      },
      notifications: {
        adminAlertsEnabled:
          input.adminAlertsEnabled ?? this.settings.notifications.adminAlertsEnabled,
        newPharmacyRegistrationAlert:
          input.newPharmacyRegistrationAlert ??
          this.settings.notifications.newPharmacyRegistrationAlert,
        shortageAlertThresholdLevel:
          input.shortageAlertThresholdLevel ??
          this.settings.notifications.shortageAlertThresholdLevel,
      },
      sessionAndAccess: {
        ...this.settings.sessionAndAccess,
        adminSessionTimeoutMinutes:
          input.adminSessionTimeoutMinutes ??
          this.settings.sessionAndAccess.adminSessionTimeoutMinutes,
      },
      updatedAt: now,
      updatedBy: input.adminUserId,
    };

    this.auditEvents.push({
      id: `settings:${this.seq++}`,
      actorId: input.adminUserId,
      actorEmail: 'admin676@gmail.com',
      actorName: 'Super Admin',
      action: 'UPDATE',
      targetEntityType: 'SETTINGS',
      targetEntityId: '00000000-0000-0000-0000-000000000001',
      targetLabel: 'Platform Settings',
      reason: input.reason,
      createdAt: now,
      metadata: input.changes,
    });

    return structuredClone(this.settings);
  }

  async listAuditLogs(params: AdminAuditLogQueryParams): Promise<{
    items: AdminAuditLogItem[];
    total: number;
  }> {
    const filtered = this.auditEvents.filter(
      (e) => !params.targetType || e.targetEntityType === params.targetType
    );
    return {
      items: filtered,
      total: filtered.length,
    };
  }
}

const store = new InMemorySettingsAndAuditStore();
const mockTokenVerifier: TokenVerifier = async (token: string) => {
  if (token === 'admin-token') {
    return { id: ADMIN_ID, email: 'admin676@gmail.com', role: 'super_admin' };
  }
  if (token === 'owner-token') {
    return { id: OWNER_ID, email: 'owner@careplus.in', role: 'pharmacy_owner' };
  }
  if (token === 'patient-token') {
    return { id: PATIENT_ID, email: 'patient@example.com', role: 'patient' };
  }
  return null;
};

let server: http.Server;
let baseUrl = '';

before(async () => {
  const app = createApp({
    adminSettingsService: new AdminSettingsService(store),
    adminAuditService: new AdminAuditService(store),
    tokenVerifier: mockTokenVerifier,
    adminRoleChecker: async (userId: string) => (userId === ADMIN_ID ? 'super_admin' : null),
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(() => {
  store.reset();
});

test('Admin Settings: authz (401/403), GET persisted settings, secret exclusion', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/v1/admin/settings`);
  assert.equal(unauthRes.status, 401);

  const patientRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    headers: { Authorization: 'Bearer patient-token' },
  });
  assert.equal(patientRes.status, 403);

  const ownerRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    headers: { Authorization: 'Bearer owner-token' },
  });
  assert.equal(ownerRes.status, 403);

  const okRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as {
    success: boolean;
    data: { settings: PlatformSettingsDto };
  };
  assert.equal(okJson.success, true);
  assert.equal(okJson.data.settings.pharmacyVerification.requireManualVerification, true);
  assert.equal(okJson.data.settings.sessionAndAccess.adminSessionTimeoutMinutes, 60);

  const serialized = JSON.stringify(okJson).toLowerCase();
  assert.equal(serialized.includes('service_role'), false);
  assert.equal(serialized.includes('jwtsecret'), false);
  assert.equal(serialized.includes('password'), false);
});

test('Admin Settings: PATCH validation, security policy protection, persistence & audit log', async () => {
  // 1. Unknown/unsupported setting key -> 400
  const unknownKeyRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      unknownSection: { foo: 'bar' },
    }),
  });
  assert.equal(unknownKeyRes.status, 400);

  // 2. Weakening mandatory security control -> 403 SECURITY_POLICY_VIOLATION
  const weakenRbacRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sessionAndAccess: { enforceStrictAdminRbac: false },
    }),
  });
  assert.equal(weakenRbacRes.status, 403);

  // 3. Valid update -> 200 + persists + creates audit event
  const patchRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      platformOperations: {
        maintenanceMode: true,
        maintenanceMessage: 'Scheduled database maintenance window',
      },
      notifications: {
        shortageAlertThresholdLevel: 'HIGH_ONLY',
      },
      sessionAndAccess: {
        adminSessionTimeoutMinutes: 30,
      },
      reason: 'Scheduled maintenance window',
    }),
  });
  assert.equal(patchRes.status, 200);
  const patchJson = (await patchRes.json()) as {
    success: boolean;
    message: string;
    data: { settings: PlatformSettingsDto };
  };
  assert.equal(patchJson.success, true);
  assert.equal(patchJson.message, 'Settings updated successfully');
  assert.equal(patchJson.data.settings.platformOperations.maintenanceMode, true);
  assert.equal(patchJson.data.settings.platformOperations.platformStatus, 'MAINTENANCE');
  assert.equal(patchJson.data.settings.notifications.shortageAlertThresholdLevel, 'HIGH_ONLY');
  assert.equal(patchJson.data.settings.sessionAndAccess.adminSessionTimeoutMinutes, 30);

  // 4. Subsequent GET returns persisted settings
  const getAfterRes = await fetch(`${baseUrl}/api/v1/admin/settings`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(getAfterRes.status, 200);
  const getAfterJson = (await getAfterRes.json()) as {
    data: { settings: PlatformSettingsDto };
  };
  assert.equal(getAfterJson.data.settings.platformOperations.maintenanceMode, true);
  assert.equal(
    getAfterJson.data.settings.platformOperations.maintenanceMessage,
    'Scheduled database maintenance window'
  );

  // 5. Audit log event created & visible via GET /api/v1/admin/audit-logs?targetType=SETTINGS
  const auditRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs?targetType=SETTINGS`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(auditRes.status, 200);
  const auditJson = (await auditRes.json()) as {
    data: { items: AdminAuditLogItem[] };
  };
  assert.equal(auditJson.data.items.length, 1);
  assert.equal(auditJson.data.items[0].reason, 'Scheduled maintenance window');
  assert.equal(auditJson.data.items[0].action, 'UPDATE');
});
