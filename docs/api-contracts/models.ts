/**
 * MediFind Connect — Canonical Shared Domain Contracts
 * Ownership: Person B (Backend Architect)
 * Consumer: Person A (Frontend Lead)
 *
 * Conventions:
 * - All IDs are UUID v4 strings unless noted.
 * - All timestamps are ISO-8601 UTC strings (e.g., "2026-11-26T17:00:00.000Z").
 * - All monetary values are in INR (Indian Rupees), numeric with 2 decimal precision.
 * - All distances are in kilometers (km).
 */

// ============================================================================
// 1. COMMON ENVELOPES & PAGINATION
// ============================================================================

export interface ApiSuccessEnvelope<T> {
  success: true;
  status?: 'ok' | 'ready' | 'degraded';
  message?: string;
  data: T;
  timestamp: string;
}

export interface ApiErrorDetail {
  path?: string;
  message: string;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code:
      | 'VALIDATION_ERROR'
      | 'UNAUTHORIZED'
      | 'FORBIDDEN'
      | 'RESOURCE_NOT_FOUND'
      | 'CONFLICT'
      | 'INSUFFICIENT_STOCK'
      | 'INVALID_STATE_TRANSITION'
      | 'INTERNAL_SERVER_ERROR';
    message: string;
    details?: ApiErrorDetail[];
  };
  timestamp: string;
}

export interface PaginationMeta {
  page: number; // 1-based index
  limit: number; // Max 100
  total: number;
  totalPages: number;
}

export interface PaginatedData<T> {
  items: T[];
  pagination: PaginationMeta;
}

// ============================================================================
// 2. MEDICINE CATALOG MODELS
// ============================================================================

export type MedicineForm =
  | 'Tablet'
  | 'Capsule'
  | 'Syrup'
  | 'Injection'
  | 'Ointment'
  | 'Inhaler'
  | 'Drops'
  | 'Other';

export type StorageCondition =
  | 'Ambient'
  | 'Refrigerated (2-8C)'
  | 'Cold Storage'
  | 'Controlled Substance';

export interface MedicineBrand {
  id: string; // UUID
  brandName: string;
  manufacturer: string;
}

export interface Medicine {
  id: string; // UUID
  name: string; // Alias of displayName for frontend compatibility
  displayName: string;
  genericName: string;
  primaryBrand: string | null;
  brands: MedicineBrand[];
  therapeuticClass: string | null;
  form: MedicineForm; // Alias of dosageForm for frontend compatibility
  dosageForm: MedicineForm;
  strength: string; // e.g., "500 mg"
  packSize: string; // e.g., "Strip of 10 Tablets"
  isPrescriptionRequired: boolean;
  storageCondition: StorageCondition;
  createdAt: string; // ISO-8601 UTC
  updatedAt: string; // ISO-8601 UTC
}

// ============================================================================
// 3. PHARMACY & LOCATION MODELS
// ============================================================================

export type PharmacyTier = 'standard' | 'hub' | 'hospital_attached';

export interface PharmacyLocation {
  address: string;
  area: string;
  city: string;
  state: string;
  pincode: string; // 6-digit Indian postal code
  lat: number; // Latitude (-90 to 90)
  lng: number; // Longitude (-180 to 180)
  distanceKm?: number; // Computed dynamically during geo-queries
}

/**
 * Public-safe pharmacy profile returned by discovery and search endpoints.
 * Intentionally excludes sensitive regulatory fields (e.g., licenseNumber) and internal email.
 */
export interface PublicPharmacy {
  id: string; // UUID
  name: string;
  location: PharmacyLocation;
  phone: string;
  isActive: boolean;
  is24x7: boolean;
  tier: PharmacyTier;
  updatedAt: string;
}

export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';

/**
 * Sensitive internal pharmacy profile restricted to authorized staff of that pharmacy
 * and network administrators. Never expose via public consumer endpoints.
 */
export interface InternalPharmacy extends PublicPharmacy {
  ownerUserId: string | null;
  licenseNumber: string | null; // Drugs & Cosmetics Act license ID — CONFIDENTIAL
  isLicensedVerified: boolean;
  verificationStatus: VerificationStatus;
  email: string | null;
  createdAt: string;
}

export interface PharmacyAlert {
  id: string;
  type: 'LOW_STOCK' | 'OUT_OF_STOCK' | 'NEAR_EXPIRY' | 'EXPIRED';
  severity: 'CRITICAL' | 'WARNING';
  inventoryItemId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  quantityAvailable: number;
  reorderThreshold: number;
  expiryDate: string;
  daysToExpiry: number;
  message: string;
}

