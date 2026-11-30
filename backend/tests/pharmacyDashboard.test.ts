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
  PrivateInventoryItemRecord,
  RegisterPharmacyInput,
  UpdateInventoryItemInput,
  UpdatePharmacyProfileInput,
} from '../src/repositories/pharmacyRepository.js';
import { PharmacyDashboardDto, PharmacyService } from '../src/services/pharmacyService.js';

const OWNER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const OWNER_PENDING_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const ADMIN_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';

const PHARM_A_ID = '11111111-1111-4111-8111-111111111111';
const PHARM_B_ID = '22222222-2222-4222-8222-222222222222';
const PHARM_PENDING_ID = '33333333-3333-4333-8333-333333333333';
const UNKNOWN_PHARM_ID = '99999999-9999-4999-8999-999999999999';

const MED_1_ID = 'aaaa1111-1111-4111-8111-111111111111';
const MED_2_ID = 'aaaa2222-2222-4222-8222-222222222222';
const MED_3_ID = 'aaaa3333-3333-4333-8333-333333333333';

function isoDaysFromToday(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

class InMemoryDashboardPharmacyRepo implements IPharmacyRepository {
  pharmacies: PharmacyProfileRecord[] = [];
  inventoryByPharmacy = new Map<string, PrivateInventoryItemRecord[]>();
  movementsByPharmacy = new Map<string, InventoryMovementRecord[]>();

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
        name: 'EmptyStock Pharmacy',
        licenseNumber: 'KA-BLR-1002',
        isLicensedVerified: true,
        verificationStatus: 'VERIFIED',
        phone: '+919876543211',
        email: 'emptystock@example.com',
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
      {
        id: PHARM_PENDING_ID,
        ownerUserId: OWNER_PENDING_ID,
        name: 'PendingVerify Pharmacy',
        licenseNumber: 'KA-BLR-1003',
        isLicensedVerified: false,
        verificationStatus: 'PENDING',
        phone: '+919876543212',
        email: 'pending@example.com',
        isActive: true,
        is24x7: false,
        tier: 'standard',
        isDemo: false,
        location: {
          address: 'Jayanagar 4th Block',
          area: 'Jayanagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560011',
          lat: 12.925,
          lng: 77.593,
          isLocationVerified: false,
        },
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-29T00:00:00Z',
      },
    ];

    this.inventoryByPharmacy.set(PHARM_A_ID, [
      // Batch 1 of MED_1: healthy in-stock, far expiry
      {
        id: 'inv-1',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        genericName: 'Paracetamol',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '15 Tablets',
        brands: ['Dolo 500'],
        batchNumber: 'B-101',
        expiryDate: isoDaysFromToday(180),
        quantityAvailable: 50,
        quantityReserved: 0,
        mrp: 30,
        sellingPrice: 28,
        unitCostPrice: 18,
        reorderThreshold: 10,
        status: 'IN_STOCK',
        isExpired: false,
        updatedAt: '2026-11-29T10:00:00Z',
      },
      // Batch 2 of MED_1: low-stock + near expiry (10 days) -> tests distinctMedicines avoids double-counting
      {
        id: 'inv-2',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        genericName: 'Paracetamol',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '15 Tablets',
        brands: ['Dolo 500'],
        batchNumber: 'B-102',
        expiryDate: isoDaysFromToday(10),
        quantityAvailable: 5,
        quantityReserved: 0,
        mrp: 30,
        sellingPrice: 28,
        unitCostPrice: 18,
        reorderThreshold: 10,
        status: 'LOW_STOCK',
        isExpired: false,
        updatedAt: '2026-11-29T10:00:00Z',
      },
      // MED_2: out-of-stock
      {
        id: 'inv-3',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_2_ID,
        medicineName: 'Amoxicillin 500mg Capsule',
        genericName: 'Amoxicillin',
        dosageForm: 'Capsule',
        strength: '500mg',
        packSize: '10 Capsules',
        brands: ['Mox 500'],
        batchNumber: 'B-201',
        expiryDate: isoDaysFromToday(90),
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
      // MED_3: expired batch (should NOT count toward active stock)
      {
        id: 'inv-4',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_3_ID,
        medicineName: 'Azithromycin 500mg Tablet',
        genericName: 'Azithromycin',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '5 Tablets',
        brands: ['Azithral 500'],
        batchNumber: 'B-301',
        expiryDate: isoDaysFromToday(-5),
        quantityAvailable: 12,
        quantityReserved: 0,
        mrp: 120,
        sellingPrice: 110,
        unitCostPrice: 75,
        reorderThreshold: 5,
        status: 'IN_STOCK',
        isExpired: true,
        updatedAt: '2026-11-29T10:00:00Z',
      },
    ]);

    this.inventoryByPharmacy.set(PHARM_B_ID, []);
    this.inventoryByPharmacy.set(PHARM_PENDING_ID, []);

    this.movementsByPharmacy.set(PHARM_A_ID, [
      {
        id: 1,
        inventoryId: 'inv-1',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        movementType: 'ADDITION',
        deltaQuantity: 50,
        previousQuantity: 0,
        resultingQuantity: 50,
        reason: 'INITIAL_STOCK',
        actorId: OWNER_A_ID,
        notes: 'Received supplier batch',
        createdAt: '2026-11-29T09:00:00Z',
      },
      {
        id: 2,
        inventoryId: 'inv-3',
        pharmacyId: PHARM_A_ID,
        medicineId: MED_2_ID,
        medicineName: 'Amoxicillin 500mg Capsule',
        movementType: 'REDUCTION',
        deltaQuantity: -10,
        previousQuantity: 10,
        resultingQuantity: 0,
        reason: 'SALE',
        actorId: OWNER_A_ID,
        notes: 'Dispensed to patient',
        createdAt: '2026-11-29T11:00:00Z',
      },
    ]);
    this.movementsByPharmacy.set(PHARM_B_ID, []);
    this.movementsByPharmacy.set(PHARM_PENDING_ID, []);
  }

  async findPharmacyByUserId(userId: string): Promise<PharmacyProfileRecord | null> {
    return this.pharmacies.find((p) => p.ownerUserId === userId) ?? null;
  }

  async findPharmacyById(pharmacyId: string): Promise<PharmacyProfileRecord | null> {
    return this.pharmacies.find((p) => p.id === pharmacyId) ?? null;
  }

  async listAllInventory(pharmacyId: string): Promise<PrivateInventoryItemRecord[]> {
    return this.inventoryByPharmacy.get(pharmacyId) ?? [];
  }

  async getRecentMovements(pharmacyId: string, limit: number): Promise<InventoryMovementRecord[]> {
    return (this.movementsByPharmacy.get(pharmacyId) ?? []).slice(0, limit);
  }

  // Unused interface methods
  async createPharmacyForUser(_userId: string, _input: RegisterPharmacyInput): Promise<PharmacyProfileRecord> {
    throw new Error('Not used');
  }
  async updatePharmacyProfile(_id: string, _input: UpdatePharmacyProfileInput): Promise<PharmacyProfileRecord> {
    throw new Error('Not used');
  }
  async getOperatingHours(_id: string): Promise<OperatingHourEntry[]> {
    return [];
  }
  async upsertOperatingHours(_id: string, hours: OperatingHourEntry[]): Promise<OperatingHourEntry[]> {
    return hours;
  }
  async getInventoryItem(_pid: string, _iid: string): Promise<PrivateInventoryItemRecord | null> {
    return null;
  }
  async addInventoryItem(_pid: string, _uid: string, _i: AddInventoryItemInput): Promise<PrivateInventoryItemRecord> {
    throw new Error('Not used');
  }
  async updateInventoryItem(_pid: string, _iid: string, _i: UpdateInventoryItemInput): Promise<PrivateInventoryItemRecord> {
    throw new Error('Not used');
  }
  async adjustInventoryAtomic(_pid: string, _iid: string, _uid: string, _i: AdjustInventoryInput) {
    throw new Error('Not used');
  }
  async getItemHistory(_pid: string, _iid: string): Promise<InventoryMovementRecord[]> {
    return [];
  }
}

