"use client";

import React, { useCallback, useEffect, useState } from "react";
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
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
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
import { listAdminUsers } from "@/services/adminVerificationService";
import { getAdminDataStatusBadge } from "@/lib/adminVerificationUtils";
import type {
  AdminUserAccountStatus,
  AdminUserRecord,
  PlatformUserRole,
} from "@/types/adminVerification";
import type { PaginationMeta } from "@/types/aiIntelligence";
import type { ApiError } from "@/types/api";

const PAGE_SIZE = 20;

const ROLE_LABELS: Record<PlatformUserRole, string> = {
  super_admin: "Super Admin",
  network_admin: "Network Admin",
  admin: "Admin",
  pharmacy_owner: "Pharmacy Owner",
  pharmacy_staff: "Pharmacy Staff",
  patient: "Patient",
};

export default function AdminUsersPage() {
  const { session, logout } = usePharmacyAuth();
  const [items, setItems] = useState<AdminUserRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [role, setRole] = useState<PlatformUserRole | "ALL">("ALL");
  const [status, setStatus] = useState<AdminUserAccountStatus | "ALL">("ALL");
  const [sortBy, setSortBy] = useState<
    "createdAt" | "name" | "email" | "role"
  >("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await listAdminUsers(
          session,
          {
            search,
            role,
            status,
            sortBy,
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
          apiErr.message || "Unable to load users from the backend."
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [session, search, role, status, sortBy, sortOrder, page, logout]
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadUsers(controller.signal));
    return () => controller.abort();
  }, [loadUsers]);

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
          { label: "Users" },
        ]}
        title="User & Role Management"
        description="Manage platform administrators, pharmacy owners, and account access states."
        badge={
          <Badge variant={statusBadge.variant} dot>
            {statusBadge.label}
          </Badge>
        }
      />

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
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
              placeholder="Search by name or email..."
            />
          </div>
          <Select
            label="Role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value as PlatformUserRole | "ALL");
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Roles" },
              { value: "super_admin", label: "Super Admin" },
              { value: "network_admin", label: "Network Admin" },
              { value: "admin", label: "Admin" },
              { value: "pharmacy_owner", label: "Pharmacy Owner" },
              { value: "pharmacy_staff", label: "Pharmacy Staff" },
              { value: "patient", label: "Patient" },
            ]}
          />
          <Select
            label="Account Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as AdminUserAccountStatus | "ALL");
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Statuses" },
              { value: "ACTIVE", label: "Active" },
              { value: "SUSPENDED", label: "Suspended" },
            ]}
          />
          <Select
            label="Sort By"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, order] = e.target.value.split(":") as [
                "createdAt" | "name" | "email" | "role",
                "asc" | "desc",
              ];
              setSortBy(field);
              setSortOrder(order);
              setPage(1);
            }}
            options={[
              { value: "createdAt:desc", label: "Newest Joined" },
              { value: "createdAt:asc", label: "Oldest Joined" },
              { value: "name:asc", label: "Name (A–Z)" },
              { value: "email:asc", label: "Email (A–Z)" },
              { value: "role:asc", label: "Role (A–Z)" },
            ]}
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
            void loadUsers();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Records"
          description="No registered users match the current search and filter criteria."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Platform Accounts ({totalRecords})
            </CardTitle>
            <CardDescription>
              Live user & role records from GET /api/v1/admin/users
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <TableContainer>
              <TableHead>
                <tr>
                  <TableHeaderCell>User</TableHeaderCell>
                  <TableHeaderCell>Email</TableHeaderCell>
                  <TableHeaderCell>Role</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Associated Pharmacy</TableHeaderCell>
                  <TableHeaderCell>Joined</TableHeaderCell>
                  <TableHeaderCell>Last Sign-In</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {items.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <p className="font-semibold text-slate-900">
                        {u.displayName}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {u.email ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          u.role === "super_admin" ||
                          u.role === "network_admin" ||
                          u.role === "admin"
                            ? "brand"
                            : u.role === "pharmacy_owner" ||
                              u.role === "pharmacy_staff"
                            ? "info"
                            : "neutral"
                        }
                      >
                        {ROLE_LABELS[u.role] ?? u.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={u.status === "ACTIVE" ? "success" : "error"}
                      >
                        {u.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-700">
                      {u.associatedPharmacy ? (
                        <div>
                          <p className="font-medium text-slate-900">
                            {u.associatedPharmacy.name}
                          </p>
                          <p className="text-slate-500">
                            {u.associatedPharmacy.verificationStatus}
                          </p>
                        </div>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {u.createdAt
                        ? new Date(u.createdAt).toLocaleDateString()
                        : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {u.lastSignInAt
                        ? new Date(u.lastSignInAt).toLocaleDateString()
                        : "Never"}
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
    </SuperAdminLayout>
  );
}