export interface PharmacyDashboardMetrics {
  totalActiveItems: number;
  totalUnitsAvailable: number;
  lowStockCount: number;
  outOfStockCount: number;
  expiringSoonCount: number;
  expiredCount: number;
}

/**
 * @deprecated Use PublicPharmacy or InternalPharmacy explicitly to prevent accidental data exposure.
 */
export type Pharmacy = InternalPharmacy;

// ============================================================================
// 4. INVENTORY & AVAILABILITY MODELS
// ============================================================================

export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

/**
 * Private pharmacy inventory record.
 * Restricted exclusively to authorized pharmacy staff of that pharmacy.
 */
export interface InventoryItem {
  id: string; // UUID
  pharmacyId: string;
  medicineId: string;
  medicineName?: string;
  batchNumber: string | null;
  expiryDate: string; // YYYY-MM-DD
  quantityAvailable: number; // Non-negative integer (>= 0)
  quantityReserved: number; // Non-negative integer (>= 0)
  mrp: number; // Maximum Retail Price in INR
  sellingPrice: number; // Customer price in INR
  unitCostPrice?: number; // CONFIDENTIAL: Never exposed to consumers or rival pharmacies
  reorderThreshold: number;
  status: StockStatus;
  updatedAt: string;
}

/**
 * Public-safe projection of stock availability for patients and discovery.
 */
export interface MedicineAvailability {
  pharmacyId: string;
  pharmacyName: string;
  area: string;
  distanceKm: number | null;
  is24x7: boolean;
  status: StockStatus;
  sellingPrice: number; // INR
  mrp: number; // INR
  isApproximateStockHigh: boolean; // Avoids exposing exact internal batch counts if needed
  lastUpdatedAt: string;
}

// ============================================================================
// 5. COLLABORATIVE STOCK TRANSFER MODELS
// ============================================================================

export type TransferStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'DISPATCHED'
  | 'RECEIVED'
  | 'CANCELLED';

export type TransferActorRole =
  | 'requesting_pharmacy'
  | 'fulfilling_pharmacy'
  | 'network_admin';

/**
 * Canonical finite state machine for inter-pharmacy stock transfers.
 * Terminal states (REJECTED, RECEIVED, CANCELLED) allow NO further transitions.
 */
export const PERMITTED_TRANSFER_TRANSITIONS: Record<
  TransferStatus,
  ReadonlyArray<{
    nextStatus: TransferStatus;
    allowedActors: ReadonlyArray<TransferActorRole>;
    stockEffect: string;
  }>
> = {
  REQUESTED: [
    {
      nextStatus: 'APPROVED',
      allowedActors: ['fulfilling_pharmacy'],
      stockEffect: 'Moves quantityApproved from quantityAvailable to quantityReserved at fulfilling pharmacy.',
    },
    {
      nextStatus: 'REJECTED',
      allowedActors: ['fulfilling_pharmacy'],
      stockEffect: 'None (Terminal state).',
    },
    {
      nextStatus: 'CANCELLED',
      allowedActors: ['requesting_pharmacy', 'network_admin'],
      stockEffect: 'None; request withdrawn before approval (Terminal state).',
    },
  ],
  APPROVED: [
    {
      nextStatus: 'DISPATCHED',
      allowedActors: ['fulfilling_pharmacy'],
      stockEffect: 'Deducts quantityApproved from quantityReserved at fulfilling pharmacy.',
    },
    {
      nextStatus: 'CANCELLED',
      allowedActors: ['requesting_pharmacy', 'fulfilling_pharmacy', 'network_admin'],
      stockEffect: 'Releases quantityApproved from quantityReserved back to quantityAvailable at fulfilling pharmacy (Terminal state).',
    },
  ],
  DISPATCHED: [
    {
      nextStatus: 'RECEIVED',
      allowedActors: ['requesting_pharmacy'],
      stockEffect: 'Settles reserved stock at supplying pharmacy and credits receivedQuantity to requesting pharmacy (Terminal state).',
    },
  ],
  REJECTED: [],
  RECEIVED: [],
  CANCELLED: [],
};

