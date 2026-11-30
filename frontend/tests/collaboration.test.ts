import test from "node:test";
import assert from "node:assert/strict";
import {
  filterTransfers,
  getPermittedActionsForTransfer,
  resolveTransferActorRole,
  validateCreateTransferForm,
  validateMandatoryReason,
} from "../src/lib/collaborationUtils.ts";
import {
  approveTransfer,
  createTransferRequest,
  dispatchTransfer,
  getTransferDetails,
  listTransfers,
  rejectTransfer,
} from "../src/services/collaborationService.ts";
import type { TransferRequest } from "../src/types/collaboration.ts";
import type { PharmacySession } from "../src/types/pharmacy.ts";

const SAMPLE_TR: TransferRequest = {
  id: "tr-1",
  transferCode: "TR-2026-0001",
  requestingPharmacyId: "ph-req",
  requestingPharmacyName: "Requesting Store",
  fulfillingPharmacyId: "ph-send",
  fulfillingPharmacyName: "Sending Store",
  medicineId: "m-1",
  medicineName: "Paracetamol 650 mg",
  quantityRequested: 10,
  quantityApproved: null,
  status: "REQUESTED",
  unitTransferPrice: 30,
  totalTransferValue: 300,
  notes: "Urgent demand",
  createdAt: "2026-11-27T10:00:00.000Z",
  updatedAt: "2026-11-27T10:00:00.000Z",
};

test("resolveTransferActorRole and getPermittedActionsForTransfer enforce state machine", () => {
  const senderRole = resolveTransferActorRole(
    SAMPLE_TR,
    "ph-send",
    "pharmacy_admin"
  );
  const receiverRole = resolveTransferActorRole(
    SAMPLE_TR,
    "ph-req",
    "pharmacy_admin"
  );

  assert.equal(senderRole, "fulfilling_pharmacy");
  assert.equal(receiverRole, "requesting_pharmacy");

  assert.deepEqual(getPermittedActionsForTransfer("REQUESTED", senderRole), [
    "approve",
    "reject",
  ]);
  assert.deepEqual(getPermittedActionsForTransfer("REQUESTED", receiverRole), [
    "cancel",
  ]);

  assert.deepEqual(getPermittedActionsForTransfer("APPROVED", senderRole), [
    "dispatch",
    "cancel",
  ]);
  assert.deepEqual(getPermittedActionsForTransfer("APPROVED", receiverRole), [
    "cancel",
  ]);

  assert.deepEqual(getPermittedActionsForTransfer("DISPATCHED", receiverRole), [
    "receive",
  ]);
  assert.deepEqual(getPermittedActionsForTransfer("DISPATCHED", senderRole), [
    "cancel",
  ]);

  // Terminal states allow zero actions
  for (const terminal of ["REJECTED", "RECEIVED", "CANCELLED"] as const) {
    assert.deepEqual(getPermittedActionsForTransfer(terminal, senderRole), []);
    assert.deepEqual(getPermittedActionsForTransfer(terminal, receiverRole), []);
  }
});

test("validateCreateTransferForm and validateMandatoryReason validate inputs", () => {
  const invalid = validateCreateTransferForm(
    {
      fulfillingPharmacyId: "ph-req",
      medicineId: "",
      quantityRequested: "0",
      notes: "hi",
    },
    "ph-req"
  );
  assert.ok(invalid.fulfillingPharmacyId);
  assert.ok(invalid.medicineId);
  assert.ok(invalid.quantityRequested);
  assert.ok(invalid.notes);

  const valid = validateCreateTransferForm(
    {
      fulfillingPharmacyId: "ph-send",
      medicineId: "m-1",
      quantityRequested: "10",
      notes: "Urgent counter demand",
    },
    "ph-req"
  );
  assert.deepEqual(valid, {});

  assert.ok(validateMandatoryReason("no"));
  assert.equal(validateMandatoryReason("Insufficient stock"), null);
});

