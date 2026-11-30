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
const UNRELATED_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const OWNER_PENDING_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';
const OWNER_REJECTED_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5';

const PHARM_A_ID = '11111111-1111-4111-8111-111111111111';
const PHARM_B_ID = '22222222-2222-4222-8222-222222222222';
const PHARM_PENDING_ID = '33333333-3333-4333-8333-333333333333';
const PHARM_REJECTED_ID = '44444444-4444-4444-8444-444444444444';
const MED_1_ID = 'aaaa1111-1111-4111-8111-111111111111';
const ITEM_A_ID = '55555555-5555-4555-8555-555555555551';

class InMemoryStaffAuthzRepo implements IPharmacyRepository {
  pharmacies: PharmacyProfileRecord[] = [];
  memberships: PharmacyStaffMembership[] = [];
  inventoryByPharmacy = new Map<string, PrivateInventoryItemRecord[]>();
  private seq = 1;

  reset() {
    this.seq = 1;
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
        name: 'Apollo Neighbour',
        licenseNumber: 'KA-BLR-1002',
        isLicensedVerified: true,
        verificationStatus: 'VERIFIED',
        phone: '+919876543211',
        email: 'b@example.com',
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
        id: PHARM_PENDING_ID,
        ownerUserId: OWNER_PENDING_ID,
        name: 'Pending Pharmacy',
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
          address: 'Jayanagar',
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
      {
        id: PHARM_REJECTED_ID,
        ownerUserId: OWNER_REJECTED_ID,
        name: 'Rejected Pharmacy',
        licenseNumber: 'KA-BLR-1004',
        isLicensedVerified: false,
        verificationStatus: 'REJECTED',
        phone: '+919876543213',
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
        createdAt: '2026-11-21T00:00:00Z',
        updatedAt: '2026-11-29T00:00:00Z',
      },
    ];

    this.memberships = [
      { pharmacyId: PHARM_A_ID, userId: OWNER_A_ID, staffRole: 'owner', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: MANAGER_A_ID, staffRole: 'manager', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: DISPENSER_A_ID, staffRole: 'dispenser', isActive: true },
      { pharmacyId: PHARM_A_ID, userId: INACTIVE_STAFF_ID, staffRole: 'manager', isActive: false },
      { pharmacyId: PHARM_B_ID, userId: OWNER_B_ID, staffRole: 'owner', isActive: true },
      { pharmacyId: PHARM_PENDING_ID, userId: OWNER_PENDING_ID, staffRole: 'owner', isActive: true },
      { pharmacyId: PHARM_REJECTED_ID, userId: OWNER_REJECTED_ID, staffRole: 'owner', isActive: true },
    ];

    this.inventoryByPharmacy.set(PHARM_A_ID, [
      {
        id: ITEM_A_ID,
        pharmacyId: PHARM_A_ID,
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        genericName: 'Paracetamol',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '15 Tablets',
        brands: ['Dolo 500'],
        batchNumber: 'B-101',
        expiryDate: '2028-12-31',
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
    ]);
    this.inventoryByPharmacy.set(PHARM_B_ID, []);
    this.inventoryByPharmacy.set(PHARM_PENDING_ID, []);
    this.inventoryByPharmacy.set(PHARM_REJECTED_ID, []);
  }

