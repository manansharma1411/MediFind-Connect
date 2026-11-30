import { apiClient } from "./apiClient.ts";
import { signInWithPassword } from "./supabaseAuthClient.ts";
import type { ApiError, ApiResponse } from "../types/api.ts";
import type {
  BackendOperatingHourEntry,
  BackendPharmacyDashboardDto,
  BackendPharmacyProfileRecord,
  PharmacyAlertItem,
  PharmacyAlertSummary,
  PharmacyDashboardData,
  PharmacyInventoryItem,
  PharmacyOperatingHours,
  PharmacyProfileData,
  PharmacySession,
  StockAdjustmentReason,
  StockMovementRecord,
  UpdatePharmacyProfilePayload,
} from "../types/pharmacy.ts";
import {
  PREVIEW_ALERTS,
  PREVIEW_DASHBOARD_DATA,
  PREVIEW_INVENTORY_ITEMS,
  PREVIEW_MOVEMENTS,
  PREVIEW_PHARMACY_PROFILE,
} from "../mock-data/pharmacyPortalDemo.ts";

export interface PaginationSummary {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ServiceResult<T> {
  data: T | null;
  source: "live" | "preview" | "unavailable";
  notice?: string;
  pagination?: PaginationSummary;
  alertSummary?: PharmacyAlertSummary;
}

function authHeaders(session: PharmacySession): HeadersInit {
  return {
    Authorization: `Bearer ${session.accessToken}`,
  };
}

export async function loginPharmacy(
  email: string,
  password: string,
  signal?: AbortSignal
): Promise<PharmacySession> {
  const auth = await signInWithPassword(email, password, signal);

  try {
    const profileRes = await apiClient.get<
      ApiResponse<{
        id: string;
        name: string;
        verificationStatus?: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
        isLicensedVerified?: boolean;
      }>
    >("/api/v1/pharmacies/me", {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      signal,
    });

    return {
      accessToken: auth.accessToken,
      userId: auth.userId,
      email: auth.email,
      displayName: auth.email.split("@")[0] || "Pharmacy Staff",
      role: "pharmacy_admin",
      pharmacyId: profileRes.data.id,
      pharmacyName: profileRes.data.name,
      verificationStatus: profileRes.data.verificationStatus ?? "PENDING",
      isLicensedVerified: Boolean(profileRes.data.isLicensedVerified),
      isPreviewSession: false,
    };
  } catch (err) {
    const apiErr = err as Partial<ApiError>;
    if (apiErr.status === 403) {
      // Authenticated in Supabase Auth, but pharmacy profile not registered yet
      return {
        accessToken: auth.accessToken,
        userId: auth.userId,
        email: auth.email,
        displayName: auth.email.split("@")[0] || "Pharmacy Staff",
        role: "pharmacy_admin",
        pharmacyId: "",
        pharmacyName: "Unregistered Pharmacy",
        isPreviewSession: false,
      };
    }
    if (apiErr.status === 401) {
      const authErr: ApiError = {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Your session is invalid or expired. Please sign in again.",
      };
      throw authErr;
    }
    throw err;
  }
}

export interface RegisterPharmacyPayload {
  name: string;
  phone: string;
  email: string;
  password?: string;
  licenseNumber: string;
  is24x7: boolean;
  tier: "standard" | "hub" | "hospital_attached";
  address: string;
  area: string;
  city: string;
  state: string;
  pincode: string;
  lat?: number;
  lng?: number;
}

export interface RegisterPharmacyResponse {
  pharmacyId: string;
  status: "PENDING_VERIFICATION" | "VERIFIED";
  verificationStatus: string;
  isLicensedVerified: boolean;
  name: string;
  area: string;
  city: string;
  pincode: string;
  is24x7: boolean;
}

/**
 * Registers a pharmacy using Person B's canonical self-registration endpoint:
 * POST /api/v1/pharmacies/register.
 * The backend creates the Supabase Auth owner account and Postgres pharmacy profile atomically.
 * Never creates a Supabase Auth user separately beforehand and never sends an invalid/unrelated Bearer token.
 */
export async function registerPharmacy(
  input: {
    payload: RegisterPharmacyPayload;
    existingAccessToken?: string;
  },
  signal?: AbortSignal
): Promise<RegisterPharmacyResponse> {
  const token = input.existingAccessToken?.trim();

  const res = await apiClient.post<ApiResponse<RegisterPharmacyResponse>>(
    "/api/v1/pharmacies/register",
    input.payload,
    {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      signal,
    }
  );

  return res.data;
}

function mapAlertToDashboardInventoryItem(
  alert: BackendPharmacyDashboardDto["alerts"]["items"][number]
): PharmacyInventoryItem {
  return {
    id: alert.inventoryItemId,
    pharmacyId: "",
    medicineId: alert.medicineId,
    medicineName: alert.medicineName,
    brandName: alert.medicineName,
    strength: "",
    form: "Tablet",
    packSize: "",
    batchNumber: alert.batchNumber || null,
    expiryDate: alert.expiryDate,
    quantityAvailable: alert.quantityAvailable,
    quantityReserved: 0,
    mrp: 0,
    sellingPrice: 0,
    reorderThreshold: alert.reorderThreshold,
    status: alert.type === "OUT_OF_STOCK" ? "OUT_OF_STOCK" : "LOW_STOCK",
    updatedAt: "",
  };
}

export function mapBackendPharmacyDashboard(
  dto: BackendPharmacyDashboardDto
): PharmacyDashboardData {
  const metrics = dto.metrics ?? {
    totalItems: 0,
    totalActiveItems: 0,
    totalUnitsAvailable: 0,
    distinctMedicines: 0,
    availableItems: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    expiringSoonCount: 0,
    expiredCount: 0,
  };

  const alerts = Array.isArray(dto.alerts?.items) ? dto.alerts.items : [];
  const approachingExpiry = Array.isArray(dto.expiryMonitoring?.approachingExpiry)
    ? dto.expiryMonitoring.approachingExpiry.map((item) => ({
        ...item,
        isExpired: false,
      }))
    : [];
  const expiredItems = Array.isArray(dto.expiryMonitoring?.expiredItems)
    ? dto.expiryMonitoring.expiredItems.map((item) => ({
        ...item,
        isExpired: true,
      }))
    : [];
  const movements = Array.isArray(dto.recentMovements) ? dto.recentMovements : [];

  const lowStockItems = alerts
    .filter((a) => a.type === "LOW_STOCK" || a.type === "OUT_OF_STOCK")
    .map(mapAlertToDashboardInventoryItem);

  const expiringItems: PharmacyInventoryItem[] = [
    ...expiredItems,
    ...approachingExpiry,
  ].map((item) => ({
    id: item.inventoryItemId,
    pharmacyId: dto.pharmacy?.id ?? "",
    medicineId: item.medicineId,
    medicineName: item.medicineName,
    brandName: item.medicineName,
    strength: "",
    form: "Tablet",
    packSize: "",
    batchNumber: item.batchNumber || null,
    expiryDate: item.expiryDate,
    quantityAvailable: item.quantityAvailable,
    quantityReserved: 0,
    mrp: 0,
    sellingPrice: 0,
    reorderThreshold: 0,
    status: item.isExpired ? "OUT_OF_STOCK" : "IN_STOCK",
    updatedAt: "",
  }));

  return {
    pharmacy: dto.pharmacy,
    totalItems: metrics.totalItems,
    totalActiveItems: metrics.totalActiveItems,
    totalUnitsAvailable: metrics.totalUnitsAvailable,
    distinctMedicines: metrics.distinctMedicines,
    lowStockCount: metrics.lowStockCount,
    outOfStockCount: metrics.outOfStockCount,
    expiringSoonCount: metrics.expiringSoonCount,
    expiredCount: metrics.expiredCount,
    expiringCount: metrics.expiringSoonCount + metrics.expiredCount,
    warningWindowDays: dto.expiryMonitoring?.warningWindowDays ?? 30,
    statusDistribution: {
      inStock: metrics.availableItems,
      lowStock: metrics.lowStockCount,
      outOfStock: metrics.outOfStockCount,
      expired: metrics.expiredCount,
    },
    recentActivity: movements.map((m) => ({
      id: String(m.id),
      pharmacyId: m.pharmacyId,
      medicineId: m.medicineId,
      medicineName: m.medicineName || m.medicineId,
      movementType: (m.movementType ?? "ADJUSTMENT") as StockMovementRecord["movementType"],
      quantityChanged: m.deltaQuantity,
      previousQuantity: m.previousQuantity ?? 0,
      newQuantity: m.resultingQuantity,
      reason: m.reason as StockAdjustmentReason,
      notes: m.notes ?? null,
      actorName: m.actorId || "Pharmacy Staff",
      createdAt: m.createdAt,
    })),
    lowStockItems,
    expiringItems,
    approachingExpiryItems: approachingExpiry,
    expiredExpiryItems: expiredItems,
  };
}

export async function getPharmacyDashboard(
  session: PharmacySession,
  signal?: AbortSignal
): Promise<ServiceResult<PharmacyDashboardData>> {
  if (session.isPreviewSession) {
    return {
      data: PREVIEW_DASHBOARD_DATA,
      source: "preview",
      notice:
        "Preview Session active. Metrics below are isolated sample data.",
    };
  }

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
        "No authorized pharmacy profile found for this user. Please register a pharmacy first.",
    };
    throw forbiddenErr;
  }

  const res = await apiClient.get<ApiResponse<BackendPharmacyDashboardDto>>(
    `/api/v1/pharmacies/${encodeURIComponent(session.pharmacyId)}/dashboard`,
    { headers: authHeaders(session), signal }
  );

  return {
    data: mapBackendPharmacyDashboard(res.data),
    source: "live",
  };
}

