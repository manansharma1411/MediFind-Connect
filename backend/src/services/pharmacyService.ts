import {
  AddInventoryItemInput,
  AdjustInventoryInput,
  InventoryMovementRecord,
  IPharmacyRepository,
  OperatingHourEntry,
  PharmacyProfileRecord,
  PharmacyStaffMembership,
  PharmacyStaffRole,
  PrivateInventoryItemRecord,
  PublicPharmacyDirectoryRecord,
  RegisterPharmacyInput,
  UpdateInventoryItemInput,
  UpdatePharmacyProfileInput,
} from '../repositories/pharmacyRepository.js';
import { AppError } from '../types/index.js';
import { calculateDistanceKm, getIndianTimeParts } from './medicineService.js';
import {
  IAuthAdminService,
  supabaseAuthAdminService,
} from './authAdminService.js';
import {
  AdminRoleChecker,
  AuthenticatedUser,
  checkDatabaseAdminRole,
  isAdministratorUser,
} from '../middleware/auth.js';
import { logger } from '../utils/logger.js';

export interface PharmacyRegistrationResultDto {
  pharmacyId: string;
  status: 'PENDING_VERIFICATION' | 'VERIFIED';
  verificationStatus: string;
  isLicensedVerified: boolean;
  name: string;
  area: string;
  city: string;
  pincode: string;
  is24x7: boolean;
}

export interface SelfRegisterPharmacyInput {
  name: string;
  phone: string;
  email: string;
  password?: string;
  licenseNumber: string;
  is24x7: boolean;
  tier: 'standard' | 'hub' | 'hospital_attached';
  address?: string;
  area?: string;
  city?: string;
  state?: string;
  pincode?: string;
  lat?: number;
  lng?: number;
  location?: {
    address: string;
    area: string;
    city: string;
    state: string;
    pincode: string;
    lat: number;
    lng: number;
  };
  operatingHours?: OperatingHourEntry[];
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

export interface ExpiryMonitorEntry {
  inventoryItemId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  quantityAvailable: number;
  expiryDate: string;
  daysToExpiry: number;
}

export interface PharmacyDashboardDto {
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
    approachingExpiry: ExpiryMonitorEntry[];
    expiredItems: ExpiryMonitorEntry[];
  };
  alerts: {
    items: PharmacyAlert[];
    summary: {
      total: number;
      expired: number;
      nearExpiry: number;
      outOfStock: number;
      lowStock: number;
    };
  };
  recentMovements: InventoryMovementRecord[];
}

