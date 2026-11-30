import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp } from '../src/app.js';
import { TokenVerifier } from '../src/middleware/auth.js';
import {
  ICollaborationRepository,
  SourceInventoryCheck,
  StockTransferRecord,
  TransferCandidateStock,
  TransferEventRecord,
} from '../src/repositories/collaborationRepository.js';
import { CollaborationService } from '../src/services/collaborationService.js';
import { IPharmacyRepository, PharmacyProfileRecord } from '../src/repositories/pharmacyRepository.js';
import { AppError } from '../src/types/index.js';

const SUPPLIER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const REQUESTER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const UNRELATED_USER_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

const SUPPLIER_PHARM_ID = '11111111-1111-4111-8111-111111111111';
const REQUESTER_PHARM_ID = '22222222-2222-4222-8222-222222222222';
const UNRELATED_PHARM_ID = '33333333-3333-4333-8333-333333333333';

const MED_1_ID = 'aaaa1111-1111-4111-8111-111111111111';
const TRANSFER_1_ID = '55555555-5555-4555-8555-555555555551';
const TRANSFER_2_ID = '55555555-5555-4555-8555-555555555552';

class InMemoryIncomingTransfersEnv implements ICollaborationRepository {
  transfers: StockTransferRecord[] = [];
  events: TransferEventRecord[] = [];
  stockAvailable = 25;
  stockReserved = 0;
  simulateApproveFailure = false;

  reset() {
    this.stockAvailable = 25;
    this.stockReserved = 0;
    this.simulateApproveFailure = false;
    this.events = [];
    this.transfers = [
      {
        id: TRANSFER_1_ID,
        transferCode: 'TRF-20261130-001',
        requestingPharmacyId: REQUESTER_PHARM_ID,
        requestingPharmacyName: 'MedCare Pharmacy',
        supplyingPharmacyId: SUPPLIER_PHARM_ID,
        supplyingPharmacyName: 'CarePlus Pharmacy',
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        sourceInventoryItemId: 'inv-1',
        requestedQuantity: 10,
        approvedQuantity: null,
        status: 'REQUESTED',
        requestReason: 'Urgent neighborhood demand',
        rejectionReason: null,
        requestedByUserId: REQUESTER_USER_ID,
        approvedByUserId: null,
        dispatchedAt: null,
        dispatchReference: null,
        receivedAt: null,
        receivedQuantity: null,
        hasDiscrepancy: false,
        discrepancyNotes: null,
        createdAt: '2026-11-30T10:00:00Z',
        updatedAt: '2026-11-30T10:00:00Z',
      },
      {
        id: TRANSFER_2_ID,
        transferCode: 'TRF-20261130-002',
        requestingPharmacyId: REQUESTER_PHARM_ID,
        requestingPharmacyName: 'MedCare Pharmacy',
        supplyingPharmacyId: SUPPLIER_PHARM_ID,
        supplyingPharmacyName: 'CarePlus Pharmacy',
        medicineId: MED_1_ID,
        medicineName: 'Paracetamol 500mg Tablet',
        sourceInventoryItemId: 'inv-1',
        requestedQuantity: 5,
        approvedQuantity: null,
        status: 'REQUESTED',
        requestReason: 'Secondary restock',
        rejectionReason: null,
        requestedByUserId: REQUESTER_USER_ID,
        approvedByUserId: null,
        dispatchedAt: null,
        dispatchReference: null,
        receivedAt: null,
        receivedQuantity: null,
        hasDiscrepancy: false,
        discrepancyNotes: null,
        createdAt: '2026-11-30T11:00:00Z',
        updatedAt: '2026-11-30T11:00:00Z',
      },
    ];
  }

  async findEligibleStockCandidates(): Promise<TransferCandidateStock[]> {
    return [];
  }
  async getSourceInventoryForTransfer(): Promise<SourceInventoryCheck | null> {
    return null;
  }
  async createTransfer(): Promise<StockTransferRecord> {
    throw new Error('Not used');
  }

  async listTransfersForPharmacy(pharmacyId: string): Promise<StockTransferRecord[]> {
    return this.transfers
      .filter(
        (t) => t.requestingPharmacyId === pharmacyId || t.supplyingPharmacyId === pharmacyId
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getTransferById(transferId: string): Promise<StockTransferRecord | null> {
    return this.transfers.find((t) => t.id === transferId) ?? null;
  }

  async getTransferEvents(transferId: string): Promise<TransferEventRecord[]> {
    return this.events.filter((e) => e.transferId === transferId);
  }

  async approveTransferAtomic(params: {
    transferId: string;
    supplyingPharmacyId: string;
    actorId: string;
    approvedQuantity?: number;
    idempotencyKey?: string;
  }) {
    const t = this.transfers.find((x) => x.id === params.transferId);
    if (!t) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Transfer not found');
    if (t.supplyingPharmacyId !== params.supplyingPharmacyId) {
      throw new AppError(403, 'FORBIDDEN', 'Only supplying pharmacy can approve.');
    }
    if (t.status !== 'REQUESTED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot approve transfer in ${t.status} state.`
      );
    }
    const qtyToApprove = params.approvedQuantity ?? t.requestedQuantity;
    if (qtyToApprove > this.stockAvailable) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Insufficient available stock to approve.');
    }
    if (this.simulateApproveFailure) {
      // Simulate DB transaction rollback: state & stock remain untouched
      throw new AppError(500, 'DATABASE_ERROR', 'Simulated transaction rollback');
    }

    this.stockAvailable -= qtyToApprove;
    this.stockReserved += qtyToApprove;
    t.status = 'APPROVED';
    t.approvedQuantity = qtyToApprove;
    t.approvedByUserId = params.actorId;
    t.updatedAt = new Date().toISOString();

    return {
      transferId: t.id,
      status: 'APPROVED' as const,
      approvedQuantity: qtyToApprove,
      idempotentReplay: false,
    };
  }

