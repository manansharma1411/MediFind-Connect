import { apiClient } from "./apiClient.ts";
import type { ApiError, ApiResponse } from "../types/api.ts";
import type { PharmacySession } from "../types/pharmacy.ts";
import type {
  BackendTransferRecord,
  TransferHistoryEntry,
  TransferRequest,
  TransferStatus,
} from "../types/collaboration.ts";
import {
  PREVIEW_TRANSFER_HISTORY,
  PREVIEW_TRANSFER_REQUESTS,
} from "../mock-data/collaborationPreview.ts";

export interface CollaborationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CollaborationResult<T> {
  data: T | null;
  source: "live" | "preview" | "unavailable";
  notice?: string;
  pagination?: CollaborationPagination;
}

function isEndpointUnavailable(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const apiErr = err as Partial<ApiError>;
  return (
    apiErr.status === 404 ||
    apiErr.status === 501 ||
    apiErr.code === "API_NOT_CONFIGURED" ||
    apiErr.code === "NETWORK_ERROR"
  );
}

function isCancelled(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as Partial<ApiError>).code === "REQUEST_CANCELLED"
  );
}

function authHeaders(session: PharmacySession): HeadersInit {
  return {
    Authorization: `Bearer ${session.accessToken}`,
  };
}

function previewMutationError(actionLabel: string): ApiError {
  return {
    status: 501,
    code: "PREVIEW_READ_ONLY",
    message: `Preview Session is read-only. Connect Person B's collaboration endpoints to ${actionLabel}.`,
  };
}

function assertLiveAuth(session: PharmacySession): void {
  if (!session.accessToken) {
    const authErr: ApiError = {
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required. Please sign in again.",
    };
    throw authErr;
  }
  if (!session.pharmacyId) {
    const forbiddenErr: ApiError = {
      status: 403,
      code: "FORBIDDEN",
      message:
        "This account lacks pharmacy access or staff membership.",
    };
    throw forbiddenErr;
  }
}

