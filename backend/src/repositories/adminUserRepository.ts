import { getServiceSupabaseClient } from '../config/supabase.js';
import { AppError } from '../types/index.js';

export type PlatformUserRole =
  | 'super_admin'
  | 'network_admin'
  | 'admin'
  | 'pharmacy_owner'
  | 'pharmacy_staff'
  | 'patient';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED';

export interface AdminUserSummaryRecord {
  id: string;
  displayName: string;
  email: string | null;
  role: PlatformUserRole;
  status: AccountStatus;
  associatedPharmacy: {
    id: string;
    name: string;
    verificationStatus: string;
    isActive: boolean;
  } | null;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AdminUserEventRecord {
  id: number;
  targetUserId: string;
  action: 'SUSPEND' | 'REACTIVATE' | 'ROLE_CHANGE';
  previousRole: string | null;
  newRole: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  adminUserId: string;
  reason: string;
  createdAt: string;
}

export interface IAdminUserRepository {
  listAllUsersWithRoles(): Promise<AdminUserSummaryRecord[]>;
  getUserById(userId: string): Promise<AdminUserSummaryRecord | null>;
  countActivePlatformAdmins(): Promise<number>;
  setUserBanStatus(params: {
    userId: string;
    suspend: boolean;
    deactivateAdminRow?: boolean;
    reactivateAdminRow?: boolean;
  }): Promise<void>;
  setUserAdminRole(params: {
    userId: string;
    targetRole: 'super_admin' | 'network_admin' | 'admin' | 'user';
    grantedByUserId: string;
    reason: string;
  }): Promise<void>;
  listUserEvents(userId: string): Promise<AdminUserEventRecord[]>;
  recordUserEvent(event: Omit<AdminUserEventRecord, 'id' | 'createdAt'>): Promise<void>;
}

function deriveStatus(bannedUntil?: string | null): AccountStatus {
  if (!bannedUntil) return 'ACTIVE';
  const untilMs = Date.parse(bannedUntil);
  return Number.isFinite(untilMs) && untilMs > Date.now() ? 'SUSPENDED' : 'ACTIVE';
}

function deriveDisplayName(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): string {
  const metaName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : typeof user.user_metadata?.name === 'string'
        ? user.user_metadata.name.trim()
        : '';
  if (metaName) return metaName;
  if (user.email) return user.email.split('@')[0];
  return 'Platform User';
}

export class SupabaseAdminUserRepository implements IAdminUserRepository {
  private getClient() {
    const client = getServiceSupabaseClient();
    if (!client) {
      throw new AppError(
        503,
        'DATABASE_UNAVAILABLE',
        'Admin database client is not configured.'
      );
    }
    return client;
  }

  private async loadContextMaps() {
    const client = this.getClient();
    const [{ data: admins }, { data: pharmacies }, { data: staff }] = await Promise.all([
      client.from('platform_administrators').select('user_id, role, is_active'),
      client
        .from('pharmacies')
        .select('id, owner_user_id, name, verification_status, is_active'),
      client.from('pharmacy_staff').select('user_id, pharmacy_id'),
    ]);

    const adminMap = new Map<string, { role: string; isActive: boolean }>();
    for (const a of admins ?? []) {
      adminMap.set(String(a.user_id), {
        role: String(a.role),
        isActive: Boolean(a.is_active),
      });
    }

    const pharmById = new Map<
      string,
      { id: string; name: string; verificationStatus: string; isActive: boolean }
    >();
    const pharmByOwner = new Map<
      string,
      { id: string; name: string; verificationStatus: string; isActive: boolean }
    >();
    for (const p of pharmacies ?? []) {
      const info = {
        id: String(p.id),
        name: String(p.name),
        verificationStatus: String(p.verification_status ?? 'PENDING'),
        isActive: Boolean(p.is_active),
      };
      pharmById.set(info.id, info);
      if (p.owner_user_id) {
        pharmByOwner.set(String(p.owner_user_id), info);
      }
    }

    const staffPharmMap = new Map<string, string>();
    for (const s of staff ?? []) {
      staffPharmMap.set(String(s.user_id), String(s.pharmacy_id));
    }

    return { adminMap, pharmById, pharmByOwner, staffPharmMap };
  }

  private mapAuthUser(
    user: {
      id: string;
      email?: string | null;
      created_at?: string;
      last_sign_in_at?: string | null;
      banned_until?: string | null;
      app_metadata?: Record<string, unknown>;
      user_metadata?: Record<string, unknown>;
    },
    ctx: Awaited<ReturnType<SupabaseAdminUserRepository['loadContextMaps']>>
  ): AdminUserSummaryRecord {
    const dbAdmin = ctx.adminMap.get(user.id);
    const appRole =
      typeof user.app_metadata?.role === 'string' ? user.app_metadata.role : null;

    const ownerPharm = ctx.pharmByOwner.get(user.id) ?? null;
    const staffPharmId = ctx.staffPharmMap.get(user.id);
    const staffPharm = staffPharmId ? (ctx.pharmById.get(staffPharmId) ?? null) : null;
    const associatedPharmacy = ownerPharm ?? staffPharm;

    let role: PlatformUserRole = 'patient';
    if (
      dbAdmin?.isActive &&
      (dbAdmin.role === 'super_admin' ||
        dbAdmin.role === 'network_admin' ||
        dbAdmin.role === 'admin')
    ) {
      role = dbAdmin.role;
    } else if (
      appRole === 'super_admin' ||
      appRole === 'network_admin' ||
      appRole === 'admin'
    ) {
      role = appRole;
    } else if (ownerPharm) {
      role = 'pharmacy_owner';
    } else if (staffPharm) {
      role = 'pharmacy_staff';
    }

    return {
      id: user.id,
      displayName: deriveDisplayName(user),
      email: user.email ?? null,
      role,
      status: deriveStatus(user.banned_until),
      associatedPharmacy,
      createdAt: user.created_at ?? new Date().toISOString(),
      lastSignInAt: user.last_sign_in_at ?? null,
    };
  }

