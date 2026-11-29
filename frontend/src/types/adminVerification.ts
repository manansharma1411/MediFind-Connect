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

export type AdminAnalyticsPeriod = "7d" | "30d" | "90d" | "custom";

export interface AdminPlatformAnalyticsData {
  filters: {
    from: string;
    to: string;
    period: AdminAnalyticsPeriod;
    city: string | null;
  };
  pharmacyNetwork: {
    totalRegistered: number;
    verified: number;
    pendingVerification: number;
    rejected: number;
    suspended: number;
    active: number;
    newRegistrationsInPeriod: number;
  };
  medicineAvailability: {
    totalCanonicalMedicines: number;
    activeCanonicalMedicines: number;
    availableMedicines: number;
    lowStockMedicines: number;
    outOfStockMedicines: number;
    coveragePercent: number | null;
  };
  patientDemand: {
    privacyThreshold: number;
    isVolumeSuppressed: boolean;
    totalSearchVolume: number | null;
    unmetDemandSignals: number | null;
    unmetDemandRatePercent: number | null;
    suppressedTrendBuckets: number;
    trends: Array<{
      date: string;
      searchVolume: number;
      unmetSignals: number | null;
    }>;
    popularCategories: Array<{
      category: string;
      searchVolume: number;
    }>;
    regionalDemand: Array<{
      city: string;
      searchVolume: number;
      unmetSignals: number | null;
    }>;
  };
  collaboration: {
    totalRequests: number;
    pendingRequests: number;
    completedTransfers: number;
    rejectedOrCancelled: number;
    completionRatePercent: number | null;
  };
  regionalInsights: Array<{
    city: string;
    pharmacyCount: number;
    verifiedPharmacyCount: number;
    availableMedicinesCount: number;
    demandSignals: number | null;
    unmetSignals: number | null;
    supplyDemandGapPercent: number | null;
  }>;
  generatedAt: string;
  cacheHit?: boolean;
}

export type AuditTargetEntityType = "PHARMACY" | "USER" | "MEDICINE";

export type AuditActionType =
  | "APPROVE"
  | "REJECT"
  | "SUSPEND"
  | "REACTIVATE"
  | "REOPEN"
  | "ROLE_CHANGE"
  | "CREATE"
  | "UPDATE"
  | "DEACTIVATE";

export interface AdminAuditLogRecord {
  id: string;
  actorId: string;
  actorEmail: string | null;
  actorName: string | null;
  action: AuditActionType | string;
  targetEntityType: AuditTargetEntityType | string;
  targetEntityId: string;
  targetLabel: string | null;
  reason: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export type PlatformStatusValue = "OPERATIONAL" | "DEGRADED" | "MAINTENANCE";
export type ShortageAlertThresholdLevel =
  | "HIGH_ONLY"
  | "MEDIUM_AND_HIGH"
  | "ALL";

export interface AdminPlatformSettings {
  pharmacyVerification: {
    requireManualVerification: boolean;
    allowPendingPharmacyCollaboration: boolean;
  };
  platformOperations: {
    maintenanceMode: boolean;
    maintenanceMessage: string | null;
    platformStatus: PlatformStatusValue;
  };
  notifications: {
    adminAlertsEnabled: boolean;
    newPharmacyRegistrationAlert: boolean;
    shortageAlertThresholdLevel: ShortageAlertThresholdLevel;
  };
  sessionAndAccess: {
    adminSessionTimeoutMinutes: number;
    enforceStrictAdminRbac: boolean;
    requireAuditReasonOnSensitiveActions: boolean;
  };
  updatedAt: string;
  updatedBy: string | null;
}

export interface UpdateAdminSettingsPayload {
  pharmacyVerification?: {
    requireManualVerification?: boolean;
    allowPendingPharmacyCollaboration?: boolean;
  };
  platformOperations?: {
    maintenanceMode?: boolean;
    maintenanceMessage?: string | null;
    platformStatus?: PlatformStatusValue;
  };
  notifications?: {
    adminAlertsEnabled?: boolean;
    newPharmacyRegistrationAlert?: boolean;
    shortageAlertThresholdLevel?: ShortageAlertThresholdLevel;
  };
  sessionAndAccess?: {
    adminSessionTimeoutMinutes?: number;
  };
  reason?: string;
}
