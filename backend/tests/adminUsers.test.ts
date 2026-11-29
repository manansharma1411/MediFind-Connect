import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  AdminUserEventRecord,
  AdminUserSummaryRecord,
  IAdminUserRepository,
} from '../src/repositories/adminUserRepository.js';
import { AdminUserService } from '../src/services/adminUserService.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PATIENT_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const STAFF_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';

class InMemoryAdminUserStore implements IAdminUserRepository {
  users: AdminUserSummaryRecord[] = [];
  events: AdminUserEventRecord[] = [];
  private seq = 1;

  reset() {
    this.events = [];
    this.seq = 1;
    this.users = [
      {
        id: ADMIN_ID,
        displayName: 'Super Admin',
        email: 'admin676@gmail.com',
        role: 'super_admin',
        status: 'ACTIVE',
        associatedPharmacy: null,
        createdAt: '2026-11-20T10:00:00Z',
        lastSignInAt: '2026-11-29T06:00:00Z',
      },
      {
        id: OWNER_ID,
        displayName: 'CarePlus Owner',
        email: 'manan.14ymn@gmail.com',
        role: 'pharmacy_owner',
        status: 'ACTIVE',
        associatedPharmacy: {
          id: '11111111-1111-4111-8111-1111111111a1',
          name: 'CarePlus',
          verificationStatus: 'VERIFIED',
          isActive: true,
        },
        createdAt: '2026-11-22T10:00:00Z',
        lastSignInAt: '2026-11-28T15:00:00Z',
      },
      {
        id: STAFF_ID,
        displayName: 'Dispenser Staff',
        email: 'staff@careplus.in',
        role: 'pharmacy_staff',
        status: 'SUSPENDED',
        associatedPharmacy: {
          id: '11111111-1111-4111-8111-1111111111a1',
          name: 'CarePlus',
          verificationStatus: 'VERIFIED',
          isActive: true,
        },
        createdAt: '2026-11-23T10:00:00Z',
        lastSignInAt: null,
      },
      {
        id: PATIENT_ID,
        displayName: 'Aarav Sharma',
        email: 'aarav.patient@example.com',
        role: 'patient',
        status: 'ACTIVE',
        associatedPharmacy: null,
        createdAt: '2026-11-25T10:00:00Z',
        lastSignInAt: '2026-11-27T12:00:00Z',
      },
    ];
  }

  async listAllUsersWithRoles(): Promise<AdminUserSummaryRecord[]> {
    return this.users.map((u) => ({ ...u }));
  }

  async getUserById(userId: string): Promise<AdminUserSummaryRecord | null> {
    const found = this.users.find((u) => u.id === userId);
    return found ? { ...found } : null;
  }

  async countActivePlatformAdmins(): Promise<number> {
    return this.users.filter(
      (u) =>
        u.status === 'ACTIVE' &&
        (u.role === 'super_admin' || u.role === 'network_admin' || u.role === 'admin')
    ).length;
  }

  async setUserBanStatus(params: { userId: string; suspend: boolean }): Promise<void> {
    const u = this.users.find((x) => x.id === params.userId);
    if (u) u.status = params.suspend ? 'SUSPENDED' : 'ACTIVE';
  }

  async setUserAdminRole(params: {
    userId: string;
    targetRole: 'super_admin' | 'network_admin' | 'admin' | 'user';
  }): Promise<void> {
    const u = this.users.find((x) => x.id === params.userId);
    if (!u) return;
    if (params.targetRole === 'user') {
      u.role = u.associatedPharmacy ? 'pharmacy_owner' : 'patient';
    } else {
      u.role = params.targetRole;
    }
  }

  async listUserEvents(userId: string): Promise<AdminUserEventRecord[]> {
    return this.events
      .filter((e) => e.targetUserId === userId)
      .sort((a, b) => b.id - a.id);
  }

  async recordUserEvent(event: Omit<AdminUserEventRecord, 'id' | 'createdAt'>): Promise<void> {
    this.events.push({
      id: this.seq++,
      ...event,
      createdAt: new Date().toISOString(),
    });
  }
}

const store = new InMemoryAdminUserStore();
const adminUserService = new AdminUserService(store);

const mockTokenVerifier: TokenVerifier = async (token: string) => {
  if (token === 'token-admin') {
    return { id: ADMIN_ID, email: 'admin676@gmail.com', appRole: 'super_admin' };
  }
  if (token === 'token-owner') {
    return { id: OWNER_ID, email: 'manan.14ymn@gmail.com', appRole: null };
  }
  if (token === 'token-patient') {
    return { id: PATIENT_ID, email: 'aarav.patient@example.com', appRole: null };
  }
  return null;
};

let server: http.Server;
let baseUrl: string;