export interface TransferRequest {
  id: string; // UUID
  transferCode: string; // Human-readable, e.g., "TR-2026-9481"
  requestingPharmacyId: string;
  requestingPharmacyName: string;
  fulfillingPharmacyId: string;
  fulfillingPharmacyName: string;
  medicineId: string;
  medicineName: string;
  quantityRequested: number; // Integer > 0
  quantityApproved: number | null; // Integer >= 0
  status: TransferStatus;
  unitTransferPrice: number; // INR
  totalTransferValue: number; // INR
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransferHistoryEntry {
  id: number;
  transferId: string;
  previousStatus: TransferStatus | null;
  newStatus: TransferStatus;
  actorId: string | null;
  comment: string | null;
  createdAt: string;
}

// ============================================================================
// 6. DEMAND & AI INTELLIGENCE MODELS
// ============================================================================

export type SeverityLevel = 'LOW' | 'MODERATE' | 'ELEVATED' | 'CRITICAL';

/**
 * Privacy-preserving regional demand summary.
 * Contains ZERO patient PII.
 */
export interface DemandSignal {
  area: string;
  medicineId: string;
  medicineName: string;
  searchVolume: number;
  unmetDemandCount: number;
  currentLocalStock: number;
  supplyDemandRatio: number; // >= 0
  windowStart: string;
  windowEnd: string;
}

export interface ShortageEvidence {
  daysOfInventoryRemaining: number | null;
  searchSpikePercent: number; // e.g., 140 means +140%
  nearbyStockCount: number;
  sampleSize: number;
}

export interface ShortageSignal {
  id: string;
  medicineId: string;
  medicineName: string;
  area: string;
  riskScore: number; // 0.0 to 1.0
  severity: SeverityLevel;
  confidence: number; // 0.0 to 1.0
  uncertaintyNote: string | null; // e.g., "Low Data Confidence" when sampleSize is small
  evidence: ShortageEvidence;
  generatedAt: string;
}

export type RestockUrgency = 'ROUTINE' | 'ELEVATED' | 'CRITICAL';

export interface RestockRecommendation {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  recommendedReorderQuantity: number; // Integer > 0
  currentStock: number;
  safetyStockLevel: number;
  estimatedLeadDays: number;
  urgencyLevel: RestockUrgency;
  rationale: string; // Human-readable explanation
  isAcknowledged: boolean;
  generatedAt: string;
}

// Phase 8A Local Demand Intelligence Contracts
export type DemandSearchOutcome =
  | 'MATCH_FOUND'
  | 'NO_MATCH'
  | 'NO_ELIGIBLE_NEARBY_STOCK'
  | 'PARTIAL_AVAILABILITY';

export type DemandSearchSource =
  | 'MEDICINE_SEARCH'
  | 'AVAILABILITY_CHECK'
  | 'PRICE_COMPARISON';

export type DataConfidenceLevel = 'INSUFFICIENT' | 'LOW' | 'MODERATE' | 'HIGH';

export interface EligibleSupplyIndicator {
  eligibleTotalAvailable: number;
  participatingPharmaciesCount: number;
  supplyLevel: 'NONE' | 'LOW' | 'ADEQUATE';
}

export interface DemandOverviewResponse {
  area: string;
  city: string;
  reportingPeriod: {
    fromDate: string;
    toDate: string;
    granularity: 'day' | 'week';
  };
  searchVolume: number;
  unmetDemandSignals: number;
  periodOverPeriodChangePercent: number | null;
  popularMedicines: Array<{
    medicineId: string;
    medicineName: string;
    searchSignals: number;
    unmetSignals: number;
  }>;
  currentEligibleSupply: EligibleSupplyIndicator;
  demandToSupplyIndicator: number | null;
  privacy: {
    minThreshold: number;
    suppressedGroups: number;
    aggregationGranularity: 'DAY_OR_WEEK';
  };
  dataFreshness: {
    latestBucketDate: string | null;
    lastCleanupAt: string | null;
    retentionDays: number;
  };
  isSufficientData: boolean;
  confidence: DataConfidenceLevel;
  disclaimer: string;
}

export interface DemandTrendEntry {
  periodStart: string;
  granularity: 'day' | 'week';
  medicineId: string | null;
  medicineName: string | null;
  area: string;
  searchSignals: number;
  unmetSignals: number;
}

export interface AreaDemandEntry {
  area: string;
  city: string;
  pincodePrefix: string;
  searchSignals: number;
  unmetSignals: number;
  currentEligibleSupply: EligibleSupplyIndicator;
}

export interface UnmetDemandEntry {
  medicineId: string | null;
  medicineName: string | null;
  area: string;
  searchOutcome: DemandSearchOutcome;
  unmetSignals: number;
}

// Phase 9A Explainable AI Intelligence Contracts
export type ShortageRiskCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'INSUFFICIENT_DATA';
export type RestockBasis = 'SALES_AND_DEMAND_BASED' | 'DEMAND_SIGNAL_BASED';
export type DemandAvailabilityStatus =
  | 'ZERO_DEMAND'
  | 'SUPPRESSED_BELOW_THRESHOLD'
  | 'SUFFICIENT';
export type SupplyAvailabilityStatus = 'NONE' | 'AVAILABLE' | 'SUPPRESSED';

export interface AiExplanation {
  summary: string;
  whatWasIdentified: string;
  whyIdentified: string;
  influencingMetrics: Record<string, number | string | boolean | null>;
  reportingPeriod: {
    fromDate: string;
    toDate: string;
  };
  dataFreshness: {
    latestDataDate: string | null;
    isStale: boolean;
    staleReason: string | null;
  };
  confidence: DataConfidenceLevel;
  limitations: string[];
  explanationSource: 'DETERMINISTIC' | 'LLM_VERIFIED_WITH_DETERMINISTIC_GUARD';
}

export interface ShortageRadarEntry {
  medicineId: string;
  medicineName: string;
  scope: 'AREA';
  area: string;
  city: string;
  riskCategory: ShortageRiskCategory;
  riskScore: number | null;
  estimatedRiskPeriodDays: number | null;
  supportingIndicators: {
    demandAvailabilityStatus: DemandAvailabilityStatus;
    supplyAvailabilityStatus: SupplyAvailabilityStatus;
    recentDemandSignals: number | null;
    priorDemandSignals: number | null;
    demandGrowthRatePercent: number | null;
    unmetDemandSignals: number | null;
    unmetDemandRatio: number | null;
    eligibleSupplyAvailable: number | null;
    reservedStockExcluded: number | null;
    expiredBatchesExcluded: number | null;
    nearExpiryUnitsCount: number | null;
    participatingPharmaciesCount: number | null;
  };
  algorithmVersion: string;
  generatedAt: string;
  explanation: AiExplanation;
}

export interface SmartRestockEntry {
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  currentEligibleStock: number;
  reservedStockExcluded: number;
  expiredStockExcluded: number;
  reorderThreshold: number;
  suggestedRestockQuantity: number;
  estimatedCoverageDays: number | null;
  basis: RestockBasis;
  supportingMetrics: {
    demandAvailabilityStatus: DemandAvailabilityStatus;
    observedSalesUnits30d: number | null;
    areaDailyDemandRate: number | null;
    nearExpiryUnits30d: number;
    leadTimeDaysUsed: number | null;
  };
  reviewRequired: true;
  algorithmVersion: string;
  generatedAt: string;
  explanation: AiExplanation;
}

export interface DemandForecastResponse {
  medicineId: string;
  medicineName: string | null;
  area: string;
  granularity: 'day' | 'week';
  horizonPeriods: number;
  status: 'READY' | 'INSUFFICIENT_DATA';
  historicalBucketsCount: number;
  baselineAverageSignals: number | null;
  predictions: Array<{
    periodStart: string;
    predictedDemandSignals: number;
    lowerBound: number;
    upperBound: number;
  }>;
  evaluation: {
    status: 'EVALUATED' | 'INSUFFICIENT_DATA';
    modelName: string;
    baselineName: string;
    mae: number | null;
    rmse: number | null;
    mapePercent: number | null;
    baselineMae: number | null;
    baselineRmse: number | null;
    beatsBaselineOnMae: boolean | null;
    evaluatedPoints: number;
  };
  algorithmVersion: string;
  generatedAt: string;
  explanation: AiExplanation;
}

export interface SupplyDemandMatchEntry {
  medicineId: string;
  medicineName: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  packSize: string;
  requestingArea: string;
  areaDemandSignals: number;
  areaUnmetSignals: number | null;
  supplyingPharmacyId: string;
  supplyingPharmacyName: string;
  supplyingArea: string;
  supplyingCity: string;
  distanceKm: number | null;
  availabilityBand: 'ELIGIBLE_HIGH' | 'ELIGIBLE_LIMITED';
  sellingPrice: number;
  mrp: number;
  collaborationWorkflowEndpoint: '/api/v1/collaboration/transfers';
  autoCreated: false;
  algorithmVersion: string;
  generatedAt: string;
  explanation: AiExplanation;
}

// ============================================================================
// Super Admin Master Medicine Catalog Contracts
// ============================================================================

export interface AdminBrandAlias {
  id: string;
  brandName: string;
  manufacturer: string;
}

export interface AdminMedicineCatalogEntry {
  id: string;
  name: string;
  canonicalName: string;
  displayName: string;
  genericName: string;
  brand: string | null;
  category: string | null;
  therapeuticClass: string | null;
  dosageForm: DosageForm;
  strength: string;
  packSize: string;
  isPrescriptionRequired: boolean;
  storageCondition: StorageCondition;
  isActive: boolean;
  brandAliases: AdminBrandAlias[];
  brands: AdminBrandAlias[];
  inventoryCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface AdminMedicineAuditEvent {
  id: number;
  medicineId: string;
  action: 'CREATE' | 'UPDATE' | 'DEACTIVATE' | 'REACTIVATE';
  adminUserId: string;
  reason: string | null;
  changes: Record<string, unknown>;
  createdAt: string;
}

// ============================================================================
// Super Admin Platform Analytics Contracts
// ============================================================================

export interface AdminPlatformAnalyticsResponse {
  filters: {
    from: string;
    to: string;
    period: '7d' | '30d' | '90d' | 'custom';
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

// ============================================================================
// Super Admin Audit Logs Contracts
// ============================================================================

export type AdminAuditActionType =
  | 'APPROVE'
  | 'REJECT'
  | 'SUSPEND'
  | 'REACTIVATE'
  | 'ROLE_CHANGE'
  | 'CREATE'
  | 'UPDATE'
  | 'DEACTIVATE';

export type AdminAuditTargetEntityType = 'PHARMACY' | 'USER' | 'MEDICINE' | 'SETTINGS';

export interface AdminAuditLogEntry {
  id: string;
  actorId: string;
  actorEmail: string | null;
  actorName: string | null;
  action: AdminAuditActionType;
  targetEntityType: AdminAuditTargetEntityType;
  targetEntityId: string;
  targetLabel: string | null;
  reason: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface AdminAuditLogsListResponse {
  items: AdminAuditLogEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ============================================================================
// Super Admin Platform Settings Contracts
// ============================================================================

export interface AdminPlatformSettings {
  pharmacyVerification: {
    requireManualVerification: boolean;
    allowPendingPharmacyCollaboration: boolean;
  };
  platformOperations: {
    maintenanceMode: boolean;
    maintenanceMessage: string | null;
    platformStatus: 'OPERATIONAL' | 'DEGRADED' | 'MAINTENANCE';
  };
  notifications: {
    adminAlertsEnabled: boolean;
    newPharmacyRegistrationAlert: boolean;
    shortageAlertThresholdLevel: 'HIGH_ONLY' | 'MEDIUM_AND_HIGH' | 'ALL';
  };
  sessionAndAccess: {
    adminSessionTimeoutMinutes: number;
    enforceStrictAdminRbac: boolean;
    requireAuditReasonOnSensitiveActions: boolean;
  };
  updatedAt: string;
  updatedBy: string | null;
}

export interface AdminSettingsResponse {
  settings: AdminPlatformSettings;
}

// ============================================================================
// Pharmacy Operations Dashboard Contracts
// ============================================================================

export interface PharmacyDashboardResponse {
  pharmacy: {
    id: string;
    name: string;
    verificationStatus: string;
    isLicensedVerified: boolean;
    isActive: boolean;
  };
  metrics: {
    totalItems: number;
    totalActiveItems: number;
    totalUnitsAvailable: number;
    distinctMedicines: number;
    availableItems: number;
    lowStockCount: number;
    outOfStockCount: number;
    expiringSoonCount: number;
    expiredCount: number;
  };
  expiryMonitoring: {
    warningWindowDays: number;
    approachingExpiry: Array<{
      inventoryItemId: string;
      medicineId: string;
      medicineName: string;
      batchNumber: string;
      quantityAvailable: number;
      expiryDate: string;
      daysToExpiry: number;
    }>;
    expiredItems: Array<{
      inventoryItemId: string;
      medicineId: string;
      medicineName: string;
      batchNumber: string;
      quantityAvailable: number;
      expiryDate: string;
      daysToExpiry: number;
    }>;
  };
  alerts: {
    items: Array<{
      id: string;
      type: 'LOW_STOCK' | 'OUT_OF_STOCK' | 'NEAR_EXPIRY' | 'EXPIRED';
      severity: 'CRITICAL' | 'WARNING';
      inventoryItemId: string;
      medicineId: string;
      medicineName: string;
      batchNumber: string;
      quantityAvailable: number;
      reorderThreshold: number;
      expiryDate: string;
      daysToExpiry: number;
      message: string;
    }>;
    summary: {
      total: number;
      expired: number;
      nearExpiry: number;
      outOfStock: number;
      lowStock: number;
    };
  };
  recentMovements: Array<{
    id: number;
    inventoryId: string;
    pharmacyId: string;
    medicineId: string;
    medicineName?: string;
    movementType: string | null;
    deltaQuantity: number;
    previousQuantity: number | null;
    resultingQuantity: number;
    reason: string;
    actorId: string | null;
    notes: string | null;
    createdAt: string;
  }>;
}