interface BackendPrivateInventoryItem {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  genericName?: string;
  dosageForm?: string;
  strength?: string;
  packSize?: string;
  brands?: string[];
  brandName?: string;
  form?: PharmacyInventoryItem["form"];
  batchNumber?: string | null;
  expiryDate: string;
  quantityAvailable: number;
  quantityReserved?: number;
  mrp: number;
  sellingPrice: number;
  reorderThreshold?: number;
  status: PharmacyInventoryItem["status"];
  updatedAt: string;
}

function mapPrivateInventoryItem(
  item: BackendPrivateInventoryItem
): PharmacyInventoryItem {
  return {
    id: item.id,
    pharmacyId: item.pharmacyId,
    medicineId: item.medicineId,
    medicineName: item.medicineName,
    brandName:
      item.brandName ||
      item.brands?.[0] ||
      item.genericName ||
      item.medicineName,
    strength: item.strength ?? "",
    form: (item.form || item.dosageForm || "Tablet") as PharmacyInventoryItem["form"],
    packSize: item.packSize ?? "",
    batchNumber: item.batchNumber ?? null,
    expiryDate: item.expiryDate,
    quantityAvailable: item.quantityAvailable,
    quantityReserved: item.quantityReserved ?? 0,
    mrp: item.mrp,
    sellingPrice: item.sellingPrice,
    reorderThreshold: item.reorderThreshold ?? 0,
    status: item.status,
    updatedAt: item.updatedAt,
  };
}