  async findPharmacyByUserId(userId: string): Promise<PharmacyProfileRecord | null> {
    const owned = this.pharmacies.find((p) => p.ownerUserId === userId);
    if (owned) return owned;
    const member = this.memberships.find((m) => m.userId === userId && m.isActive);
    return member ? this.pharmacies.find((p) => p.id === member.pharmacyId) ?? null : null;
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

  async addInventoryItem(
    pharmacyId: string,
    _userId: string,
    input: AddInventoryItemInput
  ): Promise<PrivateInventoryItemRecord> {
    const item: PrivateInventoryItemRecord = {
      id: `66666666-6666-4666-8666-${String(this.seq++).padStart(12, '0')}`,
      pharmacyId,
      medicineId: input.medicineId,
      medicineName: 'Amoxicillin 500mg Capsule',
      genericName: 'Amoxicillin',
      dosageForm: 'Capsule',
      strength: '500mg',
      packSize: '10 Capsules',
      brands: ['Mox 500'],
      batchNumber: input.batchNumber,
      expiryDate: input.expiryDate,
      quantityAvailable: input.quantityAvailable,
      quantityReserved: input.quantityReserved,
      mrp: input.mrp,
      sellingPrice: input.sellingPrice,
      unitCostPrice: input.unitCostPrice ?? null,
      reorderThreshold: input.reorderThreshold,
      status: 'IN_STOCK',
      isExpired: false,
      updatedAt: new Date().toISOString(),
    };
    const list = this.inventoryByPharmacy.get(pharmacyId) ?? [];
    list.push(item);
    this.inventoryByPharmacy.set(pharmacyId, list);
    return item;
  }

  async adjustInventoryAtomic(
    pharmacyId: string,
    itemId: string,
    _userId: string,
    input: AdjustInventoryInput
  ) {
    const list = this.inventoryByPharmacy.get(pharmacyId) ?? [];
    const item = list.find((i) => i.id === itemId);
    if (!item) throw new Error('Not found');
    const prev = item.quantityAvailable;
    item.quantityAvailable = prev + input.deltaQuantity;
    return {
      inventoryId: itemId,
      previousQuantity: prev,
      newQuantity: item.quantityAvailable,
      auditId: this.seq++,
    };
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
  async updateInventoryItem(_pid: string, _iid: string, _in: UpdateInventoryItemInput): Promise<PrivateInventoryItemRecord> {
    throw new Error('Not used');
  }
  async getItemHistory(_pid: string, _iid: string): Promise<InventoryMovementRecord[]> {
    return [];
  }
  async getRecentMovements(_pid: string, _l: number): Promise<InventoryMovementRecord[]> {
    return [];
  }
}

const repo = new InMemoryStaffAuthzRepo();
const tokenMap: Record<string, { id: string; email: string }> = {
  'owner-a': { id: OWNER_A_ID, email: 'owner-a@example.com' },
  'manager-a': { id: MANAGER_A_ID, email: 'manager-a@example.com' },
  'dispenser-a': { id: DISPENSER_A_ID, email: 'dispenser-a@example.com' },
  'inactive-a': { id: INACTIVE_STAFF_ID, email: 'inactive-a@example.com' },
  'owner-b': { id: OWNER_B_ID, email: 'owner-b@example.com' },
  unrelated: { id: UNRELATED_ID, email: 'unrelated@example.com' },
  'owner-pending': { id: OWNER_PENDING_ID, email: 'pending@example.com' },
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

test('Pharmacy :id/inventory: owner & staff role permissions, cross-tenant & inactive/missing membership', async () => {
  // 1. Authorized owner can GET own inventory -> 200
  const ownerGet = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    headers: { Authorization: 'Bearer owner-a' },
  });
  assert.equal(ownerGet.status, 200);
  const ownerJson = (await ownerGet.json()) as { data: { items: PrivateInventoryItemRecord[] } };
  assert.equal(ownerJson.data.items.length, 1);

  // 2a. Authorized manager can GET & POST inventory -> 200 / 201
  const mgrPost = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer manager-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      medicineId: MED_1_ID,
      batchNumber: 'B-999',
      expiryDate: '2029-12-31',
      quantityAvailable: 20,
      quantityReserved: 0,
      mrp: 50,
      sellingPrice: 45,
      reorderThreshold: 5,
    }),
  });
  assert.equal(mgrPost.status, 201);

  // 2b. Dispenser can GET inventory & POST adjust, but CANNOT add new catalog items (403)
  const dispGet = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    headers: { Authorization: 'Bearer dispenser-a' },
  });
  assert.equal(dispGet.status, 200);

  const dispAdj = await fetch(
    `${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory/${ITEM_A_ID}/adjust`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer dispenser-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        deltaQuantity: -2,
        movementType: 'SALE',
        reason: 'SALE',
      }),
    }
  );
  assert.equal(dispAdj.status, 200);

  const dispAdd = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer dispenser-a',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      medicineId: MED_1_ID,
      batchNumber: 'B-888',
      expiryDate: '2029-12-31',
      quantityAvailable: 10,
      quantityReserved: 0,
      mrp: 50,
      sellingPrice: 45,
      reorderThreshold: 5,
    }),
  });
  assert.equal(dispAdd.status, 403);

  // 3. Unrelated user -> 403
  const unrelRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    headers: { Authorization: 'Bearer unrelated' },
  });
  assert.equal(unrelRes.status, 403);

  // 4. Pharmacy B owner cannot access Pharmacy A inventory -> 403
  const crossRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    headers: { Authorization: 'Bearer owner-b' },
  });
  assert.equal(crossRes.status, 403);

  // 6. Inactive membership -> 403
  const inactiveRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_A_ID}/inventory`, {
    headers: { Authorization: 'Bearer inactive-a' },
  });
  assert.equal(inactiveRes.status, 403);
});

test('Pharmacy :id/inventory: pending allowed for own pharmacy, rejected blocked (403)', async () => {
  // 5a. Pending pharmacy owner can view own inventory -> 200
  const pendingRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_PENDING_ID}/inventory`, {
    headers: { Authorization: 'Bearer owner-pending' },
  });
  assert.equal(pendingRes.status, 200);

  // 5b. Rejected pharmacy is blocked -> 403 PHARMACY_NOT_ACTIVE
  const rejectedRes = await fetch(`${baseUrl}/api/v1/pharmacies/${PHARM_REJECTED_ID}/inventory`, {
    headers: { Authorization: 'Bearer owner-rejected' },
  });
  assert.equal(rejectedRes.status, 403);
  const rejectedJson = (await rejectedRes.json()) as { error: { code: string } };
  assert.equal(rejectedJson.error.code, 'PHARMACY_NOT_ACTIVE');
});
