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
const MANAGER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const DISPENSER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const INACTIVE_STAFF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const OWNER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

const PHARM_A_ID = '11111111-1111-4111-8111-111111111111';
const PHARM_B_ID = '22222222-2222-4222-8222-222222222222';
const NONEXISTENT_PHARM_ID = '99999999-9999-4999-8999-999999999999';

class InMemoryProfileRepo implements IPharmacyRepository {
  pharmacies: PharmacyProfileRecord[] = [];
  memberships: PharmacyStaffMembership[] = [];
  hoursByPharmacy = new Map<string, OperatingHourEntry[]>();

  reset() {
    this.pharmacies = [
      {
        id: PHARM_A_ID,
        ownerUserId: OWNER_A_ID,
        name: 'CarePlus Pharmacy',
        licenseNumber: 'KA-BLR-1001',
        isLicensedVerified: false,
        verificationStatus: 'PENDING',
        phone: '+919876543210',
        email: 'careplus@example.com',
        isActive: true,
        is24x7: false,
        tier: 'standard',
        isDemo: false,
        location: {
          address: '100 Feet Road, Indiranagar',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
          isLocationVerified: false,
        },
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-29T00:00:00Z',
      },
      {
        id: PHARM_B_ID,
        ownerUserId: OWNER_B_ID,
        name: 'MedTrust Pharmacy',
        licenseNumber: 'KA-BLR-1002',
        isLicensedVerified: true,
        verificationStatus: 'VERIFIED',
        phone: '+919876543211',
        email: 'medtrust@example.com',
        isActive: true,
        is24x7: true,
        tier: 'hub',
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
      { pharmacyId: PHARM_A_ID, userId: MANAGER_A_ID, staffRole: 'manager', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: DISPENSER_A_ID, staffRole: 'dispenser', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: INACTIVE_STAFF_ID, staffRole: 'manager', isActive: false },
      { pharmacyId: PHARM_B_ID, userId: OWNER_B_ID, staffRole: 'owner', isActive: true },
    ];

    this.hoursByPharmacy.set(PHARM_A_ID, [
      {
        dayOfWeek: 1,
        openTime: '09:00',
        closeTime: '21:00',
        isClosed: false,
        timezone: 'Asia/Kolkata',
      },
    ]);
    this.hoursByPharmacy.set(PHARM_B_ID, []);
  }

  async findPharmacyByUserId(userId: string): Promise<PharmacyProfileRecord | null> {
    return this.pharmacies.find((p) => p.ownerUserId === userId) ?? null;
  }

  async findPharmacyById(pharmacyId: string): Promise<PharmacyProfileRecord | null> {
    const found = this.pharmacies.find((p) => p.id === pharmacyId);
    return found ? structuredClone(found) : null;
  }

  async findStaffMembership(
    pharmacyId: string,
    userId: string
  ): Promise<PharmacyStaffMembership | null> {
    return (
      this.memberships.find((m) => m.pharmacyId === pharmacyId && m.userId === userId) ?? null
    );
  }

  async updatePharmacyProfile(
    pharmacyId: string,
    input: UpdatePharmacyProfileInput
  ): Promise<PharmacyProfileRecord> {
    const idx = this.pharmacies.findIndex((p) => p.id === pharmacyId);
    if (idx === -1) throw new Error('Not found');
    const cur = this.pharmacies[idx];
    const updated: PharmacyProfileRecord = {
      ...cur,
      name: input.name ?? cur.name,
      phone: input.phone ?? cur.phone,
      email: input.email !== undefined ? input.email : cur.email,
      licenseNumber:
        input.licenseNumber !== undefined ? input.licenseNumber : cur.licenseNumber,
      is24x7: input.is24x7 ?? cur.is24x7,
      location: input.location
        ? { ...cur.location, ...input.location }
        : cur.location,
      updatedAt: new Date().toISOString(),
    };
    this.pharmacies[idx] = updated;
    return structuredClone(updated);
  }

  async getOperatingHours(pharmacyId: string): Promise<OperatingHourEntry[]> {
    return structuredClone(this.hoursByPharmacy.get(pharmacyId) ?? []);
  }

  async upsertOperatingHours(
    pharmacyId: string,
    hours: OperatingHourEntry[]
  ): Promise<OperatingHourEntry[]> {
    this.hoursByPharmacy.set(pharmacyId, structuredClone(hours));
    return structuredClone(hours);
  }

  // Unused methods
  async createPharmacyForUser(_uid: string, _in: RegisterPharmacyInput): Promise<PharmacyProfileRecord> {
    throw new Error('Not used');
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
  async getRecentMovements(_pid: string, _l: number): Promise<InventoryMovementRecord[]> {
    return [];
  }
}

const repo = new InMemoryProfileRepo();
const tokenMap: Record<string, { id: string; email: string }> = {
  'owner-a': { id: OWNER_A_ID, email: 'owner-a@example.com' },
  'manager-a': { id: MANAGER_A_ID, email: 'manager-a@example.com' },
  'dispenser-a': { id: DISPENSER_A_ID, email: 'dispenser-a@example.com' },
  'inactive-a': { id: INACTIVE_STAFF_ID, email: 'inactive-a@example.com' },
  'owner-b': { id: OWNER_B_ID, email: 'owner-b@example.com' },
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

test('Pharmacy Profile: GET /:id retrieval, authz (401/403), 404 nonexistent & inactive membership', async () => {
  // Missing JWT -> 401
  const missingRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}`);
  assert.equal(missingRes.status, 401);

  // Invalid JWT -> 401
  const invalidRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}`, {
    headers: { Authorization: 'Bearer bad-jwt' },
  });
  assert.equal(invalidRes.status, 401);

  // Nonexistent pharmacy -> 404
  const notFoundRes = await fetch(`${baseUrl}/api/v1/pharmacies/${NONEXISTENT_PHARM_ID}`, {
    headers: { Authorization: 'Bearer owner-a' },
  });
  assert.equal(notFoundRes.status, 404);

  // Cross-pharmacy access -> 403
  const crossRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}`, {
    headers: { Authorization: 'Bearer owner-b' },
  });
  assert.equal(crossRes.status, 403);

  // Inactive membership -> 403
  const inactiveRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}`, {
    headers: { Authorization: 'Bearer inactive-a' },
  });
  assert.equal(inactiveRes.status, 403);