const repo = new InMemoryDashboardPharmacyRepo();
const mockTokenVerifier: TokenVerifier = async (token: string) => {
  if (token === 'owner-a-token') {
    return { id: OWNER_A_ID, email: 'careplus@example.com', role: 'pharmacy_owner' };
  }
  if (token === 'owner-b-token') {
    return { id: OWNER_B_ID, email: 'emptystock@example.com', role: 'pharmacy_owner' };
  }
  if (token === 'pending-token') {
    return { id: OWNER_PENDING_ID, email: 'pending@example.com', role: 'pharmacy_owner' };
  }
  if (token === 'admin-token') {
    return { id: ADMIN_ID, email: 'admin676@gmail.com', role: 'super_admin' };
  }
  return null;
};

let server: http.Server;
let baseUrl = '';

before(async () => {
  const app = createApp({
    pharmacyService: new PharmacyService(repo),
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
  repo.reset();
});

test('Pharmacy :id/dashboard: auth (401 missing/invalid, 403 cross-tenant) & admin access', async () => {
  // Missing JWT -> 401
  const missingRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/dashboard`);
  assert.equal(missingRes.status, 401);

  // Invalid JWT -> 401
  const invalidRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/dashboard`, {
    headers: { Authorization: 'Bearer bad-token' },
  });
  assert.equal(invalidRes.status, 401);

  // Cross-tenant attempt (Owner B requesting Pharmacy A) -> 403
  const crossRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/dashboard`, {
    headers: { Authorization: 'Bearer owner-b-token' },
  });
  assert.equal(crossRes.status, 403);

  // Admin can access Pharmacy A dashboard -> 200
  const adminRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/dashboard`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(adminRes.status, 200);

  // Admin requesting non-existent pharmacy -> 404
  const notFoundRes = await fetch(`${baseUrl}/api/v1/pharmacies/${UNKNOWN_PHARM_ID}/dashboard`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(notFoundRes.status, 404);
});

test('Pharmacy :id/dashboard: inventory totals, distinct medicines, alerts, expiry & recent activity', async () => {
  const res = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/dashboard`, {
    headers: { Authorization: 'Bearer owner-a-token' },
  });
  assert.equal(res.status, 200);

  const json = (await res.json()) as {
    success: boolean;
    data: PharmacyDashboardDto;
    timestamp: string;
  };
  assert.equal(json.success, true);
  assert.ok(json.timestamp);

  // Pharmacy metadata
  assert.equal(json.data.pharmacy.id, PHARM_A_ID);
  assert.equal(json.data.pharmacy.name, 'CarePlus Pharmacy');
  assert.equal(json.data.pharmacy.verificationStatus, 'VERIFIED');

  // Inventory metrics: 4 total batch rows, 3 unexpired active rows, 55 unexpired units, 3 distinct medicines
  assert.equal(json.data.metrics.totalItems, 4);
  assert.equal(json.data.metrics.totalActiveItems, 3);
  assert.equal(json.data.metrics.totalUnitsAvailable, 55);
  assert.equal(json.data.metrics.distinctMedicines, 3);
  assert.equal(json.data.metrics.availableItems, 1);
  assert.equal(json.data.metrics.lowStockCount, 1);
  assert.equal(json.data.metrics.outOfStockCount, 1);
  assert.equal(json.data.metrics.expiringSoonCount, 1);
  assert.equal(json.data.metrics.expiredCount, 1);

  // Expiry monitoring
  assert.equal(json.data.expiryMonitoring.approachingExpiry.length, 1);
  assert.equal(json.data.expiryMonitoring.approachingExpiry[0].batchNumber, 'B-102');
  assert.equal(json.data.expiryMonitoring.expiredItems.length, 1);
  assert.equal(json.data.expiryMonitoring.expiredItems[0].batchNumber, 'B-301');

  // Stock alerts: 1 expired, 1 nearExpiry, 1 outOfStock, 1 lowStock = 4 alerts
  assert.equal(json.data.alerts.summary.total, 4);
  assert.equal(json.data.alerts.summary.expired, 1);
  assert.equal(json.data.alerts.summary.nearExpiry, 1);
  assert.equal(json.data.alerts.summary.outOfStock, 1);
  assert.equal(json.data.alerts.summary.lowStock, 1);

  // Recent stock activity
  assert.equal(json.data.recentMovements.length, 2);
  assert.equal(json.data.recentMovements[0].deltaQuantity, 50);
  assert.equal(json.data.recentMovements[1].deltaQuantity, -10);
});

test('Pharmacy :id/dashboard: empty inventory & unverified (PENDING) own pharmacy policy', async () => {
  // Empty inventory -> 200 with zeroed metrics & empty arrays
  const emptyRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_B_ID}/dashboard`, {
    headers: { Authorization: 'Bearer owner-b-token' },
  });
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as { data: PharmacyDashboardDto };
  assert.equal(emptyJson.data.metrics.totalItems, 0);
  assert.equal(emptyJson.data.metrics.totalUnitsAvailable, 0);
  assert.equal(emptyJson.data.metrics.distinctMedicines, 0);
  assert.equal(emptyJson.data.alerts.items.length, 0);
  assert.equal(emptyJson.data.recentMovements.length, 0);

  // Unverified (PENDING) pharmacy owner can view own dashboard with verificationStatus='PENDING'
  const pendingRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_PENDING_ID}/dashboard`, {
    headers: { Authorization: 'Bearer pending-token' },
  });
  assert.equal(pendingRes.status, 200);
  const pendingJson = (await pendingRes.json()) as { data: PharmacyDashboardDto };
  assert.equal(pendingJson.data.pharmacy.verificationStatus, 'PENDING');
  assert.equal(pendingJson.data.pharmacy.isLicensedVerified, false);
});
