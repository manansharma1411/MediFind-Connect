import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  AdminPlatformAnalyticsDto,
  IAdminAnalyticsRepository,
} from '../src/repositories/adminAnalyticsRepository.js';
import { AdminAnalyticsService } from '../src/services/adminAnalyticsService.js';
import { AnalyticsPeriod } from '../src/validators/adminAnalyticsValidators.js';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const PATIENT_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

class InMemoryAnalyticsRepo implements IAdminAnalyticsRepository {
  mode: 'normal' | 'empty' | 'subthreshold' = 'normal';
  calls = 0;

  reset(mode: 'normal' | 'empty' | 'subthreshold' = 'normal') {
    this.mode = mode;
    this.calls = 0;
  }

  async getPlatformAnalytics(params: {
    from: string;
    to: string;
    period: AnalyticsPeriod;
    city: string | null;
    minThreshold: number;
  }): Promise<Omit<AdminPlatformAnalyticsDto, 'generatedAt' | 'cacheHit'>> {
    this.calls += 1;

    if (this.mode === 'empty') {
      return {
        filters: params,
        pharmacyNetwork: {
          totalRegistered: 0,
          verified: 0,
          pendingVerification: 0,
          rejected: 0,
          suspended: 0,
          active: 0,
          newRegistrationsInPeriod: 0,
        },
        medicineAvailability: {
          totalCanonicalMedicines: 0,
          activeCanonicalMedicines: 0,
          availableMedicines: 0,
          lowStockMedicines: 0,
          outOfStockMedicines: 0,
          coveragePercent: null,
        },
        patientDemand: {
          privacyThreshold: params.minThreshold,
          isVolumeSuppressed: true,
          totalSearchVolume: null,
          unmetDemandSignals: null,
          unmetDemandRatePercent: null,
          suppressedTrendBuckets: 0,
          trends: [],
          popularCategories: [],
          regionalDemand: [],
        },
        collaboration: {
          totalRequests: 0,
          pendingRequests: 0,
          completedTransfers: 0,
          rejectedOrCancelled: 0,
          completionRatePercent: null,
        },
        regionalInsights: [],
      };
    }

    if (this.mode === 'subthreshold') {
      return {
        filters: params,
        pharmacyNetwork: {
          totalRegistered: 2,
          verified: 2,
          pendingVerification: 0,
          rejected: 0,
          suspended: 0,
          active: 2,
          newRegistrationsInPeriod: 1,
        },
        medicineAvailability: {
          totalCanonicalMedicines: 10,
          activeCanonicalMedicines: 10,
          availableMedicines: 7,
          lowStockMedicines: 2,
          outOfStockMedicines: 3,
          coveragePercent: 70,
        },
        patientDemand: {
          privacyThreshold: params.minThreshold,
          isVolumeSuppressed: true,
          totalSearchVolume: 3,
          unmetDemandSignals: 2,
          unmetDemandRatePercent: 66.67,
          suppressedTrendBuckets: 0,
          trends: [{ date: params.to, searchVolume: 3, unmetSignals: 2 }],
          popularCategories: [{ category: 'Analgesic', searchVolume: 3 }],
          regionalDemand: [{ city: 'Mysuru', searchVolume: 3, unmetSignals: 2 }],
        },
        collaboration: {
          totalRequests: 4,
          pendingRequests: 1,
          completedTransfers: 2,
          rejectedOrCancelled: 1,
          completionRatePercent: 50,
        },
        regionalInsights: [
          {
            city: 'Mysuru',
            pharmacyCount: 2,
            verifiedPharmacyCount: 2,
            availableMedicinesCount: 7,
            demandSignals: 3,
            unmetSignals: 2,
            supplyDemandGapPercent: 66.67,
          },
        ],
      };
    }

    const isBengaluru = params.city?.toLowerCase() === 'bengaluru';
    return {
      filters: params,
      pharmacyNetwork: {
        totalRegistered: isBengaluru ? 6 : 12,
        verified: isBengaluru ? 5 : 9,
        pendingVerification: isBengaluru ? 1 : 2,
        rejected: 0,
        suspended: isBengaluru ? 0 : 1,
        active: isBengaluru ? 5 : 10,
        newRegistrationsInPeriod: isBengaluru ? 2 : 4,
      },
      medicineAvailability: {
        totalCanonicalMedicines: 100,
        activeCanonicalMedicines: 95,
        availableMedicines: isBengaluru ? 76 : 85,
        lowStockMedicines: isBengaluru ? 8 : 11,
        outOfStockMedicines: isBengaluru ? 19 : 10,
        coveragePercent: isBengaluru ? 80 : 89.47,
      },
      patientDemand: {
        privacyThreshold: params.minThreshold,
        isVolumeSuppressed: false,
        totalSearchVolume: isBengaluru ? 120 : 250,
        unmetDemandSignals: isBengaluru ? 18 : 30,
        unmetDemandRatePercent: isBengaluru ? 15 : 12,
        suppressedTrendBuckets: 1,
        trends: [
          { date: params.from, searchVolume: 40, unmetSignals: 6 },
          { date: params.to, searchVolume: 80, unmetSignals: 12 },
          { date: '2026-11-15', searchVolume: 2, unmetSignals: 1 }, // Should be suppressed by service defense-in-depth
        ],
        popularCategories: [
          { category: 'Antibiotic', searchVolume: 90 },
          { category: 'Rare Orphan', searchVolume: 2 }, // Should be suppressed
        ],
        regionalDemand: [
          { city: 'Bengaluru', searchVolume: 120, unmetSignals: 18 },
          { city: 'TinyTown', searchVolume: 2, unmetSignals: 1 }, // Should be suppressed
        ],
      },
      collaboration: {
        totalRequests: isBengaluru ? 10 : 20,
        pendingRequests: isBengaluru ? 2 : 5,
        completedTransfers: isBengaluru ? 7 : 13,
        rejectedOrCancelled: isBengaluru ? 1 : 2,
        completionRatePercent: isBengaluru ? 70 : 65,
      },
      regionalInsights: isBengaluru
        ? [
            {
              city: 'Bengaluru',
              pharmacyCount: 6,
              verifiedPharmacyCount: 5,
              availableMedicinesCount: 76,
              demandSignals: 120,
              unmetSignals: 18,
              supplyDemandGapPercent: 15,
            },
          ]
        : [
            {
              city: 'Bengaluru',
              pharmacyCount: 6,
              verifiedPharmacyCount: 5,
              availableMedicinesCount: 76,
              demandSignals: 120,
              unmetSignals: 18,
              supplyDemandGapPercent: 15,
            },
            {
              city: 'TinyTown',
              pharmacyCount: 1,
              verifiedPharmacyCount: 1,
              availableMedicinesCount: 12,
              demandSignals: 2,
              unmetSignals: 1,
              supplyDemandGapPercent: 50,
            },
          ],
    };
  }
}

