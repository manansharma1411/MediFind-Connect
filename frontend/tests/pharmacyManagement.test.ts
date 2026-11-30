import test from "node:test";
import assert from "node:assert/strict";
import {
  computeStockAdjustmentPreview,
  filterAndSortInventory,
  filterPharmacyAlerts,
  getEffectiveInventoryStatus,
  isMedicineExpired,
  isNearExpiry,
  validateAddMedicineForm,
} from "../src/lib/pharmacyUtils.ts";
import {
  buildOperatingHoursEntries,
  canEditPharmacyProfile,
  getPharmacyAlerts,
  getPharmacyDashboard,
  getPharmacyInventory,
  getPharmacyProfile,
  getStockHistory,
  patchPharmacyInventory,
  updatePharmacyProfile,
} from "../src/services/pharmacyService.ts";
import type {
  PharmacyInventoryItem,
  PharmacySession,
} from "../src/types/pharmacy.ts";

const NOW_MS = Date.parse("2026-11-27T12:00:00.000Z");

const SAMPLE_ITEMS: PharmacyInventoryItem[] = [
  {
    id: "i1",
    pharmacyId: "ph-1",
    medicineId: "m1",
    medicineName: "Paracetamol 650 mg",
    brandName: "Dolo 650",
    strength: "650 mg",
    form: "Tablet",
    packSize: "Strip of 15",
    batchNumber: "B1",
    expiryDate: "2027-06-01",
    quantityAvailable: 40,
    quantityReserved: 0,
    mrp: 35,
    sellingPrice: 30,
    reorderThreshold: 10,
    status: "IN_STOCK",
    updatedAt: "2026-11-27T10:00:00.000Z",
  },
  {
    id: "i2",
    pharmacyId: "ph-1",
    medicineId: "m2",
    medicineName: "Amoxicillin 625 mg",
    brandName: "Augmentin 625",
    strength: "625 mg",
    form: "Tablet",
    packSize: "Strip of 10",
    batchNumber: "B2",
    expiryDate: "2026-12-10",
    quantityAvailable: 5,
    quantityReserved: 0,
    mrp: 205,
    sellingPrice: 190,
    reorderThreshold: 8,
    status: "LOW_STOCK",
    updatedAt: "2026-11-27T10:00:00.000Z",
  },
  {
    id: "i3",
    pharmacyId: "ph-1",
    medicineId: "m3",
    medicineName: "Pantoprazole SR",
    brandName: "Pan-D",
    strength: "40 mg",
    form: "Capsule",
    packSize: "Strip of 15",
    batchNumber: "B3",
    expiryDate: "2026-10-01",
    quantityAvailable: 15,
    quantityReserved: 0,
    mrp: 210,
    sellingPrice: 195,
    reorderThreshold: 5,
    status: "IN_STOCK",
    updatedAt: "2026-11-27T10:00:00.000Z",
  },
];

test("expired stock is never classified as IN_STOCK", () => {
  assert.equal(isMedicineExpired("2026-10-01", NOW_MS), true);
  assert.equal(isMedicineExpired("2027-06-01", NOW_MS), false);
  assert.equal(isNearExpiry("2026-12-10", 30, NOW_MS), true);
  assert.equal(isNearExpiry("2026-10-01", 30, NOW_MS), false);

  assert.equal(
    getEffectiveInventoryStatus(SAMPLE_ITEMS[2], NOW_MS),
    "EXPIRED"
  );
  assert.equal(
    getEffectiveInventoryStatus(SAMPLE_ITEMS[1], NOW_MS),
    "LOW_STOCK"
  );
  assert.equal(
    getEffectiveInventoryStatus(SAMPLE_ITEMS[0], NOW_MS),
    "IN_STOCK"
  );
});

