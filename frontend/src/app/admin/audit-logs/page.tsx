"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { SuperAdminLayout } from "@/components/layout/SuperAdminLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import { Modal } from "@/components/ui/Modal";
import {
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@/components/ui/Table";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/States";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import { listAdminAuditLogs } from "@/services/adminVerificationService";
import {
  formatUtcTimestamp,
  getAdminDataStatusBadge,
} from "@/lib/adminVerificationUtils";
import type {
  AdminAuditLogRecord,
  AuditActionType,
  AuditTargetEntityType,
} from "@/types/adminVerification";
import type { PaginationMeta } from "@/types/aiIntelligence";
import type { ApiError } from "@/types/api";

const PAGE_SIZE = 20;

export default function AdminAuditLogsPage() {
  const { session, logout } = usePharmacyAuth();
  const [items, setItems] = useState<AdminAuditLogRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [action, setAction] = useState<AuditActionType | "ALL">("ALL");
  const [targetType, setTargetType] = useState<AuditTargetEntityType | "ALL">(
    "ALL"
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const [selectedLog, setSelectedLog] = useState<AdminAuditLogRecord | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAuditLogs = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await listAdminAuditLogs(
          session,
          {
            search,
            action,
            targetType,
            ...(from ? { from } : {}),
            ...(to ? { to } : {}),
            sortOrder,
            page,
            limit: PAGE_SIZE,
          },
          signal
        );
        if (signal?.aborted) return;
        setItems(res.items);
        setPagination(res.pagination);
        setError(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED") return;
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setError(
          apiErr.message || "Unable to load audit logs from the backend."
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [session, search, action, targetType, from, to, sortOrder, page, logout]
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadAuditLogs(controller.signal));
    return () => controller.abort();
  }, [loadAuditLogs]);

  const statusBadge = getAdminDataStatusBadge({
    isLoading,
    error,
    source: error ? "unavailable" : "live",
    itemCount: items.length,
  });

  const currentPage = pagination.page ?? page;
  const totalPages = Math.max(1, pagination.totalPages ?? 1);
  const totalRecords = pagination.total ?? items.length;

  return (
    <SuperAdminLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Audit Logs" },
        ]}
        title="Admin Activity & Audit Logs"
        description="Read-only immutable audit trail of pharmacy verifications, account actions, and catalog updates."
        badge={
          <Badge variant={statusBadge.variant} dot>
            {statusBadge.label}
          </Badge>
        }
      />

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div className="lg:col-span-2">
            <SearchInput
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              onClear={() => {
                setSearch("");
                setPage(1);
              }}
              placeholder="Search actor, target, or reason..."
            />
          </div>
          <Select
            label="Action Type"
            value={action}
            onChange={(e) => {
              setAction(e.target.value as AuditActionType | "ALL");
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Actions" },
              { value: "APPROVE", label: "Approve" },
              { value: "REJECT", label: "Reject" },
              { value: "SUSPEND", label: "Suspend" },
              { value: "REACTIVATE", label: "Reactivate" },
              { value: "ROLE_CHANGE", label: "Role Change" },
              { value: "CREATE", label: "Create" },
              { value: "UPDATE", label: "Update" },
              { value: "DEACTIVATE", label: "Deactivate" },
            ]}
          />
          <Select
            label="Target Entity"
            value={targetType}
            onChange={(e) => {
              setTargetType(e.target.value as AuditTargetEntityType | "ALL");
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Targets" },
              { value: "PHARMACY", label: "Pharmacy" },
              { value: "USER", label: "User" },
              { value: "MEDICINE", label: "Medicine" },
            ]}
          />
          <Input
            label="From (UTC)"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="To (UTC)"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
          />
        </CardContent>
      </Card>

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState
          title="API Unavailable"
          description={error}
          actionLabel="Retry"
          onAction={() => {
            setIsLoading(true);
            void loadAuditLogs();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Records"
          description="No audit log entries match the selected filters."
        />
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  Governance Audit History ({totalRecords})
                </CardTitle>
                <CardDescription>
                  Immutable entries from GET /api/v1/admin/audit-logs (UTC)
                </CardDescription>
              </div>
              <Select
                label="Order"
                value={sortOrder}
                onChange={(e) => {
                  setSortOrder(e.target.value as "asc" | "desc");
                  setPage(1);
                }}
                options={[
                  { value: "desc", label: "Newest First" },
                  { value: "asc", label: "Oldest First" },
                ]}
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <TableContainer>
              <TableHead>
                <tr>
                  <TableHeaderCell>Actor</TableHeaderCell>
                  <TableHeaderCell>Action</TableHeaderCell>
                  <TableHeaderCell>Target Entity</TableHeaderCell>
                  <TableHeaderCell>Reason</TableHeaderCell>
                  <TableHeaderCell>UTC Timestamp</TableHeaderCell>
                  <TableHeaderCell>Metadata</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {items.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-slate-900">
                        {log.actorName ?? log.actorEmail ?? "Administrator"}
                      </p>
                      {log.actorEmail && log.actorName && (
                        <p className="text-slate-500">{log.actorEmail}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          log.action === "APPROVE" ||
                          log.action === "REACTIVATE" ||
                          log.action === "CREATE"
                            ? "success"
                            : log.action === "REJECT" ||
                              log.action === "SUSPEND" ||
                              log.action === "DEACTIVATE"
                            ? "error"
                            : "info"
                        }
                      >
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-slate-800">
                        {log.targetLabel ?? log.targetEntityId}
                      </p>
                      <p className="text-slate-500">{log.targetEntityType}</p>
                    </TableCell>
                    <TableCell className="text-xs text-slate-700 max-w-xs">
                      {log.reason ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatUtcTimestamp(log.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                        onClick={() => setSelectedLog(log)}
                      >
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </tbody>
            </TableContainer>

            <div className="flex items-center justify-between text-xs text-slate-600 pt-2">
              <span>
                Page {currentPage} of {totalPages} ({totalRecords} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Modal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Audit Event Metadata"
        description={
          selectedLog
            ? `${selectedLog.action} · ${selectedLog.targetEntityType} · ${formatUtcTimestamp(
                selectedLog.createdAt
              )}`
            : undefined
        }
        size="md"
        footer={
          <Button variant="outline" onClick={() => setSelectedLog(null)}>
            Close
          </Button>
        }
      >
        {selectedLog && (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
              <p>
                <strong>Actor:</strong>{" "}
                {selectedLog.actorName ??
                  selectedLog.actorEmail ??
                  selectedLog.actorId}
              </p>
              <p>
                <strong>Target ID:</strong>{" "}
                <span className="font-mono">{selectedLog.targetEntityId}</span>
              </p>
              <p>
                <strong>Reason:</strong> {selectedLog.reason ?? "—"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-slate-700">
                Sanitized Event Metadata
              </p>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 overflow-x-auto text-[11px]">
                {JSON.stringify(selectedLog.metadata, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </SuperAdminLayout>
  );
}