export async function getPharmacyInventory(
  session: PharmacySession,
  signal?: AbortSignal
): Promise<ServiceResult<PharmacyInventoryItem[]>> {
  if (session.isPreviewSession) {
    return {
      data: PREVIEW_INVENTORY_ITEMS,
      source: "preview",
      notice:
        "Preview Session active. Inventory rows are isolated sample data.",
    };
  }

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
        "This account lacks pharmacy access or staff membership. Please register or link a pharmacy first.",
    };
    throw forbiddenErr;
  }

  const res = await apiClient.get<
    ApiResponse<
      | { items?: BackendPrivateInventoryItem[] | null }
      | BackendPrivateInventoryItem[]
    >
  >("/api/v1/pharmacies/me/inventory?limit=100", {
    headers: authHeaders(session),
    signal,
  });

  const rawItems = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data?.items)
      ? res.data.items
      : [];

  return {
    data: rawItems.map(mapPrivateInventoryItem),
    source: "live",
  };
}

export interface AdjustInventoryPayload {
  medicineId: string;
  deltaQuantity: number;
  reason: StockAdjustmentReason;
  batchNumber?: string;
  expiryDate?: string;
  sellingPrice?: number;
  reorderThreshold?: number;
  notes?: string;
}

export async function patchPharmacyInventory(
  session: PharmacySession,
  payload: AdjustInventoryPayload,
  signal?: AbortSignal
): Promise<{ updated: boolean; auditLogId?: string; message?: string }> {
  if (session.isPreviewSession) {
    const err: ApiError = {
      status: 501,
      code: "PREVIEW_READ_ONLY",
      message:
        "Preview Session is read-only. Connect Person B's PATCH /api/v1/pharmacies/:id/inventory endpoint to persist stock mutations.",
    };
    throw err;
  }

  const res = await apiClient.patch<
    ApiResponse<{ auditLogId?: string; message?: string }>
  >(
    `/api/v1/pharmacies/${encodeURIComponent(session.pharmacyId)}/inventory`,
    payload,
    { headers: authHeaders(session), signal }
  );
  return {
    updated: res.success,
    auditLogId: res.data?.auditLogId,
    message: res.message,
  };
}

