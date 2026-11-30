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
import { PharmacyAlert, PharmacyService } from '../src/services/pharmacyService.js';

const OWNER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const UNRELATED_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const INACTIVE_STAFF_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
const OWNER_REJECTED_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5';

const PHARM_A_ID = '11111111-1111-4111-8111-111111111111';
const PHARM_B_ID = '22222222-2222-4222-8222-222222222222';
const PHARM_REJECTED_ID = '44444444-4444-4444-8444-444444444444';

function isoDaysFromToday(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

class InMemoryAlertsRepo implements IPharmacyRepository {
  pharmacies: PharmacyProfileRecord[] = [];
  memberships: PharmacyStaffMembership[] = [];
  inventoryByPharmacy = new Map<string, PrivateInventoryItemRecord[]>();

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
        name: 'Healthy Pharmacy',
        licenseNumber: 'KA-BLR-1002',
        isLicensedVerified: true,
        verificationStatus: 'VERIFIED',
        phone: '+919876543211',
        email: 'healthy@example.com',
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
      {
        id: PHARM_REJECTED_ID,
        ownerUserId: OWNER_REJECTED_ID,
        name: 'Rejected Pharmacy',
        licenseNumber: 'KA-BLR-1003',
        isLicensedVerified: false,
        verificationStatus: 'REJECTED',
        phone: '+919876543212',
        email: 'rejected@example.com',
        isActive: true,
        is24x7: false,
        tier: 'standard',
        isDemo: false,
        location: {
          address: 'HSR',
          area: 'HSR',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560102',
          lat: 12.91,
          lng: 77.64,
          isLocationVerified: false,
        },
        createdAt: '2026-11-03T00:00:00Z',
        updatedAt: '2026-11-29T00:00:00Z',
      },
    ];

    this.memberships = [
      { pharmacyId: PHARM_A_ID, userId: OWNER_A_ID, staffRole: 'owner', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: INACTIVE_STAFF_ID, staffRole: 'manager', isActive: false },
      { pharmacyId: PHARM_B_ID, userId: OWNER_B_ID, staffRole: 'owner', isActive: true },
      { pharmacyId: PHARM_REJECTED_ID, userId: OWNER_REJECTED_ID, staffRole: 'owner', isActive: true },
    ];

    this.inventoryByPharmacy.set(PHARM_A_ID, [
      // 1. LOW_STOCK
      {
        id: 'inv-low',
        pharmacyId: PHARM_A_ID,
        medicineId: 'med-1',
        medicineName: 'Paracetamol 500mg Tablet',
        genericName: 'Paracetamol',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '15 Tablets',
        brands: ['Dolo 500'],
        batchNumber: 'B-LOW',
        expiryDate: isoDaysFromToday(120),
        quantityAvailable: 4,
        quantityReserved: 0,
        mrp: 30,
        sellingPrice: 28,
        unitCostPrice: 18,
        reorderThreshold: 10,
        status: 'LOW_STOCK',
        isExpired: false,
        updatedAt: '2026-11-29T10:00:00Z',
      },
      // 2. OUT_OF_STOCK
      {
        id: 'inv-oos',
        pharmacyId: PHARM_A_ID,
        medicineId: 'med-2',
        medicineName: 'Amoxicillin 500mg Capsule',
        genericName: 'Amoxicillin',
        dosageForm: 'Capsule',
        strength: '500mg',
        packSize: '10 Capsules',
        brands: ['Mox 500'],
        batchNumber: 'B-OOS',
        expiryDate: isoDaysFromToday(150),
        quantityAvailable: 0,
        quantityReserved: 0,
        mrp: 95,
        sellingPrice: 88,
        unitCostPrice: 60,
        reorderThreshold: 10,
        status: 'OUT_OF_STOCK',
        isExpired: false,
        updatedAt: '2026-11-29T10:00:00Z',
      },
      // 3. NEAR_EXPIRY (5 days -> CRITICAL)
      {
        id: 'inv-near',
        pharmacyId: PHARM_A_ID,
        medicineId: 'med-3',
        medicineName: 'Cetirizine 10mg Tablet',
        genericName: 'Cetirizine',
        dosageForm: 'Tablet',
        strength: '10mg',
        packSize: '10 Tablets',
        brands: ['Cetzine'],
        batchNumber: 'B-NEAR',
        expiryDate: isoDaysFromToday(5),
        quantityAvailable: 30,
        quantityReserved: 0,
        mrp: 25,
        sellingPrice: 22,
        unitCostPrice: 12,
        reorderThreshold: 10,
        status: 'IN_STOCK',
        isExpired: false,
        updatedAt: '2026-11-29T10:00:00Z',
      },
      // 4. EXPIRED (-3 days -> CRITICAL, no duplicate low-stock)
      {
        id: 'inv-exp',
        pharmacyId: PHARM_A_ID,
        medicineId: 'med-4',
        medicineName: 'Azithromycin 500mg Tablet',
        genericName: 'Azithromycin',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '5 Tablets',
        brands: ['Azithral 500'],
        batchNumber: 'B-EXP',
        expiryDate: isoDaysFromToday(-3),
        quantityAvailable: 2,
        quantityReserved: 0,
        mrp: 120,
        sellingPrice: 110,
        unitCostPrice: 75,
        reorderThreshold: 10,
        status: 'LOW_STOCK',
        isExpired: true,
        updatedAt: '2026-11-29T10:00:00Z',
      },
    ]);

    // Pharmacy B has healthy stock only -> 0 alerts
    this.inventoryByPharmacy.set(PHARM_B_ID, [
      {
        id: 'inv-ok',
        pharmacyId: PHARM_B_ID,
        medicineId: 'med-1',
        medicineName: 'Paracetamol 500mg Tablet',
        genericName: 'Paracetamol',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '15 Tablets',
        brands: ['Dolo 500'],
        batchNumber: 'B-OK',
        expiryDate: isoDaysFromToday(200),
        quantityAvailable: 80,
        quantityReserved: 0,
        mrp: 30,
        sellingPrice: 28,
        unitCostPrice: 18,
        reorderThreshold: 10,
        status: 'IN_STOCK',
        isExpired: false,
        updatedAt: '2026-11-29T10:00:00Z',
      },
    ]);
    this.inventoryByPharmacy.set(PHARM_REJECTED_ID, []);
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

  async listAllInventory(pharmacyId: string): Promise<PrivateInventoryItemRecord[]> {
    return this.inventoryByPharmacy.get(pharmacyId) ?? [];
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

const repo = new InMemoryAlertsRepo();
const tokenMap: Record<string, { id: string; email: string }> = {
  'owner-a': { id: OWNER_A_ID, email: 'owner-a@example.com' },
  'owner-b': { id: OWNER_B_ID, email: 'owner-b@example.com' },
  unrelated: { id: UNRELATED_ID, email: 'unrelated@example.com' },
  'inactive-a': { id: INACTIVE_STAFF_ID, email: 'inactive-a@example.com' },
  'owner-rejected': { id: OWNER_REJECTED_ID, email: 'rejected@example.com' },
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

test('Pharmacy :id/alerts: low-stock, out-of-stock, near-expiry, expired & empty alerts', async () => {
  const res = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts`, {
    headers: { Authorization: 'Bearer owner-a' },
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    success: boolean;
    data: { alerts: PharmacyAlert[]; summary: Record<string, number> };
  };
  assert.equal(json.success, true);
  assert.equal(json.data.summary.total, 4);
  assert.equal(json.data.summary.lowStock, 1);
  assert.equal(json.data.summary.outOfStock, 1);
  assert.equal(json.data.summary.nearExpiry, 1);
  assert.equal(json.data.summary.expired, 1);

  const types = json.data.alerts.map((a) => a.type).sort();
  assert.deepEqual(types, ['EXPIRED', 'LOW_STOCK', 'NEAR_EXPIRY', 'OUT_OF_STOCK']);

  // Empty alert results for Pharmacy B
  const emptyRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_B_ID}/alerts`, {
    headers: { Authorization: 'Bearer owner-b' },
  });
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as {
    data: { alerts: PharmacyAlert[]; summary: Record<string, number> };
  };
  assert.equal(emptyJson.data.alerts.length, 0);
  assert.equal(emptyJson.data.summary.total, 0);
});

test('Pharmacy :id/alerts: auth (401/403), cross-pharmacy, inactive membership, rejected pharmacy & validation', async () => {
  // Missing JWT -> 401
  const missingRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts`);
  assert.equal(missingRes.status, 401);

  // Invalid JWT -> 401
  const invalidRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts`, {
    headers: { Authorization: 'Bearer bad-jwt' },
  });
  assert.equal(invalidRes.status, 401);

  // Unrelated user -> 403
  const unrelRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts`, {
    headers: { Authorization: 'Bearer unrelated' },
  });
  assert.equal(unrelRes.status, 403);

  // Cross-pharmacy access -> 403
  const crossRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts`, {
    headers: { Authorization: 'Bearer owner-b' },
  });
  assert.equal(crossRes.status, 403);

  // Inactive membership -> 403
  const inactiveRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts`, {
    headers: { Authorization: 'Bearer inactive-a' },
  });
  assert.equal(inactiveRes.status, 403);

  // Rejected pharmacy -> 403 PHARMACY_NOT_ACTIVE
  const rejectedRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_REJECTED_ID}/alerts`, {
    headers: { Authorization: 'Bearer owner-rejected' },
  });
  assert.equal(rejectedRes.status, 403);

  // Invalid nearExpiryDays -> 400
  const badQueryRes = await fetch(
    `${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/alerts?nearExpiryDays=9999`,
    { headers: { Authorization: 'Bearer owner-a' } }
  );
  assert.equal(badQueryRes.status, 400);
});