const repo = new InMemoryAnalyticsRepo();
const service = new AdminAnalyticsService(repo, 5, 60_000);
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
    adminAnalyticsService: service,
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
  repo.reset('normal');
  service.clearCache();
});

test('Admin Analytics: authz (401/403), date & city filtering, aggregate accuracy & caching', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/v1/admin/analytics`);
  assert.equal(unauthRes.status, 401);

  const patientRes = await fetch(`${baseUrl}/api/v1/admin/analytics`, {
    headers: { Authorization: 'Bearer patient-token' },
  });
  assert.equal(patientRes.status, 403);

  const ownerRes = await fetch(`${baseUrl}/api/v1/admin/analytics`, {
    headers: { Authorization: 'Bearer owner-token' },
  });
  assert.equal(ownerRes.status, 403);

  // Invalid date range (from > to) -> 400
  const badRangeRes = await fetch(
    `${baseUrl}/api/v1/admin/analytics?from=2026-11-28&to=2026-11-01`,
    { headers: { Authorization: 'Bearer admin-token' } }
  );
  assert.equal(badRangeRes.status, 400);

  // Valid request with date range & city filter
  const okRes = await fetch(
    `${baseUrl}/api/v1/admin/analytics?from=2026-11-01&to=2026-11-29&period=custom&city=Bengaluru`,
    { headers: { Authorization: 'Bearer admin-token' } }
  );
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as {
    success: boolean;
    data: AdminPlatformAnalyticsDto;
  };
  assert.equal(okJson.success, true);
  assert.equal(okJson.data.filters.city, 'Bengaluru');
  assert.equal(okJson.data.pharmacyNetwork.totalRegistered, 6);
  assert.equal(okJson.data.medicineAvailability.coveragePercent, 80);
  assert.equal(okJson.data.collaboration.completedTransfers, 7);
  assert.equal(okJson.data.cacheHit, false);

  // Sub-threshold groups (searchVolume=2 < 5) are suppressed by defense-in-depth
  assert.equal(okJson.data.patientDemand.trends.length, 2);
  assert.equal(okJson.data.patientDemand.popularCategories.length, 1);
  assert.equal(okJson.data.patientDemand.regionalDemand.length, 1);

  // Repeat identical query -> cacheHit: true, repo not called again
  const cachedRes = await fetch(
    `${baseUrl}/api/v1/admin/analytics?from=2026-11-01&to=2026-11-29&period=custom&city=Bengaluru`,
    { headers: { Authorization: 'Bearer admin-token' } }
  );
  assert.equal(cachedRes.status, 200);
  const cachedJson = (await cachedRes.json()) as { data: AdminPlatformAnalyticsDto };
  assert.equal(cachedJson.data.cacheHit, true);
  assert.equal(repo.calls, 1);
});

test('Admin Analytics: empty dataset nulls & sub-threshold privacy suppression without PII', async () => {
  repo.reset('empty');
  const emptyRes = await fetch(`${baseUrl}/api/v1/admin/analytics?period=7d`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as { data: AdminPlatformAnalyticsDto };
  assert.equal(emptyJson.data.medicineAvailability.coveragePercent, null);
  assert.equal(emptyJson.data.collaboration.completionRatePercent, null);
  assert.equal(emptyJson.data.patientDemand.isVolumeSuppressed, true);
  assert.equal(emptyJson.data.patientDemand.totalSearchVolume, null);

  service.clearCache();
  repo.reset('subthreshold');
  const subRes = await fetch(`${baseUrl}/api/v1/admin/analytics?period=30d`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(subRes.status, 200);
  const subJson = (await subRes.json()) as { data: AdminPlatformAnalyticsDto };
  assert.equal(subJson.data.patientDemand.isVolumeSuppressed, true);
  assert.equal(subJson.data.patientDemand.totalSearchVolume, null);
  assert.equal(subJson.data.patientDemand.unmetDemandSignals, null);
  assert.equal(subJson.data.patientDemand.unmetDemandRatePercent, null);
  assert.equal(subJson.data.patientDemand.trends.length, 0);
  assert.equal(subJson.data.patientDemand.popularCategories.length, 0);
  assert.equal(subJson.data.regionalInsights[0].demandSignals, null);
  assert.equal(subJson.data.regionalInsights[0].supplyDemandGapPercent, null);

  // Verify no patient-identifiable fields exist anywhere in serialized output
  const rawBody = JSON.stringify(subJson);
  assert.equal(rawBody.includes('email'), false);
  assert.equal(rawBody.includes('patientId'), false);
  assert.equal(rawBody.includes('ipAddress'), false);
});
