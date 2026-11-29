import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  AdminAuditLogItem,
  AdminAuditLogQueryParams,
  IAdminAuditRepository,
} from '../src/repositories/adminAuditRepository.js';
import { AdminAuditService } from '../src/services/adminAuditService.js';
import {
  AdminPharmacyDetails,
  AdminPharmacySummary,
  IAdminVerificationRepository,
  PendingPharmacyRecord,
  PharmacyVerificationEvent,
  VerifyPharmacyRpcResult,
} from '../src/repositories/adminVerificationRepository.js';
import { AdminVerificationService } from '../src/services/adminVerificationService.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const ADMIN_2_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PATIENT_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const PHARMACY_ID = '11111111-1111-4111-8111-111111111111';
const USER_TARGET_ID = '22222222-2222-4222-8222-222222222222';
const MED_TARGET_ID = '33333333-3333-4333-8333-333333333333';

class InMemoryUnifiedAuditStore implements IAdminAuditRepository, IAdminVerificationRepository {
  events: AdminAuditLogItem[] = [];
  private seq = 10;

  reset() {
    this.seq = 10;
    this.events = [
      {
        id: 'pharmacy:1',
        actorId: ADMIN_ID,
        actorEmail: 'admin676@gmail.com',
        actorName: 'Super Admin',
        action: 'APPROVE',
        targetEntityType: 'PHARMACY',
        targetEntityId: PHARMACY_ID,
        targetLabel: 'CarePlus Pharmacy',
        reason: 'Valid drug license verified',
        createdAt: '2026-11-28T10:00:00.000Z',
        metadata: {
          previousStatus: 'PENDING',
          newStatus: 'VERIFIED',
          password: 'should-be-stripped',
          service_role_key: 'should-be-stripped',
        },
      },
      {
        id: 'user:1',
        actorId: ADMIN_ID,
        actorEmail: 'admin676@gmail.com',
        actorName: 'Super Admin',
        action: 'ROLE_CHANGE',
        targetEntityType: 'USER',
        targetEntityId: USER_TARGET_ID,
        targetLabel: 'ops@medifind.in',
        reason: 'Promoted to network admin',
        createdAt: '2026-11-28T12:00:00.000Z',
        metadata: {
          previousRole: 'user',
          newRole: 'network_admin',
          jwt: 'should-be-stripped',
        },
      },
      {
        id: 'medicine:1',
        actorId: ADMIN_2_ID,
        actorEmail: 'catalog-admin@medifind.in',
        actorName: 'Catalog Admin',
        action: 'CREATE',
        targetEntityType: 'MEDICINE',
        targetEntityId: MED_TARGET_ID,
        targetLabel: 'Azithromycin 500mg Tablet',
        reason: 'Initial catalog entry',
        createdAt: '2026-11-29T09:00:00.000Z',
        metadata: {
          dosageForm: 'Tablet',
          token: 'should-be-stripped',
        },
      },
    ];
  }