test("filterAndSortInventory filters by search, status, expiry, and sorts", () => {
  const expiredOnly = filterAndSortInventory(
    SAMPLE_ITEMS,
    {
      query: "",
      statusFilter: "EXPIRED",
      expiryFilter: "all",
      sortBy: "name",
    },
    NOW_MS
  );
  assert.deepEqual(
    expiredOnly.map((i) => i.id),
    ["i3"]
  );

  const nearExpiry = filterAndSortInventory(
    SAMPLE_ITEMS,
    {
      query: "Augmentin",
      statusFilter: "all",
      expiryFilter: "near_expiry",
      sortBy: "quantity",
    },
    NOW_MS
  );
  assert.deepEqual(
    nearExpiry.map((i) => i.id),
    ["i2"]
  );
});

test("validateAddMedicineForm validates required fields and rejects expired or negative values", () => {
  const invalid = validateAddMedicineForm(
    {
      medicineId: "",
      batchNumber: "",
      quantity: "0",
      sellingPrice: "-5",
      expiryDate: "2026-01-01",
      reorderThreshold: "-1",
    },
    NOW_MS
  );
  assert.ok(invalid.medicineId);
  assert.ok(invalid.quantity);
  assert.ok(invalid.sellingPrice);
  assert.ok(invalid.expiryDate);
  assert.ok(invalid.reorderThreshold);

  const valid = validateAddMedicineForm(
    {
      medicineId: "demo-med-1",
      batchNumber: "B-100",
      quantity: "25",
      sellingPrice: "29.5",
      expiryDate: "2027-05-01",
      reorderThreshold: "5",
    },
    NOW_MS
  );
  assert.deepEqual(valid, {});
});

test("computeStockAdjustmentPreview computes add/remove/correct and blocks negative stock", () => {
  const add = computeStockAdjustmentPreview(10, "add", "5");
  assert.equal(add.isValid, true);
  assert.equal(add.deltaQuantity, 5);
  assert.equal(add.resultingQuantity, 15);

  const badRemove = computeStockAdjustmentPreview(4, "remove", "10");
  assert.equal(badRemove.isValid, false);
  assert.ok(badRemove.error);

  const correct = computeStockAdjustmentPreview(10, "correct", "7");
  assert.equal(correct.isValid, true);
  assert.equal(correct.deltaQuantity, -3);
  assert.equal(correct.resultingQuantity, 7);
});

test("pharmacyService enforces preview read-only and propagates 401/409 errors cleanly", async () => {
  const previewSession: PharmacySession = {
    accessToken: "preview",
    userId: "u1",
    email: "p@example.com",
    displayName: "Preview",
    role: "pharmacy_admin",
    pharmacyId: "demo-pharm-1",
    pharmacyName: "Preview Store",
    isPreviewSession: true,
  };

  const dash = await getPharmacyDashboard(previewSession);
  assert.equal(dash.source, "preview");
  assert.ok(dash.data);

  const inv = await getPharmacyInventory(previewSession);
  assert.equal(inv.source, "preview");
  assert.ok((inv.data?.length ?? 0) > 0);

  const hist = await getStockHistory(previewSession);
  assert.equal(hist.source, "preview");

  const alerts = await getPharmacyAlerts(previewSession);
  assert.equal(alerts.source, "preview");

  const prof = await getPharmacyProfile(previewSession);
  assert.equal(prof.source, "preview");

  await assert.rejects(
    () =>
      patchPharmacyInventory(previewSession, {
        medicineId: "m1",
        deltaQuantity: 5,
        reason: "STOCK_AUDIT",
      }),
    (err: { code?: string }) => err.code === "PREVIEW_READ_ONLY"
  );

  // Verify live 409 INSUFFICIENT_STOCK propagation
  const liveSession: PharmacySession = {
    ...previewSession,
    isPreviewSession: false,
    accessToken: "jwt-token",
  };
  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        success: false,
        error: { code: "INSUFFICIENT_STOCK", message: "Negative stock blocked" },
      }),
      { status: 409, headers: { "content-type": "application/json" } }
    );

  try {
    await assert.rejects(
      () =>
        patchPharmacyInventory(liveSession, {
          medicineId: "m1",
          deltaQuantity: -50,
          reason: "SALE",
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === "INSUFFICIENT_STOCK"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevBase === undefined) {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_API_BASE_URL = prevBase;
    }
  }
});

