import {
  adminMedicineRepository,
  IAdminMedicineRepository,
} from '../repositories/adminMedicineRepository.js';
import { AppError } from '../types/index.js';
import { DosageForm, StorageCondition } from '../validators/adminMedicineValidators.js';

type BrandInput = { brandName: string; manufacturer: string };

function normalizeAndValidateBrandAliases(brands: BrandInput[]): BrandInput[] {
  const seen = new Set<string>();
  const normalized: BrandInput[] = [];

  for (const b of brands) {
    const brandName = b.brandName.trim();
    const manufacturer = (b.manufacturer || 'Generic / Unspecified').trim();
    const key = `${brandName.toLowerCase()}::${manufacturer.toLowerCase()}`;
    if (seen.has(key)) {
      throw new AppError(
        409,
        'DUPLICATE_ALIAS',
        `Duplicate brand alias "${brandName}" (${manufacturer}) is not allowed.`
      );
    }
    seen.add(key);
    normalized.push({ brandName, manufacturer });
  }

  return normalized;
}

function buildCanonicalKey(fields: {
  genericName: string;
  dosageForm: string;
  strength: string;
  packSize: string;
}): string {
  return [
    fields.genericName.trim().toLowerCase(),
    fields.dosageForm.trim().toLowerCase(),
    fields.strength.trim().toLowerCase(),
    fields.packSize.trim().toLowerCase(),
  ].join('::');
}

export class AdminMedicineService {
  constructor(private readonly repo: IAdminMedicineRepository = adminMedicineRepository) {}

  async listMedicines(query: {
    q?: string;
    search?: string;
    dosageForm?: 'ALL' | DosageForm;
    form?: 'ALL' | DosageForm;
    status: 'ALL' | 'ACTIVE' | 'INACTIVE';
    isActive?: boolean;
    sortBy: 'displayName' | 'canonicalName' | 'genericName' | 'dosageForm' | 'createdAt' | 'updatedAt';
    sortOrder: 'asc' | 'desc';
    page: number;
    limit: number;
  }) {
    const all = await this.repo.listAllMedicines();
    const searchText = (query.q || query.search || '').trim().toLowerCase();
    const formFilter = query.dosageForm ?? query.form ?? 'ALL';

    const filtered = all.filter((m) => {
      if (formFilter !== 'ALL' && m.dosageForm !== formFilter) {
        return false;
      }

      if (query.isActive !== undefined) {
        if (m.isActive !== query.isActive) return false;
      } else if (query.status === 'ACTIVE' && !m.isActive) {
        return false;
      } else if (query.status === 'INACTIVE' && m.isActive) {
        return false;
      }

      if (searchText) {
        const matchCanonical = m.displayName.toLowerCase().includes(searchText);
        const matchGeneric = m.genericName.toLowerCase().includes(searchText);
        const matchClass = (m.therapeuticClass ?? '').toLowerCase().includes(searchText);
        const matchBrand = m.brands.some(
          (b) =>
            b.brandName.toLowerCase().includes(searchText) ||
            b.manufacturer.toLowerCase().includes(searchText)
        );
        if (!matchCanonical && !matchGeneric && !matchClass && !matchBrand) {
          return false;
        }
      }

      return true;
    });

    filtered.sort((a, b) => {
      let av = a.displayName.toLowerCase();
      let bv = b.displayName.toLowerCase();
      if (query.sortBy === 'genericName') {
        av = a.genericName.toLowerCase();
        bv = b.genericName.toLowerCase();
      } else if (query.sortBy === 'dosageForm') {
        av = a.dosageForm.toLowerCase();
        bv = b.dosageForm.toLowerCase();
      } else if (query.sortBy === 'createdAt') {
        av = a.createdAt;
        bv = b.createdAt;
      } else if (query.sortBy === 'updatedAt') {
        av = a.updatedAt;
        bv = b.updatedAt;
      }
      return query.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });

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

  async getMedicineDetails(medicineId: string) {
    const medicine = await this.repo.getMedicineById(medicineId);
    if (!medicine) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Medicine ${medicineId} not found.`);
    }
    const auditHistory = await this.repo.listMedicineEvents(medicineId);
    return {
      medicine,
      auditHistory,
    };
  }

  async createMedicine(
    adminUserId: string,
    input: {
      genericName: string;
      displayName?: string;
      canonicalName?: string;
      therapeuticClass?: string | null;
      dosageForm?: DosageForm;
      form?: DosageForm;
      strength: string;
      packSize: string;
      isPrescriptionRequired: boolean;
      storageCondition: StorageCondition;
      isActive: boolean;
      brands?: BrandInput[];
      brandAliases?: BrandInput[];
      reason?: string;
    }
  ) {
    const displayName = (input.displayName ?? input.canonicalName ?? '').trim();
    const dosageForm = (input.dosageForm ?? input.form) as DosageForm;
    const rawBrands = input.brands ?? input.brandAliases ?? [];
    const brands = normalizeAndValidateBrandAliases(rawBrands);

    const existingAll = await this.repo.listAllMedicines();
    const targetKey = buildCanonicalKey({
      genericName: input.genericName,
      dosageForm,
      strength: input.strength,
      packSize: input.packSize,
    });
    const duplicate = existingAll.find((m) => buildCanonicalKey(m) === targetKey);
    if (duplicate) {
      throw new AppError(
        409,
        'DUPLICATE_MEDICINE',
        `A canonical medicine for ${input.genericName} (${dosageForm}, ${input.strength}, ${input.packSize}) already exists.`
      );
    }

    return this.repo.createMedicine({
      adminUserId,
      genericName: input.genericName.trim(),
      displayName,
      therapeuticClass: input.therapeuticClass ? input.therapeuticClass.trim() : null,
      dosageForm,
      strength: input.strength.trim(),
      packSize: input.packSize.trim(),
      isPrescriptionRequired: input.isPrescriptionRequired,
      storageCondition: input.storageCondition,
      isActive: input.isActive,
      brands,
      reason: input.reason?.trim() || 'Initial catalog entry',
    });
  }

  async updateMedicine(
    medicineId: string,
    adminUserId: string,
    input: {
      genericName?: string;
      displayName?: string;
      canonicalName?: string;
      therapeuticClass?: string | null;
      dosageForm?: DosageForm;
      form?: DosageForm;
      strength?: string;
      packSize?: string;
      isPrescriptionRequired?: boolean;
      storageCondition?: StorageCondition;
      isActive?: boolean;
      brands?: BrandInput[];
      brandAliases?: BrandInput[];
      reason?: string;
    }
  ) {
    const existing = await this.repo.getMedicineById(medicineId);
    if (!existing) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Medicine ${medicineId} not found.`);
    }