test("filterTransfers filters by query, status, and date range", () => {
  const list: TransferRequest[] = [
    SAMPLE_TR,
    {
      ...SAMPLE_TR,
      id: "tr-2",
      transferCode: "TR-2026-0002",
      status: "RECEIVED",
      medicineName: "Azithromycin 500 mg",
      createdAt: "2026-11-20T10:00:00.000Z",
    },
  ];

  const byStatus = filterTransfers(list, {
    query: "",
    status: "RECEIVED",
    dateFrom: "",
    dateTo: "",
  });
  assert.deepEqual(
    byStatus.map((t) => t.id),
    ["tr-2"]
  );

  const byDate = filterTransfers(list, {
    query: "",
    status: "all",
    dateFrom: "2026-11-25",
    dateTo: "2026-11-28",
  });
  assert.deepEqual(
    byDate.map((t) => t.id),
    ["tr-1"]
  );
});

test("collaborationService handles preview mode, 404 unavailable, and 409 invalid-state errors", async () => {
  const previewSession: PharmacySession = {
    accessToken: "preview",
    userId: "u1",
    email: "p@example.com",
    displayName: "Preview",
    role: "pharmacy_admin",
    pharmacyId: "demo-pharm-1",
    pharmacyName: "CarePlus",
    isPreviewSession: true,
  };

  const incoming = await listTransfers(previewSession, {
    direction: "incoming",
  });
  assert.equal(incoming.source, "preview");
  assert.ok((incoming.data?.length ?? 0) >= 1);

  const details = await getTransferDetails(previewSession, "tr-preview-1");
  assert.equal(details.source, "preview");
  assert.ok(details.data?.transfer);

  await assert.rejects(
    () =>
      createTransferRequest(previewSession, {
        fulfillingPharmacyId: "demo-pharm-2",
        medicineId: "demo-med-1",
        quantityRequested: 5,
        notes: "Test request",
      }),
    (err: { code?: string }) => err.code === "PREVIEW_READ_ONLY"
  );

  const liveSession: PharmacySession = {
    ...previewSession,
    isPreviewSession: false,
    accessToken: "jwt-token",
  };
  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "INVALID_STATE_TRANSITION",
            message: "Cannot approve rejected transfer",
          },
        }),
        { status: 409, headers: { "content-type": "application/json" } }
      );

    await assert.rejects(
      () => approveTransfer(liveSession, "tr-1"),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === "INVALID_STATE_TRANSITION"
    );

    await assert.rejects(
      () => rejectTransfer(liveSession, "tr-1", "Out of stock"),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === "INVALID_STATE_TRANSITION"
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

test("incoming transfers list, approve, reject, and dispatch use POST/GET /api/v1/transfers with Bearer token and handle 401/403/404/409", async () => {
  const liveSession: PharmacySession = {
    accessToken: "supa-jwt-tr",
    userId: "user-1",
    email: "owner@careplus.test",
    displayName: "Owner",
    role: "pharmacy_admin",
    pharmacyId: "pharm-supply-1",
    pharmacyName: "CarePlus Pharmacy",
    isPreviewSession: false,
  };

  await assert.rejects(
    () => listTransfers({ ...liveSession, accessToken: "" }, { direction: "incoming" }),
    (err: { status?: number }) => err.status === 401
  );

  await assert.rejects(
    () => listTransfers({ ...liveSession, pharmacyId: "" }, { direction: "incoming" }),
    (err: { status?: number }) => err.status === 403
  );

  const originalFetch = globalThis.fetch;
  const prevBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://example.test";

  try {
    let lastMethod = "";
    let lastUrl = "";
    let lastAuth: string | null = null;
    let lastBody: Record<string, unknown> | null = null;

    const sampleBackendItem = {
      id: "tr-uuid-1",
      transferCode: "TR-2026-0101",
      requestingPharmacyId: "pharm-req-9",
      requestingPharmacyName: "MedLife Store",
      supplyingPharmacyId: "pharm-supply-1",
      supplyingPharmacyName: "CarePlus Pharmacy",
      medicineId: "med-1",
      medicineName: "Paracetamol 650mg Tablet",
      requestedQuantity: 20,
      approvedQuantity: null,
      status: "REQUESTED",
      requestReason: "High fever demand",
      rejectionReason: null,
      requestedByUserId: "req-user-1",
      approvedByUserId: null,
      dispatchedAt: null,
      dispatchReference: null,
      receivedAt: null,
      receivedQuantity: null,
      hasDiscrepancy: false,
      discrepancyNotes: null,
      createdAt: "2026-11-30T08:00:00Z",
      updatedAt: "2026-11-30T08:00:00Z",
    };

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      lastUrl = typeof input === "string" ? input : input.toString();
      lastMethod = init?.method ?? "GET";
      lastAuth = new Headers(init?.headers).get("Authorization");
      lastBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;

      if (
        lastMethod === "GET" &&
        lastUrl === "https://example.test/api/v1/transfers?direction=incoming&page=1&limit=20"
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [sampleBackendItem],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (lastMethod === "POST" && lastUrl.endsWith("/tr-uuid-1/approve")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              ...sampleBackendItem,
              status: "APPROVED",
              approvedQuantity: 15,
              approvedByUserId: "user-1",
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (lastMethod === "POST" && lastUrl.endsWith("/tr-uuid-1/reject")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              ...sampleBackendItem,
              status: "REJECTED",
              rejectionReason: "Insufficient stock",
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (lastMethod === "POST" && lastUrl.endsWith("/tr-uuid-1/dispatch")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              ...sampleBackendItem,
              status: "DISPATCHED",
              approvedQuantity: 15,
              dispatchReference: "SHIP-001",
              dispatchedAt: "2026-11-30T09:00:00Z",
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(null, { status: 404 });
    };

    const listRes = await listTransfers(liveSession, {
      direction: "incoming",
      page: 1,
      limit: 20,
    });
    assert.equal(lastAuth, "Bearer supa-jwt-tr");
    assert.equal(listRes.source, "live");
    assert.equal(listRes.data?.length, 1);
    assert.equal(listRes.data?.[0]?.fulfillingPharmacyId, "pharm-supply-1");
    assert.equal(listRes.data?.[0]?.quantityRequested, 20);
    assert.equal(listRes.data?.[0]?.notes, "High fever demand");
    assert.deepEqual(listRes.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });

    const approved = await approveTransfer(liveSession, "tr-uuid-1", 15);
    assert.equal(lastMethod, "POST");
    assert.deepEqual(lastBody, { approvedQuantity: 15 });
    assert.equal(approved.status, "APPROVED");
    assert.equal(approved.quantityApproved, 15);

    const rejected = await rejectTransfer(liveSession, "tr-uuid-1", "Insufficient stock");
    assert.equal(lastMethod, "POST");
    assert.deepEqual(lastBody, { reason: "Insufficient stock" });
    assert.equal(rejected.status, "REJECTED");
    assert.equal(rejected.rejectionReason, "Insufficient stock");

    const dispatched = await dispatchTransfer(liveSession, "tr-uuid-1", "SHIP-001");
    assert.equal(lastMethod, "POST");
    assert.deepEqual(lastBody, { dispatchReference: "SHIP-001" });
    assert.equal(dispatched.status, "DISPATCHED");
    assert.equal(dispatched.dispatchReference, "SHIP-001");

    // 401, 403, 404, 409 propagate cleanly
    for (const status of [401, 403, 404, 409]) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: `ERR_${status}`, message: `Error ${status}` },
          }),
          { status, headers: { "content-type": "application/json" } }
        );
      await assert.rejects(
        () => listTransfers(liveSession, { direction: "incoming" }),
        (err: { status?: number }) => err.status === status
      );
      await assert.rejects(
        () => dispatchTransfer(liveSession, "tr-uuid-1", "SHIP-001"),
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
