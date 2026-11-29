import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  AdminMedicineAuditEventRecord,
  AdminMedicineRecord,
  CreateAdminMedicineRepoInput,
  IAdminMedicineRepository,
  UpdateAdminMedicineRepoInput,
} from '../src/repositories/adminMedicineRepository.js';
import { AdminMedicineService } from '../src/services/adminMedicineService.js';
import {
  IMedicineRepository,
  MedicineRecord,
  MedicineSearchRawResult,
  RawPharmacyStockRecord,
} from '../src/repositories/medicineRepository.js';
import { MedicineService } from '../src/services/medicineService.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PATIENT_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
const MED_PARACETAMOL_ID = '11111111-1111-4111-8111-111111111111';
const MED_AMOXICILLIN_ID = '22222222-2222-4222-8222-222222222222';
const MED_INACTIVE_ID = '33333333-3333-4333-8333-333333333333';

class InMemoryMasterMedicineStore implements IAdminMedicineRepository, IMedicineRepository {
  medicines: AdminMedicineRecord[] = [];
  events: AdminMedicineAuditEventRecord[] = [];
  inventoryMedIds = new Set<string>([MED_PARACETAMOL_ID]);
  private seq = 1;
  private brandSeq = 1;

  reset() {
    this.events = [];
    this.seq = 1;
    this.brandSeq = 1;
    this.inventoryMedIds = new Set<string>([MED_PARACETAMOL_ID]);
    this.medicines = [
      {
        id: MED_PARACETAMOL_ID,
        name: 'Paracetamol 500mg Tablet',
        canonicalName: 'Paracetamol 500mg Tablet',
        displayName: 'Paracetamol 500mg Tablet',
        genericName: 'Paracetamol',
        brand: 'Dolo 500',
        category: 'Analgesic & Antipyretic',
        therapeuticClass: 'Analgesic & Antipyretic',
        dosageForm: 'Tablet',
        strength: '500mg',
        packSize: '15 Tablets',
        isPrescriptionRequired: false,
        storageCondition: 'Ambient',
        isActive: true,
        brandAliases: [
          {
            id: 'b0000000-0000-4000-8000-000000000001',
            brandName: 'Dolo 500',
            manufacturer: 'Micro Labs',
          },
          {
            id: 'b0000000-0000-4000-8000-000000000002',
            brandName: 'Calpol 500',
            manufacturer: 'GSK',
          },
        ],
        brands: [
          {
            id: 'b0000000-0000-4000-8000-000000000001',
            brandName: 'Dolo 500',
            manufacturer: 'Micro Labs',
          },
          {
            id: 'b0000000-0000-4000-8000-000000000002',
            brandName: 'Calpol 500',
            manufacturer: 'GSK',
          },
        ],
        inventoryCount: 3,
        createdAt: '2026-11-20T10:00:00Z',
        updatedAt: '2026-11-25T10:00:00Z',
        createdBy: ADMIN_ID,
        updatedBy: ADMIN_ID,
      },
      {
        id: MED_AMOXICILLIN_ID,
        name: 'Amoxicillin 500mg Capsule',
        canonicalName: 'Amoxicillin 500mg Capsule',
        displayName: 'Amoxicillin 500mg Capsule',
        genericName: 'Amoxicillin',
        brand: 'Mox 500',
        category: 'Antibiotic',
        therapeuticClass: 'Antibiotic',
        dosageForm: 'Capsule',
        strength: '500mg',
        packSize: '10 Capsules',
        isPrescriptionRequired: true,
        storageCondition: 'Ambient',
        isActive: true,
        brandAliases: [
          {
            id: 'b0000000-0000-4000-8000-000000000003',
            brandName: 'Mox 500',
            manufacturer: 'Sun Pharma',
          },
        ],
        brands: [
          {
            id: 'b0000000-0000-4000-8000-000000000003',
            brandName: 'Mox 500',
            manufacturer: 'Sun Pharma',
          },
        ],
        inventoryCount: 1,
        createdAt: '2026-11-21T10:00:00Z',
        updatedAt: '2026-11-24T10:00:00Z',
        createdBy: ADMIN_ID,
        updatedBy: ADMIN_ID,
      },
      {
        id: MED_INACTIVE_ID,
        name: 'Ranitidine 150mg Tablet',
        canonicalName: 'Ranitidine 150mg Tablet',
        displayName: 'Ranitidine 150mg Tablet',
        genericName: 'Ranitidine',
        brand: 'Zinetac 150',
        category: 'H2 Blocker',
        therapeuticClass: 'H2 Blocker',
        genericName: 'Ranitidine',
        therapeuticClass: 'H2 Blocker',
        dosageForm: 'Tablet',
        strength: '150mg',
        packSize: '10 Tablets',
        isPrescriptionRequired: false,
        storageCondition: 'Ambient',
        isActive: false,
        brandAliases: [
          {
            id: 'b0000000-0000-4000-8000-000000000004',
            brandName: 'Zinetac 150',
            manufacturer: 'GSK',
          },
        ],
        brands: [
          {
            id: 'b0000000-0000-4000-8000-000000000004',
            brandName: 'Zinetac 150',
            manufacturer: 'GSK',
          },
        ],
        inventoryCount: 0,
        createdAt: '2026-11-19T10:00:00Z',
        updatedAt: '2026-11-22T10:00:00Z',
        createdBy: ADMIN_ID,
        updatedBy: ADMIN_ID,
      },
    ];
  }