test("getPharmacyDashboard fetches GET /api/v1/pharmacies/:id/dashboard with Bearer token, maps DTO, and propagates 401/403/500", async () => {
  const baseSession: PharmacySession = {
    accessToken: "supa-jwt-456",
    userId: "user-1",
    email: "owner@careplus.test",
    displayName: "Owner",
    role: "pharmacy_admin",
    pharmacyId: "pharm-99",
    pharmacyName: "CarePlus Pharmacy",
    isPreviewSession: false,
  };

  await assert.rejects(
    () => getPharmacyDashboard({ ...baseSession, accessToken: "" }),
    (err: { status?: number }) => err.status === 401
  );

  await assert.rejects(
    () => getPharmacyDashboard({ ...baseSession, pharmacyId: "" }),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    let requestedUrl = "";
    let authHeader: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      authHeader = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            pharmacy: {
              id: "pharm-99",
              name: "CarePlus Pharmacy",
              verificationStatus: "VERIFIED",
              isLicensedVerified: true,
              isActive: true,
            },
            metrics: {
              totalItems: 12,
              totalActiveItems: 11,
              totalUnitsAvailable: 340,
              distinctMedicines: 10,
              availableItems: 8,
              lowStockCount: 2,
              outOfStockCount: 1,
              expiringSoonCount: 2,
              expiredCount: 1,
            },
            expiryMonitoring: {
              warningWindowDays: 30,
              approachingExpiry: [
                {
                  inventoryItemId: "inv-2",
                  medicineId: "med-2",
                  medicineName: "Amoxicillin 500mg",
                  batchNumber: "B-202",
                  quantityAvailable: 14,
                  expiryDate: "2026-12-15",
                  daysToExpiry: 15,
                },
              ],
              expiredItems: [
                {
                  inventoryItemId: "inv-3",
                  medicineId: "med-3",
                  medicineName: "Cetirizine 10mg",
                  batchNumber: "B-001",
                  quantityAvailable: 5,
                  expiryDate: "2026-11-01",
                  daysToExpiry: -29,
                },
              ],
            },
            alerts: {
              items: [
                {
                  id: "alert-1",
                  type: "LOW_STOCK",
                  severity: "WARNING",
                  inventoryItemId: "inv-4",
                  medicineId: "med-4",
                  medicineName: "Metformin 500mg",
                  batchNumber: "B-404",
                  quantityAvailable: 6,
                  reorderThreshold: 15,
                  expiryDate: "2027-06-01",
                  daysToExpiry: 180,
                  message: "Low stock",
                },
              ],
              summary: { total: 1, expired: 0, nearExpiry: 0, outOfStock: 0, lowStock: 1 },
            },
            recentMovements: [
              {
                id: 101,
                inventoryId: "inv-4",
                pharmacyId: "pharm-99",
                medicineId: "med-4",
                medicineName: "Metformin 500mg",
                movementType: "OUTWARD",
                deltaQuantity: -4,
                previousQuantity: 10,
                resultingQuantity: 6,
                reason: "SALE",
                actorId: "user-1",
                notes: null,
                createdAt: "2026-11-30T10:00:00Z",
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await getPharmacyDashboard(baseSession);
    assert.equal(requestedUrl, "https://example.test/api/v1/pharmacies/pharm-99/dashboard");
    assert.equal(authHeader, "Bearer supa-jwt-456");
    assert.equal(res.source, "live");
    assert.ok(res.data);
    assert.equal(res.data.pharmacy?.verificationStatus, "VERIFIED");
    assert.equal(res.data.totalItems, 12);
    assert.equal(res.data.totalUnitsAvailable, 340);
    assert.equal(res.data.lowStockCount, 2);
    assert.equal(res.data.outOfStockCount, 1);
    assert.equal(res.data.expiringSoonCount, 2);
    assert.equal(res.data.expiredCount, 1);
    assert.equal(res.data.statusDistribution.inStock, 8);
    assert.equal(res.data.recentActivity.length, 1);
    assert.equal(res.data.recentActivity[0]?.quantityChanged, -4);
    assert.equal(res.data.lowStockItems.length, 1);
    assert.equal(res.data.approachingExpiryItems?.length, 1);
    assert.equal(res.data.expiredExpiryItems?.length, 1);

    // 403 Forbidden and 500 Internal Error propagate (never fall back to zero/unavailable)
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "FORBIDDEN", message: "Not authorized for this pharmacy." },
        }),
        { status: 403, headers: { "content-type": "application/json" } }
      );
    await assert.rejects(
      () => getPharmacyDashboard(baseSession),
      (err: { status?: number; code?: string }) => err.status === 403 && err.code === "FORBIDDEN"
    );

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "INTERNAL_ERROR", message: "Database unreachable" },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      );
    await assert.rejects(
      () => getPharmacyDashboard(baseSession),
      (err: { status?: number }) => err.status === 500
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevBase === undefined) {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_API_BASE_URL = prevBase;
    }
  }
});