    const nextGeneric = input.genericName !== undefined ? input.genericName.trim() : existing.genericName;
    const nextDisplay =
      input.displayName !== undefined || input.canonicalName !== undefined
        ? (input.displayName ?? input.canonicalName ?? existing.displayName).trim()
        : undefined;
    const nextForm = input.dosageForm ?? input.form ?? existing.dosageForm;
    const nextStrength = input.strength !== undefined ? input.strength.trim() : existing.strength;
    const nextPackSize = input.packSize !== undefined ? input.packSize.trim() : existing.packSize;

    if (
      input.genericName !== undefined ||
      input.dosageForm !== undefined ||
      input.form !== undefined ||
      input.strength !== undefined ||
      input.packSize !== undefined
    ) {
      const targetKey = buildCanonicalKey({
        genericName: nextGeneric,
        dosageForm: nextForm,
        strength: nextStrength,
        packSize: nextPackSize,
      });
      const existingAll = await this.repo.listAllMedicines();
      const collision = existingAll.find(
        (m) => m.id !== medicineId && buildCanonicalKey(m) === targetKey
      );
      if (collision) {
        throw new AppError(
          409,
          'DUPLICATE_MEDICINE',
          `Another canonical medicine already exists for ${nextGeneric} (${nextForm}, ${nextStrength}, ${nextPackSize}).`
        );
      }
    }

    const rawBrands = input.brands ?? input.brandAliases;
    const replaceBrands = rawBrands !== undefined;
    const normalizedBrands = replaceBrands ? normalizeAndValidateBrandAliases(rawBrands) : undefined;

    const clearTherapeuticClass = input.therapeuticClass === null;

    return this.repo.updateMedicine({
      medicineId,
      adminUserId,
      genericName: input.genericName !== undefined ? nextGeneric : undefined,
      displayName: nextDisplay,
      therapeuticClass:
        input.therapeuticClass === undefined
          ? undefined
          : input.therapeuticClass === null
          ? null
          : input.therapeuticClass.trim(),
      clearTherapeuticClass,
      dosageForm: input.dosageForm ?? input.form,
      strength: input.strength !== undefined ? nextStrength : undefined,
      packSize: input.packSize !== undefined ? nextPackSize : undefined,
      isPrescriptionRequired: input.isPrescriptionRequired,
      storageCondition: input.storageCondition,
      isActive: input.isActive,
      replaceBrands,
      brands: normalizedBrands,
      reason: input.reason?.trim() || 'Catalog update',
    });
  }

  async updateMedicineStatus(
    medicineId: string,
    adminUserId: string,
    input: {
      isActive?: boolean;
      action?: 'ACTIVATE' | 'REACTIVATE' | 'DEACTIVATE';
      reason?: string;
    }
  ) {
    const existing = await this.repo.getMedicineById(medicineId);
    if (!existing) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Medicine ${medicineId} not found.`);
    }

    const targetIsActive =
      input.isActive !== undefined
        ? input.isActive
        : input.action === 'DEACTIVATE'
        ? false
        : true;

    return this.repo.updateMedicine({
      medicineId,
      adminUserId,
      isActive: targetIsActive,
      reason:
        input.reason?.trim() ||
        (targetIsActive ? 'Medicine reactivated in catalog' : 'Medicine deactivated in catalog'),
    });
  }
}

export const adminMedicineService = new AdminMedicineService();
