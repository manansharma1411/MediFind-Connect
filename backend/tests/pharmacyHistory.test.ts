import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  AddInventoryItemInput,
  AdjustInventoryInput,
  InventoryMovementRecord,
  IPharmacyRepository,
  OperatingHourEntry,
  PharmacyProfileRecord,
  PharmacyStaffMembership,
  PrivateInventoryItemRecord,
  RegisterPharmacyInput,
  UpdateInventoryItemInput,
  UpdatePharmacyProfileInput,
} from '../src/repositories/pharmacyRepository.js';
import { PharmacyService } from '../src/services/pharmacyService.js';

const OWNER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const UNRELATED_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const INACTIVE_STAFF_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';

const PHARM_A_ID = '11111111-1111-4111-8111-111111111111';
const PHARM_B_ID = '22222222-2222-4222-8222-222222222222';
const MED_1_ID = 'aaaa1111-1111-4111-8111-111111111111';
const MED_2_ID = 'aaaa2222-2222-4222-8222-222222222222';

class InMemoryHistoryRepo implements IPharmacyRepository {
  pharmacies: PharmacyProfileRecord[] = [];
  memberships: PharmacyStaffMembership[] = [];
  historyByPharmacy = new Map<string, InventoryMovementRecord[]>();

  reset() {
    this.pharmacies = [
      {
        id: PHARM_A_ID,
        ownerUserId: OWNER_A_ID,
        name: 'CarePlus Pharmacy',
        licenseNumber: 'KA-BLR-1001',
        isLicensedVerified: true,
        verificationStatus: 'VERIFIED',
        phone: '+919876543210',
        email: 'careplus@example.com',
        isActive: true,
        is24x7: false,
        tier: 'standard',
        isDemo: false,
        location: {
          address: '100 Feet Road',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
          isLocationVerified: true,
        },
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-29T00:00:00Z',
      },
      {
        id: PHARM_B_ID,
        ownerUserId: OWNER_B_ID,
        name: 'EmptyHistory Pharmacy',
        licenseNumber: 'KA-BLR-1002',
        isLicensedVerified: true,
        verificationStatus: 'VERIFIED',
        phone: '+919876543211',
        email: 'empty@example.com',
        isActive: true,
        is24x7: false,
        tier: 'standard',
        isDemo: false,
        location: {
          address: 'MG Road',
          area: 'Central',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560001',
          lat: 12.975,
          lng: 77.605,
          isLocationVerified: true,
        },
        createdAt: '2026-11-02T00:00:00Z',
        updatedAt: '2026-11-29T00:00:00Z',
      },
    ];

    this.memberships = [
      { pharmacyId: PHARM_A_ID, userId: OWNER_A_ID, staffRole: 'owner', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: INACTIVE_STAFF_ID, staffRole: 'manager', isActive: false },
      { pharmacyId: PHARM_B_ID, userId: OWNER_B_ID, staffRole: 'owner', isActive: true },
    ];

    this.historyByPharmacy.set(PHARM_A_ID, [
      {
        id: 1,
        inventoryId: 'inv-1',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        movementType: 'ADD',
        deltaQuantity: 50,
        previousQuantity: 0,
        resultingQuantity: 50,
        reason: 'INITIAL_STOCK',
        actorId: OWNER_A_ID,
        notes: 'Opening stock',
        createdAt: '2026-11-28T09:00:00Z',
      },
      {
        id: 2,
        inventoryId: 'inv-2',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_2_ID,
        medicineName: 'Amoxicillin 500mg Capsule',
        movementType: 'SALE',
        deltaQuantity: -5,
        previousQuantity: 25,
        resultingQuantity: 20,
        reason: 'SALE',
        actorId: OWNER_A_ID,
        notes: 'Dispensed Rx',
        createdAt: '2026-11-29T14:00:00Z',
      },
    ]);
    this.historyByPharmacy.set(PHARM_B_ID, []);
  }