  async listAllUsersWithRoles(): Promise<AdminUserSummaryRecord[]> {
    const client = this.getClient();
    const [{ data, error }, ctx] = await Promise.all([
      client.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      this.loadContextMaps(),
    ]);

    if (error) {
      throw new AppError(500, 'AUTH_LIST_ERROR', `Failed to list users: ${error.message}`);
    }

    return (data?.users ?? []).map((u) => this.mapAuthUser(u as any, ctx));
  }

  async getUserById(userId: string): Promise<AdminUserSummaryRecord | null> {
    const client = this.getClient();
    const [{ data, error }, ctx] = await Promise.all([
      client.auth.admin.getUserById(userId),
      this.loadContextMaps(),
    ]);

    if (error || !data?.user) {
      return null;
    }

    return this.mapAuthUser(data.user as any, ctx);
  }

  async countActivePlatformAdmins(): Promise<number> {
    const client = this.getClient();
    const { count, error } = await client
      .from('platform_administrators')
      .select('user_id', { count: 'exact', head: true })
      .eq('is_active', true);

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', error.message);
    }
    return Number(count ?? 0);
  }

  async setUserBanStatus(params: {
    userId: string;
    suspend: boolean;
    deactivateAdminRow?: boolean;
    reactivateAdminRow?: boolean;
  }): Promise<void> {
    const client = this.getClient();
    const { error } = await client.auth.admin.updateUserById(params.userId, {
      ban_duration: params.suspend ? '876000h' : 'none',
    });

    if (error) {
      throw new AppError(500, 'AUTH_UPDATE_ERROR', `Failed to update user status: ${error.message}`);
    }

    if (params.deactivateAdminRow) {
      await client
        .from('platform_administrators')
        .update({ is_active: false })
        .eq('user_id', params.userId);
    } else if (params.reactivateAdminRow) {
      await client
        .from('platform_administrators')
        .update({ is_active: true })
        .eq('user_id', params.userId);
    }
  }

  async setUserAdminRole(params: {
    userId: string;
    targetRole: 'super_admin' | 'network_admin' | 'admin' | 'user';
    grantedByUserId: string;
    reason: string;
  }): Promise<void> {
    const client = this.getClient();
    const isAdminTarget = params.targetRole !== 'user';

    const { error: authErr } = await client.auth.admin.updateUserById(params.userId, {
      app_metadata: { role: isAdminTarget ? params.targetRole : null },
    });
    if (authErr) {
      throw new AppError(500, 'AUTH_UPDATE_ERROR', `Failed to update user role: ${authErr.message}`);
    }

    if (isAdminTarget) {
      const { error: dbErr } = await client.from('platform_administrators').upsert(
        {
          user_id: params.userId,
          role: params.targetRole,
          is_active: true,
          granted_by_user_id: params.grantedByUserId,
          notes: params.reason,
        },
        { onConflict: 'user_id' }
      );
      if (dbErr) {
        throw new AppError(500, 'DATABASE_ERROR', dbErr.message);
      }
    } else {
      await client
        .from('platform_administrators')
        .update({ is_active: false })
        .eq('user_id', params.userId);
    }
  }

  async listUserEvents(userId: string): Promise<AdminUserEventRecord[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('admin_user_events')
      .select('*')
      .eq('target_user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', error.message);
    }

    return (data ?? []).map((row: Record<string, any>) => ({
      id: Number(row.id),
      targetUserId: String(row.target_user_id),
      action: String(row.action) as AdminUserEventRecord['action'],
      previousRole: row.previous_role ? String(row.previous_role) : null,
      newRole: row.new_role ? String(row.new_role) : null,
      previousStatus: row.previous_status ? String(row.previous_status) : null,
      newStatus: row.new_status ? String(row.new_status) : null,
      adminUserId: String(row.admin_user_id),
      reason: String(row.reason),
      createdAt: String(row.created_at),
    }));
  }

  async recordUserEvent(event: Omit<AdminUserEventRecord, 'id' | 'createdAt'>): Promise<void> {
    const client = this.getClient();
    const { error } = await client.from('admin_user_events').insert({
      target_user_id: event.targetUserId,
      action: event.action,
      previous_role: event.previousRole,
      new_role: event.newRole,
      previous_status: event.previousStatus,
      new_status: event.newStatus,
      admin_user_id: event.adminUserId,
      reason: event.reason,
    });

    if (error) {
      throw new AppError(500, 'DATABASE_ERROR', error.message);
    }
  }
}

export const adminUserRepository = new SupabaseAdminUserRepository();