test("getPharmacyInventory fetches GET /api/v1/pharmacies/me/inventory with Bearer token, maps items, and propagates 401/403/404/500", async () => {
  const baseSession: PharmacySession = {
    accessToken: "supa-jwt-789",
    userId: "user-1",
    email: "owner@careplus.test",
    displayName: "Owner",
    role: "pharmacy_admin",
    pharmacyId: "pharm-99",
    pharmacyName: "CarePlus Pharmacy",
    isPreviewSession: false,
  };

  await assert.rejects(
    () => getPharmacyInventory({ ...baseSession, accessToken: "" }),
    (err: { status?: number }) => err.status === 401
  );

  await assert.rejects(
    () => getPharmacyInventory({ ...baseSession, pharmacyId: "" }),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    let requestedUrl = "";
    let authHeader: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      authHeader = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "inv-1",
                pharmacyId: "pharm-99",
                medicineId: "med-1",
                medicineName: "Paracetamol 650mg Tablet",
                genericName: "Paracetamol",
                dosageForm: "Tablet",
                strength: "650mg",
                packSize: "Strip of 15",
                brands: ["Dolo 650", "Calpol 650"],
                batchNumber: "PCM-2026-A",
                expiryDate: "2027-08-31",
                quantityAvailable: 120,
                quantityReserved: 5,
                mrp: 35,
                sellingPrice: 30,
                reorderThreshold: 20,
                status: "IN_STOCK",
                isExpired: false,
                updatedAt: "2026-11-30T09:00:00Z",
              },
            ],
            pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await getPharmacyInventory(baseSession);
    assert.equal(requestedUrl, "https://example.test/api/v1/pharmacies/me/inventory?limit=100");
    assert.equal(authHeader, "Bearer supa-jwt-789");
    assert.equal(res.source, "live");
    assert.equal(res.data?.length, 1);
    assert.equal(res.data?.[0]?.brandName, "Dolo 650");
    assert.equal(res.data?.[0]?.form, "Tablet");
    assert.equal(res.data?.[0]?.quantityAvailable, 120);

    // Empty inventory
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    const emptyRes = await getPharmacyInventory(baseSession);
    assert.deepEqual(emptyRes.data, []);

    // 401, 403, 404, 500 propagate cleanly
    for (const status of [401, 403, 404, 500]) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: `ERR_${status}`, message: `Error ${status}` },
          }),
          { status, headers: { "content-type": "application/json" } }
        );
      await assert.rejects(
        () => getPharmacyInventory(baseSession),
        (err: { status?: number }) => err.status === status
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (prevBase === undefined) {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_API_BASE_URL = prevBase;
    }
  }
});

