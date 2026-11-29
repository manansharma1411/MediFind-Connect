import { getServiceSupabaseClient } from '../config/supabase.js';
import { AppError } from '../types/index.js';
import { DosageForm, StorageCondition } from '../validators/adminMedicineValidators.js';

export interface AdminBrandAliasRecord {
  id: string;
  brandName: string;
  manufacturer: string;
}

export interface AdminMedicineRecord {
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
  brandAliases: AdminBrandAliasRecord[];
  brands: AdminBrandAliasRecord[];
  inventoryCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface AdminMedicineAuditEventRecord {
  id: number;
  medicineId: string;
  action: 'CREATE' | 'UPDATE' | 'DEACTIVATE' | 'REACTIVATE';
  adminUserId: string;
  reason: string | null;
  changes: Record<string, unknown>;
  createdAt: string;
}

export interface CreateAdminMedicineRepoInput {
  adminUserId: string;
  genericName: string;
  displayName: string;
  therapeuticClass: string | null;
  dosageForm: DosageForm;
  strength: string;
  packSize: string;
  isPrescriptionRequired: boolean;
  storageCondition: StorageCondition;
  isActive: boolean;
  brands: Array<{ brandName: string; manufacturer: string }>;
  reason: string;
}

export interface UpdateAdminMedicineRepoInput {
  medicineId: string;
  adminUserId: string;
  genericName?: string;
  displayName?: string;
  therapeuticClass?: string | null;
  clearTherapeuticClass?: boolean;
  dosageForm?: DosageForm;
  strength?: string;
  packSize?: string;
  isPrescriptionRequired?: boolean;
  storageCondition?: StorageCondition;
  isActive?: boolean;
  replaceBrands?: boolean;
  brands?: Array<{ brandName: string; manufacturer: string }>;
  reason: string;
}

export interface IAdminMedicineRepository {
  listAllMedicines(): Promise<AdminMedicineRecord[]>;
  getMedicineById(id: string): Promise<AdminMedicineRecord | null>;
  listMedicineEvents(medicineId: string): Promise<AdminMedicineAuditEventRecord[]>;
  createMedicine(input: CreateAdminMedicineRepoInput): Promise<AdminMedicineRecord>;
  updateMedicine(input: UpdateAdminMedicineRepoInput): Promise<AdminMedicineRecord>;
}

function mapMedicineRow(
  row: Record<string, unknown>,
  inventoryCountMap: Map<string, number>
): AdminMedicineRecord {
  const id = String(row.id);
  const displayName = String(row.display_name);
  const rawBrands = Array.isArray(row.medicine_brands) ? row.medicine_brands : [];
  const brands: AdminBrandAliasRecord[] = rawBrands.map((b: Record<string, unknown>) => ({
    id: String(b.id),
    brandName: String(b.brand_name),
    manufacturer: String(b.manufacturer),
  }));

  const therapeuticClass = row.therapeutic_class ? String(row.therapeutic_class) : null;

  return {
    id,
    name: displayName,
    canonicalName: displayName,
    displayName,
    genericName: String(row.generic_name),
    brand: brands[0]?.brandName ?? null,
    category: therapeuticClass,
    therapeuticClass,
    dosageForm: String(row.dosage_form) as DosageForm,
    strength: String(row.strength),
    packSize: String(row.pack_size),
    isPrescriptionRequired: Boolean(row.is_prescription_required),
    storageCondition: String(row.storage_condition) as StorageCondition,
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
    brandAliases: brands,
    brands,
    inventoryCount: inventoryCountMap.get(id) ?? 0,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    createdBy: row.created_by ? String(row.created_by) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  };
}

export class SupabaseAdminMedicineRepository implements IAdminMedicineRepository {
  private getClient() {
    const client = getServiceSupabaseClient();
    if (!client) {
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection is not configured.');
    }
    return client;
  }

  private async getInventoryCounts(medicineIds?: string[]): Promise<Map<string, number>> {
    const client = this.getClient();
    const map = new Map<string, number>();

    let query = client.from('pharmacy_inventory').select('medicine_id');
    if (medicineIds && medicineIds.length > 0) {
      query = query.in('medicine_id', medicineIds);
    }

    const { data, error } = await query;
    if (error || !data) {
      return map;
    }

    for (const row of data as Array<{ medicine_id: string }>) {
      const mId = String(row.medicine_id);
      map.set(mId, (map.get(mId) ?? 0) + 1);
    }
    return map;
  }

  async listAllMedicines(): Promise<AdminMedicineRecord[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('medicines')
      .select(
        `
        id, generic_name, display_name, therapeutic_class,
        dosage_form, strength, pack_size, is_prescription_required,
        storage_condition, is_active, created_at, updated_at,
        created_by, updated_by,
        medicine_brands ( id, brand_name, manufacturer )
      `
      )
      .order('display_name', { ascending: true });

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', `Failed to list medicines: ${error.message}`);
    }

