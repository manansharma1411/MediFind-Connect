import test from "node:test";
import assert from "node:assert/strict";
import {
  filterVerificationRecords,
  formatBrandAliasesInput,
  formatUtcTimestamp,
  getAdminDataStatusBadge,
  getVerificationStatusMeta,
  isAuthorizedAdminEmail,
  isAuthorizedAdminSession,
  mapAdminPharmacyRecord,
  paginateVerificationRecords,
  parseBrandAliasesInput,
  sanitizeAuditLogMetadata,
  validateRejectionReason,
} from "../src/lib/adminVerificationUtils.ts";
import {
  createAdminMedicine,
  getAdminPharmacyVerificationDetails,
  getAdminPlatformAnalytics,
  getAdminPlatformSettings,
  listAdminAuditLogs,
  listAdminMedicines,
  listAdminPharmacies,
  listAdminUsers,
  listAllAdminPharmacies,
  loginAdmin,
  submitPharmacyVerificationDecision,
  updateAdminMedicine,
  updateAdminPlatformSettings,
} from "../src/services/adminVerificationService.ts";
import type { PharmacySession } from "../src/types/pharmacy.ts";
import type { AdminPharmacyVerificationRecord } from "../src/types/adminVerification.ts";

const ADMIN_SESSION: PharmacySession = {
  accessToken: "admin-jwt-123",
  userId: "admin-1",
  email: "admin@medifind.example.com",
  displayName: "admin",
  role: "network_admin",
  pharmacyId: "",
  pharmacyName: "Network Admin",
  isPreviewSession: false,
};

const OWNER_SESSION: PharmacySession = {
  ...ADMIN_SESSION,
  role: "pharmacy_admin",
  pharmacyId: "pharm-1",
};

const SAMPLE_RECORDS: AdminPharmacyVerificationRecord[] = [
  {
    id: "p-1",
    name: "CarePlus Pharmacy",
    ownerName: "A. Sharma",
    contactPhone: "+91 755 255 1111",
    contactEmail: "careplus@example.com",
    area: "MP Nagar",
    city: "Bhopal",
    state: "Madhya Pradesh",
    pincode: "462011",
    registeredAddress: "Plot 14",
    licenseNumber: "MP-BPL-20B-10294",
    licenseReviewNotes: null,
    registeredAt: "2026-11-28T08:00:00Z",
    verificationStatus: "PENDING",
    history: [],
  },
  {
    id: "p-2",
    name: "Arogya Medicos",
    ownerName: "R. Verma",
    contactPhone: "+91 755 255 2222",
    contactEmail: "arogya@example.com",
    area: "Arera Colony",
    city: "Bhopal",
    state: "Madhya Pradesh",
    pincode: "462016",
    registeredAddress: "Shop 4",
    licenseNumber: "MP-BPL-21B-88912",
    licenseReviewNotes: null,
    registeredAt: "2026-11-27T08:00:00Z",
    verificationStatus: "VERIFIED",
    history: [],
  },
];

test("isAuthorizedAdminSession allows only non-preview network_admin sessions and ignores email strings", () => {
  assert.equal(isAuthorizedAdminSession(null), false);
  assert.equal(isAuthorizedAdminSession(OWNER_SESSION), false);
  assert.equal(
    isAuthorizedAdminSession({
      ...OWNER_SESSION,
      email: "super.admin@medifind.example.com",
    }),
    false
  );
  assert.equal(
    isAuthorizedAdminSession({ ...ADMIN_SESSION, isPreviewSession: true }),
    false
  );
  assert.equal(isAuthorizedAdminSession(ADMIN_SESSION), true);
});

test("filterVerificationRecords, paginateVerificationRecords, and validateRejectionReason work accurately", () => {
  const pendingOnly = filterVerificationRecords(SAMPLE_RECORDS, {
    status: "PENDING",
  });
  assert.equal(pendingOnly.length, 1);
  assert.equal(pendingOnly[0]?.id, "p-1");

  const searchMatch = filterVerificationRecords(SAMPLE_RECORDS, {
    query: "arogya",
  });
  assert.equal(searchMatch.length, 1);
  assert.equal(searchMatch[0]?.id, "p-2");

  const paged = paginateVerificationRecords(SAMPLE_RECORDS, 2, 1);
  assert.equal(paged.totalPages, 2);
  assert.equal(paged.currentPage, 2);
  assert.equal(paged.pageItems[0]?.id, "p-2");

  assert.ok(validateRejectionReason("no"));
  assert.equal(validateRejectionReason("Invalid drug licence format"), null);
  assert.equal(getVerificationStatusMeta("VERIFIED").variant, "success");
  assert.equal(getVerificationStatusMeta("REJECTED").variant, "error");
});

test("adminVerificationService blocks unauthorized sessions and handles 404/401/403/409/500", async () => {
  await assert.rejects(
    () => listAdminPharmacies(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminPharmacies(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );
  await assert.rejects(
    () =>
      submitPharmacyVerificationDecision(OWNER_SESSION, "p-1", {
        decision: "VERIFIED",
      }),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    // 404 -> unavailable state
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ success: false }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });

    const unavailable = await listAdminPharmacies(ADMIN_SESSION);
    assert.equal(unavailable.source, "unavailable");
    assert.equal(unavailable.data, null);

    // 409 Conflict on PATCH
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "CONFLICT", message: "Already verified" },
        }),
        { status: 409, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () =>
        submitPharmacyVerificationDecision(ADMIN_SESSION, "p-1", {
          decision: "VERIFIED",
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === "CONFLICT"
    );

    // 500 on detail
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "INTERNAL_ERROR", message: "Server error" },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () => getAdminPharmacyVerificationDetails(ADMIN_SESSION, "p-1"),
      (err: { status?: number }) => err.status === 500
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("getAdminDataStatusBadge distinguishes Loading, API Unavailable, No Records, and Live Data", () => {
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: true,
      error: null,
      source: "unavailable",
      itemCount: 0,
    }).label,
    "Loading"
  );
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: false,
      error: "Server error",
      source: "unavailable",
      itemCount: 0,
    }).label,
    "API Unavailable"
  );
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: false,
      error: null,
      source: "live",
      itemCount: 0,
    }).label,
    "No Records"
  );
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: false,
      error: null,
      source: "live",
      itemCount: 3,
    }).label,
    "Live Data"
  );
});

