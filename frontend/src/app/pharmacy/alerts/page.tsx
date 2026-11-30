"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { PharmacyPortalLayout } from "@/components/layout/PharmacyPortalLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { SearchInput } from "@/components/ui/SearchInput";
import { Card, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/States";
import { DemoNoticeBanner } from "@/components/shared/DemoNoticeBanner";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import { getPharmacyAlerts } from "@/services/pharmacyService";
import { filterPharmacyAlerts } from "@/lib/pharmacyUtils";
import type {
  PharmacyAlertItem,
  PharmacyAlertSummary,
  PharmacyAlertType,
} from "@/types/pharmacy";
import type { ApiError } from "@/types/api";
import { cn } from "@/lib/cn";

function renderAlertBadge(type: PharmacyAlertType) {
  switch (type) {
    case "LOW_STOCK":
      return <Badge variant="warning">Low Stock</Badge>;
    case "OUT_OF_STOCK":
      return <Badge variant="error">Out of Stock</Badge>;
    case "NEAR_EXPIRY":
      return <Badge variant="warning">Near Expiry</Badge>;
    case "EXPIRED":
      return <Badge variant="error">Expired</Badge>;
  }
}

function renderSeverityBadge(severity?: string) {
  if (!severity) return null;
  return severity === "CRITICAL" ? (
    <Badge variant="error" dot>
      CRITICAL
    </Badge>
  ) : (
    <Badge variant="warning" dot>
      {severity}
    </Badge>
  );
}

function renderAlertIcon(type: PharmacyAlertType) {
  switch (type) {
    case "LOW_STOCK":
      return <AlertTriangle className="w-5 h-5 text-amber-600" />;
    case "OUT_OF_STOCK":
    case "EXPIRED":
      return <XCircle className="w-5 h-5 text-rose-600" />;
    case "NEAR_EXPIRY":
      return <Clock className="w-5 h-5 text-amber-600" />;
  }
}

export default function PharmacyAlertsPage() {
  const { session, logout } = usePharmacyAuth();
  const [alerts, setAlerts] = useState<PharmacyAlertItem[]>([]);
  const [summary, setSummary] = useState<PharmacyAlertSummary | null>(null);
  const [source, setSource] = useState<"live" | "preview" | "unavailable">(
    "unavailable"
  );
  const [notice, setNotice] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"all" | PharmacyAlertType>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const loadAlerts = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await getPharmacyAlerts(session, signal, 30);
        if (signal?.aborted) return;
        setAlerts(res.data ?? []);
        setSummary(res.alertSummary ?? null);
        setSource(res.source);
        setNotice(res.notice);
        setError(null);
        setErrorStatus(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED" || signal?.aborted) return;
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setAlerts([]);
        setSummary(null);
        setErrorStatus(apiErr.status ?? null);
        if (apiErr.status === 403) {
          setError(
            apiErr.message ||
              "Your account lacks pharmacy access or staff membership to view alerts."
          );
        } else if (apiErr.status === 404) {
          setError(
            apiErr.message || "Pharmacy or alerts resource was not found."
          );
        } else {
          setError(
            apiErr.message ||
              "Failed to load pharmacy alerts. Please check your connection and retry."
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [session, logout]
  );

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return loadAlerts(controller.signal);
      }
      return undefined;
    });
    return () => controller.abort();
  }, [session, loadAlerts]);

  const handleRetry = useCallback(() => {
    if (!session || isRefreshing) return;
    setIsRefreshing(true);
    void loadAlerts();
  }, [session, isRefreshing, loadAlerts]);

  const filtered = useMemo(
    () =>
      filterPharmacyAlerts(alerts, {
        category: activeTab,
        query: searchQuery,
      }),
    [alerts, activeTab, searchQuery]
  );

  const counts = {
    total: summary?.total ?? alerts.length,
    lowStock:
      summary?.lowStock ??
      alerts.filter((a) => a.type === "LOW_STOCK").length,
    outOfStock:
      summary?.outOfStock ??
      alerts.filter((a) => a.type === "OUT_OF_STOCK").length,
    nearExpiry:
      summary?.nearExpiry ??
      alerts.filter((a) => a.type === "NEAR_EXPIRY").length,
    expired:
      summary?.expired ?? alerts.filter((a) => a.type === "EXPIRED").length,
  };

  return (
    <PharmacyPortalLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Home", href: "/" },
          { label: "Pharmacy Portal", href: "/pharmacy/dashboard" },
          { label: "Alerts" },
        ]}
        title="Inventory & Expiry Alerts"
        description="Actionable alerts for low stock, out-of-stock SKUs, near-expiry batches, and expired stock."
        badge={
          source === "live" ? (
            <Badge
              variant={counts.total > 0 ? "warning" : "success"}
              dot
            >
              {counts.total > 0 ? `${counts.total} Active` : "Live API"}
            </Badge>
          ) : source === "preview" ? (
            <Badge variant="warning" dot>
              UI Preview Data
            </Badge>
          ) : undefined
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleRetry}
            disabled={isLoading || isRefreshing}
          >
            <RefreshCw
              className={cn(
                "w-3.5 h-3.5 mr-1.5",
                isRefreshing && "animate-spin"
              )}
            />
            Refresh
          </Button>
        }
      />

      {notice && (
        <DemoNoticeBanner
          title={source === "preview" ? "Preview Mode" : "Notice"}
          description={notice}
        />
      )}

      <div className="space-y-4">
        <SearchInput
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery("")}
          placeholder="Search by medicine name, batch number, or message..."
          aria-label="Search inventory and expiry alerts"
        />

        <Tabs
          activeTab={activeTab}
          onChange={(id) => setActiveTab(id as "all" | PharmacyAlertType)}
          tabs={[
            { id: "all", label: "All Alerts", count: counts.total },
            { id: "LOW_STOCK", label: "Low Stock", count: counts.lowStock },
            {
              id: "OUT_OF_STOCK",
              label: "Out of Stock",
              count: counts.outOfStock,
            },
            {
              id: "NEAR_EXPIRY",
              label: "Near Expiry",
              count: counts.nearExpiry,
            },
            { id: "EXPIRED", label: "Expired", count: counts.expired },
          ]}
        />
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState
          title={
            errorStatus === 403
              ? "Pharmacy Access Denied (403)"
              : errorStatus === 404
                ? "Alerts Not Found (404)"
                : "Unable to load alerts"
          }
          description={error}
          actionLabel={errorStatus === 403 ? undefined : "Retry"}
          onAction={errorStatus === 403 ? undefined : handleRetry}
        />
      ) : alerts.length === 0 ? (
        <EmptyState
          title="No active alerts"
          description="All monitored inventory items are healthy with sufficient stock and valid expiry dates."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching alerts"
          description="No alerts match the selected category or search query."
          actionLabel="Clear Search & Filters"
          onAction={() => {
            setSearchQuery("");
            setActiveTab("all");
          }}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((alert) => (
            <Card key={alert.id} interactive>
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                    {renderAlertIcon(alert.type)}
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderAlertBadge(alert.type)}
                      {renderSeverityBadge(alert.severity)}
                      <span className="font-bold text-sm text-slate-900">
                        {alert.medicineName}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">
                      {alert.message || alert.detail}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      {alert.batchNumber && (
                        <span>
                          Batch:{" "}
                          <strong className="text-slate-700">
                            {alert.batchNumber}
                          </strong>
                        </span>
                      )}
                      {typeof alert.quantityAvailable === "number" && (
                        <span>
                          Qty:{" "}
                          <strong className="text-slate-700">
                            {alert.quantityAvailable}
                          </strong>
                        </span>
                      )}
                      {typeof alert.reorderThreshold === "number" && (
                        <span>
                          Threshold:{" "}
                          <strong className="text-slate-700">
                            {alert.reorderThreshold}
                          </strong>
                        </span>
                      )}
                      {alert.expiryDate && (
                        <span>
                          Expiry:{" "}
                          <strong className="text-slate-700">
                            {alert.expiryDate}
                          </strong>
                        </span>
                      )}
                      {typeof alert.daysToExpiry === "number" && (
                        <span>
                          {alert.daysToExpiry <= 0
                            ? `Expired ${Math.abs(alert.daysToExpiry)}d ago`
                            : `${alert.daysToExpiry} days until expiry`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <Link
                    href={`/pharmacy/inventory/adjust?itemId=${encodeURIComponent(
                      alert.inventoryItemId
                    )}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 text-teal-800 hover:bg-teal-100 text-xs font-semibold transition-colors"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Open Inventory Item</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </PharmacyPortalLayout>
  );
}
