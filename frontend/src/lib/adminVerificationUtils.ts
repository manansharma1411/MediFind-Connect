import type { PharmacySession } from "../types/pharmacy.ts";
import type {
  AdminBrandAliasRecord,
  AdminDosageForm,
  AdminMedicineRecord,
  AdminPharmacyVerificationRecord,
  AdminStorageCondition,
  AdminVerificationHistoryEntry,
  AdminVerificationStatus,
} from "../types/adminVerification.ts";

export interface BackendAdminHistoryEvent {
  id: string | number;
  previousStatus?: string | null;
  newStatus?: string | null;
  action?: string | null;
  adminUserId?: string | null;
  reviewedBy?: string | null;
  reason?: string | null;
  createdAt?: string | null;
  reviewedAt?: string | null;
}

export interface BackendAdminPharmacyRecord {
  id: string;
  ownerUserId?: string | null;
  name?: string | null;
  ownerName?: string | null;
  phone?: string | null;
  contactPhone?: string | null;
  email?: string | null;
  contactEmail?: string | null;
  licenseNumber?: string | null;
  isLicensedVerified?: boolean;
  verificationStatus?: string | null;
  rejectionReason?: string | null;
  licenseReviewNotes?: string | null;
  location?: {
    address?: string | null;
    area?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  } | null;
  registeredAddress?: string | null;
  area?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  createdAt?: string | null;
  registeredAt?: string | null;
  isActive?: boolean;
  tier?: string | null;
  history?: BackendAdminHistoryEvent[] | null;
}

export function normalizeVerificationStatus(
  value: string | null | undefined
): AdminVerificationStatus {
  switch (String(value ?? "").toUpperCase()) {
    case "VERIFIED":
      return "VERIFIED";
    case "REJECTED":
      return "REJECTED";
    case "SUSPENDED":
      return "SUSPENDED";
    case "PENDING":
    default:
      return "PENDING";
  }
}

export function mapAdminVerificationHistoryEntry(
  ev: BackendAdminHistoryEvent
): AdminVerificationHistoryEntry {
  return {
    id: String(ev.id),
    previousStatus: ev.previousStatus
      ? normalizeVerificationStatus(ev.previousStatus)
      : null,
    newStatus: normalizeVerificationStatus(ev.newStatus),
    reason: ev.reason ?? null,
    reviewedBy: ev.adminUserId ?? ev.reviewedBy ?? null,
    reviewedAt: ev.createdAt ?? ev.reviewedAt ?? "",
  };
}

export function mapAdminPharmacyRecord(
  raw: BackendAdminPharmacyRecord,
  historyRaw?: BackendAdminHistoryEvent[] | null
): AdminPharmacyVerificationRecord {
  const historyList = Array.isArray(historyRaw)
    ? historyRaw
    : Array.isArray(raw.history)
    ? raw.history
    : [];

  return {
    id: String(raw.id),
    name: raw.name ?? "Unnamed Pharmacy",
    ownerName: raw.ownerName ?? null,
    contactPhone: raw.phone ?? raw.contactPhone ?? "",
    contactEmail: raw.email ?? raw.contactEmail ?? null,
    area: raw.location?.area ?? raw.area ?? "",
    city: raw.location?.city ?? raw.city ?? "",
    state: raw.location?.state ?? raw.state ?? "",
    pincode: raw.location?.pincode ?? raw.pincode ?? "",
    registeredAddress:
      raw.location?.address ?? raw.registeredAddress ?? "Address unavailable",
    licenseNumber: raw.licenseNumber ?? null,
    licenseReviewNotes: raw.rejectionReason ?? raw.licenseReviewNotes ?? null,
    registeredAt: raw.createdAt ?? raw.registeredAt ?? "",
    verificationStatus: normalizeVerificationStatus(raw.verificationStatus),
    isActive: typeof raw.isActive === "boolean" ? raw.isActive : undefined,
    tier: raw.tier ?? undefined,
    history: historyList.map(mapAdminVerificationHistoryEntry),
  };
}

export function getAdminDataStatusBadge(params: {
  isLoading: boolean;
  error: string | null;
  source: "live" | "unavailable";
  itemCount: number;
}): {
  label: "Loading" | "API Unavailable" | "No Records" | "Live Data";
  variant: "info" | "error" | "neutral" | "success";
} {
  if (params.isLoading) {
    return { label: "Loading", variant: "info" };
  }
  if (params.error || params.source === "unavailable") {
    return { label: "API Unavailable", variant: "error" };
  }
  if (params.itemCount === 0) {
    return { label: "No Records", variant: "neutral" };
  }
  return { label: "Live Data", variant: "success" };
}

export function getAuthorizedAdminEmail(): string {
  return (
    process.env.NEXT_PUBLIC_ADMIN_EMAIL?.trim().toLowerCase() ||
    "admin676@gmail.com"
  );
}

export function isAuthorizedAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return normalized === getAuthorizedAdminEmail();
}

export function isAuthorizedAdminSession(
  session: PharmacySession | null
): boolean {
  if (!session) return false;
  if (session.isPreviewSession) return false;
  if (!session.accessToken?.trim()) return false;
  return session.role === "network_admin";
}