  async listAllMedicines(): Promise<AdminMedicineRecord[]> {
    return this.medicines.map((m) => ({
      ...m,
      brandAliases: [...m.brandAliases],
      brands: [...m.brands],
    }));
  }

  async getMedicineById(id: string): Promise<AdminMedicineRecord | null> {
    const found = this.medicines.find((m) => m.id === id);
    return found ? { ...found, brandAliases: [...found.brandAliases], brands: [...found.brands] } : null;
  }

  async listMedicineEvents(medicineId: string): Promise<AdminMedicineAuditEventRecord[]> {
    return this.events
      .filter((e) => e.medicineId === medicineId)
      .sort((a, b) => b.id - a.id);
  }

  async createMedicine(input: CreateAdminMedicineRepoInput): Promise<AdminMedicineRecord> {
    const id = `44444444-4444-4444-8444-${String(this.seq).padStart(12, '0')}`;
    const now = new Date().toISOString();
    const brands = input.brands.map((b) => ({
      id: `b1000000-0000-4000-8000-${String(this.brandSeq++).padStart(12, '0')}`,
      brandName: b.brandName,
      manufacturer: b.manufacturer,
    }));

    const record: AdminMedicineRecord = {
      id,
      name: input.displayName,
      canonicalName: input.displayName,
      displayName: input.displayName,
      genericName: input.genericName,
      brand: brands[0]?.brandName ?? null,
      category: input.therapeuticClass,
      therapeuticClass: input.therapeuticClass,
      dosageForm: input.dosageForm,
      strength: input.strength,
      packSize: input.packSize,
      isPrescriptionRequired: input.isPrescriptionRequired,
      storageCondition: input.storageCondition,
      isActive: input.isActive,
      brandAliases: brands,
      brands,
      inventoryCount: 0,
      createdAt: now,
      updatedAt: now,
      createdBy: input.adminUserId,
      updatedBy: input.adminUserId,
    };
    this.medicines.push(record);
    this.events.push({
      id: this.seq++,
      medicineId: id,
      action: 'CREATE',
      adminUserId: input.adminUserId,
      reason: input.reason,
      changes: {
        genericName: input.genericName,
        displayName: input.displayName,
        brandCount: brands.length,
      },
      createdAt: now,
    });
    return { ...record, brandAliases: [...brands], brands: [...brands] };
  }

