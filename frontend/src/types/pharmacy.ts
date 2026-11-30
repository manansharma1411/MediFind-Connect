import type { StockStatus, MedicineForm } from "./medicine.ts";

export type EffectiveInventoryStatus = StockStatus | "EXPIRED";

export type StockAdjustmentReason =
  | "INITIAL_STOCK"
  | "SALE"
  | "SALE_RETURN"
  | "STOCK_AUDIT"
  | "EXPIRY_DISPOSAL";

export type StockAdjustmentMode = "add" | "remove" | "correct";

export type PharmacyUserRole =
  | "pharmacy_staff"
  | "pharmacy_admin"
  | "network_admin"
  | "owner"
  | "manager"
  | "dispenser";

export interface PharmacySession {
  accessToken: string;
  userId: string;
  email: string;
  displayName: string;
  role: PharmacyUserRole;
  pharmacyId: string;
  pharmacyName: string;
  verificationStatus?: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  isLicensedVerified?: boolean;
  isPreviewSession?: boolean;
}

export interface PharmacyInventoryItem {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  brandName: string;
  strength: string;
  form: MedicineForm;
  packSize: string;
  batchNumber: string | null;
  expiryDate: string;
  quantityAvailable: number;
  quantityReserved: number;
  mrp: number;
  sellingPrice: number;
  reorderThreshold: number;
  status: StockStatus;
  updatedAt: string;
}

export interface StockMovementRecord {
  id: string;
  pharmacyId: string;
  medicineId: string;
  medicineName: string;
  movementType: "INWARD" | "OUTWARD" | "ADJUSTMENT" | "DISPOSAL";
  quantityChanged: number;
  previousQuantity: number;
  newQuantity: number;
  reason: StockAdjustmentReason;
  notes: string | null;
  actorName: string;
  createdAt: string;
}

export type PharmacyAlertType =
  | "LOW_STOCK"
  | "OUT_OF_STOCK"
  | "NEAR_EXPIRY"
  | "EXPIRED";

export type PharmacyAlertSeverity = "CRITICAL" | "WARNING";

export interface PharmacyAlertSummary {
  total: number;
  expired: number;
  nearExpiry: number;
  outOfStock: number;
  lowStock: number;
}

export interface PharmacyAlertItem {
  id: string;
  type: PharmacyAlertType;
  severity?: PharmacyAlertSeverity | string;
  inventoryItemId: string;
  medicineId: string;
  medicineName: string;
  batchNumber?: string;
  quantityAvailable?: number;
  reorderThreshold?: number;
  expiryDate?: string;
  daysToExpiry?: number;
  message?: string;
  detail: string;
  createdAt: string;
}

export interface PharmacyDashboardVerificationInfo {
  id: string;
  name: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED" | string;
  isLicensedVerified: boolean;
  isActive: boolean;
}

export interface PharmacyDashboardExpiryItem {
  inventoryItemId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  quantityAvailable: number;
  expiryDate: string;
  daysToExpiry: number;
  isExpired?: boolean;
}

export interface BackendPharmacyDashboardDto {
  pharmacy: PharmacyDashboardVerificationInfo;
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
    approachingExpiry: PharmacyDashboardExpiryItem[];
    expiredItems: PharmacyDashboardExpiryItem[];
  };
  alerts: {
    items: Array<{
      id: string;
      type: PharmacyAlertType;
      severity: "CRITICAL" | "WARNING";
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
    id: number | string;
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

export interface PharmacyDashboardData {
  pharmacy?: PharmacyDashboardVerificationInfo;
  totalItems: number;
  totalActiveItems?: number;
  totalUnitsAvailable?: number;
  distinctMedicines?: number;
  lowStockCount: number;
  outOfStockCount: number;
  expiringSoonCount?: number;
  expiredCount?: number;
  expiringCount: number;
  warningWindowDays?: number;
  statusDistribution: {
    inStock: number;
    lowStock: number;
    outOfStock: number;
    expired: number;
  };
  recentActivity: StockMovementRecord[];
  lowStockItems: PharmacyInventoryItem[];
  expiringItems: PharmacyInventoryItem[];
  approachingExpiryItems?: PharmacyDashboardExpiryItem[];
  expiredExpiryItems?: PharmacyDashboardExpiryItem[];
}

export interface PharmacyOperatingHours {
  is24x7: boolean;
  weekdays: string;
  saturday: string;
  sunday: string;
}

export interface BackendOperatingHourEntry {
  dayOfWeek: number;
  openTime: string | null;
  closeTime: string | null;
  isClosed: boolean;
  timezone?: string;
}

export interface BackendPharmacyProfileRecord {
  id: string;
  ownerUserId?: string | null;
  name: string;
  licenseNumber?: string | null;
  isLicensedVerified?: boolean;
  verificationStatus?: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED" | string;
  phone: string;
  email?: string | null;
  isActive?: boolean;
  is24x7?: boolean;
  location?: {
    address?: string;
    area?: string;
    city?: string;
    state?: string;
    pincode?: string;
    lat?: number | null;
    lng?: number | null;
  } | null;
  operatingHours?: BackendOperatingHourEntry[] | null;
  updatedAt?: string;
}

export interface UpdatePharmacyProfilePayload {
  name?: string;
  phone?: string;
  email?: string | null;
  licenseNumber?: string | null;
  is24x7?: boolean;
  location?: {
    address?: string;
    area?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };
  operatingHours?: BackendOperatingHourEntry[];
}

export interface PharmacyProfileData {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  address: string;
  area: string;
  city: string;
  state: string;
  pincode: string;
  licenseNumber: string;
  isLicensedVerified?: boolean;
  isActive?: boolean;
  verificationStatus: "VERIFIED" | "PENDING" | "REJECTED" | "SUSPENDED";
  operatingHours: PharmacyOperatingHours;
  updatedAt: string;
}