  async rejectTransferAtomic(params: {
    transferId: string;
    supplyingPharmacyId: string;
    actorId: string;
    reason: string;
  }) {
    const t = this.transfers.find((x) => x.id === params.transferId);
    if (!t) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Transfer not found');
    if (t.supplyingPharmacyId !== params.supplyingPharmacyId) {
      throw new AppError(403, 'FORBIDDEN', 'Only supplying pharmacy can reject.');
    }
    if (t.status !== 'REQUESTED') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', `Cannot reject in ${t.status} state.`);
    }
    t.status = 'REJECTED';
    t.rejectionReason = params.reason;
    t.updatedAt = new Date().toISOString();
    return { transferId: t.id, status: 'REJECTED' as const };
  }

  async dispatchTransferAtomic(params: {
    transferId: string;
    supplyingPharmacyId: string;
    actorId: string;
    dispatchReference?: string;
  }) {
    const t = this.transfers.find((x) => x.id === params.transferId);
    if (!t) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Transfer not found');
    if (t.supplyingPharmacyId !== params.supplyingPharmacyId) {
      throw new AppError(403, 'FORBIDDEN', 'Only supplying pharmacy can dispatch.');
    }
    if (t.status !== 'APPROVED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot dispatch transfer in ${t.status} state.`
      );
    }
    const qty = t.approvedQuantity ?? t.requestedQuantity;
    this.stockReserved -= qty;
    t.status = 'DISPATCHED';
    t.dispatchedAt = new Date().toISOString();
    t.dispatchReference = params.dispatchReference ?? null;
    t.updatedAt = t.dispatchedAt;
    return { transferId: t.id, status: 'DISPATCHED' as const, dispatchedQuantity: qty };
  }

  async receiveTransferAtomic(): Promise<{
    transferId: string;
    status: 'RECEIVED';
    receivedQuantity: number;
    hasDiscrepancy: boolean;
  }> {
    throw new Error('Not used');
  }
  async cancelTransferAtomic(): Promise<{
    transferId: string;
    status: 'CANCELLED';
    releasedQuantity: number;
  }> {
    throw new Error('Not used');
  }
}