function daysBetweenIst(fromDateStr: string, toDateStr: string): number {
  const from = Date.parse(`${fromDateStr}T00:00:00Z`);
  const to = Date.parse(`${toDateStr}T00:00:00Z`);
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export class PharmacyService {
  private readonly registrationIdempotencyCache = new Map<string, PharmacyRegistrationResultDto>();

  constructor(
    private readonly repository: IPharmacyRepository,
    private readonly authAdmin: IAuthAdminService = supabaseAuthAdminService
  ) {}

  async listPublicPharmacies(query: {
    search?: string;
    q?: string;
    city?: string;
    area?: string;
    pincode?: string;
    is24x7?: boolean;
    lat?: number;
    lng?: number;
    radiusKm: number;
    page: number;
    limit: number;
  }) {
    const records: PublicPharmacyDirectoryRecord[] = this.repository.listPublicPharmacies
      ? await this.repository.listPublicPharmacies()
      : [];

    const searchTerm = (query.search || query.q || '').trim().toLowerCase();
    const cityFilter = query.city?.trim().toLowerCase();
    const areaFilter = query.area?.trim().toLowerCase();
    const hasCoords = query.lat !== undefined && query.lng !== undefined;

    type PublicDirectoryItem = Omit<PublicPharmacyDirectoryRecord, 'isActive' | 'isDemo'> & {
      distanceKm?: number;
    };

    const eligibleAndFiltered: PublicDirectoryItem[] = [];

    for (const p of records) {
      // Defense-in-depth eligibility check
      if (
        p.verificationStatus !== 'VERIFIED' ||
        !p.isLicensedVerified ||
        !p.isActive ||
        p.isDemo
      ) {
        continue;
      }

      if (cityFilter && p.city.trim().toLowerCase() !== cityFilter) continue;
      if (areaFilter && !p.area.toLowerCase().includes(areaFilter)) continue;
      if (query.pincode && p.pincode !== query.pincode) continue;
      if (query.is24x7 !== undefined && p.is24x7 !== query.is24x7) continue;

      if (searchTerm) {
        const matches =
          p.name.toLowerCase().includes(searchTerm) ||
          p.address.toLowerCase().includes(searchTerm) ||
          p.area.toLowerCase().includes(searchTerm) ||
          p.city.toLowerCase().includes(searchTerm) ||
          p.pincode.includes(searchTerm);
        if (!matches) continue;
      }

      let distanceKm: number | undefined;
      if (hasCoords) {
        if (p.lat === null || p.lng === null) {
          continue; // Safely exclude pharmacies without coordinates when radius search is requested
        }
        distanceKm = calculateDistanceKm(query.lat!, query.lng!, p.lat, p.lng);
        if (distanceKm > query.radiusKm) {
          continue;
        }
      }

      // Project ONLY public-safe fields (exclude internal flags/IDs)
      const { isActive: _a, isDemo: _d, ...publicSafe } = p;
      eligibleAndFiltered.push({
        ...publicSafe,
        ...(distanceKm !== undefined ? { distanceKm } : {}),
      });
    }

    if (hasCoords) {
      eligibleAndFiltered.sort(
        (a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0) || a.name.localeCompare(b.name)
      );
    } else {
      eligibleAndFiltered.sort((a, b) => a.name.localeCompare(b.name));
    }

    const total = eligibleAndFiltered.length;
    const totalPages = total > 0 ? Math.ceil(total / query.limit) : 0;
    const start = (query.page - 1) * query.limit;

    return {
      items: eligibleAndFiltered.slice(start, start + query.limit),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async resolveAuthorizedPharmacy(userId: string): Promise<PharmacyProfileRecord> {
    const pharmacy = await this.repository.findPharmacyByUserId(userId);
    if (!pharmacy) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'No authorized pharmacy profile found for this user. Please register a pharmacy first.'
      );
    }
    return pharmacy;
  }

  async registerPharmacy(
    userId: string,
    input: RegisterPharmacyInput
  ): Promise<PharmacyProfileRecord> {
    return this.repository.createPharmacyForUser(userId, input);
  }

  /**
   * Canonical pharmacy registration workflow:
   * - Supports self-service signup (creates Supabase Auth owner + Postgres pharmacy atomically with compensation rollback)
   * - Supports authenticated owner registration (associates with authenticated user only)
   * - Enforces PENDING verification status until license review completes
   */
  async selfRegisterPharmacy(
    input: SelfRegisterPharmacyInput,
    options?: {
      authenticatedUserId?: string;
      idempotencyKey?: string;
    }
  ): Promise<PharmacyRegistrationResultDto> {
    const idempKey = options?.idempotencyKey
      ? `${options.authenticatedUserId ?? input.email.toLowerCase()}:${options.idempotencyKey}`
      : null;

    if (idempKey && this.registrationIdempotencyCache.has(idempKey)) {
      return this.registrationIdempotencyCache.get(idempKey)!;
    }

    const location = input.location ?? {
      address: input.address!,
      area: input.area!,
      city: input.city!,
      state: input.state!,
      pincode: input.pincode!,
      lat: input.lat ?? 0,
      lng: input.lng ?? 0,
    };

    let ownerUserId = options?.authenticatedUserId;
    let createdAuthUserId: string | null = null;

    if (!ownerUserId) {
      if (!input.password || input.password.length < 8) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'A manager password of at least 8 characters is required.'
        );
      }
      const created = await this.authAdmin.createOwnerAccount({
        email: input.email.toLowerCase(),
        password: input.password,
      });
      ownerUserId = created.userId;
      createdAuthUserId = created.userId;
    }

    try {
      const pharmacy = await this.repository.createPharmacyForUser(ownerUserId, {
        name: input.name,
        phone: input.phone,
        email: input.email.toLowerCase(),
        licenseNumber: input.licenseNumber.trim().toUpperCase(),
        is24x7: input.is24x7,
        tier: input.tier,
        location,
      });

      if (input.operatingHours && input.operatingHours.length > 0) {
        await this.repository.upsertOperatingHours(pharmacy.id, input.operatingHours);
      }

      const result: PharmacyRegistrationResultDto = {
        pharmacyId: pharmacy.id,
        status: pharmacy.isLicensedVerified ? 'VERIFIED' : 'PENDING_VERIFICATION',
        verificationStatus: pharmacy.verificationStatus ?? 'PENDING',
        isLicensedVerified: Boolean(pharmacy.isLicensedVerified),
        name: pharmacy.name,
        area: pharmacy.location?.area ?? location.area,
        city: pharmacy.location?.city ?? location.city,
        pincode: pharmacy.location?.pincode ?? location.pincode,
        is24x7: pharmacy.is24x7,
      };

      if (idempKey) {
        this.registrationIdempotencyCache.set(idempKey, result);
      }
      return result;
    } catch (err) {
      // Saga compensation: if Auth user was created in this request, delete it so no orphan remains
      if (createdAuthUserId) {
        try {
          await this.authAdmin.deleteOwnerAccount(createdAuthUserId);
        } catch (rollbackErr) {
          logger.error(
            'Failed to roll back Supabase Auth user after pharmacy creation failure',
            rollbackErr instanceof Error ? rollbackErr : new Error(String(rollbackErr))
          );
        }
      }
      throw err;
    }
  }

  async getMyProfile(userId: string): Promise<PharmacyProfileRecord> {
    return this.resolveAuthorizedPharmacy(userId);
  }

  async updateMyProfile(
    userId: string,
    input: UpdatePharmacyProfileInput
  ): Promise<PharmacyProfileRecord> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    return this.repository.updatePharmacyProfile(pharmacy.id, input);
  }

  async getMyOperatingHours(userId: string): Promise<OperatingHourEntry[]> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    return this.repository.getOperatingHours(pharmacy.id);
  }

  async updateMyOperatingHours(
    userId: string,
    hours: OperatingHourEntry[]
  ): Promise<OperatingHourEntry[]> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    return this.repository.upsertOperatingHours(pharmacy.id, hours);
  }

  private async resolveMembershipForProfile(
    pharmacyId: string,
    userId: string,
    allowedRoles: PharmacyStaffRole[]
  ): Promise<PharmacyProfileRecord> {
    const pharmacy = this.repository.findPharmacyById
      ? await this.repository.findPharmacyById(pharmacyId)
      : await this.repository.findPharmacyByUserId(userId);

    if (!pharmacy || pharmacy.id !== pharmacyId) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Pharmacy ${pharmacyId} not found.`);
    }

    let membership: PharmacyStaffMembership | null = null;
    if (this.repository.findStaffMembership) {
      membership = await this.repository.findStaffMembership(pharmacyId, userId);
    } else if (pharmacy.ownerUserId === userId) {
      membership = {
        pharmacyId,
        userId,
        staffRole: 'owner',
        isActive: true,
      };
    }

    if (!membership || !membership.isActive) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Active pharmacy staff membership for the requested pharmacy is required.'
      );
    }

    if (!allowedRoles.includes(membership.staffRole)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        `Staff role '${membership.staffRole}' does not have permission for this operation.`
      );
    }

    return pharmacy;
  }

  async getProfileById(pharmacyId: string, userId: string) {
    const pharmacy = await this.resolveMembershipForProfile(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    const operatingHours = await this.repository.getOperatingHours(pharmacy.id);
    return {
      pharmacy: {
        ...pharmacy,
        address: pharmacy.location,
        operatingHours,
      },
    };
  }

  async updateProfileById(
    pharmacyId: string,
    userId: string,
    input: UpdatePharmacyProfileInput & { operatingHours?: OperatingHourEntry[] }
  ) {
    await this.resolveMembershipForProfile(pharmacyId, userId, ['owner', 'manager']);

    const { operatingHours, ...profilePatch } = input;
    const hasProfilePatch = Object.keys(profilePatch).length > 0;
    const updatedPharmacy = hasProfilePatch
      ? await this.repository.updatePharmacyProfile(pharmacyId, profilePatch)
      : await this.resolveMembershipForProfile(pharmacyId, userId, ['owner', 'manager']);

    const updatedHours = operatingHours
      ? await this.repository.upsertOperatingHours(pharmacyId, operatingHours)
      : await this.repository.getOperatingHours(pharmacyId);

    return {
      pharmacy: {
        ...updatedPharmacy,
        address: updatedPharmacy.location,
        operatingHours: updatedHours,
      },
    };
  }

  private buildAlertsFromItems(
    items: PrivateInventoryItemRecord[],
    todayIst: string,
    nearExpiryDays = 30
  ): {
    alerts: PharmacyAlert[];
    summary: {
      total: number;
      expired: number;
      nearExpiry: number;
      outOfStock: number;
      lowStock: number;
    };
  } {
    const alerts: PharmacyAlert[] = [];

    for (const item of items) {
      const daysToExpiry = daysBetweenIst(todayIst, item.expiryDate);

      if (daysToExpiry <= 0) {
        alerts.push({
          id: `expired-${item.id}`,
          type: 'EXPIRED',
          severity: 'CRITICAL',
          inventoryItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          quantityAvailable: item.quantityAvailable,
          reorderThreshold: item.reorderThreshold,
          expiryDate: item.expiryDate,
          daysToExpiry,
          message: `Batch ${item.batchNumber} expired on ${item.expiryDate}. Remove from sellable stock immediately.`,
        });
        continue;
      }

      if (daysToExpiry <= nearExpiryDays) {
        alerts.push({
          id: `near-expiry-${item.id}`,
          type: 'NEAR_EXPIRY',
          severity: daysToExpiry <= 7 ? 'CRITICAL' : 'WARNING',
          inventoryItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          quantityAvailable: item.quantityAvailable,
          reorderThreshold: item.reorderThreshold,
          expiryDate: item.expiryDate,
          daysToExpiry,
          message: `Batch ${item.batchNumber} expires in ${daysToExpiry} day(s) (${item.expiryDate}).`,
        });
      }

      if (item.quantityAvailable <= 0) {
        alerts.push({
          id: `out-of-stock-${item.id}`,
          type: 'OUT_OF_STOCK',
          severity: 'CRITICAL',
          inventoryItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          quantityAvailable: item.quantityAvailable,
          reorderThreshold: item.reorderThreshold,
          expiryDate: item.expiryDate,
          daysToExpiry,
          message: `${item.medicineName} (Batch ${item.batchNumber}) is out of available stock.`,
        });
      } else if (item.quantityAvailable <= item.reorderThreshold) {
        alerts.push({
          id: `low-stock-${item.id}`,
          type: 'LOW_STOCK',
          severity: 'WARNING',
          inventoryItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          quantityAvailable: item.quantityAvailable,
          reorderThreshold: item.reorderThreshold,
          expiryDate: item.expiryDate,
          daysToExpiry,
          message: `${item.medicineName} is low on stock (${item.quantityAvailable} <= threshold ${item.reorderThreshold}).`,
        });
      }
    }

    const summary = {
      total: alerts.length,
      expired: alerts.filter((a) => a.type === 'EXPIRED').length,
      nearExpiry: alerts.filter((a) => a.type === 'NEAR_EXPIRY').length,
      outOfStock: alerts.filter((a) => a.type === 'OUT_OF_STOCK').length,
      lowStock: alerts.filter((a) => a.type === 'LOW_STOCK').length,
    };

    return { alerts, summary };
  }

  private async buildDashboardForPharmacy(
    pharmacy: PharmacyProfileRecord,
    now: Date = new Date(),
    nearExpiryDays = 30
  ): Promise<PharmacyDashboardDto> {
    const items = await this.repository.listAllInventory(pharmacy.id);
    const recentMovements = await this.repository.getRecentMovements(pharmacy.id, 10);
    const { dateStr: todayIst } = getIndianTimeParts(now);

    let totalActiveItems = 0;
    let totalUnitsAvailable = 0;
    let availableItems = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;
    const distinctMedicineIds = new Set<string>();
    const approachingExpiry: ExpiryMonitorEntry[] = [];
    const expiredItems: ExpiryMonitorEntry[] = [];

    for (const item of items) {
      distinctMedicineIds.add(item.medicineId);
      const daysLeft = daysBetweenIst(todayIst, item.expiryDate);
      const isExpired = daysLeft <= 0;

      if (isExpired) {
        expiredCount++;
        expiredItems.push({
          inventoryItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          quantityAvailable: item.quantityAvailable,
          expiryDate: item.expiryDate,
          daysToExpiry: daysLeft,
        });
        continue; // Expired inventory is NOT active sellable stock
      }

      totalActiveItems++;
      totalUnitsAvailable += item.quantityAvailable;

      if (item.status === 'OUT_OF_STOCK') {
        outOfStockCount++;
      } else if (item.status === 'LOW_STOCK') {
        lowStockCount++;
      } else {
        availableItems++;
      }

      if (daysLeft <= nearExpiryDays) {
        expiringSoonCount++;
        approachingExpiry.push({
          inventoryItemId: item.id,
          medicineId: item.medicineId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          quantityAvailable: item.quantityAvailable,
          expiryDate: item.expiryDate,
          daysToExpiry: daysLeft,
        });
      }
    }

    const alertData = this.buildAlertsFromItems(items, todayIst, nearExpiryDays);

    return {
      pharmacy: {
        id: pharmacy.id,
        name: pharmacy.name,
        verificationStatus: pharmacy.verificationStatus,
        isLicensedVerified: pharmacy.isLicensedVerified,
        isActive: pharmacy.isActive,
      },
      metrics: {
        totalItems: items.length,
        totalActiveItems,
        totalUnitsAvailable,
        distinctMedicines: distinctMedicineIds.size,
        availableItems,
        lowStockCount,
        outOfStockCount,
        expiringSoonCount,
        expiredCount,
      },
      expiryMonitoring: {
        warningWindowDays: nearExpiryDays,
        approachingExpiry,
        expiredItems,
      },
      alerts: {
        items: alertData.alerts,
        summary: alertData.summary,
      },
      recentMovements,
    };
  }

  async getDashboard(userId: string, now: Date = new Date()): Promise<PharmacyDashboardDto> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    return this.buildDashboardForPharmacy(pharmacy, now);
  }

  async getDashboardById(
    pharmacyId: string,
    user: AuthenticatedUser,
    adminRoleChecker: AdminRoleChecker = checkDatabaseAdminRole,
    now: Date = new Date()
  ): Promise<PharmacyDashboardDto> {
    let isAdmin = isAdministratorUser(user);
    if (!isAdmin) {
      try {
        const dbRole = await adminRoleChecker(user.id);
        isAdmin = Boolean(
          dbRole && (dbRole === 'super_admin' || dbRole === 'network_admin' || dbRole === 'admin')
        );
      } catch {
        isAdmin = false;
      }
    }

    if (isAdmin) {
      const target = this.repository.findPharmacyById
        ? await this.repository.findPharmacyById(pharmacyId)
        : null;
      if (!target) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', `Pharmacy ${pharmacyId} not found.`);
      }
      return this.buildDashboardForPharmacy(target, now);
    }

    const userPharmacy = await this.repository.findPharmacyByUserId(user.id);
    if (!userPharmacy || userPharmacy.id !== pharmacyId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not authorized to access this pharmacy dashboard.'
      );
    }

    return this.buildDashboardForPharmacy(userPharmacy, now);
  }

  async resolveAuthorizedPharmacyById(
    pharmacyId: string,
    userId: string,
    allowedRoles: PharmacyStaffRole[] = ['owner', 'manager', 'dispenser']
  ): Promise<{ pharmacy: PharmacyProfileRecord; membership: PharmacyStaffMembership }> {
    let membership: PharmacyStaffMembership | null = null;
    if (this.repository.findStaffMembership) {
      membership = await this.repository.findStaffMembership(pharmacyId, userId);
    } else {
      const owned = await this.repository.findPharmacyByUserId(userId);
      if (owned && owned.id === pharmacyId) {
        membership = {
          pharmacyId,
          userId,
          staffRole: 'owner',
          isActive: true,
        };
      }
    }

    if (!membership || !membership.isActive) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Active pharmacy staff membership for the requested pharmacy is required.'
      );
    }

    if (!allowedRoles.includes(membership.staffRole)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        `Staff role '${membership.staffRole}' does not have permission for this operation.`
      );
    }

    const pharmacy = this.repository.findPharmacyById
      ? await this.repository.findPharmacyById(pharmacyId)
      : await this.repository.findPharmacyByUserId(userId);

    if (!pharmacy || pharmacy.id !== pharmacyId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Requested pharmacy is unavailable for staff access.'
      );
    }

    if (
      !pharmacy.isActive ||
      pharmacy.verificationStatus === 'REJECTED' ||
      pharmacy.verificationStatus === 'SUSPENDED'
    ) {
      throw new AppError(
        403,
        'PHARMACY_NOT_ACTIVE',
        `Inventory access is blocked because pharmacy status is ${pharmacy.verificationStatus}.`
      );
    }

    return { pharmacy, membership };
  }

  private async listInventoryForPharmacy(
    pharmacyId: string,
    query: {
      q: string;
      status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'ALL';
      expiry: 'ALL' | 'NEAR_EXPIRY' | 'EXPIRED' | 'VALID';
      sortBy: 'updated_desc' | 'quantity_asc' | 'expiry_asc' | 'name_asc';
      page: number;
      limit: number;
    },
    now: Date = new Date()
  ) {
    const allItems = await this.repository.listAllInventory(pharmacyId);
    const { dateStr: todayIst } = getIndianTimeParts(now);
    const searchLower = query.q.trim().toLowerCase();

    const filtered = allItems
      .map((item) => {
        const daysLeft = daysBetweenIst(todayIst, item.expiryDate);
        return {
          ...item,
          isExpired: daysLeft <= 0,
        };
      })
      .filter((item) => {
        if (searchLower) {
          const matchesSearch =
            item.medicineName.toLowerCase().includes(searchLower) ||
            item.genericName.toLowerCase().includes(searchLower) ||
            item.batchNumber.toLowerCase().includes(searchLower) ||
            item.brands.some((b) => b.toLowerCase().includes(searchLower));
          if (!matchesSearch) return false;
        }

        if (query.status !== 'ALL' && item.status !== query.status) {
          return false;
        }

        const daysLeft = daysBetweenIst(todayIst, item.expiryDate);
        if (query.expiry === 'EXPIRED' && daysLeft > 0) return false;
        if (query.expiry === 'VALID' && daysLeft <= 0) return false;
        if (query.expiry === 'NEAR_EXPIRY' && (daysLeft <= 0 || daysLeft > 30)) return false;

        return true;
      });

    filtered.sort((a, b) => {
      switch (query.sortBy) {
        case 'quantity_asc':
          return a.quantityAvailable - b.quantityAvailable;
        case 'expiry_asc':
          return a.expiryDate.localeCompare(b.expiryDate);
        case 'name_asc':
          return a.medicineName.localeCompare(b.medicineName);
        case 'updated_desc':
        default:
          return b.updatedAt.localeCompare(a.updatedAt);
      }
    });

    const total = filtered.length;
    const totalPages = total > 0 ? Math.ceil(total / query.limit) : 0;
    const start = (query.page - 1) * query.limit;
    const items = filtered.slice(start, start + query.limit);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async listInventory(
    userId: string,
    query: {
      q: string;
      status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'ALL';
      expiry: 'ALL' | 'NEAR_EXPIRY' | 'EXPIRED' | 'VALID';
      sortBy: 'updated_desc' | 'quantity_asc' | 'expiry_asc' | 'name_asc';
      page: number;
      limit: number;
    },
    now: Date = new Date()
  ) {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    return this.listInventoryForPharmacy(pharmacy.id, query, now);
  }

  async listInventoryByPharmacyId(
    pharmacyId: string,
    userId: string,
    query: {
      q: string;
      status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'ALL';
      expiry: 'ALL' | 'NEAR_EXPIRY' | 'EXPIRED' | 'VALID';
      sortBy: 'updated_desc' | 'quantity_asc' | 'expiry_asc' | 'name_asc';
      page: number;
      limit: number;
    },
    now: Date = new Date()
  ) {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    return this.listInventoryForPharmacy(pharmacy.id, query, now);
  }

  async addInventoryItemByPharmacyId(
    pharmacyId: string,
    userId: string,
    input: AddInventoryItemInput,
    now: Date = new Date()
  ): Promise<PrivateInventoryItemRecord> {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
    ]);
    const { dateStr: todayIst } = getIndianTimeParts(now);
    if (input.expiryDate <= todayIst) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Cannot add already-expired medicine batch to active inventory.'
      );
    }
    return this.repository.addInventoryItem(pharmacy.id, userId, input);
  }

  async getInventoryItemByPharmacyId(
    pharmacyId: string,
    userId: string,
    itemId: string
  ): Promise<PrivateInventoryItemRecord> {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    const item = await this.repository.getInventoryItem(pharmacy.id, itemId);
    if (!item) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `Inventory item ${itemId} was not found for this pharmacy.`
      );
    }
    return item;
  }

  async updateInventoryItemByPharmacyId(
    pharmacyId: string,
    userId: string,
    itemId: string,
    input: UpdateInventoryItemInput,
    now: Date = new Date()
  ): Promise<PrivateInventoryItemRecord> {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
    ]);
    const { dateStr: todayIst } = getIndianTimeParts(now);
    if (input.expiryDate !== undefined && input.expiryDate <= todayIst) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Expiry date must be in the future for sellable inventory.'
      );
    }
    return this.repository.updateInventoryItem(pharmacy.id, itemId, input);
  }

  async adjustInventoryByPharmacyId(
    pharmacyId: string,
    userId: string,
    itemId: string,
    input: AdjustInventoryInput
  ) {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    return this.repository.adjustInventoryAtomic(pharmacy.id, itemId, userId, input);
  }

  async getInventoryItemHistoryByPharmacyId(
    pharmacyId: string,
    userId: string,
    itemId: string
  ): Promise<InventoryMovementRecord[]> {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    const item = await this.repository.getInventoryItem(pharmacy.id, itemId);
    if (!item) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `Inventory item ${itemId} was not found for this pharmacy.`
      );
    }
    return this.repository.getItemHistory(pharmacy.id, itemId);
  }

  private filterAndPaginateHistory(
    records: InventoryMovementRecord[],
    query: {
      q: string;
      movementType: string;
      reason: string;
      medicineId?: string;
      from?: string;
      to?: string;
      sortOrder: 'asc' | 'desc';
      page: number;
      limit: number;
    }
  ) {
    const searchLower = query.q.trim().toLowerCase();

    const filtered = records.filter((r) => {
      if (query.movementType !== 'ALL' && r.movementType !== query.movementType) {
        return false;
      }
      if (query.reason !== 'ALL' && r.reason !== query.reason) {
        return false;
      }
      if (query.medicineId && r.medicineId !== query.medicineId) {
        return false;
      }
      const dateStr = r.createdAt.slice(0, 10);
      if (query.from && dateStr < query.from) {
        return false;
      }
      if (query.to && dateStr > query.to) {
        return false;
      }
      if (searchLower) {
        const matchMed = (r.medicineName ?? '').toLowerCase().includes(searchLower);
        const matchNotes = (r.notes ?? '').toLowerCase().includes(searchLower);
        const matchReason = r.reason.toLowerCase().includes(searchLower);
        if (!matchMed && !matchNotes && !matchReason) {
          return false;
        }
      }
      return true;
    });

    filtered.sort((a, b) =>
      query.sortOrder === 'asc'
        ? a.createdAt.localeCompare(b.createdAt) || a.id - b.id
        : b.createdAt.localeCompare(a.createdAt) || b.id - a.id
    );

    const total = filtered.length;
    const totalPages = total > 0 ? Math.ceil(total / query.limit) : 0;
    const start = (query.page - 1) * query.limit;

    return {
      items: filtered.slice(start, start + query.limit),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async getPharmacyHistory(
    userId: string,
    query: {
      q: string;
      movementType: string;
      reason: string;
      medicineId?: string;
      from?: string;
      to?: string;
      sortOrder: 'asc' | 'desc';
      page: number;
      limit: number;
    }
  ) {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    const records = this.repository.getPharmacyHistory
      ? await this.repository.getPharmacyHistory(pharmacy.id, 500)
      : await this.repository.getRecentMovements(pharmacy.id, 500);
    return this.filterAndPaginateHistory(records, query);
  }

  async getPharmacyHistoryById(
    pharmacyId: string,
    userId: string,
    query: {
      q: string;
      movementType: string;
      reason: string;
      medicineId?: string;
      from?: string;
      to?: string;
      sortOrder: 'asc' | 'desc';
      page: number;
      limit: number;
    }
  ) {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    const records = this.repository.getPharmacyHistory
      ? await this.repository.getPharmacyHistory(pharmacy.id, 500)
      : await this.repository.getRecentMovements(pharmacy.id, 500);
    return this.filterAndPaginateHistory(records, query);
  }

  async addInventoryItem(
    userId: string,
    input: AddInventoryItemInput,
    now: Date = new Date()
  ): Promise<PrivateInventoryItemRecord> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    const { dateStr: todayIst } = getIndianTimeParts(now);

    if (input.expiryDate <= todayIst) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Cannot add already-expired medicine batch to active inventory.'
      );
    }

    return this.repository.addInventoryItem(pharmacy.id, userId, input);
  }

  async getInventoryItem(userId: string, itemId: string): Promise<PrivateInventoryItemRecord> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    const item = await this.repository.getInventoryItem(pharmacy.id, itemId);
    if (!item) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `Inventory item ${itemId} was not found for your pharmacy.`
      );
    }
    return item;
  }

  async updateInventoryItem(
    userId: string,
    itemId: string,
    input: UpdateInventoryItemInput,
    now: Date = new Date()
  ): Promise<PrivateInventoryItemRecord> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    const { dateStr: todayIst } = getIndianTimeParts(now);

    if (input.expiryDate !== undefined && input.expiryDate <= todayIst) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Expiry date must be in the future for sellable inventory.'
      );
    }

    return this.repository.updateInventoryItem(pharmacy.id, itemId, input);
  }

  async adjustInventory(
    userId: string,
    itemId: string,
    input: AdjustInventoryInput
  ) {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    return this.repository.adjustInventoryAtomic(pharmacy.id, itemId, userId, input);
  }

  async getInventoryItemHistory(
    userId: string,
    itemId: string
  ): Promise<InventoryMovementRecord[]> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    const item = await this.repository.getInventoryItem(pharmacy.id, itemId);
    if (!item) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `Inventory item ${itemId} was not found for your pharmacy.`
      );
    }
    return this.repository.getItemHistory(pharmacy.id, itemId);
  }

  async getAlerts(
    userId: string,
    nearExpiryDays = 30,
    now: Date = new Date()
  ): Promise<{ alerts: PharmacyAlert[]; summary: Record<string, number> }> {
    const pharmacy = await this.resolveAuthorizedPharmacy(userId);
    const items = await this.repository.listAllInventory(pharmacy.id);
    const { dateStr: todayIst } = getIndianTimeParts(now);
    return this.buildAlertsFromItems(items, todayIst, nearExpiryDays);
  }

  async getAlertsByPharmacyId(
    pharmacyId: string,
    userId: string,
    nearExpiryDays = 30,
    now: Date = new Date()
  ): Promise<{ alerts: PharmacyAlert[]; summary: Record<string, number> }> {
    const { pharmacy } = await this.resolveAuthorizedPharmacyById(pharmacyId, userId, [
      'owner',
      'manager',
      'dispenser',
    ]);
    const items = await this.repository.listAllInventory(pharmacy.id);
    const { dateStr: todayIst } = getIndianTimeParts(now);
    return this.buildAlertsFromItems(items, todayIst, nearExpiryDays);
  }
}