export interface StockHistoryQuery {
  q?: string;
  movementType?: string;
  reason?: string;
  medicineId?: string;
  from?: string;
  to?: string;
  sortOrder?: "asc" | "desc";
  page?: number;
  limit?: number;
}

interface BackendStockMovementItem {
  id: number | string;
  inventoryId?: string;
  pharmacyId: string;
  medicineId: string;
  medicineName?: string | null;
  movementType: string | null;
  quantityChanged?: number;
  deltaQuantity?: number;
  previousQuantity: number | null;
  newQuantity?: number;
  resultingQuantity?: number;
  reason: string;
  actorName?: string | null;
  actorId?: string | null;
  notes?: string | null;
  createdAt: string;
}

function mapStockMovementItem(m: BackendStockMovementItem): StockMovementRecord {
  return {
    id: String(m.id),
    pharmacyId: m.pharmacyId,
    medicineId: m.medicineId,
    medicineName: m.medicineName || m.medicineId,
    movementType: (m.movementType ?? "ADJUSTMENT") as StockMovementRecord["movementType"],
    quantityChanged: m.quantityChanged ?? m.deltaQuantity ?? 0,
    previousQuantity: m.previousQuantity ?? 0,
    newQuantity: m.newQuantity ?? m.resultingQuantity ?? 0,
    reason: m.reason as StockAdjustmentReason,
    notes: m.notes ?? null,
    actorName: m.actorName || m.actorId || "Pharmacy Staff",
    createdAt: m.createdAt,
  };
}

export async function getStockHistory(
  session: PharmacySession,
  query: StockHistoryQuery = {},
  signal?: AbortSignal
): Promise<ServiceResult<StockMovementRecord[]>> {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;

  if (session.isPreviewSession) {
    const q = query.q?.trim().toLowerCase() ?? "";
    const filtered = PREVIEW_MOVEMENTS.filter((r) => {
      const matchesQ =
        !q ||
        r.medicineName.toLowerCase().includes(q) ||
        r.actorName.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q);
      const matchesType =
        !query.movementType ||
        query.movementType === "all" ||
        query.movementType === "ALL" ||
        r.movementType === query.movementType;
      return matchesQ && matchesType;
    });
    const total = filtered.length;
    const totalPages = total > 0 ? Math.ceil(total / limit) : 0;
    const start = (page - 1) * limit;
    return {
      data: filtered.slice(start, start + limit),
      source: "preview",
      notice: "Preview Session active. Showing sample stock movement history.",
      pagination: { page, limit, total, totalPages },
    };
  }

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
        "This account lacks pharmacy access or staff membership. Please register or link a pharmacy first.",
    };
    throw forbiddenErr;
  }

  const qs = new URLSearchParams();
  if (query.q?.trim()) qs.set("q", query.q.trim());
  if (
    query.movementType &&
    query.movementType !== "all" &&
    query.movementType !== "ALL"
  ) {
    qs.set("movementType", query.movementType);
  }
  if (query.reason && query.reason !== "all" && query.reason !== "ALL") {
    qs.set("reason", query.reason);
  }
  if (query.medicineId?.trim()) qs.set("medicineId", query.medicineId.trim());
  if (query.from?.trim()) qs.set("from", query.from.trim());
  if (query.to?.trim()) qs.set("to", query.to.trim());
  if (query.sortOrder) qs.set("sortOrder", query.sortOrder);
  qs.set("page", String(page));
  qs.set("limit", String(limit));

  const res = await apiClient.get<
    ApiResponse<{
      items?: BackendStockMovementItem[] | null;
      pagination?: {
        page?: number;
        limit?: number;
        total?: number;
        totalPages?: number;
      } | null;
    }>
  >(`/api/v1/pharmacies/me/history?${qs.toString()}`, {
    headers: authHeaders(session),
    signal,
  });

  const rawItems = Array.isArray(res.data?.items) ? res.data.items : [];
  const rawPag = res.data?.pagination;

  return {
    data: rawItems.map(mapStockMovementItem),
    source: "live",
    pagination: {
      page: rawPag?.page ?? page,
      limit: rawPag?.limit ?? limit,
      total: rawPag?.total ?? rawItems.length,
      totalPages: rawPag?.totalPages ?? (rawItems.length > 0 ? 1 : 0),
    },
  };
}

