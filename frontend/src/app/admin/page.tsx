"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ClipboardCheck,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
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
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { Toast } from "@/components/ui/Toast";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import {
  listAdminAuditLogs,
  listAdminMedicines,
  listAdminPharmacies,
  listAdminUsers,
} from "@/services/adminVerificationService";
import {
  formatUtcTimestamp,
  getAdminDataStatusBadge,
} from "@/lib/adminVerificationUtils";
import type {
  AdminAuditLogRecord,
  AdminPharmacyVerificationRecord,
  AdminVerificationSummary,
} from "@/types/adminVerification";
import type { ApiError } from "@/types/api";

function getAuditActionVariant(
  action: string
): "success" | "error" | "warning" | "info" | "neutral" {
  switch (action) {
    case "APPROVE":
    case "REACTIVATE":
    case "CREATE":
      return "success";
    case "REJECT":
    case "SUSPEND":
    case "DEACTIVATE":
      return "error";
    case "REOPEN":
    case "ROLE_CHANGE":
      return "warning";
    case "UPDATE":
      return "info";
    default:
      return "neutral";
  }
}

function getSettledErrorMessage(reason: unknown, fallback: string): string {
  const apiErr = reason as Partial<ApiError> | undefined;
  if (apiErr?.status === 403) {
    return apiErr.message || "Forbidden: administrator access is required.";
  }
  return apiErr?.message || fallback;
}