  async updateMedicine(input: UpdateAdminMedicineRepoInput): Promise<AdminMedicineRecord> {
    const idx = this.medicines.findIndex((m) => m.id === input.medicineId);
    if (idx === -1) {
      throw new Error(`Medicine ${input.medicineId} not found`);
    }
    const existing = this.medicines[idx];
    const now = new Date().toISOString();
    const nextBrands = input.replaceBrands
      ? (input.brands ?? []).map((b) => ({
          id: `b1000000-0000-4000-8000-${String(this.brandSeq++).padStart(12, '0')}`,
          brandName: b.brandName,
          manufacturer: b.manufacturer,
        }))
      : existing.brands;

    const nextActive = input.isActive !== undefined ? input.isActive : existing.isActive;
    const action: AdminMedicineAuditEventRecord['action'] =
      input.isActive !== undefined && input.isActive !== existing.isActive
        ? nextActive
          ? 'REACTIVATE'
          : 'DEACTIVATE'
        : 'UPDATE';

    const nextDisplay = input.displayName ?? existing.displayName;
    const nextClass = input.clearTherapeuticClass
      ? null
      : input.therapeuticClass !== undefined
      ? input.therapeuticClass
      : existing.therapeuticClass;
    const updated: AdminMedicineRecord = {
      ...existing,
      name: nextDisplay,
      genericName: input.genericName ?? existing.genericName,
      displayName: nextDisplay,
      canonicalName: nextDisplay,
      brand: nextBrands[0]?.brandName ?? null,
      category: nextClass,
      therapeuticClass: nextClass,
      dosageForm: input.dosageForm ?? existing.dosageForm,
      strength: input.strength ?? existing.strength,
      packSize: input.packSize ?? existing.packSize,
      isPrescriptionRequired:
        input.isPrescriptionRequired ?? existing.isPrescriptionRequired,
      storageCondition: input.storageCondition ?? existing.storageCondition,
      isActive: nextActive,
      brandAliases: nextBrands,
      brands: nextBrands,
      updatedAt: now,
      updatedBy: input.adminUserId,
    };

    this.medicines[idx] = updated;
    this.events.push({
      id: this.seq++,
      medicineId: updated.id,
      action,
      adminUserId: input.adminUserId,
      reason: input.reason,
      changes: {
        previousIsActive: existing.isActive,
        newIsActive: nextActive,
        replacedBrands: Boolean(input.replaceBrands),
      },
      createdAt: now,
    });
    return { ...updated, brandAliases: [...nextBrands], brands: [...nextBrands] };
  }