  async listAuditLogs(params: AdminAuditLogQueryParams): Promise<{
    items: AdminAuditLogItem[];
    total: number;
  }> {
    const q = params.q?.toLowerCase();
    const filtered = this.events.filter((e) => {
      if (params.action && e.action !== params.action) return false;
      if (params.targetType && e.targetEntityType !== params.targetType) return false;
      if (params.adminId && e.actorId !== params.adminId) return false;
      const dateStr = e.createdAt.slice(0, 10);
      if (params.from && dateStr < params.from) return false;
      if (params.to && dateStr > params.to) return false;
      if (q) {
        const matches =
          e.actorId.toLowerCase().includes(q) ||
          (e.actorEmail ?? '').toLowerCase().includes(q) ||
          (e.actorName ?? '').toLowerCase().includes(q) ||
          e.targetEntityId.toLowerCase().includes(q) ||
          (e.targetLabel ?? '').toLowerCase().includes(q) ||
          (e.reason ?? '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });

    filtered.sort((a, b) =>
      params.sortOrder === 'asc'
        ? a.createdAt.localeCompare(b.createdAt)
        : b.createdAt.localeCompare(a.createdAt)
    );

    const start = (params.page - 1) * params.limit;
    return {
      items: filtered.slice(start, start + params.limit),
      total: filtered.length,
    };
  }

  // IAdminVerificationRepository methods to verify pharmacy verification creates audit log
  async listPendingPharmacies(): Promise<PendingPharmacyRecord[]> {
    return [];
  }
  async listAllPharmacies(): Promise<{ items: AdminPharmacySummary[]; total: number }> {
    return { items: [], total: 0 };
  }
  async listPharmaciesByVerificationStatus(): Promise<{
    items: AdminPharmacySummary[];
    total: number;
  }> {
    return { items: [], total: 0 };
  }
  async getPharmacyVerificationById(pharmacyId: string): Promise<AdminPharmacyDetails | null> {
    if (pharmacyId !== PHARMACY_ID) return null;
    return {
      id: PHARMACY_ID,
      name: 'NewCare Pharmacy',
      licenseNumber: 'KA-BLR-9999',
      ownerUserId: OWNER_ID,
      phone: '+919876543210',
      email: 'owner@careplus.in',
      verificationStatus: 'PENDING',
      isLicensedVerified: false,
      isActive: true,
      is24x7: false,
      tier: 'standard',
      verificationRejectionReason: null,
      verifiedAt: null,
      verifiedByUserId: null,
      createdAt: '2026-11-28T00:00:00Z',
      updatedAt: '2026-11-28T00:00:00Z',
      location: {
        address: '100 Feet Road',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        isLocationVerified: false,
      },
    };
  }
  async getPharmacyVerificationDetails(): Promise<AdminPharmacyDetails | null> {
    return null;
  }
  async listVerificationEvents(): Promise<PharmacyVerificationEvent[]> {
    return [];
  }
  async verifyPharmacyAtomic(input: {
    pharmacyId: string;
    adminUserId: string;
    action: 'APPROVE' | 'REJECT';
    reason: string | null;
  }): Promise<VerifyPharmacyRpcResult> {
    const now = '2026-11-29T11:00:00.000Z';
    this.events.push({
      id: `pharmacy:${this.seq++}`,
      actorId: input.adminUserId,
      actorEmail: 'admin676@gmail.com',
      actorName: 'Super Admin',
      action: input.action,
      targetEntityType: 'PHARMACY',
      targetEntityId: input.pharmacyId,
      targetLabel: 'NewCare Pharmacy',
      reason: input.reason,
      createdAt: now,
      metadata: {
        previousStatus: 'PENDING',
        newStatus: input.action === 'APPROVE' ? 'VERIFIED' : 'REJECTED',
      },
    });
    return {
      pharmacyId: input.pharmacyId,
      previousStatus: 'PENDING',
      verificationStatus: input.action === 'APPROVE' ? 'VERIFIED' : 'REJECTED',
      isLicensedVerified: input.action === 'APPROVE',
      verifiedAt: input.action === 'APPROVE' ? now : null,
      verifiedByUserId: input.adminUserId,
      rejectionReason: input.action === 'REJECT' ? input.reason : null,
    };
  }
  async updatePharmacyOperationalStatus(): Promise<VerifyPharmacyRpcResult> {
    throw new Error('Not used in this test');
  }
}

const store = new InMemoryUnifiedAuditStore();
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
    adminAuditService: new AdminAuditService(store),
    adminVerificationService: new AdminVerificationService(store),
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

test('Admin Audit Logs: authz (401/403), pagination, date/action/target/admin filters & sanitization', async () => {
  // 1. Unauthenticated -> 401
  const unauthRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs`);
  assert.equal(unauthRes.status, 401);

  // 2. Unauthorized roles -> 403
  const patientRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
    headers: { Authorization: 'Bearer patient-token' },
  });
  assert.equal(patientRes.status, 403);

  const ownerRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
    headers: { Authorization: 'Bearer owner-token' },
  });
  assert.equal(ownerRes.status, 403);

  // 3. Authorized admin retrieval + pagination
  const page1Res = await fetch(`${baseUrl}/api/v1/admin/audit-logs?page=1&limit=2&sortOrder=desc`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(page1Res.status, 200);
  const page1Json = (await page1Res.json()) as {
    success: boolean;
    data: { items: AdminAuditLogItem[]; pagination: { page: number; limit: number; total: number; totalPages: number } };
  };
  assert.equal(page1Json.success, true);
  assert.equal(page1Json.data.items.length, 2);
  assert.equal(page1Json.data.pagination.total, 3);
  assert.equal(page1Json.data.pagination.totalPages, 2);
  assert.equal(page1Json.data.items[0].id, 'medicine:1');

  // 4. Sensitive metadata keys stripped
  const serialized = JSON.stringify(page1Json);
  assert.equal(serialized.includes('should-be-stripped'), false);
  assert.equal(serialized.includes('service_role_key'), false);

  // 5. Date filtering
  const dateRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs?from=2026-11-29&to=2026-11-29`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(dateRes.status, 200);
  const dateJson = (await dateRes.json()) as { data: { items: AdminAuditLogItem[] } };
  assert.equal(dateJson.data.items.length, 1);
  assert.equal(dateJson.data.items[0].targetEntityType, 'MEDICINE');

  // 6. Action & targetType & adminId filtering
  const actionRes = await fetch(
    `${baseUrl}/api/v1/admin/audit-logs?action=ROLE_CHANGE&targetType=USER&adminId=${ADMIN_ID}`,
    { headers: { Authorization: 'Bearer admin-token' } }
  );
  assert.equal(actionRes.status, 200);
  const actionJson = (await actionRes.json()) as { data: { items: AdminAuditLogItem[] } };
  assert.equal(actionJson.data.items.length, 1);
  assert.equal(actionJson.data.items[0].id, 'user:1');
});

test('Admin Audit Logs: immutability (no edit/delete routes) & pharmacy verification creates audit log', async () => {
  // 1. No edit/delete/create endpoints exposed
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const res = await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
      method,
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: method === 'DELETE' ? undefined : JSON.stringify({ reason: 'tamper' }),
    });
    assert.equal(res.status, 404);
  }

  // 2. Existing pharmacy verification action creates an audit record visible in GET /api/v1/admin/audit-logs
  const verifyRes = await fetch(`${baseUrl}/api/v1/admin/pharmacies/${PHARMACY_ID}/verification`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'REJECT',
      reason: 'Expired pharmacy registration certificate',
    }),
  });
  assert.equal(verifyRes.status, 200);

  const logsRes = await fetch(
    `${baseUrl}/api/v1/admin/audit-logs?action=REJECT&targetType=PHARMACY`,
    { headers: { Authorization: 'Bearer admin-token' } }
  );
  assert.equal(logsRes.status, 200);
  const logsJson = (await logsRes.json()) as { data: { items: AdminAuditLogItem[] } };
  assert.equal(logsJson.data.items.length, 1);
  assert.equal(logsJson.data.items[0].targetEntityId, PHARMACY_ID);
  assert.equal(logsJson.data.items[0].reason, 'Expired pharmacy registration certificate');
});
