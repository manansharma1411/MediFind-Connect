import {
  adminAuditRepository,
  AdminAuditLogItem,
  IAdminAuditRepository,
  sanitizeAuditMetadata,
} from '../repositories/adminAuditRepository.js';

export interface AdminAuditLogsResponseDto {
  items: AdminAuditLogItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class AdminAuditService {
  constructor(private readonly repo: IAdminAuditRepository = adminAuditRepository) {}

  async listAuditLogs(query: {
    q?: string;
    search?: string;
    action: string;
    targetType?: string;
    entityType?: string;
    adminId?: string;
    actorId?: string;
    from?: string;
    to?: string;
    sortOrder: 'asc' | 'desc';
    page: number;
    limit: number;
  }): Promise<AdminAuditLogsResponseDto> {
    const searchQuery = (query.q || query.search || '').trim() || undefined;
    const rawTarget = query.targetType ?? query.entityType ?? 'ALL';
    const targetType = rawTarget === 'ALL' ? undefined : rawTarget;
    const action =
      query.action === 'ALL'
        ? undefined
        : query.action === 'REOPEN'
        ? 'REACTIVATE'
        : query.action;
    const adminId = query.adminId ?? query.actorId;

    const { items, total } = await this.repo.listAuditLogs({
      q: searchQuery,
      action,
      targetType,
      adminId,
      from: query.from,
      to: query.to,
      sortOrder: query.sortOrder,
      page: query.page,
      limit: query.limit,
    });

    const sanitizedItems = items.map((item) => ({
      ...item,
      metadata: sanitizeAuditMetadata(item.metadata),
    }));

    const totalPages = total > 0 ? Math.ceil(total / query.limit) : 0;
    return {
      items: sanitizedItems,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }
}

export const adminAuditService = new AdminAuditService();