  async findPharmacyByUserId(userId: string): Promise<PharmacyProfileRecord | null> {
    return this.pharmacies.find((p) => p.ownerUserId === userId) ?? null;
  }

  async findPharmacyById(pharmacyId: string): Promise<PharmacyProfileRecord | null> {
    return this.pharmacies.find((p) => p.id === pharmacyId) ?? null;
  }

  async findStaffMembership(
    pharmacyId: string,
    userId: string
  ): Promise<PharmacyStaffMembership | null> {
    return (
      this.memberships.find((m) => m.pharmacyId === pharmacyId && m.userId === userId) ?? null
    );
  }

  async getPharmacyHistory(pharmacyId: string, limit = 500): Promise<InventoryMovementRecord[]> {
    return (this.historyByPharmacy.get(pharmacyId) ?? []).slice(0, limit);
  }

  async getRecentMovements(pharmacyId: string, limit: number): Promise<InventoryMovementRecord[]> {
    return this.getPharmacyHistory(pharmacyId, limit);
  }

  // Unused methods
  async createPharmacyForUser(_uid: string, _in: RegisterPharmacyInput): Promise<PharmacyProfileRecord> {
    throw new Error('Not used');
  }
  async updatePharmacyProfile(_id: string, _in: UpdatePharmacyProfileInput): Promise<PharmacyProfileRecord> {
    throw new Error('Not used');
  }
  async getOperatingHours(_id: string): Promise<OperatingHourEntry[]> {
    return [];
  }
  async upsertOperatingHours(_id: string, h: OperatingHourEntry[]): Promise<OperatingHourEntry[]> {
    return h;
  }
  async listAllInventory(_pid: string): Promise<PrivateInventoryItemRecord[]> {
    return [];
  }
  async getInventoryItem(_pid: string, _iid: string): Promise<PrivateInventoryItemRecord | null> {
    return null;
  }
  async addInventoryItem(_pid: string, _uid: string, _in: AddInventoryItemInput): Promise<PrivateInventoryItemRecord> {
    throw new Error('Not used');
  }
  async updateInventoryItem(_pid: string, _iid: string, _in: UpdateInventoryItemInput): Promise<PrivateInventoryItemRecord> {
    throw new Error('Not used');
  }
  async adjustInventoryAtomic(_pid: string, _iid: string, _uid: string, _in: AdjustInventoryInput) {
    throw new Error('Not used');
  }
  async getItemHistory(_pid: string, _iid: string): Promise<InventoryMovementRecord[]> {
    return [];
  }
}

const repo = new InMemoryHistoryRepo();
const tokenMap: Record<string, { id: string; email: string }> = {
  'owner-a': { id: OWNER_A_ID, email: 'owner-a@example.com' },
  'owner-b': { id: OWNER_B_ID, email: 'owner-b@example.com' },
  unrelated: { id: UNRELATED_ID, email: 'unrelated@example.com' },
  'inactive-a': { id: INACTIVE_STAFF_ID, email: 'inactive@example.com' },
};
const mockTokenVerifier: TokenVerifier = async (token: string) => tokenMap[token] ?? null;

let server: http.Server;
let baseUrl = '';