test("getStockHistory calls GET /api/v1/pharmacies/me/history with query params, Bearer token, pagination, and propagates 400/401/403/404/500", async () => {
  const baseSession: PharmacySession = {
    accessToken: "supa-jwt-hist",
    userId: "user-1",
    email: "owner@careplus.test",
    displayName: "Owner",
    role: "pharmacy_admin",
    pharmacyId: "pharm-99",
    pharmacyName: "CarePlus Pharmacy",
    isPreviewSession: false,
  };

  await assert.rejects(
    () => getStockHistory({ ...baseSession, accessToken: "" }),
    (err: { status?: number }) => err.status === 401
  );

  await assert.rejects(
    () => getStockHistory({ ...baseSession, pharmacyId: "" }),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    let requestedUrl = "";
    let authHeader: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      authHeader = new Headers(init?.headers).get("Authorization");

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: 25,
                pharmacyId: "pharm-99",
                medicineId: "med-2",
                medicineName: "Amoxicillin 500mg",
                movementType: "OUTWARD",
                deltaQuantity: -5,
                previousQuantity: 15,
                resultingQuantity: 10,
                reason: "SALE",
                actorId: "user-1",
                notes: null,
                createdAt: "2026-11-30T10:00:00Z",
              },
            ],
            pagination: { page: 2, limit: 20, total: 25, totalPages: 2 },
          },
          timestamp: "2026-11-30T10:05:00Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await getStockHistory(baseSession, {
      q: "Amoxicillin",
      movementType: "OUTWARD",
      reason: "SALE",
      medicineId: "med-2",
      from: "2026-11-01",
      to: "2026-11-30",
      sortOrder: "desc",
      page: 2,
      limit: 20,
    });

    assert.equal(res.source, "live");
    assert.equal(authHeader, "Bearer supa-jwt-hist");
    assert.ok(requestedUrl.startsWith("https://example.test/api/v1/pharmacies/me/history?"));
    assert.ok(requestedUrl.includes("q=Amoxicillin"));
    assert.ok(requestedUrl.includes("movementType=OUTWARD"));
    assert.ok(requestedUrl.includes("reason=SALE"));
    assert.ok(requestedUrl.includes("medicineId=med-2"));
    assert.ok(requestedUrl.includes("from=2026-11-01"));
    assert.ok(requestedUrl.includes("to=2026-11-30"));
    assert.ok(requestedUrl.includes("sortOrder=desc"));
    assert.ok(requestedUrl.includes("page=2"));
    assert.ok(requestedUrl.includes("limit=20"));
    assert.equal(res.data?.length, 1);
    assert.equal(res.data?.[0]?.medicineName, "Amoxicillin 500mg");
    assert.equal(res.data?.[0]?.quantityChanged, -5);
    assert.equal(res.data?.[0]?.previousQuantity, 15);
    assert.equal(res.data?.[0]?.newQuantity, 10);
    assert.deepEqual(res.pagination, { page: 2, limit: 20, total: 25, totalPages: 2 });

    // Empty items array
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: { items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    const emptyRes = await getStockHistory(baseSession);
    assert.deepEqual(emptyRes.data, []);
    assert.equal(emptyRes.pagination?.total, 0);

    // 400, 401, 403, 404, 500 propagate cleanly
    for (const status of [400, 401, 403, 404, 500]) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: `ERR_${status}`, message: `Error ${status}` },
          }),
          { status, headers: { "content-type": "application/json" } }
        );
      await assert.rejects(
        () => getStockHistory(baseSession, { page: 1, limit: 20 }),
        (err: { status?: number }) => err.status === status
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (prevBase === undefined) {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_API_BASE_URL = prevBase;
    }
  }
});

