import { getServiceSupabaseClient } from '../config/supabase.js';
import { AppError } from '../types/index.js';

export type AuditTargetEntityType = 'PHARMACY' | 'USER' | 'MEDICINE' | 'SETTINGS';

export type AuditActionType =
  | 'APPROVE'
  | 'REJECT'
  | 'SUSPEND'
  | 'REACTIVATE'
  | 'ROLE_CHANGE'
  | 'CREATE'
  | 'UPDATE'
  | 'DEACTIVATE';

export interface AdminAuditLogItem {
  id: string;
  actorId: string;
  actorEmail: string | null;
  actorName: string | null;
  action: AuditActionType;
  targetEntityType: AuditTargetEntityType;
  targetEntityId: string;
  targetLabel: string | null;
  reason: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface AdminAuditLogQueryParams {
  q?: string;
  action?: string;
  targetType?: string;
  adminId?: string;
  from?: string;
  to?: string;
  sortOrder: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface IAdminAuditRepository {
  listAuditLogs(params: AdminAuditLogQueryParams): Promise<{
    items: AdminAuditLogItem[];
    total: number;
  }>;
}

const SENSITIVE_METADATA_KEYS = new Set([
  'password',
  'passwordhash',
  'encryptedpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'jwt',
  'apikey',
  'service_role_key',
  'servicerolekey',
  'secret',
]);

export function sanitizeAuditMetadata(
  raw: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const normalized = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SENSITIVE_METADATA_KEYS.has(normalized)) {
      continue;
    }
    clean[k] = v;
  }
  return clean;
}

export class SupabaseAdminAuditRepository implements IAdminAuditRepository {
  private getClient() {
    const client = getServiceSupabaseClient();
    if (!client) {
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection is not configured.');
    }
    return client;
  }

  async listAuditLogs(params: AdminAuditLogQueryParams): Promise<{
    items: AdminAuditLogItem[];
    total: number;
  }> {
    const client = this.getClient();
    const offset = (params.page - 1) * params.limit;

    const { data, error } = await client.rpc('get_admin_audit_logs', {
      p_q: params.q ?? null,
      p_action: params.action ?? null,
      p_target_type: params.targetType ?? null,
      p_admin_id: params.adminId ?? null,
      p_from: params.from ?? null,
      p_to: params.to ?? null,
      p_sort_order: params.sortOrder,
      p_limit: params.limit,
      p_offset: offset,
    });

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to query admin audit logs: ${error.message}`
      );
    }

    const payload = (data || {}) as {
      items?: Array<Record<string, unknown>>;
      total?: number;
    };

    const items: AdminAuditLogItem[] = (payload.items ?? []).map((row) => ({
      id: String(row.id),
      actorId: String(row.actorId),
      actorEmail: row.actorEmail ? String(row.actorEmail) : null,
      actorName: row.actorName ? String(row.actorName) : null,
      action: String(row.action) as AuditActionType,
      targetEntityType: String(row.targetEntityType) as AuditTargetEntityType,
      targetEntityId: String(row.targetEntityId),
      targetLabel: row.targetLabel ? String(row.targetLabel) : null,
      reason: row.reason ? String(row.reason) : null,
      createdAt: String(row.createdAt),
      metadata: sanitizeAuditMetadata(row.metadata as Record<string, unknown>),
    }));

    return {
      items,
      total: Number(payload.total ?? items.length),
    };
  }
}

export const adminAuditRepository = new SupabaseAdminAuditRepository();
