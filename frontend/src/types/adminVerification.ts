import type { PaginationMeta } from "./aiIntelligence.ts";

export type AdminVerificationStatus =
  | "PENDING"
  | "VERIFIED"
  | "REJECTED"
  | "SUSPENDED";

export interface AdminVerificationSummary {
  pendingCount: number | null;
  verifiedCount: number | null;
  rejectedCount: number | null;
  totalRegisteredCount: number | null;
}

export interface AdminVerificationHistoryEntry {
  id: string;
  previousStatus: AdminVerificationStatus | null;
  newStatus: AdminVerificationStatus;
  reason: string | null;
  reviewedBy: string | null;
  reviewedAt: string;
}

export interface AdminPharmacyVerificationRecord {
  id: string;
  name: string;
  ownerName: string | null;
  contactPhone: string;
  contactEmail: string | null;
  area: string;
  city: string;
  state: string;
  pincode: string;
  registeredAddress: string;
  licenseNumber: string | null;
  licenseReviewNotes: string | null;
  registeredAt: string;
  verificationStatus: AdminVerificationStatus;
  isActive?: boolean;
  tier?: string;
  history: AdminVerificationHistoryEntry[];
}

export interface AdminVerificationListResponse {
  summary: AdminVerificationSummary;
  items: AdminPharmacyVerificationRecord[];
  pagination?: PaginationMeta;
}

export type PlatformUserRole =
  | "super_admin"
  | "network_admin"
  | "admin"
  | "pharmacy_owner"
  | "pharmacy_staff"
  | "patient";

export type AdminUserAccountStatus = "ACTIVE" | "SUSPENDED";

export interface AdminUserRecord {
  id: string;
  displayName: string;
  email: string | null;
  role: PlatformUserRole;
  status: AdminUserAccountStatus;
  associatedPharmacy: {
    id: string;
    name: string;
    verificationStatus: string;
    isActive: boolean;
  } | null;
  createdAt: string;
  lastSignInAt: string | null;
}

export type AdminDosageForm =
  | "Tablet"
  | "Capsule"
  | "Syrup"
  | "Injection"
  | "Ointment"
  | "Inhaler"
  | "Drops"
  | "Other";

export type AdminStorageCondition =
  | "Ambient"
  | "Refrigerated (2-8C)"
  | "Cold Storage"
  | "Controlled Substance";

export interface AdminBrandAliasRecord {
  id: string;
  brandName: string;
  manufacturer: string;
}

export interface AdminMedicineRecord {
  id: string;
  canonicalName: string;
  displayName: string;
  genericName: string;
  therapeuticClass: string | null;
  dosageForm: AdminDosageForm;
  strength: string;
  packSize: string;
  isPrescriptionRequired: boolean;
  storageCondition: AdminStorageCondition;
  isActive: boolean;
  brandAliases: AdminBrandAliasRecord[];
  inventoryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMedicinePayload {
  genericName: string;
  displayName: string;
  therapeuticClass?: string | null;
  dosageForm: AdminDosageForm;
  strength: string;
  packSize: string;
  isPrescriptionRequired: boolean;
  storageCondition: AdminStorageCondition;
  isActive: boolean;
  brandAliases: Array<{ brandName: string; manufacturer?: string }>;
  reason?: string;
}