test("getPharmacyAlerts and filterPharmacyAlerts handle /alerts?nearExpiryDays=30, summary counts, search, and 401/403/404/500", async () => {
  const baseSession: PharmacySession = {
    accessToken: "supa-jwt-alerts",
    userId: "user-1",
    email: "owner@careplus.test",
    displayName: "Owner",
    role: "pharmacy_admin",
    pharmacyId: "pharm-99",
    pharmacyName: "CarePlus Pharmacy",
    isPreviewSession: false,
  };

  await assert.rejects(
    () => getPharmacyAlerts({ ...baseSession, accessToken: "" }),
    (err: { status?: number }) => err.status === 401
  );

  await assert.rejects(
    () => getPharmacyAlerts({ ...baseSession, pharmacyId: "" }),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    let requestedUrl = "";
    let authHeader: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      authHeader = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            alerts: [
              {
                id: "low-stock-inv-low",
                type: "LOW_STOCK",
                severity: "WARNING",
                inventoryItemId: "inv-low",
                medicineId: "med-1",
                medicineName: "Paracetamol 500mg Tablet",
                batchNumber: "B-LOW",
                quantityAvailable: 4,
                reorderThreshold: 10,
                expiryDate: "2027-03-30",
                daysToExpiry: 120,
                message: "Medicine is low on stock.",
              },
              {
                id: "out-inv-out",
                type: "OUT_OF_STOCK",
                severity: "CRITICAL",
                inventoryItemId: "inv-out",
                medicineId: "med-2",
                medicineName: "Azithromycin 500mg",
                batchNumber: "B-OUT",
                quantityAvailable: 0,
                reorderThreshold: 5,
                expiryDate: "2027-05-01",
                daysToExpiry: 152,
                message: "Medicine is out of stock.",
              },
              {
                id: "near-inv-near",
                type: "NEAR_EXPIRY",
                severity: "WARNING",
                inventoryItemId: "inv-near",
                medicineId: "med-3",
                medicineName: "Amoxicillin 500mg",
                batchNumber: "B-NEAR",
                quantityAvailable: 12,
                reorderThreshold: 5,
                expiryDate: "2026-12-15",
                daysToExpiry: 15,
                message: "Batch expires within 30 days.",
              },
              {
                id: "exp-inv-exp",
                type: "EXPIRED",
                severity: "CRITICAL",
                inventoryItemId: "inv-exp",
                medicineId: "med-4",
                medicineName: "Cetirizine 10mg",
                batchNumber: "B-EXP",
                quantityAvailable: 8,
                reorderThreshold: 5,
                expiryDate: "2026-11-01",
                daysToExpiry: -29,
                message: "Batch has expired.",
              },
            ],
            summary: {
              total: 4,
              expired: 1,
              nearExpiry: 1,
              outOfStock: 1,
              lowStock: 1,
            },
          },
          timestamp: "2026-11-30T10:00:00Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await getPharmacyAlerts(baseSession);
    assert.equal(
      requestedUrl,
      "https://example.test/api/v1/pharmacies/pharm-99/alerts?nearExpiryDays=30"
    );
    assert.equal(authHeader, "Bearer supa-jwt-alerts");
    assert.equal(res.source, "live");
    assert.deepEqual(res.alertSummary, {
      total: 4,
      expired: 1,
      nearExpiry: 1,
      outOfStock: 1,
      lowStock: 1,
    });
    const alerts = res.data ?? [];
    assert.equal(alerts.length, 4);

    // Category filtering across all 5 categories
    assert.equal(filterPharmacyAlerts(alerts, { category: "all", query: "" }).length, 4);
    assert.equal(filterPharmacyAlerts(alerts, { category: "LOW_STOCK", query: "" }).length, 1);
    assert.equal(filterPharmacyAlerts(alerts, { category: "OUT_OF_STOCK", query: "" }).length, 1);
    assert.equal(filterPharmacyAlerts(alerts, { category: "NEAR_EXPIRY", query: "" }).length, 1);
    assert.equal(filterPharmacyAlerts(alerts, { category: "EXPIRED", query: "" }).length, 1);

    // Search by medicine name, batch number, and message
    assert.equal(filterPharmacyAlerts(alerts, { category: "all", query: "Paracetamol" }).length, 1);
    assert.equal(filterPharmacyAlerts(alerts, { category: "all", query: "B-NEAR" }).length, 1);
    assert.equal(filterPharmacyAlerts(alerts, { category: "all", query: "has expired" }).length, 1);

    // Empty alerts response
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            alerts: [],
            summary: { total: 0, expired: 0, nearExpiry: 0, outOfStock: 0, lowStock: 0 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    const emptyRes = await getPharmacyAlerts(baseSession);
    assert.deepEqual(emptyRes.data, []);
    assert.equal(emptyRes.alertSummary?.total, 0);

    // 401, 403, 404, 500 propagate cleanly
    for (const status of [401, 403, 404, 500]) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: `ERR_${status}`, message: `Error ${status}` },
          }),
          { status, headers: { "content-type": "application/json" } }
        );
      await assert.rejects(
        () => getPharmacyAlerts(baseSession),
        (err: { status?: number }) => err.status === status
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (prevBase === undefined) {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_API_BASE_URL = prevBase;
    }
  }
});