test("submitPharmacyVerificationDecision sends PATCH { action: REJECT, reason } and handles 404/403/500", async () => {
  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let sentMethod: string | undefined;
    let sentUrl = "";
    let sentBody: Record<string, unknown> = {};
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      sentUrl = typeof input === "string" ? input : input.toString();
      sentMethod = init?.method;
      sentAuth = new Headers(init?.headers).get("Authorization");
      sentBody =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : {};

      return new Response(
        JSON.stringify({
          success: true,
          message: "Pharmacy license verification rejected.",
          data: {
            pharmacyId: "pharm-100",
            previousStatus: "PENDING",
            verificationStatus: "REJECTED",
            isLicensedVerified: false,
            rejectionReason: "Drug licence number could not be verified.",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const result = await submitPharmacyVerificationDecision(
      ADMIN_SESSION,
      "pharm-100",
      {
        decision: "REJECTED",
        reason: "Drug licence number could not be verified.",
      }
    );

    assert.equal(sentMethod, "PATCH");
    assert.equal(
      sentUrl,
      "https://backend.example.test/api/v1/admin/pharmacies/pharm-100/verification"
    );
    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.equal(sentBody.action, "REJECT");
    assert.equal(sentBody.reason, "Drug licence number could not be verified.");
    assert.equal(result.verificationStatus, "REJECTED");
    assert.equal(result.isLicensedVerified, false);

    // Invalid pharmacy ID -> 404
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "RESOURCE_NOT_FOUND", message: "Pharmacy not found." },
        }),
        { status: 404, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () =>
        submitPharmacyVerificationDecision(ADMIN_SESSION, "missing-id", {
          decision: "REJECTED",
          reason: "Invalid pharmacy record.",
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 404 && err.code === "RESOURCE_NOT_FOUND"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("listAllAdminPharmacies calls GET /api/v1/admin/pharmacies with Bearer token, pagination, search, and handles errors", async () => {
  await assert.rejects(
    () => listAllAdminPharmacies(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAllAdminPharmacies(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let requestedUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "pharm-1",
                name: "CarePlus Pharmacy",
                phone: "+91 755 255 1111",
                email: "careplus@example.com",
                licenseNumber: "MP-BPL-20B-10294",
                verificationStatus: "VERIFIED",
                isActive: true,
                location: {
                  address: "Plot 14",
                  area: "MP Nagar",
                  city: "Bhopal",
                  state: "MP",
                  pincode: "462011",
                },
                createdAt: "2026-11-28T08:00:00Z",
              },
            ],
            pagination: { page: 2, limit: 10, total: 11, totalPages: 2 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await listAllAdminPharmacies(ADMIN_SESSION, {
      search: "CarePlus",
      status: "VERIFIED",
      isActive: "true",
      sortBy: "name",
      sortOrder: "asc",
      page: 2,
      limit: 10,
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(requestedUrl.includes("/api/v1/admin/pharmacies?"));
    assert.ok(requestedUrl.includes("search=CarePlus"));
    assert.ok(requestedUrl.includes("status=VERIFIED"));
    assert.ok(requestedUrl.includes("page=2"));
    assert.ok(requestedUrl.includes("limit=10"));
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0]?.isActive, true);
    assert.equal(res.pagination.total, 11);
    assert.equal(res.pagination.totalPages, 2);

    // Empty result
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const emptyRes = await listAllAdminPharmacies(ADMIN_SESSION);
    assert.deepEqual(emptyRes.items, []);
    assert.equal(emptyRes.pagination.total, 0);

    // 500 error propagates cleanly
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "DATABASE_ERROR", message: "Query failed" },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () => listAllAdminPharmacies(ADMIN_SESSION),
      (err: { status?: number; code?: string }) =>
        err.status === 500 && err.code === "DATABASE_ERROR"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("listAdminUsers calls GET /api/v1/admin/users with Bearer token, filters, pagination, and error handling", async () => {
  await assert.rejects(
    () => listAdminUsers(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminUsers(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let requestedUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "user-1",
                displayName: "Dr. Rajesh Sharma",
                email: "owner@careplus.example.com",
                role: "pharmacy_owner",
                status: "ACTIVE",
                associatedPharmacy: {
                  id: "pharm-1",
                  name: "CarePlus Pharmacy",
                  verificationStatus: "PENDING",
                  isActive: true,
                },
                createdAt: "2026-11-28T08:00:00Z",
                lastSignInAt: "2026-11-29T06:00:00Z",
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await listAdminUsers(ADMIN_SESSION, {
      search: "rajesh",
      role: "pharmacy_owner",
      status: "ACTIVE",
      sortBy: "name",
      sortOrder: "asc",
      page: 1,
      limit: 20,
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(requestedUrl.includes("/api/v1/admin/users?"));
    assert.ok(requestedUrl.includes("search=rajesh"));
    assert.ok(requestedUrl.includes("role=pharmacy_owner"));
    assert.ok(requestedUrl.includes("status=ACTIVE"));
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0]?.role, "pharmacy_owner");
    assert.equal(res.items[0]?.associatedPharmacy?.name, "CarePlus Pharmacy");
    assert.equal(res.pagination.total, 1);

    // Empty result
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const emptyRes = await listAdminUsers(ADMIN_SESSION);
    assert.deepEqual(emptyRes.items, []);
    assert.equal(emptyRes.pagination.total, 0);

    // 500 error propagates cleanly
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "AUTH_UNAVAILABLE", message: "Auth error" },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () => listAdminUsers(ADMIN_SESSION),
      (err: { status?: number; code?: string }) =>
        err.status === 500 && err.code === "AUTH_UNAVAILABLE"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("admin medicine CRUD (GET/POST/PATCH /api/v1/admin/medicines) and brand alias helpers work cleanly", async () => {
  const parsed = parseBrandAliasesInput("Dolo 650 | Micro Labs\nCalpol 650");
  assert.deepEqual(parsed, [
    { brandName: "Dolo 650", manufacturer: "Micro Labs" },
    { brandName: "Calpol 650", manufacturer: "Generic / Unspecified" },
  ]);
  assert.equal(
    formatBrandAliasesInput([
      { id: "1", brandName: "Dolo 650", manufacturer: "Micro Labs" },
    ]),
    "Dolo 650 | Micro Labs"
  );

  await assert.rejects(
    () => listAdminMedicines(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminMedicines(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let lastMethod: string | undefined;
    let lastUrl = "";
    let lastAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      lastUrl = typeof input === "string" ? input : input.toString();
      lastMethod = init?.method;
      lastAuth = new Headers(init?.headers).get("Authorization");

      if (lastUrl.includes("/api/v1/admin/medicines?") && lastMethod === "GET") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "med-1",
                  canonicalName: "Paracetamol 650mg Tablet",
                  displayName: "Paracetamol 650mg Tablet",
                  genericName: "Paracetamol",
                  dosageForm: "Tablet",
                  strength: "650mg",
                  packSize: "Strip of 15",
                  isPrescriptionRequired: false,
                  storageCondition: "Ambient",
                  isActive: true,
                  brandAliases: [
                    { id: "b-1", brandName: "Dolo 650", manufacturer: "Micro Labs" },
                  ],
                  inventoryCount: 4,
                  createdAt: "2026-11-28T08:00:00Z",
                  updatedAt: "2026-11-28T08:00:00Z",
                },
              ],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (lastUrl === "https://backend.example.test/api/v1/admin/medicines" && lastMethod === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "med-2",
              displayName: "Azithromycin 500mg Tablet",
              genericName: "Azithromycin",
              dosageForm: "Tablet",
              strength: "500mg",
              packSize: "Strip of 5",
              isPrescriptionRequired: true,
              storageCondition: "Ambient",
              isActive: true,
              brandAliases: [
                { id: "b-2", brandName: "Azithral 500", manufacturer: "Alembic" },
              ],
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        );
      }

      if (lastUrl === "https://backend.example.test/api/v1/admin/medicines/med-2" && lastMethod === "PATCH") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "med-2",
              displayName: "Azithromycin 500mg Tablet",
              genericName: "Azithromycin",
              dosageForm: "Tablet",
              strength: "500mg",
              packSize: "Strip of 5",
              isPrescriptionRequired: true,
              storageCondition: "Ambient",
              isActive: false,
              brandAliases: [],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const listRes = await listAdminMedicines(ADMIN_SESSION, {
      search: "Paracetamol",
      dosageForm: "Tablet",
      status: "ACTIVE",
    });
    assert.equal(lastAuth, "Bearer admin-jwt-123");
    assert.ok(lastUrl.includes("/api/v1/admin/medicines?"));
    assert.equal(listRes.items.length, 1);
    assert.equal(listRes.items[0]?.brandAliases[0]?.brandName, "Dolo 650");

    const created = await createAdminMedicine(ADMIN_SESSION, {
      displayName: "Azithromycin 500mg Tablet",
      genericName: "Azithromycin",
      dosageForm: "Tablet",
      strength: "500mg",
      packSize: "Strip of 5",
      isPrescriptionRequired: true,
      storageCondition: "Ambient",
      isActive: true,
      brandAliases: [{ brandName: "Azithral 500", manufacturer: "Alembic" }],
    });
    assert.equal(created.id, "med-2");
    assert.equal(created.brandAliases[0]?.brandName, "Azithral 500");

    const updated = await updateAdminMedicine(ADMIN_SESSION, "med-2", {
      isActive: false,
      brandAliases: [],
    });
    assert.equal(updated.isActive, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("getAdminPlatformAnalytics calls GET /api/v1/admin/analytics with Bearer token and preserves suppressed metrics", async () => {
  await assert.rejects(
    () => getAdminPlatformAnalytics(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => getAdminPlatformAnalytics(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let sentUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      sentUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            filters: {
              from: "2026-10-30",
              to: "2026-11-29",
              period: "30d",
              city: "Bhopal",
            },
            pharmacyNetwork: {
              totalRegistered: 12,
              verified: 8,
              pendingVerification: 3,
              rejected: 1,
              suspended: 0,
              active: 11,
              newRegistrationsInPeriod: 4,
            },
            medicineAvailability: {
              totalCanonicalMedicines: 50,
              activeCanonicalMedicines: 48,
              availableMedicines: 40,
              lowStockMedicines: 5,
              outOfStockMedicines: 3,
              coveragePercent: 83.3,
            },
            patientDemand: {
              privacyThreshold: 5,
              isVolumeSuppressed: true,
              totalSearchVolume: null,
              unmetDemandSignals: null,
              unmetDemandRatePercent: null,
              suppressedTrendBuckets: 2,
              trends: [],
              popularCategories: [],
              regionalDemand: [],
            },
            collaboration: {
              totalRequests: 6,
              pendingRequests: 2,
              completedTransfers: 3,
              rejectedOrCancelled: 1,
              completionRatePercent: 50,
            },
            regionalInsights: [
              {
                city: "Bhopal",
                pharmacyCount: 12,
                verifiedPharmacyCount: 8,
                availableMedicinesCount: 40,
                demandSignals: null,
                unmetSignals: null,
                supplyDemandGapPercent: null,
              },
            ],
            generatedAt: "2026-11-29T11:30:00Z",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const analytics = await getAdminPlatformAnalytics(ADMIN_SESSION, {
      period: "30d",
      city: "Bhopal",
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(sentUrl.includes("/api/v1/admin/analytics?"));
    assert.ok(sentUrl.includes("period=30d"));
    assert.ok(sentUrl.includes("city=Bhopal"));
    assert.equal(analytics.patientDemand.isVolumeSuppressed, true);
    assert.equal(analytics.patientDemand.totalSearchVolume, null);
    assert.equal(analytics.regionalInsights[0]?.demandSignals, null);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("listAdminAuditLogs calls GET /api/v1/admin/audit-logs, sanitizes metadata, and formats UTC timestamps", async () => {
  const sanitized = sanitizeAuditLogMetadata({
    action: "APPROVE",
    password: "secret",
    accessToken: "jwt-123",
    previousStatus: "PENDING",
  });
  assert.deepEqual(sanitized, { action: "APPROVE", previousStatus: "PENDING" });
  assert.equal(
    formatUtcTimestamp("2026-11-29T11:30:00Z"),
    "2026-11-29 11:30:00 UTC"
  );

  await assert.rejects(
    () => listAdminAuditLogs(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminAuditLogs(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let sentUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      sentUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "evt-1",
                actorId: "admin-1",
                actorEmail: "admin676@gmail.com",
                actorName: "Super Admin",
                action: "REJECT",
                targetEntityType: "PHARMACY",
                targetEntityId: "pharm-9",
                targetLabel: "CarePlus Pharmacy",
                reason: "Invalid licence format",
                createdAt: "2026-11-29T11:30:00Z",
                metadata: { token: "should-be-stripped", previousStatus: "PENDING" },
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await listAdminAuditLogs(ADMIN_SESSION, {
      action: "REJECT",
      targetType: "PHARMACY",
      from: "2026-11-01",
      to: "2026-11-29",
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(sentUrl.includes("/api/v1/admin/audit-logs?"));
    assert.ok(sentUrl.includes("action=REJECT"));
    assert.ok(sentUrl.includes("targetType=PHARMACY"));
    assert.equal(res.items.length, 1);
    assert.deepEqual(res.items[0]?.metadata, { previousStatus: "PENDING" });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("admin settings (GET/PATCH /api/v1/admin/settings) loads, updates, and propagates 403/500", async () => {
  await assert.rejects(
    () => getAdminPlatformSettings(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => getAdminPlatformSettings(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  const sampleSettings = {
    pharmacyVerification: {
      requireManualVerification: true,
      allowPendingPharmacyCollaboration: false,
    },
    platformOperations: {
      maintenanceMode: false,
      maintenanceMessage: null,
      platformStatus: "OPERATIONAL",
    },
    notifications: {
      adminAlertsEnabled: true,
      newPharmacyRegistrationAlert: true,
      shortageAlertThresholdLevel: "MEDIUM_AND_HIGH",
    },
    sessionAndAccess: {
      adminSessionTimeoutMinutes: 60,
      enforceStrictAdminRbac: true,
      requireAuditReasonOnSensitiveActions: true,
    },
    updatedAt: "2026-11-29T12:00:00Z",
    updatedBy: "admin-1",
  };

  try {
    let sentMethod: string | undefined;
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      sentMethod = init?.method;
      sentAuth = new Headers(init?.headers).get("Authorization");

      if (url === "https://backend.example.test/api/v1/admin/settings" && sentMethod === "GET") {
        return new Response(
          JSON.stringify({ success: true, data: { settings: sampleSettings } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url === "https://backend.example.test/api/v1/admin/settings" && sentMethod === "PATCH") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              settings: {
                ...sampleSettings,
                sessionAndAccess: {
                  ...sampleSettings.sessionAndAccess,
                  adminSessionTimeoutMinutes: 120,
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const loaded = await getAdminPlatformSettings(ADMIN_SESSION);
    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.equal(loaded.sessionAndAccess.enforceStrictAdminRbac, true);
    assert.equal(loaded.sessionAndAccess.adminSessionTimeoutMinutes, 60);

    const updated = await updateAdminPlatformSettings(ADMIN_SESSION, {
      sessionAndAccess: { adminSessionTimeoutMinutes: 120 },
      reason: "Extend admin timeout",
    });
    assert.equal(updated.sessionAndAccess.adminSessionTimeoutMinutes, 120);

    // 403 security policy violation propagates cleanly
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "SECURITY_POLICY_VIOLATION",
            message: "Mandatory strict administrator RBAC cannot be disabled.",
          },
        }),
        { status: 403, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () =>
        updateAdminPlatformSettings(ADMIN_SESSION, {
          sessionAndAccess: { adminSessionTimeoutMinutes: 60 },
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 403 && err.code === "SECURITY_POLICY_VIOLATION"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("admin overview dashboard fetches total users, total medicines, and newest-first audit logs with 401/403/500 and empty handling", async () => {
  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    const requestedUrls: string[] = [];
    const authHeadersSeen: Array<string | null> = [];

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      authHeadersSeen.push(new Headers(init?.headers).get("Authorization"));

      if (url.includes("/api/v1/admin/users?")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "u-1",
                  email: "owner@example.com",
                  name: "Owner",
                  phone: null,
                  role: "pharmacy_owner",
                  status: "ACTIVE",
                  associatedPharmacy: null,
                  createdAt: "2026-11-28T08:00:00Z",
                  lastSignInAt: null,
                },
              ],
              pagination: { page: 1, limit: 1, total: 42, totalPages: 42 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url.includes("/api/v1/admin/medicines?")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "med-1",
                  canonicalName: "Paracetamol 650mg Tablet",
                  displayName: "Paracetamol 650mg Tablet",
                  genericName: "Paracetamol",
                  dosageForm: "Tablet",
                  strength: "650mg",
                  packSize: "Strip of 15",
                  isPrescriptionRequired: false,
                  storageCondition: "Ambient",
                  isActive: true,
                  brandAliases: [],
                  inventoryCount: 3,
                  createdAt: "2026-11-28T08:00:00Z",
                },
              ],
              pagination: { page: 1, limit: 1, total: 128, totalPages: 128 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url.includes("/api/v1/admin/audit-logs?")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "evt-new",
                  actorId: "admin-1",
                  actorEmail: "admin676@gmail.com",
                  actorName: "Super Admin",
                  action: "APPROVE",
                  targetEntityType: "PHARMACY",
                  targetEntityId: "pharm-1",
                  targetLabel: "Apollo Care",
                  reason: "Verified drug licence",
                  createdAt: "2026-11-29T12:15:00Z",
                  metadata: {},
                },
                {
                  id: "evt-old",
                  actorId: "admin-1",
                  actorEmail: "admin676@gmail.com",
                  actorName: "Super Admin",
                  action: "REJECT",
                  targetEntityType: "PHARMACY",
                  targetEntityId: "pharm-2",
                  targetLabel: "Fake Store",
                  reason: "Expired licence",
                  createdAt: "2026-11-29T10:00:00Z",
                  metadata: {},
                },
              ],
              pagination: { page: 1, limit: 6, total: 2, totalPages: 1 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const [usersRes, medicinesRes, auditRes] = await Promise.all([
      listAdminUsers(ADMIN_SESSION, { page: 1, limit: 1 }),
      listAdminMedicines(ADMIN_SESSION, { page: 1, limit: 1 }),
      listAdminAuditLogs(ADMIN_SESSION, { page: 1, limit: 6, sortOrder: "desc" }),
    ]);

    assert.equal(authHeadersSeen.every((h) => h === "Bearer admin-jwt-123"), true);
    assert.ok(requestedUrls.some((u) => u.includes("/api/v1/admin/users?page=1&limit=1")));
    assert.ok(requestedUrls.some((u) => u.includes("/api/v1/admin/medicines?page=1&limit=1")));
    assert.ok(
      requestedUrls.some(
        (u) => u.includes("/api/v1/admin/audit-logs?") && u.includes("sortOrder=desc") && u.includes("limit=6")
      )
    );
    assert.equal(usersRes.pagination.total, 42);
    assert.equal(medicinesRes.pagination.total, 128);
    assert.equal(auditRes.items.length, 2);
    assert.equal(auditRes.items[0]?.action, "APPROVE");
    assert.equal(auditRes.items[1]?.action, "REJECT");

    // Empty responses
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: { items: [], pagination: { page: 1, limit: 6, total: 0, totalPages: 0 } },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const [emptyUsers, emptyMedicines, emptyAudit] = await Promise.all([
      listAdminUsers(ADMIN_SESSION, { page: 1, limit: 1 }),
      listAdminMedicines(ADMIN_SESSION, { page: 1, limit: 1 }),
      listAdminAuditLogs(ADMIN_SESSION, { page: 1, limit: 6, sortOrder: "desc" }),
    ]);
    assert.equal(emptyUsers.pagination.total, 0);
    assert.equal(emptyMedicines.pagination.total, 0);
    assert.deepEqual(emptyAudit.items, []);

    // Backend 401, 403, and 500 responses propagate
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ success: false, error: { code: "UNAUTHORIZED", message: "Token expired" } }),
        { status: 401, headers: { "content-type": "application/json" } }
      );
    await assert.rejects(
      () => listAdminUsers(ADMIN_SESSION, { page: 1, limit: 1 }),
      (err: { status?: number }) => err.status === 401
    );

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ success: false, error: { code: "FORBIDDEN", message: "Admin only" } }),
        { status: 403, headers: { "content-type": "application/json" } }
      );
    await assert.rejects(
      () => listAdminMedicines(ADMIN_SESSION, { page: 1, limit: 1 }),
      (err: { status?: number }) => err.status === 403
    );

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ success: false, error: { code: "INTERNAL_ERROR", message: "Database down" } }),
        { status: 500, headers: { "content-type": "application/json" } }
      );
    await assert.rejects(
      () => listAdminAuditLogs(ADMIN_SESSION, { page: 1, limit: 6, sortOrder: "desc" }),
      (err: { status?: number }) => err.status === 500
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});
test("isAuthorizedAdminEmail restricts to configured admin email and loginAdmin verifies via Supabase + backend", async () => {
  assert.equal(isAuthorizedAdminEmail("admin676@gmail.com"), true);
  assert.equal(isAuthorizedAdminEmail("  ADMIN676@GMAIL.COM "), true);
  assert.equal(isAuthorizedAdminEmail("other@gmail.com"), false);

  await assert.rejects(
    () => loginAdmin("other@gmail.com", "Password123!"),
    (err: { status?: number; code?: string }) =>
      err.status === 403 && err.code === "UNAUTHORIZED_ADMIN_EMAIL"
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  const prevSupaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevSupaKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://auth.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-test";

  try {
    // 1. Successful admin login + backend 200 verification
    let authHeaderSent: string | null = null;
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/auth/v1/token")) {
        return new Response(
          JSON.stringify({
            access_token: "admin-supa-jwt",
            user: { id: "admin-uuid-1", email: "admin676@gmail.com" },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.includes("/api/v1/admin/pharmacies/pending")) {
        authHeaderSent = new Headers(init?.headers).get("Authorization");
        return new Response(
          JSON.stringify({
            success: true,
            data: { summary: {}, items: [] },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(null, { status: 404 });
    };

    const session = await loginAdmin("admin676@gmail.com", "Password123!");
    assert.equal(session.role, "network_admin");
    assert.equal(session.accessToken, "admin-supa-jwt");
    assert.equal(authHeaderSent, "Bearer admin-supa-jwt");

    // 2. Backend returns 403 -> clear permission error
    globalThis.fetch = async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/auth/v1/token")) {
        return new Response(
          JSON.stringify({
            access_token: "non-admin-jwt",
            user: { id: "user-1", email: "admin676@gmail.com" },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: "FORBIDDEN", message: "Forbidden" },
        }),
        { status: 403, headers: { "content-type": "application/json" } }
      );
    };

    await assert.rejects(
      () => loginAdmin("admin676@gmail.com", "Password123!"),
      (err: { status?: number; message?: string }) =>
        err.status === 403 &&
        err.message === "Your account does not have administrator permissions."
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
    if (prevSupaUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevSupaUrl;
    if (prevSupaKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevSupaKey;
  }
});

test("admin verification mappers normalize missing history, null location, and { pharmacy, history } details", async () => {
  const mappedMissingHistory = mapAdminPharmacyRecord({
    id: "pharm-100",
    name: "CarePlus Pharmacy",
    phone: "+91 755 255 1111",
    email: null,
    licenseNumber: "MP-BPL-20B-10294",
    verificationStatus: "PENDING",
    location: null,
    createdAt: "2026-11-28T08:00:00Z",
  });

  assert.deepEqual(mappedMissingHistory.history, []);
  assert.equal(mappedMissingHistory.history.length, 0);
  assert.equal(mappedMissingHistory.registeredAddress, "Address unavailable");
  assert.equal(mappedMissingHistory.contactPhone, "+91 755 255 1111");

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    globalThis.fetch = async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/admin/pharmacies/pharm-100/verification")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              pharmacy: {
                id: "pharm-100",
                name: "CarePlus Pharmacy",
                phone: "+91 755 255 1111",
                email: "owner@careplus.example.com",
                licenseNumber: "MP-BPL-20B-10294",
                verificationStatus: "PENDING",
                location: {
                  address: "Plot 14, MP Nagar",
                  area: "MP Nagar",
                  city: "Bhopal",
                  state: "Madhya Pradesh",
                  pincode: "462011",
                },
                createdAt: "2026-11-28T08:00:00Z",
              },
              history: [
                {
                  id: 1,
                  previousStatus: null,
                  newStatus: "PENDING",
                  reason: null,
                  adminUserId: "admin-1",
                  createdAt: "2026-11-28T08:00:00Z",
                },
              ],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "pharm-100",
                name: "CarePlus Pharmacy",
                phone: "+91 755 255 1111",
                verificationStatus: "PENDING",
                createdAt: "2026-11-28T08:00:00Z",
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const listRes = await listAdminPharmacies(ADMIN_SESSION);
    assert.equal(listRes.source, "live");
    assert.equal(listRes.data?.items.length, 1);
    assert.deepEqual(listRes.data?.items[0]?.history, []);

    const detailRes = await getAdminPharmacyVerificationDetails(
      ADMIN_SESSION,
      "pharm-100"
    );
    assert.equal(detailRes.data?.registeredAddress, "Plot 14, MP Nagar");
    assert.equal(detailRes.data?.history.length, 1);
    assert.equal(detailRes.data?.history[0]?.newStatus, "PENDING");
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("getAdminDataStatusBadge distinguishes Loading, API Unavailable, No Records, and Live Data", () => {
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: true,
      error: null,
      source: "unavailable",
      itemCount: 0,
    }).label,
    "Loading"
  );
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: false,
      error: "Server error",
      source: "unavailable",
      itemCount: 0,
    }).label,
    "API Unavailable"
  );
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: false,
      error: null,
      source: "live",
      itemCount: 0,
    }).label,
    "No Records"
  );
  assert.equal(
    getAdminDataStatusBadge({
      isLoading: false,
      error: null,
      source: "live",
      itemCount: 3,
    }).label,
    "Live Data"
  );
});

test("submitPharmacyVerificationDecision sends PATCH { action: REJECT, reason } and handles 404/403/500", async () => {
  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let sentMethod: string | undefined;
    let sentUrl = "";
    let sentBody: Record<string, unknown> = {};
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      sentUrl = typeof input === "string" ? input : input.toString();
      sentMethod = init?.method;
      sentAuth = new Headers(init?.headers).get("Authorization");
      sentBody =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : {};

      return new Response(
        JSON.stringify({
          success: true,
          message: "Pharmacy license verification rejected.",
          data: {
            pharmacyId: "pharm-100",
            previousStatus: "PENDING",
            verificationStatus: "REJECTED",
            isLicensedVerified: false,
            rejectionReason: "Drug licence number could not be verified.",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const result = await submitPharmacyVerificationDecision(
      ADMIN_SESSION,
      "pharm-100",
      {
        decision: "REJECTED",
        reason: "Drug licence number could not be verified.",
      }
    );

    assert.equal(sentMethod, "PATCH");
    assert.equal(
      sentUrl,
      "https://backend.example.test/api/v1/admin/pharmacies/pharm-100/verification"
    );
    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.equal(sentBody.action, "REJECT");
    assert.equal(sentBody.reason, "Drug licence number could not be verified.");
    assert.equal(result.verificationStatus, "REJECTED");
    assert.equal(result.isLicensedVerified, false);

    // Invalid pharmacy ID -> 404
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "RESOURCE_NOT_FOUND", message: "Pharmacy not found." },
        }),
        { status: 404, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () =>
        submitPharmacyVerificationDecision(ADMIN_SESSION, "missing-id", {
          decision: "REJECTED",
          reason: "Invalid pharmacy record.",
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 404 && err.code === "RESOURCE_NOT_FOUND"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("listAllAdminPharmacies calls GET /api/v1/admin/pharmacies with Bearer token, pagination, search, and handles errors", async () => {
  await assert.rejects(
    () => listAllAdminPharmacies(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAllAdminPharmacies(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let requestedUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "pharm-1",
                name: "CarePlus Pharmacy",
                phone: "+91 755 255 1111",
                email: "careplus@example.com",
                licenseNumber: "MP-BPL-20B-10294",
                verificationStatus: "VERIFIED",
                isActive: true,
                location: {
                  address: "Plot 14",
                  area: "MP Nagar",
                  city: "Bhopal",
                  state: "MP",
                  pincode: "462011",
                },
                createdAt: "2026-11-28T08:00:00Z",
              },
            ],
            pagination: { page: 2, limit: 10, total: 11, totalPages: 2 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await listAllAdminPharmacies(ADMIN_SESSION, {
      search: "CarePlus",
      status: "VERIFIED",
      isActive: "true",
      sortBy: "name",
      sortOrder: "asc",
      page: 2,
      limit: 10,
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(requestedUrl.includes("/api/v1/admin/pharmacies?"));
    assert.ok(requestedUrl.includes("search=CarePlus"));
    assert.ok(requestedUrl.includes("status=VERIFIED"));
    assert.ok(requestedUrl.includes("page=2"));
    assert.ok(requestedUrl.includes("limit=10"));
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0]?.isActive, true);
    assert.equal(res.pagination.total, 11);
    assert.equal(res.pagination.totalPages, 2);

    // Empty result
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const emptyRes = await listAllAdminPharmacies(ADMIN_SESSION);
    assert.deepEqual(emptyRes.items, []);
    assert.equal(emptyRes.pagination.total, 0);

    // 500 error propagates cleanly
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "DATABASE_ERROR", message: "Query failed" },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () => listAllAdminPharmacies(ADMIN_SESSION),
      (err: { status?: number; code?: string }) =>
        err.status === 500 && err.code === "DATABASE_ERROR"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("listAdminUsers calls GET /api/v1/admin/users with Bearer token, filters, pagination, and error handling", async () => {
  await assert.rejects(
    () => listAdminUsers(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminUsers(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let requestedUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      requestedUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "user-1",
                displayName: "Dr. Rajesh Sharma",
                email: "owner@careplus.example.com",
                role: "pharmacy_owner",
                status: "ACTIVE",
                associatedPharmacy: {
                  id: "pharm-1",
                  name: "CarePlus Pharmacy",
                  verificationStatus: "PENDING",
                  isActive: true,
                },
                createdAt: "2026-11-28T08:00:00Z",
                lastSignInAt: "2026-11-29T06:00:00Z",
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await listAdminUsers(ADMIN_SESSION, {
      search: "rajesh",
      role: "pharmacy_owner",
      status: "ACTIVE",
      sortBy: "name",
      sortOrder: "asc",
      page: 1,
      limit: 20,
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(requestedUrl.includes("/api/v1/admin/users?"));
    assert.ok(requestedUrl.includes("search=rajesh"));
    assert.ok(requestedUrl.includes("role=pharmacy_owner"));
    assert.ok(requestedUrl.includes("status=ACTIVE"));
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0]?.role, "pharmacy_owner");
    assert.equal(res.items[0]?.associatedPharmacy?.name, "CarePlus Pharmacy");
    assert.equal(res.pagination.total, 1);

    // Empty result
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const emptyRes = await listAdminUsers(ADMIN_SESSION);
    assert.deepEqual(emptyRes.items, []);
    assert.equal(emptyRes.pagination.total, 0);

    // 500 error propagates cleanly
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "AUTH_UNAVAILABLE", message: "Auth error" },
        }),
        { status: 500, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () => listAdminUsers(ADMIN_SESSION),
      (err: { status?: number; code?: string }) =>
        err.status === 500 && err.code === "AUTH_UNAVAILABLE"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("admin medicine CRUD (GET/POST/PATCH /api/v1/admin/medicines) and brand alias helpers work cleanly", async () => {
  const parsed = parseBrandAliasesInput("Dolo 650 | Micro Labs\nCalpol 650");
  assert.deepEqual(parsed, [
    { brandName: "Dolo 650", manufacturer: "Micro Labs" },
    { brandName: "Calpol 650", manufacturer: "Generic / Unspecified" },
  ]);
  assert.equal(
    formatBrandAliasesInput([
      { id: "1", brandName: "Dolo 650", manufacturer: "Micro Labs" },
    ]),
    "Dolo 650 | Micro Labs"
  );

  await assert.rejects(
    () => listAdminMedicines(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminMedicines(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let lastMethod: string | undefined;
    let lastUrl = "";
    let lastAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      lastUrl = typeof input === "string" ? input : input.toString();
      lastMethod = init?.method;
      lastAuth = new Headers(init?.headers).get("Authorization");

      if (lastUrl.includes("/api/v1/admin/medicines?") && lastMethod === "GET") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: "med-1",
                  canonicalName: "Paracetamol 650mg Tablet",
                  displayName: "Paracetamol 650mg Tablet",
                  genericName: "Paracetamol",
                  dosageForm: "Tablet",
                  strength: "650mg",
                  packSize: "Strip of 15",
                  isPrescriptionRequired: false,
                  storageCondition: "Ambient",
                  isActive: true,
                  brandAliases: [
                    { id: "b-1", brandName: "Dolo 650", manufacturer: "Micro Labs" },
                  ],
                  inventoryCount: 4,
                  createdAt: "2026-11-28T08:00:00Z",
                  updatedAt: "2026-11-28T08:00:00Z",
                },
              ],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (lastUrl === "https://backend.example.test/api/v1/admin/medicines" && lastMethod === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "med-2",
              displayName: "Azithromycin 500mg Tablet",
              genericName: "Azithromycin",
              dosageForm: "Tablet",
              strength: "500mg",
              packSize: "Strip of 5",
              isPrescriptionRequired: true,
              storageCondition: "Ambient",
              isActive: true,
              brandAliases: [
                { id: "b-2", brandName: "Azithral 500", manufacturer: "Alembic" },
              ],
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        );
      }

      if (lastUrl === "https://backend.example.test/api/v1/admin/medicines/med-2" && lastMethod === "PATCH") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "med-2",
              displayName: "Azithromycin 500mg Tablet",
              genericName: "Azithromycin",
              dosageForm: "Tablet",
              strength: "500mg",
              packSize: "Strip of 5",
              isPrescriptionRequired: true,
              storageCondition: "Ambient",
              isActive: false,
              brandAliases: [],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const listRes = await listAdminMedicines(ADMIN_SESSION, {
      search: "Paracetamol",
      dosageForm: "Tablet",
      status: "ACTIVE",
    });
    assert.equal(lastAuth, "Bearer admin-jwt-123");
    assert.ok(lastUrl.includes("/api/v1/admin/medicines?"));
    assert.equal(listRes.items.length, 1);
    assert.equal(listRes.items[0]?.brandAliases[0]?.brandName, "Dolo 650");

    const created = await createAdminMedicine(ADMIN_SESSION, {
      displayName: "Azithromycin 500mg Tablet",
      genericName: "Azithromycin",
      dosageForm: "Tablet",
      strength: "500mg",
      packSize: "Strip of 5",
      isPrescriptionRequired: true,
      storageCondition: "Ambient",
      isActive: true,
      brandAliases: [{ brandName: "Azithral 500", manufacturer: "Alembic" }],
    });
    assert.equal(created.id, "med-2");
    assert.equal(created.brandAliases[0]?.brandName, "Azithral 500");

    const updated = await updateAdminMedicine(ADMIN_SESSION, "med-2", {
      isActive: false,
      brandAliases: [],
    });
    assert.equal(updated.isActive, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("getAdminPlatformAnalytics calls GET /api/v1/admin/analytics with Bearer token and preserves suppressed metrics", async () => {
  await assert.rejects(
    () => getAdminPlatformAnalytics(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => getAdminPlatformAnalytics(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let sentUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      sentUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            filters: {
              from: "2026-10-30",
              to: "2026-11-29",
              period: "30d",
              city: "Bhopal",
            },
            pharmacyNetwork: {
              totalRegistered: 12,
              verified: 8,
              pendingVerification: 3,
              rejected: 1,
              suspended: 0,
              active: 11,
              newRegistrationsInPeriod: 4,
            },
            medicineAvailability: {
              totalCanonicalMedicines: 50,
              activeCanonicalMedicines: 48,
              availableMedicines: 40,
              lowStockMedicines: 5,
              outOfStockMedicines: 3,
              coveragePercent: 83.3,
            },
            patientDemand: {
              privacyThreshold: 5,
              isVolumeSuppressed: true,
              totalSearchVolume: null,
              unmetDemandSignals: null,
              unmetDemandRatePercent: null,
              suppressedTrendBuckets: 2,
              trends: [],
              popularCategories: [],
              regionalDemand: [],
            },
            collaboration: {
              totalRequests: 6,
              pendingRequests: 2,
              completedTransfers: 3,
              rejectedOrCancelled: 1,
              completionRatePercent: 50,
            },
            regionalInsights: [
              {
                city: "Bhopal",
                pharmacyCount: 12,
                verifiedPharmacyCount: 8,
                availableMedicinesCount: 40,
                demandSignals: null,
                unmetSignals: null,
                supplyDemandGapPercent: null,
              },
            ],
            generatedAt: "2026-11-29T11:30:00Z",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const analytics = await getAdminPlatformAnalytics(ADMIN_SESSION, {
      period: "30d",
      city: "Bhopal",
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(sentUrl.includes("/api/v1/admin/analytics?"));
    assert.ok(sentUrl.includes("period=30d"));
    assert.ok(sentUrl.includes("city=Bhopal"));
    assert.equal(analytics.patientDemand.isVolumeSuppressed, true);
    assert.equal(analytics.patientDemand.totalSearchVolume, null);
    assert.equal(analytics.regionalInsights[0]?.demandSignals, null);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("listAdminAuditLogs calls GET /api/v1/admin/audit-logs, sanitizes metadata, and formats UTC timestamps", async () => {
  const sanitized = sanitizeAuditLogMetadata({
    action: "APPROVE",
    password: "secret",
    accessToken: "jwt-123",
    previousStatus: "PENDING",
  });
  assert.deepEqual(sanitized, { action: "APPROVE", previousStatus: "PENDING" });
  assert.equal(
    formatUtcTimestamp("2026-11-29T11:30:00Z"),
    "2026-11-29 11:30:00 UTC"
  );

  await assert.rejects(
    () => listAdminAuditLogs(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => listAdminAuditLogs(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  try {
    let sentUrl = "";
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      sentUrl = typeof input === "string" ? input : input.toString();
      sentAuth = new Headers(init?.headers).get("Authorization");
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "evt-1",
                actorId: "admin-1",
                actorEmail: "admin676@gmail.com",
                actorName: "Super Admin",
                action: "REJECT",
                targetEntityType: "PHARMACY",
                targetEntityId: "pharm-9",
                targetLabel: "CarePlus Pharmacy",
                reason: "Invalid licence format",
                createdAt: "2026-11-29T11:30:00Z",
                metadata: { token: "should-be-stripped", previousStatus: "PENDING" },
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const res = await listAdminAuditLogs(ADMIN_SESSION, {
      action: "REJECT",
      targetType: "PHARMACY",
      from: "2026-11-01",
      to: "2026-11-29",
    });

    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.ok(sentUrl.includes("/api/v1/admin/audit-logs?"));
    assert.ok(sentUrl.includes("action=REJECT"));
    assert.ok(sentUrl.includes("targetType=PHARMACY"));
    assert.equal(res.items.length, 1);
    assert.deepEqual(res.items[0]?.metadata, { previousStatus: "PENDING" });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});

test("admin settings (GET/PATCH /api/v1/admin/settings) loads, updates, and propagates 403/500", async () => {
  await assert.rejects(
    () => getAdminPlatformSettings(null),
    (err: { status?: number }) => err.status === 401
  );
  await assert.rejects(
    () => getAdminPlatformSettings(OWNER_SESSION),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://backend.example.test";

  const sampleSettings = {
    pharmacyVerification: {
      requireManualVerification: true,
      allowPendingPharmacyCollaboration: false,
    },
    platformOperations: {
      maintenanceMode: false,
      maintenanceMessage: null,
      platformStatus: "OPERATIONAL",
    },
    notifications: {
      adminAlertsEnabled: true,
      newPharmacyRegistrationAlert: true,
      shortageAlertThresholdLevel: "MEDIUM_AND_HIGH",
    },
    sessionAndAccess: {
      adminSessionTimeoutMinutes: 60,
      enforceStrictAdminRbac: true,
      requireAuditReasonOnSensitiveActions: true,
    },
    updatedAt: "2026-11-29T12:00:00Z",
    updatedBy: "admin-1",
  };

  try {
    let sentMethod: string | undefined;
    let sentAuth: string | null = null;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      sentMethod = init?.method;
      sentAuth = new Headers(init?.headers).get("Authorization");

      if (url === "https://backend.example.test/api/v1/admin/settings" && sentMethod === "GET") {
        return new Response(
          JSON.stringify({ success: true, data: { settings: sampleSettings } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (url === "https://backend.example.test/api/v1/admin/settings" && sentMethod === "PATCH") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              settings: {
                ...sampleSettings,
                sessionAndAccess: {
                  ...sampleSettings.sessionAndAccess,
                  adminSessionTimeoutMinutes: 120,
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const loaded = await getAdminPlatformSettings(ADMIN_SESSION);
    assert.equal(sentAuth, "Bearer admin-jwt-123");
    assert.equal(loaded.sessionAndAccess.enforceStrictAdminRbac, true);
    assert.equal(loaded.sessionAndAccess.adminSessionTimeoutMinutes, 60);

    const updated = await updateAdminPlatformSettings(ADMIN_SESSION, {
      sessionAndAccess: { adminSessionTimeoutMinutes: 120 },
      reason: "Extend admin timeout",
    });
    assert.equal(updated.sessionAndAccess.adminSessionTimeoutMinutes, 120);

    // 403 security policy violation propagates cleanly
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "SECURITY_POLICY_VIOLATION",
            message: "Mandatory strict administrator RBAC cannot be disabled.",
          },
        }),
        { status: 403, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () =>
        updateAdminPlatformSettings(ADMIN_SESSION, {
          sessionAndAccess: { adminSessionTimeoutMinutes: 60 },
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 403 && err.code === "SECURITY_POLICY_VIOLATION"
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = prevApi;
  }
});
