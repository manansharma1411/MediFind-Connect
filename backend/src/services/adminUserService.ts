import {
  adminUserRepository,
  IAdminUserRepository,
  PlatformUserRole,
} from '../repositories/adminUserRepository.js';
import { AppError } from '../types/index.js';

const ADMIN_ROLES = new Set<PlatformUserRole>(['super_admin', 'network_admin', 'admin']);

export class AdminUserService {
  constructor(private readonly repo: IAdminUserRepository = adminUserRepository) {}

  async listUsers(query: {
    q?: string;
    search?: string;
    role: 'ALL' | PlatformUserRole;
    status: 'ALL' | 'ACTIVE' | 'SUSPENDED';
    sortBy: 'createdAt' | 'name' | 'email' | 'role';
    sortOrder: 'asc' | 'desc';
    page: number;
    limit: number;
  }) {
    const allUsers = await this.repo.listAllUsersWithRoles();
    const searchText = (query.q || query.search || '').trim().toLowerCase();

    const filtered = allUsers.filter((u) => {
      if (query.role !== 'ALL' && u.role !== query.role) return false;
      if (query.status !== 'ALL' && u.status !== query.status) return false;
      if (searchText) {
        const nameMatch = u.displayName.toLowerCase().includes(searchText);
        const emailMatch = (u.email ?? '').toLowerCase().includes(searchText);
        if (!nameMatch && !emailMatch) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      let av = a.createdAt;
      let bv = b.createdAt;
      if (query.sortBy === 'name') {
        av = a.displayName.toLowerCase();
        bv = b.displayName.toLowerCase();
      } else if (query.sortBy === 'email') {
        av = (a.email ?? '').toLowerCase();
        bv = (b.email ?? '').toLowerCase();
      } else if (query.sortBy === 'role') {
        av = a.role;
        bv = b.role;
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

  async getUserDetails(userId: string) {
    const user = await this.repo.getUserById(userId);
    if (!user) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `User ${userId} not found.`);
    }
    const activityHistory = await this.repo.listUserEvents(userId);
    return {
      user,
      activityHistory,
    };
  }

  async updateUserStatus(
    targetUserId: string,
    adminUserId: string,
    input: { action: 'SUSPEND' | 'REACTIVATE'; reason: string }
  ) {
    const user = await this.repo.getUserById(targetUserId);
    if (!user) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `User ${targetUserId} not found.`);
    }

    const isAdminUser = ADMIN_ROLES.has(user.role);
    if (input.action === 'SUSPEND' && isAdminUser) {
      const activeAdmins = await this.repo.countActivePlatformAdmins();
      if (activeAdmins <= 1) {
        throw new AppError(
          409,
          'LAST_ADMIN_PROTECTED',
          'Cannot suspend the last active platform administrator.'
        );
      }
    }

    const nextStatus = input.action === 'SUSPEND' ? 'SUSPENDED' : 'ACTIVE';
    await this.repo.setUserBanStatus({
      userId: targetUserId,
      suspend: input.action === 'SUSPEND',
      deactivateAdminRow: input.action === 'SUSPEND' && isAdminUser,
      reactivateAdminRow: input.action === 'REACTIVATE' && isAdminUser,
    });

    await this.repo.recordUserEvent({
      targetUserId,
      action: input.action,
      previousRole: user.role,
      newRole: user.role,
      previousStatus: user.status,
      newStatus: nextStatus,
      adminUserId,
      reason: input.reason,
    });

    return {
      userId: targetUserId,
      previousStatus: user.status,
      status: nextStatus,
      reason: input.reason,
    };
  }

  async updateUserRole(
    targetUserId: string,
    adminUserId: string,
    input: { role: 'super_admin' | 'network_admin' | 'admin' | 'user'; reason: string }
  ) {
    const user = await this.repo.getUserById(targetUserId);
    if (!user) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `User ${targetUserId} not found.`);
    }

    const wasAdmin = ADMIN_ROLES.has(user.role);
    const willBeAdmin = input.role !== 'user';

    if (wasAdmin && !willBeAdmin) {
      const activeAdmins = await this.repo.countActivePlatformAdmins();
      if (activeAdmins <= 1) {
        throw new AppError(
          409,
          'LAST_ADMIN_PROTECTED',
          'Cannot demote the last active platform administrator.'
        );
      }
    }

    await this.repo.setUserAdminRole({
      userId: targetUserId,
      targetRole: input.role,
      grantedByUserId: adminUserId,
      reason: input.reason,
    });

    const updated = await this.repo.getUserById(targetUserId);
    const resolvedNewRole = updated?.role ?? (willBeAdmin ? input.role : 'patient');

    await this.repo.recordUserEvent({
      targetUserId,
      action: 'ROLE_CHANGE',
      previousRole: user.role,
      newRole: resolvedNewRole,
      previousStatus: user.status,
      newStatus: user.status,
      adminUserId,
      reason: input.reason,
    });

    return {
      userId: targetUserId,
      previousRole: user.role,
      role: resolvedNewRole,
      reason: input.reason,
    };
  }
}

export const adminUserService = new AdminUserService();