test("getPharmacyProfile & updatePharmacyProfile integrate GET /:id and PUT /:id/profile, enforce dispenser read-only, strip protected fields, and handle 400/401/403/404/500", async () => {
  assert.equal(canEditPharmacyProfile("owner"), true);
  assert.equal(canEditPharmacyProfile("manager"), true);
  assert.equal(canEditPharmacyProfile("pharmacy_admin"), true);
  assert.equal(canEditPharmacyProfile("dispenser"), false);
  assert.equal(canEditPharmacyProfile("pharmacy_staff"), false);

  const ownerSession: PharmacySession = {
    accessToken: "supa-jwt-prof",
    userId: "user-1",
    email: "owner@careplus.test",
    displayName: "Owner",
    role: "owner",
    pharmacyId: "pharm-42",
    pharmacyName: "CarePlus Pharmacy",
    isPreviewSession: false,
  };

  await assert.rejects(
    () => getPharmacyProfile({ ...ownerSession, accessToken: "" }),
    (err: { status?: number }) => err.status === 401
  );

  await assert.rejects(
    () => getPharmacyProfile({ ...ownerSession, pharmacyId: "" }),
    (err: { status?: number }) => err.status === 403
  );

  // Dispenser cannot update profile
  await assert.rejects(
    () =>
      updatePharmacyProfile(
        { ...ownerSession, role: "dispenser" },
        { name: "Blocked Edit" }
      ),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    let lastMethod: string | undefined;
    let lastUrl = "";
    let lastAuth: string | null = null;
    let lastBody: Record<string, unknown> | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      lastUrl = typeof input === "string" ? input : input.toString();
      lastMethod = init?.method ?? "GET";
      lastAuth = new Headers(init?.headers).get("Authorization");
      lastBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;

      if (lastMethod === "GET" && lastUrl === "https://example.test/api/v1/pharmacies/pharm-42") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              pharmacy: {
                id: "pharm-42",
                ownerUserId: "user-1",
                name: "CarePlus Pharmacy",
                licenseNumber: "MP-BH-2026-001",
                isLicensedVerified: false,
                verificationStatus: "PENDING",
                phone: "+91-9876543210",
                email: "careplus@example.com",
                isActive: true,
                is24x7: false,
                location: {
                  address: "12 MG Road",
                  area: "Arera Colony",
                  city: "Bhopal",
                  state: "Madhya Pradesh",
                  pincode: "462016",
                  lat: null,
                  lng: null,
                },
                operatingHours: [
                  { dayOfWeek: 1, openTime: "08:00:00", closeTime: "22:00:00", isClosed: false },
                  { dayOfWeek: 6, openTime: "09:00:00", closeTime: "21:00:00", isClosed: false },
                  { dayOfWeek: 0, openTime: null, closeTime: null, isClosed: true },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (
        lastMethod === "PUT" &&
        lastUrl === "https://example.test/api/v1/pharmacies/pharm-42/profile"
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              pharmacy: {
                id: "pharm-42",
                ownerUserId: "user-1",
                name: "CarePlus Pharmacy Updated",
                licenseNumber: "MP-BH-2026-001",
                isLicensedVerified: false,
                verificationStatus: "PENDING",
                phone: "+91-9876543211",
                email: "careplus@example.com",
                isActive: true,
                is24x7: false,
                location: {
                  address: "14 MG Road",
                  area: "Arera Colony",
                  city: "Bhopal",
                  state: "Madhya Pradesh",
                  pincode: "462016",
                  lat: null,
                  lng: null,
                },
                operatingHours: [
                  { dayOfWeek: 1, openTime: "08:00:00", closeTime: "22:00:00", isClosed: false },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const loaded = await getPharmacyProfile(ownerSession);
    assert.equal(lastAuth, "Bearer supa-jwt-prof");
    assert.equal(loaded.source, "live");
    assert.equal(loaded.data?.name, "CarePlus Pharmacy");
    assert.equal(loaded.data?.verificationStatus, "PENDING");
    assert.equal(loaded.data?.isLicensedVerified, false);
    assert.equal(loaded.data?.address, "12 MG Road");
    assert.equal(loaded.data?.operatingHours.weekdays, "08:00 - 22:00");
    assert.equal(loaded.data?.operatingHours.saturday, "09:00 - 21:00");
    assert.equal(loaded.data?.operatingHours.sunday, "Closed");

    const entries = buildOperatingHoursEntries({
      is24x7: false,
      weekdays: "08:00 - 22:00",
      saturday: "09:00 - 21:00",
      sunday: "Closed",
    });
    assert.equal(entries?.length, 7);

    // Attempt to pass protected fields — they must be stripped before PUT
    const dirtyPayload = {
      name: "CarePlus Pharmacy Updated",
      phone: "+91-9876543211",
      location: { address: "14 MG Road", pincode: "462016" },
      operatingHours: entries,
      verificationStatus: "VERIFIED",
      isLicensedVerified: true,
      ownerUserId: "attacker",
      isActive: false,
    };

    const updated = await updatePharmacyProfile(
      ownerSession,
      dirtyPayload as Parameters<typeof updatePharmacyProfile>[1]
    );
    assert.equal(lastMethod, "PUT");
    assert.equal(lastUrl, "https://example.test/api/v1/pharmacies/pharm-42/profile");
    assert.equal(lastAuth, "Bearer supa-jwt-prof");
    assert.ok(lastBody);
    assert.equal("verificationStatus" in lastBody, false);
    assert.equal("isLicensedVerified" in lastBody, false);
    assert.equal("ownerUserId" in lastBody, false);
    assert.equal("isActive" in lastBody, false);
    assert.equal(updated.name, "CarePlus Pharmacy Updated");

    // Refresh via GET after update
    const refreshed = await getPharmacyProfile(ownerSession);
    assert.equal(lastMethod, "GET");
    assert.ok(refreshed.data);

    // 400, 401, 403, 404, 500 propagate cleanly
    for (const status of [400, 401, 403, 404, 500]) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: `ERR_${status}`, message: `Error ${status}` },
          }),
          { status, headers: { "content-type": "application/json" } }
        );
      await assert.rejects(
        () => getPharmacyProfile(ownerSession),
        (err: { status?: number }) => err.status === status
      );
      await assert.rejects(
        () => updatePharmacyProfile(ownerSession, { name: "Test" }),
        (err: { status?: number }) => err.status === status
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (prevBase === undefined) {
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_API_BASE_URL = prevBase;
    }
  }
});