  // IMedicineRepository compatibility methods (patient search & pharmacy inventory check)
  async searchMedicines(
    query: string,
    form: string | undefined,
    page: number,
    limit: number
  ): Promise<MedicineSearchRawResult> {
    const clean = query.trim().toLowerCase();
    const active = this.medicines.filter((m) => {
      if (!m.isActive) return false;
      if (form && m.dosageForm.toLowerCase() !== form.toLowerCase()) return false;
      if (!clean) return true;
      return (
        m.genericName.toLowerCase().includes(clean) ||
        m.displayName.toLowerCase().includes(clean) ||
        m.brands.some((b) => b.brandName.toLowerCase().includes(clean))
      );
    });
    const start = (page - 1) * limit;
    const matches: MedicineRecord[] = active.slice(start, start + limit).map((m) => ({
      id: m.id,
      name: m.displayName,
      genericName: m.genericName,
      displayName: m.displayName,
      primaryBrand: m.brands[0]?.brandName ?? null,
      therapeuticClass: m.therapeuticClass,
      form: m.dosageForm,
      dosageForm: m.dosageForm,
      strength: m.strength,
      packSize: m.packSize,
      isPrescriptionRequired: m.isPrescriptionRequired,
      storageCondition: m.storageCondition,
      brands: m.brands,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));
    return { matches, suggestions: [], total: active.length };
  }

  async findMedicineById(id: string): Promise<MedicineRecord | null> {
    const m = this.medicines.find((item) => item.id === id);
    if (!m) return null;
    return {
      id: m.id,
      name: m.displayName,
      genericName: m.genericName,
      displayName: m.displayName,
      primaryBrand: m.brands[0]?.brandName ?? null,
      therapeuticClass: m.therapeuticClass,
      form: m.dosageForm,
      dosageForm: m.dosageForm,
      strength: m.strength,
      packSize: m.packSize,
      isPrescriptionRequired: m.isPrescriptionRequired,
      storageCondition: m.storageCondition,
      brands: m.brands,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    };
  }

  async findStockForMedicine(medicineId: string): Promise<RawPharmacyStockRecord[]> {
    if (!this.inventoryMedIds.has(medicineId)) return [];
    return [
      {
        pharmacyId: '99999999-9999-4999-8999-999999999999',
        pharmacyName: 'CarePlus Pharmacy',
        isActive: true,
        is24x7: true,
        isDemo: false,
        address: 'MG Road',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        expiryDate: '2027-12-31',
        quantityAvailable: 40,
        quantityReserved: 0,
        mrp: 30,
        sellingPrice: 28,
        reorderThreshold: 10,
        updatedAt: '2026-11-29T00:00:00Z',
        operatingHours: [],
        exceptionalClosures: [],
      },
    ];
  }
}

const store = new InMemoryMasterMedicineStore();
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
    adminMedicineService: new AdminMedicineService(store),
    medicineService: new MedicineService(store),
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

test('Admin Medicines: authz (401/403), listing, search by brand/generic, filters & pagination', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/v1/admin/medicines`);
  assert.equal(unauthRes.status, 401);

  const patientRes = await fetch(`${baseUrl}/api/v1/admin/medicines`, {
    headers: { Authorization: 'Bearer patient-token' },
  });
  assert.equal(patientRes.status, 403);

  const ownerRes = await fetch(`${baseUrl}/api/v1/admin/medicines`, {
    headers: { Authorization: 'Bearer owner-token' },
  });
  assert.equal(ownerRes.status, 403);

  // List all (active + inactive)
  const listRes = await fetch(`${baseUrl}/api/v1/admin/medicines?sortBy=displayName&sortOrder=asc`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as {
    success: boolean;
    data: { items: AdminMedicineRecord[]; pagination: { total: number; totalPages: number } };
  };
  assert.equal(listJson.success, true);
  assert.equal(listJson.data.pagination.total, 3);
  assert.equal(listJson.data.items[0].genericName, 'Amoxicillin');

  // Search by brand alias ("Dolo")
  const brandSearchRes = await fetch(`${baseUrl}/api/v1/admin/medicines?q=Dolo`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(brandSearchRes.status, 200);
  const brandSearchJson = (await brandSearchRes.json()) as {
    data: { items: AdminMedicineRecord[] };
  };
  assert.equal(brandSearchJson.data.items.length, 1);
  assert.equal(brandSearchJson.data.items[0].id, MED_PARACETAMOL_ID);

  // Filter by status=INACTIVE & dosageForm=Tablet
  const filterRes = await fetch(
    `${baseUrl}/api/v1/admin/medicines?status=INACTIVE&dosageForm=Tablet&page=1&limit=1`,
    { headers: { Authorization: 'Bearer admin-token' } }
  );
  assert.equal(filterRes.status, 200);
  const filterJson = (await filterRes.json()) as {
    data: { items: AdminMedicineRecord[]; pagination: { total: number } };
  };
  assert.equal(filterJson.data.pagination.total, 1);
  assert.equal(filterJson.data.items[0].id, MED_INACTIVE_ID);
});

test('Admin Medicines: create canonical medicine, duplicate canonical & duplicate alias prevention', async () => {
  // Invalid dosageForm -> 400
  const invalidRes = await fetch(`${baseUrl}/api/v1/admin/medicines`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      genericName: 'Azithromycin',
      canonicalName: 'Azithromycin 500mg Tablet',
      dosageForm: 'Powder',
      strength: '500mg',
    }),
  });
  assert.equal(invalidRes.status, 400);

  // Duplicate canonical formulation -> 409 DUPLICATE_MEDICINE
  const dupRes = await fetch(`${baseUrl}/api/v1/admin/medicines`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      genericName: 'paracetamol',
      displayName: 'Paracetamol 500mg Tab',
      dosageForm: 'Tablet',
      strength: '500mg',
      packSize: '15 Tablets',
    }),
  });
  assert.equal(dupRes.status, 409);

  // Duplicate brand alias in payload -> 409 DUPLICATE_ALIAS
  const dupAliasRes = await fetch(`${baseUrl}/api/v1/admin/medicines`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      genericName: 'Azithromycin',
      canonicalName: 'Azithromycin 500mg Tablet',
      dosageForm: 'Tablet',
      strength: '500mg',
      packSize: '5 Tablets',
      brandAliases: [
        { brandName: 'Azithral 500', manufacturer: 'Alembic' },
        { brandName: 'azithral 500', manufacturer: 'alembic' },
      ],
    }),
  });
  assert.equal(dupAliasRes.status, 409);

  // Valid create -> 201
  const createRes = await fetch(`${baseUrl}/api/v1/admin/medicines`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      genericName: 'Azithromycin',
      canonicalName: 'Azithromycin 500mg Tablet',
      therapeuticClass: 'Macrolide Antibiotic',
      dosageForm: 'Tablet',
      strength: '500mg',
      packSize: '5 Tablets',
      isPrescriptionRequired: true,
      storageCondition: 'Ambient',
      brandAliases: [{ brandName: 'Azithral 500', manufacturer: 'Alembic' }],
    }),
  });
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as {
    success: boolean;
    data: AdminMedicineRecord;
  };
  assert.equal(createJson.success, true);
  assert.equal(createJson.data.displayName, 'Azithromycin 500mg Tablet');
  assert.equal(createJson.data.brandAliases.length, 1);
  assert.equal(createJson.data.createdBy, ADMIN_ID);
});

test('Admin Medicines: update, deactivation/reactivation, audit log & patient/inventory compatibility', async () => {
  // Update displayName & brandAliases
  const patchRes = await fetch(`${baseUrl}/api/v1/admin/medicines/${MED_PARACETAMOL_ID}`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      displayName: 'Paracetamol 500mg IP Tablet',
      brandAliases: [
        { brandName: 'Dolo 500', manufacturer: 'Micro Labs' },
        { brandName: 'Crocin Advance', manufacturer: 'Haleon' },
      ],
      reason: 'Added Crocin Advance alias',
    }),
  });
  assert.equal(patchRes.status, 200);
  const patchJson = (await patchRes.json()) as { data: AdminMedicineRecord };
  assert.equal(patchJson.data.displayName, 'Paracetamol 500mg IP Tablet');
  assert.equal(patchJson.data.brandAliases.length, 2);
  assert.equal(patchJson.data.inventoryCount, 3);

  // Deactivate via /status without deleting inventory-referenced medicine
  const deactivateRes = await fetch(`${baseUrl}/api/v1/admin/medicines/${MED_PARACETAMOL_ID}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'DEACTIVATE',
      reason: 'Temporary monograph review',
    }),
  });
  assert.equal(deactivateRes.status, 200);
  const deactivateJson = (await deactivateRes.json()) as { data: AdminMedicineRecord };
  assert.equal(deactivateJson.data.isActive, false);

  // Patient search hides deactivated medicine, while existing pharmacy inventory lookup still resolves ID
  const patientSearchRes = await fetch(`${baseUrl}/api/v1/medicines?q=Paracetamol`);
  assert.equal(patientSearchRes.status, 200);
  const patientSearchJson = (await patientSearchRes.json()) as {
    data: { items: MedicineRecord[] };
  };
  assert.equal(patientSearchJson.data.items.length, 0);

  const availRes = await fetch(`${baseUrl}/api/v1/medicines/${MED_PARACETAMOL_ID}/availability`);
  assert.equal(availRes.status, 200);

  // Reactivate
  const reactivateRes = await fetch(`${baseUrl}/api/v1/admin/medicines/${MED_PARACETAMOL_ID}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: 'Bearer admin-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ isActive: true, reason: 'Review passed' }),
  });
  assert.equal(reactivateRes.status, 200);

  // Verify audit trail has UPDATE, DEACTIVATE, REACTIVATE
  const detailsRes = await fetch(`${baseUrl}/api/v1/admin/medicines/${MED_PARACETAMOL_ID}`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(detailsRes.status, 200);
  const detailsJson = (await detailsRes.json()) as {
    data: { auditHistory: AdminMedicineAuditEventRecord[] };
  };
  assert.equal(detailsJson.data.auditHistory.length, 3);
  assert.deepEqual(
    detailsJson.data.auditHistory.map((e) => e.action),
    ['REACTIVATE', 'DEACTIVATE', 'UPDATE']
  );
});