export function mapBackendTransfer(dto: BackendTransferRecord): TransferRequest {
  return {
    id: String(dto.id),
    transferCode: dto.transferCode,
    requestingPharmacyId: dto.requestingPharmacyId,
    requestingPharmacyName: dto.requestingPharmacyName,
    fulfillingPharmacyId:
      dto.supplyingPharmacyId ?? dto.fulfillingPharmacyId ?? "",
    fulfillingPharmacyName:
      dto.supplyingPharmacyName ?? dto.fulfillingPharmacyName ?? "",
    medicineId: dto.medicineId,
    medicineName: dto.medicineName,
    quantityRequested: dto.requestedQuantity ?? dto.quantityRequested ?? 0,
    quantityApproved:
      dto.approvedQuantity !== undefined
        ? dto.approvedQuantity
        : (dto.quantityApproved ?? null),
    status: dto.status,
    unitTransferPrice: dto.unitTransferPrice ?? 0,
    totalTransferValue: dto.totalTransferValue ?? 0,
    notes:
      dto.requestReason !== undefined
        ? dto.requestReason
        : (dto.notes ?? null),
    rejectionReason: dto.rejectionReason ?? null,
    requestedByUserId: dto.requestedByUserId ?? null,
    approvedByUserId: dto.approvedByUserId ?? null,
    dispatchReference: dto.dispatchReference ?? null,
    dispatchedAt: dto.dispatchedAt ?? null,
    receivedQuantity: dto.receivedQuantity ?? null,
    hasDiscrepancy: dto.hasDiscrepancy ?? false,
    discrepancyNote:
      dto.discrepancyNotes !== undefined
        ? dto.discrepancyNotes
        : (dto.discrepancyNote ?? null),
    receivedAt: dto.receivedAt ?? null,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

export async function listTransfers(
  session: PharmacySession,
  params: {
    direction?: "incoming" | "outgoing" | "all";
    status?: TransferStatus | "ALL";
    page?: number;
    limit?: number;
  } = {},
  signal?: AbortSignal
): Promise<CollaborationResult<TransferRequest[]>> {
  const { direction = "all", status, page = 1, limit = 20 } = params;

  if (session.isPreviewSession) {
    const filtered = PREVIEW_TRANSFER_REQUESTS.filter((tr) => {
      if (direction === "incoming") {
        return tr.fulfillingPharmacyId === session.pharmacyId;
      }
      if (direction === "outgoing") {
        return tr.requestingPharmacyId === session.pharmacyId;
      }
      return true;
    }).filter((tr) => !status || status === "ALL" || tr.status === status);

    const total = filtered.length;
    const totalPages = total > 0 ? Math.ceil(total / limit) : 0;
    const start = (page - 1) * limit;

    return {
      data: filtered.slice(start, start + limit),
      source: "preview",
      notice:
        "Preview Session active. Showing isolated sample transfer records.",
      pagination: { page, limit, total, totalPages },
    };
  }

  assertLiveAuth(session);

  const qs = new URLSearchParams();
  qs.set("direction", direction);
  if (status && status !== "ALL") qs.set("status", status);
  qs.set("page", String(page));
  qs.set("limit", String(limit));

  const res = await apiClient.get<
    ApiResponse<
      | {
          items?: BackendTransferRecord[] | null;
          pagination?: Partial<CollaborationPagination> | null;
        }
      | BackendTransferRecord[]
    >
  >(`/api/v1/transfers?${qs.toString()}`, {
    headers: authHeaders(session),
    signal,
  });

  const rawItems = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
      ? res.data.items
      : [];
  const rawPag = !Array.isArray(res.data) ? res.data?.pagination : undefined;

  return {
    data: rawItems.map(mapBackendTransfer),
    source: "live",
    pagination: {
      page: rawPag?.page ?? page,
      limit: rawPag?.limit ?? limit,
      total: rawPag?.total ?? rawItems.length,
      totalPages: rawPag?.totalPages ?? (rawItems.length > 0 ? 1 : 0),
    },
  };
}

export async function getTransferDetails(
  session: PharmacySession,
  transferId: string,
  signal?: AbortSignal
): Promise<
  CollaborationResult<{
    transfer: TransferRequest | null;
    history: TransferHistoryEntry[];
  }>
> {
  if (session.isPreviewSession) {
    const transfer =
      PREVIEW_TRANSFER_REQUESTS.find((t) => t.id === transferId) ?? null;
    const history = PREVIEW_TRANSFER_HISTORY[transferId] ?? [];
    return {
      data: { transfer, history },
      source: "preview",
      notice: "Preview Session active. Transfer timeline uses sample data.",
    };
  }

  try {
    const [listRes, histRes] = await Promise.all([
      apiClient.get<ApiResponse<TransferRequest[]>>(
        `/api/v1/transfers?direction=all`,
        { headers: authHeaders(session), signal }
      ),
      apiClient.get<ApiResponse<TransferHistoryEntry[]>>(
        `/api/v1/transfers/${encodeURIComponent(transferId)}/history`,
        { headers: authHeaders(session), signal }
      ),
    ]);
    const transfer =
      listRes.data.find((t) => t.id === transferId) ?? null;
    return {
      data: { transfer, history: histRes.data },
      source: "live",
    };
  } catch (err) {
    if (isCancelled(err) || !isEndpointUnavailable(err)) {
      throw err;
    }
    return {
      data: null,
      source: "unavailable",
      notice:
        "Collaboration transfer detail/history endpoints are awaiting Person B implementation.",
    };
  }
}

export interface CreateTransferPayload {
  fulfillingPharmacyId: string;
  medicineId: string;
  quantityRequested: number;
  notes: string;
}

export async function createTransferRequest(
  session: PharmacySession,
  payload: CreateTransferPayload,
  signal?: AbortSignal
): Promise<TransferRequest> {
  if (session.isPreviewSession) {
    throw previewMutationError("create transfer requests");
  }

  const res = await apiClient.post<ApiResponse<TransferRequest>>(
    "/api/v1/transfers",
    payload,
    { headers: authHeaders(session), signal }
  );
  return res.data;
}

export async function approveTransfer(
  session: PharmacySession,
  transferId: string,
  approvedQuantity?: number,
  signal?: AbortSignal
): Promise<TransferRequest> {
  if (session.isPreviewSession) {
    throw previewMutationError("approve transfer requests");
  }
  assertLiveAuth(session);

  const res = await apiClient.post<ApiResponse<BackendTransferRecord>>(
    `/api/v1/transfers/${encodeURIComponent(transferId)}/approve`,
    approvedQuantity !== undefined ? { approvedQuantity } : undefined,
    { headers: authHeaders(session), signal }
  );
  return mapBackendTransfer(res.data);
}

export async function rejectTransfer(
  session: PharmacySession,
  transferId: string,
  reason: string,
  signal?: AbortSignal
): Promise<TransferRequest> {
  if (session.isPreviewSession) {
    throw previewMutationError("reject transfer requests");
  }
  assertLiveAuth(session);

  const res = await apiClient.post<ApiResponse<BackendTransferRecord>>(
    `/api/v1/transfers/${encodeURIComponent(transferId)}/reject`,
    { reason: reason.trim() },
    { headers: authHeaders(session), signal }
  );
  return mapBackendTransfer(res.data);
}

export async function dispatchTransfer(
  session: PharmacySession,
  transferId: string,
  dispatchReference?: string,
  signal?: AbortSignal
): Promise<TransferRequest> {
  if (session.isPreviewSession) {
    throw previewMutationError("dispatch transfers");
  }
  assertLiveAuth(session);

  const trimmedRef = dispatchReference?.trim();
  const res = await apiClient.post<ApiResponse<BackendTransferRecord>>(
    `/api/v1/transfers/${encodeURIComponent(transferId)}/dispatch`,
    trimmedRef ? { dispatchReference: trimmedRef } : undefined,
    { headers: authHeaders(session), signal }
  );
  return mapBackendTransfer(res.data);
}

export async function receiveTransfer(
  session: PharmacySession,
  transferId: string,
  payload: { receivedQuantity?: number; discrepancyNote?: string },
  signal?: AbortSignal
): Promise<TransferRequest> {
  if (session.isPreviewSession) {
    throw previewMutationError("confirm transfer receipt");
  }
  assertLiveAuth(session);

  const res = await apiClient.post<ApiResponse<BackendTransferRecord>>(
    `/api/v1/transfers/${encodeURIComponent(transferId)}/receive`,
    {
      receivedQuantity: payload.receivedQuantity,
      ...(payload.discrepancyNote?.trim()
        ? { discrepancyNotes: payload.discrepancyNote.trim() }
        : {}),
    },
    { headers: authHeaders(session), signal }
  );
  return mapBackendTransfer(res.data);
}

export async function cancelTransfer(
  session: PharmacySession,
  transferId: string,
  reason: string,
  signal?: AbortSignal
): Promise<TransferRequest> {
  if (session.isPreviewSession) {
    throw previewMutationError("cancel transfers");
  }
  assertLiveAuth(session);

  const res = await apiClient.post<ApiResponse<BackendTransferRecord>>(
    `/api/v1/transfers/${encodeURIComponent(transferId)}/cancel`,
    reason.trim() ? { reason: reason.trim() } : undefined,
    { headers: authHeaders(session), signal }
  );
  return mapBackendTransfer(res.data);
}