  // Authorized owner & dispenser can retrieve profile -> 200
  const okRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}`, {
    headers: { Authorization: 'Bearer dispenser-a' },
  });
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as {
    success: boolean;
    data: { pharmacy: PharmacyProfileRecord & { address: unknown; operatingHours: OperatingHourEntry[] } };
  };
  assert.equal(okJson.success, true);
  assert.equal(okJson.data.pharmacy.id, PHARM_A_ID);
  assert.equal(okJson.data.pharmacy.licenseNumber, 'KA-BLR-1001');
  assert.equal(okJson.data.pharmacy.verificationStatus, 'PENDING');
  assert.equal(okJson.data.pharmacy.operatingHours.length, 1);
  assert.ok(okJson.data.pharmacy.address);
});

test('Pharmacy Profile: PUT /:id/profile updates, role enforcement, validation & protected fields', async () => {
  // 1. Dispenser attempting restricted update -> 403
  const dispRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/profile`, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer dispenser-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ phone: '+919900112233' }),
  });
  assert.equal(dispRes.status, 403);

  // 2. Invalid profile data (bad pincode) -> 400
  const badDataRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/profile`, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer owner-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      location: { pincode: '000123' },
    }),
  });
  assert.equal(badDataRes.status, 400);

  // 3. Attempt to modify protected verification fields -> 400 VALIDATION_ERROR
  const tamperRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/profile`, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer owner-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      verificationStatus: 'VERIFIED',
      isLicensedVerified: true,
    }),
  });
  assert.equal(tamperRes.status, 400);

  // 4. Permitted update by manager -> 200 & persisted
  const okUpdateRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/profile`, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer manager-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      phone: '+919988776655',
      is24x7: true,
      location: { pincode: '560039' },
      operatingHours: [
        {
          dayOfWeek: 0,
          openTime: '08:00',
          closeTime: '22:00',
          isClosed: false,
          timezone: 'Asia/Kolkata',
        },
      ],
    }),
  });
  assert.equal(okUpdateRes.status, 200);
  const okUpdateJson = (await okUpdateRes.json()) as {
    success: boolean;
    data: { pharmacy: PharmacyProfileRecord & { operatingHours: OperatingHourEntry[] } };
  };
  assert.equal(okUpdateJson.success, true);
  assert.equal(okUpdateJson.data.pharmacy.phone, '+919988776655');
  assert.equal(okUpdateJson.data.pharmacy.is24x7, true);
  assert.equal(okUpdateJson.data.pharmacy.location.pincode, '560039');
  assert.equal(okUpdateJson.data.pharmacy.verificationStatus, 'PENDING');
  assert.equal(okUpdateJson.data.pharmacy.isLicensedVerified, false);
  assert.equal(okUpdateJson.data.pharmacy.operatingHours[0].openTime, '08:00');
});
