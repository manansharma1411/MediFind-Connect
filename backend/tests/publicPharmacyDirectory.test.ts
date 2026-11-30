import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import {
  AddInventoryItemInput,
  AdjustInventoryInput,
  InventoryMovementRecord,
  IPharmacyRepository,
  OperatingHourEntry,
  PharmacyProfileRecord,
  PrivateInventoryItemRecord,
  PublicPharmacyDirectoryRecord,
  RegisterPharmacyInput,
  UpdateInventoryItemInput,
  UpdatePharmacyProfileInput,
} from '../src/repositories/pharmacyRepository.js';
import { PharmacyService } from '../src/services/pharmacyService.js';

class InMemoryPublicDirectoryRepo implements IPharmacyRepository {
  records: PublicPharmacyDirectoryRecord[] = [];

  reset() {
    this.records = [
      // 1. Eligible VERIFIED (near Indiranagar, Bengaluru, 24x7)
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'CarePlus 24x7 Pharmacy',
        phone: '+919876543210',
        address: '100 Feet Road, Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        is24x7: true,
        operatingHours: [
          {
            dayOfWeek: 0,
            openTime: '00:00',
            closeTime: '23:59',
            isClosed: false,
            timezone: 'Asia/Kolkata',
          },
        ],
        verificationStatus: 'VERIFIED',
        isLicensedVerified: true,
        isActive: true,
        isDemo: false,
        location: {
          address: '100 Feet Road, Indiranagar',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
        },
      },
      // 2. Eligible VERIFIED (further away in Jayanagar, not 24x7)
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Apollo Health Corner',
        phone: '+919876543211',
        address: '4th Block, Jayanagar',
        area: 'Jayanagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560011',
        lat: 12.925,
        lng: 77.5938,
        is24x7: false,
        operatingHours: [],
        verificationStatus: 'VERIFIED',
        isLicensedVerified: true,
        isActive: true,
        isDemo: false,
        location: {
          address: '4th Block, Jayanagar',
          area: 'Jayanagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560011',
          lat: 12.925,
          lng: 77.5938,
        },
      },
      // 3. Eligible VERIFIED without coordinates (Mumbai)
      {
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Bandra Meds',
        phone: '+919876543212',
        address: 'Hill Road, Bandra West',
        area: 'Bandra',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400050',
        lat: null,
        lng: null,
        is24x7: false,
        operatingHours: [],
        verificationStatus: 'VERIFIED',
        isLicensedVerified: true,
        isActive: true,
        isDemo: false,
        location: {
          address: 'Hill Road, Bandra West',
          area: 'Bandra',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400050',
          lat: null,
          lng: null,
        },
      },
      // 4. Excluded: PENDING
      {
        id: '44444444-4444-4444-8444-444444444444',
        name: 'Pending Verify Pharmacy',
        phone: '+919876543213',
        address: 'Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        is24x7: true,
        operatingHours: [],
        verificationStatus: 'PENDING' as unknown as 'VERIFIED',
        isLicensedVerified: false as unknown as true,
        isActive: true,
        isDemo: false,
        location: {
          address: 'Indiranagar',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
        },
      },
      // 5. Excluded: REJECTED
      {
        id: '55555555-5555-4555-8555-555555555555',
        name: 'Rejected Pharmacy',
        phone: '+919876543214',
        address: 'Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        is24x7: true,
        operatingHours: [],
        verificationStatus: 'REJECTED' as unknown as 'VERIFIED',
        isLicensedVerified: false as unknown as true,
        isActive: true,
        isDemo: false,
        location: {
          address: 'Indiranagar',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
        },
      },
      // 6. Excluded: SUSPENDED + inactive
      {
        id: '66666666-6666-4666-8666-666666666666',
        name: 'Suspended Inactive Pharmacy',
        phone: '+919876543215',
        address: 'Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        is24x7: true,
        operatingHours: [],
        verificationStatus: 'SUSPENDED' as unknown as 'VERIFIED',
        isLicensedVerified: true,
        isActive: false as unknown as true,
        isDemo: false,
        location: {
          address: 'Indiranagar',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
        },
      },
      // 7. Excluded: Demo record
      {
        id: '77777777-7777-4777-8777-777777777777',
        name: 'Demo Seed Pharmacy',
        phone: '+919876543216',
        address: 'Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.9716,
        lng: 77.5946,
        is24x7: true,
        operatingHours: [],
        verificationStatus: 'VERIFIED',
        isLicensedVerified: true,
        isActive: true,
        isDemo: true as unknown as false,
        location: {
          address: 'Indiranagar',
          area: 'Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          pincode: '560038',
          lat: 12.9716,
          lng: 77.5946,
        },
      },
    ];
  }

  async listPublicPharmacies(): Promise<PublicPharmacyDirectoryRecord[]> {
    return structuredClone(this.records);
  }

  // Unused interface methods
  async findPharmacyByUserId(_uid: string): Promise<PharmacyProfileRecord | null> {
    return null;
  }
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
  async getRecentMovements(_pid: string, _l: number): Promise<InventoryMovementRecord[]> {
    return [];
  }
}