export default function SuperAdminOverviewPage() {
  const { session, logout } = usePharmacyAuth();

  const [summary, setSummary] = useState<AdminVerificationSummary | null>(null);
  const [recentRegistrations, setRecentRegistrations] = useState<
    AdminPharmacyVerificationRecord[]
  >([]);
  const [pharmaciesError, setPharmaciesError] = useState<string | null>(null);

  const [totalUsers, setTotalUsers] = useState<number | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [totalMedicines, setTotalMedicines] = useState<number | null>(null);
  const [medicinesError, setMedicinesError] = useState<string | null>(null);

  const [recentAuditLogs, setRecentAuditLogs] = useState<AdminAuditLogRecord[]>(
    []
  );
  const [auditLogsError, setAuditLogsError] = useState<string | null>(null);

  const [source, setSource] = useState<"live" | "unavailable">("unavailable");
  const [notice, setNotice] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadDashboard = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;

      const [pharmaciesRes, usersRes, medicinesRes, auditRes] =
        await Promise.allSettled([
          listAdminPharmacies(session, { status: "ALL" }, signal),
          listAdminUsers(session, { page: 1, limit: 1 }, signal),
          listAdminMedicines(session, { page: 1, limit: 1 }, signal),
          listAdminAuditLogs(
            session,
            { page: 1, limit: 6, sortOrder: "desc" },
            signal
          ),
        ]);

      if (signal?.aborted) return;

      const rejected = [pharmaciesRes, usersRes, medicinesRes, auditRes].filter(
        (r): r is PromiseRejectedResult => r.status === "rejected"
      );

      if (
        rejected.some(
          (r) => (r.reason as Partial<ApiError> | undefined)?.status === 401
        )
      ) {
        logout();
        return;
      }

      if (pharmaciesRes.status === "fulfilled") {
        setSource(pharmaciesRes.value.source);
        setNotice(pharmaciesRes.value.notice);
        if (pharmaciesRes.value.data) {
          setSummary(pharmaciesRes.value.data.summary);
          setRecentRegistrations(pharmaciesRes.value.data.items.slice(0, 5));
        }
        setPharmaciesError(null);
      } else {
        const err = pharmaciesRes.reason as Partial<ApiError> | undefined;
        if (err?.code !== "REQUEST_CANCELLED") {
          setSource("unavailable");
          setPharmaciesError(
            getSettledErrorMessage(
              err,
              "Unable to load pharmacy verification overview."
            )
          );
        }
      }

      if (usersRes.status === "fulfilled") {
        setTotalUsers(usersRes.value.pagination.total ?? null);
        setUsersError(null);
      } else {
        const err = usersRes.reason as Partial<ApiError> | undefined;
        if (err?.code !== "REQUEST_CANCELLED") {
          setTotalUsers(null);
          setUsersError(
            getSettledErrorMessage(err, "Unable to load registered user count.")
          );
        }
      }

      if (medicinesRes.status === "fulfilled") {
        setTotalMedicines(medicinesRes.value.pagination.total ?? null);
        setMedicinesError(null);
      } else {
        const err = medicinesRes.reason as Partial<ApiError> | undefined;
        if (err?.code !== "REQUEST_CANCELLED") {
          setTotalMedicines(null);
          setMedicinesError(
            getSettledErrorMessage(err, "Unable to load medicine catalog count.")
          );
        }
      }

      if (auditRes.status === "fulfilled") {
        setRecentAuditLogs(auditRes.value.items);
        setAuditLogsError(null);
      } else {
        const err = auditRes.reason as Partial<ApiError> | undefined;
        if (err?.code !== "REQUEST_CANCELLED") {
          setRecentAuditLogs([]);
          setAuditLogsError(
            getSettledErrorMessage(err, "Unable to load recent admin activity.")
          );
        }
      }

      setIsLoading(false);
      setIsRefreshing(false);
    },
    [session, logout]
  );

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return loadDashboard(controller.signal);
      }
      return undefined;
    });
    return () => controller.abort();
  }, [session, loadDashboard]);

  const handleRefresh = useCallback(() => {
    if (!session || isLoading || isRefreshing) return;
    setIsRefreshing(true);
    void loadDashboard();
  }, [session, isLoading, isRefreshing, loadDashboard]);

  const anyError =
    pharmaciesError || usersError || medicinesError || auditLogsError;
  const allFailed = Boolean(
    pharmaciesError && usersError && medicinesError && auditLogsError
  );

  const statusBadge = getAdminDataStatusBadge({
    isLoading,
    error: allFailed ? anyError : null,
    source:
      pharmaciesError &&
      usersError &&
      medicinesError &&
      auditLogsError
        ? "unavailable"
        : source === "live" ||
            totalUsers !== null ||
            totalMedicines !== null ||
            !auditLogsError
          ? "live"
          : "unavailable",
    itemCount:
      recentRegistrations.length +
      recentAuditLogs.length +
      (totalUsers ?? 0) +
      (totalMedicines ?? 0),
  });

  return (
    <SuperAdminLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Overview" },
        ]}
        title="Platform Control Overview"
        description="Centralized MediFind Connect governance across pharmacy verification, users, medicine catalog, and audit history."
        badge={
          <Badge variant={statusBadge.variant} dot>
            {statusBadge.label}
          </Badge>
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleRefresh}
            disabled={isLoading || isRefreshing}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        }
      />

      {notice && (
        <Toast
          variant="warning"
          title="API Unavailable"
          description={notice}
        />
      )}

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : allFailed ? (
        <ErrorState
          title="Failed to load admin overview"
          description={anyError || "Unable to load platform admin overview."}
        />
      ) : (
        <div className="space-y-6">
          {/* Platform KPIs — real backend data only, never hardcoded */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Registered Pharmacies</CardDescription>
                <CardTitle className="text-2xl text-slate-900">
                  {pharmaciesError
                    ? "Unavailable"
                    : (summary?.totalRegisteredCount ?? 0)}
                </CardTitle>
              </CardHeader>
              {pharmaciesError && (
                <CardContent className="pt-0 text-xs text-rose-700">
                  {pharmaciesError}
                </CardContent>
              )}
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Pending Verification Requests</CardDescription>
                <CardTitle className="text-2xl text-amber-700">
                  {pharmaciesError
                    ? "Unavailable"
                    : (summary?.pendingCount ?? 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <Link
                  href="/admin/pharmacy-verification"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
                >
                  Review Verification Queue <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Verified Pharmacies</CardDescription>
                <CardTitle className="text-2xl text-emerald-700">
                  {pharmaciesError
                    ? "Unavailable"
                    : (summary?.verifiedCount ?? 0)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Rejected Pharmacies</CardDescription>
                <CardTitle className="text-2xl text-rose-700">
                  {pharmaciesError
                    ? "Unavailable"
                    : (summary?.rejectedCount ?? 0)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Registered Users</CardDescription>
                <CardTitle className="text-2xl text-slate-900">
                  {usersError ? "Unavailable" : (totalUsers ?? 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                {usersError ? (
                  <p className="text-xs text-rose-700">{usersError}</p>
                ) : (
                  <Link
                    href="/admin/users"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
                  >
                    Manage Users <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Medicine Listings</CardDescription>
                <CardTitle className="text-2xl text-slate-900">
                  {medicinesError ? "Unavailable" : (totalMedicines ?? 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                {medicinesError ? (
                  <p className="text-xs text-rose-700">{medicinesError}</p>
                ) : (
                  <Link
                    href="/admin/medicines"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
                  >
                    Open Medicine Catalog <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-teal-600" />
                  Recent Pharmacy Registrations
                </CardTitle>
                <CardDescription>
                  Latest stores submitted for verification review
                </CardDescription>
              </CardHeader>
              <CardContent>
                {pharmaciesError ? (
                  <ErrorState
                    title="Failed to load pharmacy registrations"
                    description={pharmaciesError}
                  />
                ) : recentRegistrations.length === 0 ? (
                  <EmptyState
                    title="No recent registrations"
                    description="No pharmacy applications have been submitted yet."
                  />
                ) : (
                  <ul className="space-y-2.5 text-sm">
                    {recentRegistrations.map((r) => (
                      <li
                        key={r.id}
                        className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{r.name}</p>
                          <p className="text-xs text-slate-500">
                            {r.area}, {r.city} ·{" "}
                            {new Date(r.registeredAt).toLocaleDateString()}
                          </p>
                        </div>
                        <Badge variant="warning">{r.verificationStatus}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-600" />
                    Recent Admin Activity
                  </CardTitle>
                  <CardDescription>
                    Verification approvals, rejections, and audit events
                  </CardDescription>
                </div>
                <Link
                  href="/admin/audit-logs"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 shrink-0"
                >
                  View All <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </CardHeader>
              <CardContent>
                {auditLogsError ? (
                  <ErrorState
                    title="Failed to load admin activity"
                    description={auditLogsError}
                  />
                ) : recentAuditLogs.length === 0 ? (
                  <EmptyState
                    title="No admin activity recorded"
                    description="No administrative audit events have been logged yet."
                  />
                ) : (
                  <ul className="space-y-2.5 text-sm">
                    {recentAuditLogs.map((log) => (
                      <li
                        key={log.id}
                        className="p-3 rounded-xl border border-slate-200 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={getAuditActionVariant(log.action)}>
                              {log.action}
                            </Badge>
                            <span className="font-semibold text-slate-900 truncate">
                              {log.targetLabel ||
                                `${log.targetEntityType} ${log.targetEntityId}`}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            By {log.actorName || log.actorEmail || log.actorId} ·{" "}
                            {log.targetEntityType}
                            {log.reason ? ` · ${log.reason}` : ""}
                          </p>
                        </div>
                        <span className="text-xs text-slate-500 shrink-0 whitespace-nowrap">
                          {formatUtcTimestamp(log.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </SuperAdminLayout>
  );
}