    const rows = (data || []) as Array<Record<string, unknown>>;
    const counts = await this.getInventoryCounts();
    return rows.map((r) => mapMedicineRow(r, counts));
  }

  async getMedicineById(id: string): Promise<AdminMedicineRecord | null> {
    const client = this.getClient();
    const { data, error } = await client
      .from('medicines')
      .select(
        `
        id, generic_name, display_name, therapeutic_class,
        dosage_form, strength, pack_size, is_prescription_required,
        storage_condition, is_active, created_at, updated_at,
        created_by, updated_by,
        medicine_brands ( id, brand_name, manufacturer )
      `
      )
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', `Failed to fetch medicine: ${error.message}`);
    }
    if (!data) return null;

    const counts = await this.getInventoryCounts([id]);
    return mapMedicineRow(data as Record<string, unknown>, counts);
  }

  async listMedicineEvents(medicineId: string): Promise<AdminMedicineAuditEventRecord[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('admin_medicine_events')
      .select('id, medicine_id, action, admin_user_id, reason, changes, created_at')
      .eq('medicine_id', medicineId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', `Failed to load medicine audit history: ${error.message}`);
    }

    return (data || []).map((row) => ({
      id: Number(row.id),
      medicineId: String(row.medicine_id),
      action: String(row.action) as AdminMedicineAuditEventRecord['action'],
      adminUserId: String(row.admin_user_id),
      reason: row.reason ? String(row.reason) : null,
      changes: (row.changes as Record<string, unknown>) || {},
      createdAt: String(row.created_at),
    }));
  }

  async createMedicine(input: CreateAdminMedicineRepoInput): Promise<AdminMedicineRecord> {
    const client = this.getClient();
    const { data, error } = await client.rpc('admin_create_medicine_atomic', {
      p_admin_user_id: input.adminUserId,
      p_generic_name: input.genericName,
      p_display_name: input.displayName,
      p_therapeutic_class: input.therapeuticClass,
      p_dosage_form: input.dosageForm,
      p_strength: input.strength,
      p_pack_size: input.packSize,
      p_is_prescription_required: input.isPrescriptionRequired,
      p_storage_condition: input.storageCondition,
      p_is_active: input.isActive,
      p_brands: input.brands,
      p_reason: input.reason,
    });

    if (error) {
      if (error.code === '23505') {
        throw new AppError(
          409,
          'DUPLICATE_MEDICINE',
          'A canonical medicine with the same generic name, dosage form, strength, and pack size (or duplicate brand alias) already exists.'
        );
      }
      throw new AppError(500, 'DATABASE_ERROR', `Failed to create medicine: ${error.message}`);
    }

    const createdId = String(data);
    const created = await this.getMedicineById(createdId);
    if (!created) {
      throw new AppError(500, 'DATABASE_ERROR', 'Created medicine could not be reloaded.');
    }
    return created;
  }

  async updateMedicine(input: UpdateAdminMedicineRepoInput): Promise<AdminMedicineRecord> {
    const client = this.getClient();
    const { data, error } = await client.rpc('admin_update_medicine_atomic', {
      p_medicine_id: input.medicineId,
      p_admin_user_id: input.adminUserId,
      p_generic_name: input.genericName ?? null,
      p_display_name: input.displayName ?? null,
      p_therapeutic_class: input.therapeuticClass ?? null,
      p_clear_therapeutic_class: Boolean(input.clearTherapeuticClass),
      p_dosage_form: input.dosageForm ?? null,
      p_strength: input.strength ?? null,
      p_pack_size: input.packSize ?? null,
      p_is_prescription_required: input.isPrescriptionRequired ?? null,
      p_storage_condition: input.storageCondition ?? null,
      p_is_active: input.isActive ?? null,
      p_replace_brands: Boolean(input.replaceBrands),
      p_brands: input.brands ?? [],
      p_reason: input.reason,
    });

    if (error) {
      if (error.code === 'P0002' || error.message.includes('MEDICINE_NOT_FOUND')) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', `Medicine ${input.medicineId} not found.`);
      }
      if (error.code === '23505') {
        throw new AppError(
          409,
          'DUPLICATE_MEDICINE',
          'Updating this medicine conflicts with an existing canonical formulation or duplicate brand alias.'
        );
      }
      throw new AppError(500, 'DATABASE_ERROR', `Failed to update medicine: ${error.message}`);
    }

    const updatedId = String(data || input.medicineId);
    const updated = await this.getMedicineById(updatedId);
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `Medicine ${updatedId} not found.`);
    }
    return updated;
  }
}

export const adminMedicineRepository = new SupabaseAdminMedicineRepository();