before(async () => {
  const app = createApp({
    adminUserService,
    tokenVerifier: mockTokenVerifier,
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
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

test('Admin Users: authz (401/403), listing, search, role & status filtering, pagination & details', async () => {
  // 1. Unauthenticated -> 401
  assert.equal((await fetch(`${baseUrl}/api/v1/admin/users`)).status, 401);

  // 2. Patient -> 403
  assert.equal(
    (
      await fetch(`${baseUrl}/api/v1/admin/users`, {
        headers: { Authorization: 'Bearer token-patient' },
      })
    ).status,
    403
  );

  // 3. Pharmacy owner -> 403
  assert.equal(
    (
      await fetch(`${baseUrl}/api/v1/admin/users`, {
        headers: { Authorization: 'Bearer token-owner' },
      })
    ).status,
    403
  );

  // 4. Admin lists users with pagination & sortBy name asc
  const listRes = await fetch(
    `${baseUrl}/api/v1/admin/users?sortBy=name&sortOrder=asc&page=1&limit=2`,
    { headers: { Authorization: 'Bearer token-admin' } }
  );
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.success, true);
  assert.equal(listJson.data.items.length, 2);
  assert.equal(listJson.data.items[0].displayName, 'Aarav Sharma');
  assert.equal(listJson.data.pagination.total, 4);
  assert.equal(listJson.data.pagination.totalPages, 2);

  // 5. Search by name / email
  const searchRes = await fetch(`${baseUrl}/api/v1/admin/users?q=manan.14ymn`, {
    headers: { Authorization: 'Bearer token-admin' },
  });
  const searchJson = await searchRes.json();
  assert.equal(searchJson.data.items.length, 1);
  assert.equal(searchJson.data.items[0].id, OWNER_ID);

  // 6. Filter by role
  const roleRes = await fetch(`${baseUrl}/api/v1/admin/users?role=pharmacy_owner`, {
    headers: { Authorization: 'Bearer token-admin' },
  });
  const roleJson = await roleRes.json();
  assert.equal(roleJson.data.items.length, 1);
  assert.equal(roleJson.data.items[0].role, 'pharmacy_owner');

  // 7. Filter by status
  const statusRes = await fetch(`${baseUrl}/api/v1/admin/users?status=SUSPENDED`, {
    headers: { Authorization: 'Bearer token-admin' },
  });
  const statusJson = await statusRes.json();
  assert.equal(statusJson.data.items.length, 1);
  assert.equal(statusJson.data.items[0].id, STAFF_ID);

  // 8. User details include associatedPharmacy and zero secrets
  const detailRes = await fetch(`${baseUrl}/api/v1/admin/users/${OWNER_ID}`, {
    headers: { Authorization: 'Bearer token-admin' },
  });
  assert.equal(detailRes.status, 200);
  const detailJson = await detailRes.json();
  assert.equal(detailJson.data.user.associatedPharmacy.name, 'CarePlus');
  assert.equal(JSON.stringify(detailJson).includes('password'), false);
});

test('Admin Users: suspension, reactivation, role escalation protection, last-admin guard & audit logs', async () => {
  // 1. Unauthorized role escalation rejected -> 403
  const escalateRes = await fetch(`${baseUrl}/api/v1/admin/users/${PATIENT_ID}/role`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer token-patient',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'super_admin', reason: 'Self-grant attempt' }),
  });
  assert.equal(escalateRes.status, 403);

  // 2. Last active admin cannot be suspended or demoted -> 409 LAST_ADMIN_PROTECTED
  const suspendLastAdmin = await fetch(`${baseUrl}/api/v1/admin/users/${ADMIN_ID}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer token-admin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'SUSPEND', reason: 'Attempt to lock out last admin' }),
  });
  assert.equal(suspendLastAdmin.status, 409);

  const demoteLastAdmin = await fetch(`${baseUrl}/api/v1/admin/users/${ADMIN_ID}/role`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer token-admin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'user', reason: 'Attempt to demote last admin' }),
  });
  assert.equal(demoteLastAdmin.status, 409);

  // 3. Suspend & reactivate patient + verify audit log
  const suspendPatient = await fetch(`${baseUrl}/api/v1/admin/users/${PATIENT_ID}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer token-admin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'SUSPEND', reason: 'Repeated abusive search bursts' }),
  });
  assert.equal(suspendPatient.status, 200);
  assert.equal((await suspendPatient.json()).data.status, 'SUSPENDED');

  const reactivatePatient = await fetch(
    `${baseUrl}/api/v1/admin/users/${PATIENT_ID}/status`,
    {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer token-admin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'REACTIVATE', reason: 'Appeal reviewed and cleared' }),
    }
  );
  assert.equal(reactivatePatient.status, 200);
  assert.equal((await reactivatePatient.json()).data.status, 'ACTIVE');

  // 4. Promote patient to network_admin -> audit log records ROLE_CHANGE
  const promoteRes = await fetch(`${baseUrl}/api/v1/admin/users/${PATIENT_ID}/role`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer token-admin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'network_admin', reason: 'Appointed regional compliance lead' }),
  });
  assert.equal(promoteRes.status, 200);
  assert.equal((await promoteRes.json()).data.role, 'network_admin');

  const detailAfter = await (
    await fetch(`${baseUrl}/api/v1/admin/users/${PATIENT_ID}`, {
      headers: { Authorization: 'Bearer token-admin' },
    })
  ).json();
  assert.equal(detailAfter.data.activityHistory.length, 3);
  assert.equal(detailAfter.data.activityHistory[0].action, 'ROLE_CHANGE');
  assert.equal(detailAfter.data.activityHistory[1].action, 'REACTIVATE');
  assert.equal(detailAfter.data.activityHistory[2].action, 'SUSPEND');
});