before(async () => {
  const app = createApp({
    pharmacyService: new PharmacyService(repo),
    tokenVerifier: mockTokenVerifier,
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
  repo.reset();
});

test('Pharmacy Stock History: valid /me/history & /:id/history queries, filtering, pagination & empty results', async () => {
  // 1. Valid /me/history
  const meRes = await fetch(`${baseUrl}/api/v1/pharmacies/me/history`, {
    headers: { Authorization: 'Bearer owner-a' },
  });
  assert.equal(meRes.status, 200);
  const meJson = (await meRes.json()) as {
    success: boolean;
    data: { items: InventoryMovementRecord[]; pagination: { total: number; totalPages: number } };
  };
  assert.equal(meJson.success, true);
  assert.equal(meJson.data.items.length, 2);
  assert.equal(meJson.data.items[0].movementType, 'SALE'); // desc default

  // 2. Valid /:id/history with movementType filter & pagination
  const filteredRes = await fetch(
    `${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history?movementType=ADD&page=1&limit=10`,
    { headers: { Authorization: 'Bearer owner-a' } }
  );
  assert.equal(filteredRes.status, 200);
  const filteredJson = (await filteredRes.json()) as {
    data: { items: InventoryMovementRecord[]; pagination: { total: number } };
  };
  assert.equal(filteredJson.data.pagination.total, 1);
  assert.equal(filteredJson.data.items[0].medicineName, 'Paracetamol 500mg Tablet');

  // 3. Empty history results
  const emptyRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_B_ID}/history`, {
    headers: { Authorization: 'Bearer owner-b' },
  });
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as {
    data: { items: InventoryMovementRecord[]; pagination: { total: number; totalPages: number } };
  };
  assert.equal(emptyJson.data.items.length, 0);
  assert.equal(emptyJson.data.pagination.total, 0);
  assert.equal(emptyJson.data.pagination.totalPages, 0);
});

test('Pharmacy Stock History: field-level 400 validation errors & 401/403 authz', async () => {
  // 1. Invalid pharmacy UUID -> 400 identifying 'id'
  const badIdRes = await fetch(`${baseUrl}/api/v1/pharmacies/not-a-uuid/history`, {
    headers: { Authorization: 'Bearer owner-a' },
  });
  assert.equal(badIdRes.status, 400);
  const badIdJson = (await badIdRes.json()) as {
    error: { code: string; message: string; details: Array<{ path: string }> };
  };
  assert.equal(badIdJson.error.code, 'VALIDATION_ERROR');
  assert.ok(badIdJson.error.message.includes('id'));
  assert.equal(badIdJson.error.details[0].path, 'id');

  // 2. Invalid itemId UUID on item history -> 400 identifying 'itemId'
  const badItemRes = await fetch(`${baseUrl}/api/v1/pharmacies/me/inventory/all/history`, {
    headers: { Authorization: 'Bearer owner-a' },
  });
  assert.equal(badItemRes.status, 400);
  const badItemJson = (await badItemRes.json()) as {
    error: { message: string; details: Array<{ path: string }> };
  };
  assert.ok(badItemJson.error.message.includes('itemId'));

  // 3. Invalid movementType -> 400 identifying 'movementType'
  const badMoveRes = await fetch(
    `${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history?movementType=INVALID_TYPE`,
    { headers: { Authorization: 'Bearer owner-a' } }
  );
  assert.equal(badMoveRes.status, 400);
  const badMoveJson = (await badMoveRes.json()) as { error: { message: string } };
  assert.ok(badMoveJson.error.message.includes('movementType'));

  // 4. Invalid pagination -> 400 identifying 'limit'
  const badPageRes = await fetch(
    `${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history?page=0&limit=500`,
    { headers: { Authorization: 'Bearer owner-a' } }
  );
  assert.equal(badPageRes.status, 400);
  const badPageJson = (await badPageRes.json()) as { error: { message: string } };
  assert.ok(badPageJson.error.message.includes('page'));
  assert.ok(badPageJson.error.message.includes('limit'));

  // 5. Unauthenticated -> 401
  const unauthRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history`);
  assert.equal(unauthRes.status, 401);

  // 6. Unrelated user & inactive staff -> 403
  const unrelRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history`, {
    headers: { Authorization: 'Bearer unrelated' },
  });
  assert.equal(unrelRes.status, 403);

  const inactiveRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history`, {
    headers: { Authorization: 'Bearer inactive-a' },
  });
  assert.equal(inactiveRes.status, 403);

  // 7. Cross-pharmacy access (Owner B requesting Pharmacy A) -> 403
  const crossRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/history`, {
    headers: { Authorization: 'Bearer owner-b' },
  });
  assert.equal(crossRes.status, 403);
});