interface BackendPharmacyAlert {
  id: string;
  type: PharmacyAlertItem["type"];
  severity?: string;
  inventoryItemId: string;
  medicineId: string;
  medicineName: string;
  batchNumber?: string;
  quantityAvailable?: number;
  reorderThreshold?: number;
  expiryDate?: string;
  daysToExpiry?: number;
  message?: string;
  detail?: string;
  createdAt?: string;
}

function mapBackendAlert(a: BackendPharmacyAlert): PharmacyAlertItem {
  return {
    id: String(a.id),
    type: a.type,
    severity: a.severity,
    inventoryItemId: String(a.inventoryItemId),
    medicineId: String(a.medicineId),
    medicineName: a.medicineName,
    batchNumber: a.batchNumber,
    quantityAvailable: a.quantityAvailable,
    reorderThreshold: a.reorderThreshold,
    expiryDate: a.expiryDate,
    daysToExpiry: a.daysToExpiry,
    message: a.message ?? a.detail ?? "",
    detail: a.message ?? a.detail ?? "",
    createdAt: a.createdAt ?? "",
  };
}

function computeAlertSummary(alerts: PharmacyAlertItem[]): PharmacyAlertSummary {
  return {
    total: alerts.length,
    expired: alerts.filter((a) => a.type === "EXPIRED").length,
    nearExpiry: alerts.filter((a) => a.type === "NEAR_EXPIRY").length,
    outOfStock: alerts.filter((a) => a.type === "OUT_OF_STOCK").length,
    lowStock: alerts.filter((a) => a.type === "LOW_STOCK").length,
  };
}

export async function getPharmacyAlerts(
  session: PharmacySession,
  signal?: AbortSignal,
  nearExpiryDays = 30
): Promise<ServiceResult<PharmacyAlertItem[]>> {
  if (session.isPreviewSession) {
    return {
      data: PREVIEW_ALERTS,
      source: "preview",
      notice: "Preview Session active. Showing sample inventory alerts.",
      alertSummary: computeAlertSummary(PREVIEW_ALERTS),
    };
  }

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
        "This account lacks pharmacy access or staff membership. Please register or link a pharmacy first.",
    };
    throw forbiddenErr;
  }

  const res = await apiClient.get<
    ApiResponse<{
      alerts?: BackendPharmacyAlert[] | null;
      summary?: PharmacyAlertSummary | null;
    }>
  >(
    `/api/v1/pharmacies/${encodeURIComponent(session.pharmacyId)}/alerts?nearExpiryDays=${encodeURIComponent(String(nearExpiryDays))}`,
    { headers: authHeaders(session), signal }
  );

  const rawAlerts = Array.isArray(res.data?.alerts) ? res.data.alerts : [];
  const mappedAlerts = rawAlerts.map(mapBackendAlert);
  const summary: PharmacyAlertSummary = res.data?.summary
    ? {
        total: res.data.summary.total ?? mappedAlerts.length,
        expired: res.data.summary.expired ?? 0,
        nearExpiry: res.data.summary.nearExpiry ?? 0,
        outOfStock: res.data.summary.outOfStock ?? 0,
        lowStock: res.data.summary.lowStock ?? 0,
      }
    : computeAlertSummary(mappedAlerts);

  return {
    data: mappedAlerts,
    source: "live",
    alertSummary: summary,
  };
}

