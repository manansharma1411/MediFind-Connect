"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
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
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Toast } from "@/components/ui/Toast";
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
import { getAdminPlatformAnalytics } from "@/services/adminVerificationService";
import { getAdminDataStatusBadge } from "@/lib/adminVerificationUtils";
import type {
  AdminAnalyticsPeriod,
  AdminPlatformAnalyticsData,
} from "@/types/adminVerification";
import type { ApiError } from "@/types/api";

export default function AdminAnalyticsPage() {
  const { session, logout } = usePharmacyAuth();
  const [period, setPeriod] = useState<AdminAnalyticsPeriod>("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [city, setCity] = useState("");

  const [data, setData] = useState<AdminPlatformAnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await getAdminPlatformAnalytics(
          session,
          {
            period,
            ...(period === "custom" && from ? { from } : {}),
            ...(period === "custom" && to ? { to } : {}),
            ...(city.trim() ? { city: city.trim() } : {}),
          },
          signal
        );
        if (signal?.aborted) return;
        setData(res);
        setError(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED") return;
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setError(
          apiErr.message || "Unable to load platform analytics from backend."
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [session, period, from, to, city, logout]
  );

  useEffect(() => {
    if (period === "custom" && (!from || !to)) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => loadAnalytics(controller.signal));
    return () => controller.abort();
  }, [loadAnalytics, period, from, to]);

  const statusBadge = getAdminDataStatusBadge({
    isLoading,
    error,
    source: error ? "unavailable" : "live",
    itemCount: data ? 1 : 0,
  });

  const trends = data?.patientDemand.trends ?? [];
  const maxTrend = Math.max(
    1,
    ...trends.map((t) => Math.max(t.searchVolume, t.unmetSignals ?? 0))
  );
  const categories = data?.patientDemand.popularCategories ?? [];
  const maxCategory = Math.max(1, ...categories.map((c) => c.searchVolume));

  return (
    <SuperAdminLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Platform Analytics" },
        ]}
        title="Platform Analytics"
        description="K-anonymous network availability coverage, search demand trends, and regional fulfillment health."
        badge={
          <Badge variant={statusBadge.variant} dot>
            {statusBadge.label}
          </Badge>
        }
      />

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Select
            label="Reporting Period"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as AdminAnalyticsPeriod);
            }}
            options={[
              { value: "7d", label: "Last 7 Days" },
              { value: "30d", label: "Last 30 Days" },
              { value: "90d", label: "Last 90 Days" },
              { value: "custom", label: "Custom Date Range" },
            ]}
          />
          <Input
            label="City Filter (Optional)"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Bhopal"
          />
          {period === "custom" && (
            <>
              <Input
                label="From (YYYY-MM-DD)"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
              <Input
                label="To (YYYY-MM-DD)"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </>
          )}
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
            void loadAnalytics();
          }}
        />
      ) : !data ? (
        <EmptyState
          title="No Records"
          description="No analytics data returned for the selected filters."
        />
      ) : (
        <div className="space-y-6">
          {(data.patientDemand.isVolumeSuppressed ||
            data.patientDemand.suppressedTrendBuckets > 0) && (
            <Toast
              variant="info"
              title="Privacy Suppression Active"
              description={`K-anonymity threshold (${data.patientDemand.privacyThreshold}) is enforced. ${data.patientDemand.suppressedTrendBuckets} low-volume trend bucket(s) or suppressed aggregates are withheld to protect user privacy.`}
            />
          )}

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Pharmacy Network</CardDescription>
                <CardTitle className="text-2xl text-slate-900">
                  {data.pharmacyNetwork.totalRegistered}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-xs text-slate-600">
                {data.pharmacyNetwork.verified} verified ·{" "}
                {data.pharmacyNetwork.pendingVerification} pending · +
                {data.pharmacyNetwork.newRegistrationsInPeriod} in period
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Medicine Availability</CardDescription>
                <CardTitle className="text-2xl text-teal-700">
                  {typeof data.medicineAvailability.coveragePercent === "number"
                    ? `${data.medicineAvailability.coveragePercent.toFixed(1)}%`
                    : "Unavailable"}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-xs text-slate-600">
                {data.medicineAvailability.availableMedicines} available of{" "}
                {data.medicineAvailability.activeCanonicalMedicines} active
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Anonymized Search Demand</CardDescription>
                <CardTitle className="text-2xl text-slate-900">
                  {data.patientDemand.isVolumeSuppressed ||
                  data.patientDemand.totalSearchVolume === null
                    ? "Suppressed"
                    : data.patientDemand.totalSearchVolume}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-xs text-slate-600">
                Unmet rate:{" "}
                {typeof data.patientDemand.unmetDemandRatePercent === "number"
                  ? `${data.patientDemand.unmetDemandRatePercent.toFixed(1)}%`
                  : "Suppressed / Unavailable"}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Inter-Pharmacy Transfers</CardDescription>
                <CardTitle className="text-2xl text-slate-900">
                  {data.collaboration.totalRequests}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-xs text-slate-600">
                {data.collaboration.completedTransfers} completed ·{" "}
                {typeof data.collaboration.completionRatePercent === "number"
                  ? `${data.collaboration.completionRatePercent.toFixed(1)}% rate`
                  : "Rate unavailable"}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Search Demand Trends Chart */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Aggregated Demand Trends ({data.filters.from} to{" "}
                  {data.filters.to})
                </CardTitle>
                <CardDescription>
                  Daily anonymized search volume vs. unmet demand signals
                </CardDescription>
              </CardHeader>
              <CardContent>
                {trends.length === 0 ? (
                  <EmptyState
                    title="No trend buckets above threshold"
                    description="Trend points below the k-anonymity threshold are suppressed."
                  />
                ) : (
                  <div className="space-y-2">
                    {trends.map((t) => (
                      <div key={t.date} className="space-y-1 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span className="font-mono">{t.date}</span>
                          <span>
                            {t.searchVolume} searches
                            {typeof t.unmetSignals === "number"
                              ? ` · ${t.unmetSignals} unmet`
                              : ""}
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                          <div
                            className="bg-teal-600 h-full"
                            style={{
                              width: `${Math.round(
                                (t.searchVolume / maxTrend) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Popular Therapeutic Categories */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Popular Therapeutic Categories
                </CardTitle>
                <CardDescription>
                  Aggregated category demand meeting privacy threshold
                </CardDescription>
              </CardHeader>
              <CardContent>
                {categories.length === 0 ? (
                  <EmptyState
                    title="No category metrics above threshold"
                    description="Category totals are withheld until sample counts meet the privacy threshold."
                  />
                ) : (
                  <div className="space-y-3">
                    {categories.map((c) => (
                      <div key={c.category} className="space-y-1 text-xs">
                        <div className="flex justify-between text-slate-700">
                          <span className="font-semibold">{c.category}</span>
                          <span>{c.searchVolume}</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="bg-slate-800 h-full"
                            style={{
                              width: `${Math.round(
                                (c.searchVolume / maxCategory) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Regional Insights Table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600" />
                Regional Supply & Demand Insights
              </CardTitle>
              <CardDescription>
                Generated {new Date(data.generatedAt).toLocaleString()}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.regionalInsights.length === 0 ? (
                <EmptyState
                  title="No regional insights available"
                  description="No city-level insights matched the selected filter."
                />
              ) : (
                <TableContainer>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>City</TableHeaderCell>
                      <TableHeaderCell>Pharmacies</TableHeaderCell>
                      <TableHeaderCell>Verified</TableHeaderCell>
                      <TableHeaderCell>Available Medicines</TableHeaderCell>
                      <TableHeaderCell>Demand Signals</TableHeaderCell>
                      <TableHeaderCell>Unmet Signals</TableHeaderCell>
                      <TableHeaderCell>Gap %</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <tbody>
                    {data.regionalInsights.map((r) => (
                      <TableRow key={r.city}>
                        <TableCell className="font-semibold text-slate-900">
                          {r.city}
                        </TableCell>
                        <TableCell>{r.pharmacyCount}</TableCell>
                        <TableCell>{r.verifiedPharmacyCount}</TableCell>
                        <TableCell>{r.availableMedicinesCount}</TableCell>
                        <TableCell>
                          {typeof r.demandSignals === "number"
                            ? r.demandSignals
                            : "Suppressed"}
                        </TableCell>
                        <TableCell>
                          {typeof r.unmetSignals === "number"
                            ? r.unmetSignals
                            : "Suppressed"}
                        </TableCell>
                        <TableCell>
                          {typeof r.supplyDemandGapPercent === "number"
                            ? `${r.supplyDemandGapPercent.toFixed(1)}%`
                            : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </tbody>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </SuperAdminLayout>
  );
}