const repo = new InMemoryPublicDirectoryRepo();
let server: http.Server;
let baseUrl = '';

before(async () => {
  const app = createApp({
    pharmacyService: new PharmacyService(repo),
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

test('Public Pharmacy Directory: unauthenticated access, eligibility filtering & no private field leaks', async () => {
  const res = await fetch(`${baseUrl}/api/v1/pharmacies`);
  assert.equal(res.status, 200);

  const json = (await res.json()) as {
    success: boolean;
    data: { items: Array<Record<string, unknown>>; pagination: { total: number; totalPages: number } };
    timestamp: string;
  };
  assert.equal(json.success, true);
  assert.ok(json.timestamp);

  // Only 3 eligible VERIFIED, licensed, active, non-demo pharmacies returned
  assert.equal(json.data.pagination.total, 3);
  assert.equal(json.data.items.length, 3);

  const names = json.data.items.map((i) => i.name);
  assert.deepEqual(names, ['Apollo Health Corner', 'Bandra Meds', 'CarePlus 24x7 Pharmacy']);

  // Verify no private/internal fields are leaked
  const raw = JSON.stringify(json);
  assert.equal(raw.includes('ownerUserId'), false);
  assert.equal(raw.includes('licenseNumber'), false);
  assert.equal(raw.includes('isDemo'), false);
  assert.equal(raw.includes('isActive'), false);
});

test('Public Pharmacy Directory: search, city/area/pincode/24x7 filters, coordinates, pagination & empty', async () => {
  // 1. Search + city + is24x7 filter
  const searchRes = await fetch(
    `${baseUrl}/api/v1/pharmacies?search=CarePlus&city=Bengaluru&is24x7=true`
  );
  assert.equal(searchRes.status, 200);
  const searchJson = (await searchRes.json()) as {
    data: { items: Array<{ name: string; pincode: string }> };
  };
  assert.equal(searchJson.data.items.length, 1);
  assert.equal(searchJson.data.items[0].name, 'CarePlus 24x7 Pharmacy');

  // 2. Pincode + area filter
  const pinRes = await fetch(`${baseUrl}/api/v1/pharmacies?pincode=560011&area=Jayanagar`);
  assert.equal(pinRes.status, 200);
  const pinJson = (await pinRes.json()) as {
    data: { items: Array<{ name: string }> };
  };
  assert.equal(pinJson.data.items.length, 1);
  assert.equal(pinJson.data.items[0].name, 'Apollo Health Corner');

  // 3. Coordinate & distance sorting (excludes Mumbai pharmacy with null coords; nearest first)
  const geoRes = await fetch(
    `${baseUrl}/api/v1/pharmacies?lat=12.9716&lng=77.5946&radiusKm=10`
  );
  assert.equal(geoRes.status, 200);
  const geoJson = (await geoRes.json()) as {
    data: { items: Array<{ name: string; distanceKm: number }> };
  };
  assert.equal(geoJson.data.items.length, 2);
  assert.equal(geoJson.data.items[0].name, 'CarePlus 24x7 Pharmacy');
  assert.equal(geoJson.data.items[0].distanceKm, 0);
  assert.ok(geoJson.data.items[1].distanceKm > 0);

  // 4. Lat without lng -> 400
  const badGeoRes = await fetch(`${baseUrl}/api/v1/pharmacies?lat=12.9716`);
  assert.equal(badGeoRes.status, 400);

  // 5. Pagination (page=2, limit=2)
  const page2Res = await fetch(`${baseUrl}/api/v1/pharmacies?page=2&limit=2`);
  assert.equal(page2Res.status, 200);
  const page2Json = (await page2Res.json()) as {
    data: { items: unknown[]; pagination: { page: number; total: number; totalPages: number } };
  };
  assert.equal(page2Json.data.items.length, 1);
  assert.equal(page2Json.data.pagination.total, 3);
  assert.equal(page2Json.data.pagination.totalPages, 2);

  // 6. No results -> 200 with empty items
  const emptyRes = await fetch(`${baseUrl}/api/v1/pharmacies?city=NonExistentCity`);
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as {
    data: { items: unknown[]; pagination: { total: number; totalPages: number } };
  };
  assert.equal(emptyJson.data.items.length, 0);
  assert.equal(emptyJson.data.pagination.total, 0);
  assert.equal(emptyJson.data.pagination.totalPages, 0);
});