export function canEditPharmacyProfile(role?: string | null): boolean {
  return (
    role === "pharmacy_admin" ||
    role === "owner" ||
    role === "manager" ||
    role === "network_admin"
  );
}

function formatOperatingHourEntry(entry?: BackendOperatingHourEntry): string {
  if (!entry) return "";
  if (entry.isClosed) return "Closed";
  if (entry.openTime && entry.closeTime) {
    return `${entry.openTime.slice(0, 5)} - ${entry.closeTime.slice(0, 5)}`;
  }
  return "";
}

function parseHoursRangeToEntry(
  dayOfWeek: number,
  rawValue: string
): BackendOperatingHourEntry | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  if (/^closed$/i.test(trimmed)) {
    return {
      dayOfWeek,
      openTime: null,
      closeTime: null,
      isClosed: true,
      timezone: "Asia/Kolkata",
    };
  }
  const match = trimmed.match(
    /^([01]?\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3]):([0-5]\d)$/
  );
  if (!match) return null;
  const openTime = `${match[1].padStart(2, "0")}:${match[2]}`;
  const closeTime = `${match[3].padStart(2, "0")}:${match[4]}`;
  return {
    dayOfWeek,
    openTime,
    closeTime,
    isClosed: false,
    timezone: "Asia/Kolkata",
  };
}

export function buildOperatingHoursEntries(
  hours: PharmacyOperatingHours
): BackendOperatingHourEntry[] | undefined {
  if (hours.is24x7) return undefined;
  const entries: BackendOperatingHourEntry[] = [];

  const weekdayEntry = parseHoursRangeToEntry(1, hours.weekdays);
  if (weekdayEntry) {
    for (const day of [1, 2, 3, 4, 5]) {
      entries.push({ ...weekdayEntry, dayOfWeek: day });
    }
  }
  const satEntry = parseHoursRangeToEntry(6, hours.saturday);
  if (satEntry) entries.push(satEntry);
  const sunEntry = parseHoursRangeToEntry(0, hours.sunday);
  if (sunEntry) entries.push(sunEntry);

  return entries.length > 0 ? entries : undefined;
}

export function mapBackendPharmacyProfile(
  dto: BackendPharmacyProfileRecord
): PharmacyProfileData {
  const entries = Array.isArray(dto.operatingHours) ? dto.operatingHours : [];
  const weekdayEntry = entries.find((e) => e.dayOfWeek >= 1 && e.dayOfWeek <= 5);
  const satEntry = entries.find((e) => e.dayOfWeek === 6);
  const sunEntry = entries.find((e) => e.dayOfWeek === 0);

  return {
    id: String(dto.id),
    name: dto.name ?? "",
    phone: dto.phone ?? "",
    email: dto.email ?? null,
    address: dto.location?.address ?? "",
    area: dto.location?.area ?? "",
    city: dto.location?.city ?? "",
    state: dto.location?.state ?? "",
    pincode: dto.location?.pincode ?? "",
    licenseNumber: dto.licenseNumber ?? "",
    isLicensedVerified: dto.isLicensedVerified,
    isActive: dto.isActive,
    verificationStatus: (dto.verificationStatus ??
      "PENDING") as PharmacyProfileData["verificationStatus"],
    operatingHours: {
      is24x7: Boolean(dto.is24x7),
      weekdays: formatOperatingHourEntry(weekdayEntry),
      saturday: formatOperatingHourEntry(satEntry),
      sunday: formatOperatingHourEntry(sunEntry),
    },
    updatedAt: dto.updatedAt ?? "",
  };
}