export function validateRejectionReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < 5) {
    return "A rejection reason of at least 5 characters is required.";
  }
  if (trimmed.length > 500) {
    return "Rejection reason must be 500 characters or fewer.";
  }
  return null;
}

export function getVerificationStatusMeta(status: AdminVerificationStatus): {
  label: string;
  variant: "warning" | "success" | "error" | "neutral";
} {
  switch (status) {
    case "VERIFIED":
      return { label: "Verified", variant: "success" };
    case "REJECTED":
      return { label: "Rejected", variant: "error" };
    case "SUSPENDED":
      return { label: "Suspended", variant: "neutral" };
    case "PENDING":
    default:
      return { label: "Pending Review", variant: "warning" };
  }
}

export function filterVerificationRecords(
  records: AdminPharmacyVerificationRecord[],
  params: { query?: string; status?: AdminVerificationStatus | "ALL" }
): AdminPharmacyVerificationRecord[] {
  const q = (params.query ?? "").trim().toLowerCase();
  const status = params.status ?? "ALL";

  return records.filter((item) => {
    if (status !== "ALL" && item.verificationStatus !== status) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      item.name,
      item.city,
      item.area,
      item.ownerName ?? "",
      item.contactEmail ?? "",
      item.contactPhone,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function paginateVerificationRecords<T>(
  items: T[],
  page: number,
  pageSize: number
): { pageItems: T[]; totalPages: number; currentPage: number } {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * safeSize;
  return {
    pageItems: items.slice(start, start + safeSize),
    totalPages,
    currentPage,
  };
}

export interface BackendAdminMedicineRecord {
  id: string;
  canonicalName?: string | null;
  displayName?: string | null;
  genericName?: string | null;
  therapeuticClass?: string | null;
  dosageForm?: string | null;
  strength?: string | null;
  packSize?: string | null;
  isPrescriptionRequired?: boolean;
  storageCondition?: string | null;
  isActive?: boolean;
  brandAliases?: Array<{
    id?: string;
    brandName?: string;
    manufacturer?: string;
  }> | null;
  brands?: Array<{
    id?: string;
    brandName?: string;
    manufacturer?: string;
  }> | null;
  inventoryCount?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export function mapAdminMedicineRecord(
  raw: BackendAdminMedicineRecord
): AdminMedicineRecord {
  const aliasesRaw = Array.isArray(raw.brandAliases)
    ? raw.brandAliases
    : Array.isArray(raw.brands)
    ? raw.brands
    : [];

  const brandAliases: AdminBrandAliasRecord[] = aliasesRaw
    .filter((a) => Boolean(a?.brandName))
    .map((a, idx) => ({
      id: a.id ? String(a.id) : `${raw.id}-alias-${idx}`,
      brandName: String(a.brandName),
      manufacturer: a.manufacturer
        ? String(a.manufacturer)
        : "Generic / Unspecified",
    }));

  return {
    id: String(raw.id),
    canonicalName: raw.canonicalName ?? raw.displayName ?? "Unnamed Medicine",
    displayName: raw.displayName ?? raw.canonicalName ?? "Unnamed Medicine",
    genericName: raw.genericName ?? "",
    therapeuticClass: raw.therapeuticClass ?? null,
    dosageForm: (raw.dosageForm as AdminDosageForm) || "Tablet",
    strength: raw.strength ?? "",
    packSize: raw.packSize ?? "Standard Pack",
    isPrescriptionRequired: Boolean(raw.isPrescriptionRequired),
    storageCondition:
      (raw.storageCondition as AdminStorageCondition) || "Ambient",
    isActive: typeof raw.isActive === "boolean" ? raw.isActive : true,
    brandAliases,
    inventoryCount:
      typeof raw.inventoryCount === "number" ? raw.inventoryCount : 0,
    createdAt: raw.createdAt ?? "",
    updatedAt: raw.updatedAt ?? "",
  };
}

export function parseBrandAliasesInput(
  rawText: string
): Array<{ brandName: string; manufacturer: string }> {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [brandPart, mfgPart] = line.split("|").map((s) => s.trim());
      return {
        brandName: brandPart,
        manufacturer: mfgPart || "Generic / Unspecified",
      };
    })
    .filter((entry) => entry.brandName.length > 0);
}

export function formatBrandAliasesInput(
  aliases: AdminBrandAliasRecord[]
): string {
  return aliases
    .map((a) =>
      a.manufacturer && a.manufacturer !== "Generic / Unspecified"
        ? `${a.brandName} | ${a.manufacturer}`
        : a.brandName
    )
    .join("\n");
}

const SENSITIVE_AUDIT_KEYS = new Set([
  "password",
  "passwordhash",
  "encryptedpassword",
  "token",
  "accesstoken",
  "refreshtoken",
  "jwt",
  "apikey",
  "servicerolekey",
  "secret",
]);

export function sanitizeAuditLogMetadata(
  raw: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const norm = k.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (SENSITIVE_AUDIT_KEYS.has(norm)) continue;
    clean[k] = v;
  }
  return clean;
}

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return `${new Date(ms).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}