const envStore = new InMemoryIncomingTransfersEnv();
const pharmacyMap = new Map<string, PharmacyProfileRecord>([
  [
    SUPPLIER_USER_ID,
    {
      id: SUPPLIER_PHARM_ID,
      ownerUserId: SUPPLIER_USER_ID,
      name: 'CarePlus Pharmacy',
      licenseNumber: 'KA-1',
      isLicensedVerified: true,
      verificationStatus: 'VERIFIED',
      phone: '+919876543210',
      email: 'careplus@example.com',
      isActive: true,
      is24x7: false,
      tier: 'standard',
      isDemo: false,
      location: {
        address: 'Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        lat: 12.97,
        lng: 77.59,
        isLocationVerified: true,
      },
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ],
  [
    REQUESTER_USER_ID,
    {
      id: REQUESTER_PHARM_ID,
      ownerUserId: REQUESTER_USER_ID,
      name: 'MedCare Pharmacy',
      licenseNumber: 'KA-2',
      isLicensedVerified: true,
      verificationStatus: 'VERIFIED',
      phone: '+919876543211',
      email: 'medcare@example.com',
      isActive: true,
      is24x7: false,
      tier: 'standard',
      isDemo: false,
      location: {
        address: 'Koramangala',
        area: 'Koramangala',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560034',
        lat: 12.93,
        lng: 77.62,
        isLocationVerified: true,
      },
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ],
  [
    UNRELATED_USER_ID,
    {
      id: UNRELATED_PHARM_ID,
      ownerUserId: UNRELATED_USER_ID,
      name: 'Other Pharmacy',
      licenseNumber: 'KA-3',
      isLicensedVerified: true,
      verificationStatus: 'VERIFIED',
      phone: '+919876543212',
      email: 'other@example.com',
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
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ],
]);

const stubPharmacyRepo = {
  findPharmacyByUserId: async (userId: string) => pharmacyMap.get(userId) ?? null,
} as unknown as IPharmacyRepository;

const mockTokenVerifier: TokenVerifier = async (token: string) => {
  if (token === 'supplier-token') return { id: SUPPLIER_USER_ID, email: 'careplus@example.com' };
  if (token === 'requester-token') return { id: REQUESTER_USER_ID, email: 'medcare@example.com' };
  if (token === 'unrelated-token') return { id: UNRELATED_USER_ID, email: 'other@example.com' };
  return null;
};

let server: http.Server;
let baseUrl = '';

before(async () => {
  const app = createApp({
    collaborationService: new CollaborationService(envStore, stubPharmacyRepo),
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
  envStore.reset();
});

test('/api/v1/transfers: incoming listing, empty list, pagination, 401/403 isolation', async () => {
  // Missing JWT -> 401
  const unauth = await fetch(`${baseUrl}/api/v1/transfers?direction=incoming`);
  assert.equal(unauth.status, 401);

  // Invalid JWT -> 401
  const badJwt = await fetch(`${baseUrl}/api/v1/transfers?direction=incoming`, {
    headers: { Authorization: 'Bearer invalid' },
  });
  assert.equal(badJwt.status, 401);

  // Supplier gets 2 incoming transfers, paginated (page=1&limit=1)
  const page1 = await fetch(`${baseUrl}/api/v1/transfers?direction=incoming&page=1&limit=1`, {
    headers: { Authorization: 'Bearer supplier-token' },
  });
  assert.equal(page1.status, 200);
  const page1Json = (await page1.json()) as {
    success: boolean;
    data: { items: StockTransferRecord[]; pagination: { total: number; totalPages: number } };
  };
  assert.equal(page1Json.success, true);
  assert.equal(page1Json.data.items.length, 1);
  assert.equal(page1Json.data.pagination.total, 2);
  assert.equal(page1Json.data.pagination.totalPages, 2);

  // Requester has 0 incoming transfers -> empty array
  const reqIncoming = await fetch(`${baseUrl}/api/v1/transfers?direction=incoming&page=1&limit=20`, {
    headers: { Authorization: 'Bearer requester-token' },
  });
  assert.equal(reqIncoming.status, 200);
  const reqJson = (await reqIncoming.json()) as {
    data: { items: StockTransferRecord[]; pagination: { total: number } };
  };
  assert.equal(reqJson.data.items.length, 0);
  assert.equal(reqJson.data.pagination.total, 0);

  // Unrelated pharmacy cannot view TRANSFER_1 -> 403
  const crossView = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}`, {
    headers: { Authorization: 'Bearer unrelated-token' },
  });
  assert.equal(crossView.status, 403);
});

test('/api/v1/transfers: approve, reject, dispatch permissions, stock, duplicates & rollback', async () => {
  // 1. Requester (non-supplying) cannot approve -> 403
  const reqApprove = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/approve`, {
    method: 'POST',
    headers: { Authorization: 'Bearer requester-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvedQuantity: 10 }),
  });
  assert.equal(reqApprove.status, 403);

  // 2. Insufficient stock -> 409
  const overApprove = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/approve`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvedQuantity: 999 }),
  });
  assert.equal(overApprove.status, 409);

  // 3. Rollback on failure keeps status REQUESTED and stockReserved = 0
  envStore.simulateApproveFailure = true;
  const failApprove = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/approve`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvedQuantity: 10 }),
  });
  assert.equal(failApprove.status, 500);
  assert.equal(envStore.stockReserved, 0);
  assert.equal(envStore.transfers[0].status, 'REQUESTED');
  envStore.simulateApproveFailure = false;

  // 4. Valid approve -> 200, reserves stock
  const okApprove = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/approve`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvedQuantity: 10 }),
  });
  assert.equal(okApprove.status, 200);
  assert.equal(envStore.stockReserved, 10);

  // 5. Duplicate approve -> 409 INVALID_STATE_TRANSITION
  const dupApprove = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/approve`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvedQuantity: 10 }),
  });
  assert.equal(dupApprove.status, 409);

  // 6. Requester cannot dispatch -> 403
  const reqDispatch = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/dispatch`, {
    method: 'POST',
    headers: { Authorization: 'Bearer requester-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ dispatchReference: 'AWB-1' }),
  });
  assert.equal(reqDispatch.status, 403);

  // 7. Valid dispatch -> 200, releases reservation
  const okDispatch = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_1_ID}/dispatch`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ dispatchReference: 'AWB-1' }),
  });
  assert.equal(okDispatch.status, 200);
  assert.equal(envStore.stockReserved, 0);

  // 8. Reject TRANSFER_2 -> 200, then dispatching REJECTED -> 409
  const okReject = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_2_ID}/reject`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Out of batch stock' }),
  });
  assert.equal(okReject.status, 200);

  const dispRejected = await fetch(`${baseUrl}/api/v1/transfers/${TRANSFER_2_ID}/dispatch`, {
    method: 'POST',
    headers: { Authorization: 'Bearer supplier-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(dispRejected.status, 409);
});