export async function getPharmacyProfile(
  session: PharmacySession,
  signal?: AbortSignal
): Promise<ServiceResult<PharmacyProfileData>> {
  if (session.isPreviewSession) {
    return {
      data: PREVIEW_PHARMACY_PROFILE,
      source: "preview",
      notice:
        "Preview Session active. Profile and license fields shown are isolated sample values.",
    };
  }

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
        "This account lacks pharmacy access or staff membership. Please register or link a pharmacy first.",
    };
    throw forbiddenErr;
  }

  const res = await apiClient.get<
    ApiResponse<{ pharmacy?: BackendPharmacyProfileRecord } | BackendPharmacyProfileRecord>
  >(`/api/v1/pharmacies/${encodeURIComponent(session.pharmacyId)}`, {
    headers: authHeaders(session),
    signal,
  });

  const raw =
    res.data && "pharmacy" in res.data && res.data.pharmacy
      ? res.data.pharmacy
      : (res.data as BackendPharmacyProfileRecord);

  return {
    data: mapBackendPharmacyProfile(raw),
    source: "live",
  };
}

export async function updatePharmacyProfile(
  session: PharmacySession,
  payload: UpdatePharmacyProfilePayload,
  signal?: AbortSignal
): Promise<PharmacyProfileData> {
  if (session.isPreviewSession) {
    const err: ApiError = {
      status: 501,
      code: "PREVIEW_READ_ONLY",
      message:
        "Preview Session is read-only. Profile updates require a live authenticated owner or manager session.",
    };
    throw err;
  }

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

  if (!canEditPharmacyProfile(session.role)) {
    const forbiddenErr: ApiError = {
      status: 403,
      code: "FORBIDDEN",
      message:
        "Read-only access: only pharmacy owners and managers can update pharmacy profile details.",
    };
    throw forbiddenErr;
  }

  // Strictly allowlist supported editable fields — never send verificationStatus, isLicensedVerified, ownerUserId, or isActive
  const sanitizedPayload: UpdatePharmacyProfilePayload = {};
  if (payload.name !== undefined) sanitizedPayload.name = payload.name.trim();
  if (payload.phone !== undefined) sanitizedPayload.phone = payload.phone.trim();
  if (payload.email !== undefined) {
    sanitizedPayload.email = payload.email ? payload.email.trim() : null;
  }
  if (payload.licenseNumber !== undefined) {
    sanitizedPayload.licenseNumber = payload.licenseNumber
      ? payload.licenseNumber.trim()
      : null;
  }
  if (payload.is24x7 !== undefined) sanitizedPayload.is24x7 = Boolean(payload.is24x7);
  if (payload.location) {
    const loc: NonNullable<UpdatePharmacyProfilePayload["location"]> = {};
    if (payload.location.address !== undefined) loc.address = payload.location.address.trim();
    if (payload.location.area !== undefined) loc.area = payload.location.area.trim();
    if (payload.location.city !== undefined) loc.city = payload.location.city.trim();
    if (payload.location.state !== undefined) loc.state = payload.location.state.trim();
    if (payload.location.pincode !== undefined) loc.pincode = payload.location.pincode.trim();
    sanitizedPayload.location = loc;
  }
  if (payload.operatingHours && payload.operatingHours.length > 0) {
    sanitizedPayload.operatingHours = payload.operatingHours;
  }

  const res = await apiClient.put<
    ApiResponse<{ pharmacy?: BackendPharmacyProfileRecord } | BackendPharmacyProfileRecord>
  >(
    `/api/v1/pharmacies/${encodeURIComponent(session.pharmacyId)}/profile`,
    sanitizedPayload,
    { headers: authHeaders(session), signal }
  );

  const raw =
    res.data && "pharmacy" in res.data && res.data.pharmacy
      ? res.data.pharmacy
      : (res.data as BackendPharmacyProfileRecord);

  return mapBackendPharmacyProfile(raw);
}

export async function updateOperatingHours(
  session: PharmacySession,
  hours: PharmacyOperatingHours,
  signal?: AbortSignal
): Promise<PharmacyOperatingHours> {
  if (session.isPreviewSession) {
    const err: ApiError = {
      status: 501,
      code: "PREVIEW_READ_ONLY",
      message:
        "Preview Session is read-only. Operating hours updates require Person B's PATCH /api/v1/pharmacies/:id/hours endpoint.",
    };
    throw err;
  }

  const res = await apiClient.patch<ApiResponse<PharmacyOperatingHours>>(
    `/api/v1/pharmacies/${encodeURIComponent(session.pharmacyId)}/hours`,
    hours,
    { headers: authHeaders(session), signal }
  );
  return res.data;
}
