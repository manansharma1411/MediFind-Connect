"use client";

import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PharmacyPortalLayout } from "@/components/layout/PharmacyPortalLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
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
import { DemoNoticeBanner } from "@/components/shared/DemoNoticeBanner";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import {
  getStockHistory,
  type PaginationSummary,
} from "@/services/pharmacyService";
import type { StockMovementRecord } from "@/types/pharmacy";
import type { ApiError } from "@/types/api";
import { cn } from "@/lib/cn";

const PAGE_SIZE = 20;

export default function PharmacyStockHistoryPage() {
  const { session, logout } = usePharmacyAuth();
  const [records, setRecords] = useState<StockMovementRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationSummary>({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [source, setSource] = useState<"live" | "preview" | "unavailable">(
    "unavailable"
  );
  const [notice, setNotice] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [movementFilter, setMovementFilter] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await getStockHistory(
          session,
          {
            ...(debouncedQuery.trim() ? { q: debouncedQuery.trim() } : {}),
            ...(movementFilter !== "all"
              ? { movementType: movementFilter }
              : {}),
            sortOrder: "desc",
            page,
            limit: PAGE_SIZE,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setRecords(res.data ?? []);
        setPagination(
          res.pagination ?? {
            page,
            limit: PAGE_SIZE,
            total: res.data?.length ?? 0,
            totalPages: (res.data?.length ?? 0) > 0 ? 1 : 0,
          }
        );
        setSource(res.source);
        setNotice(res.notice);
        setError(null);
        setErrorStatus(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED" || controller.signal.aborted) {
          return;
        }
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setRecords([]);
        setErrorStatus(apiErr.status ?? null);
        if (apiErr.status === 400) {
          setError(
            apiErr.message ||
              "Invalid stock history query parameters. Please adjust filters and try again."
          );
        } else if (apiErr.status === 403) {
          setError(
            apiErr.message ||
              "Your account lacks pharmacy access or staff membership to view stock history."
          );
        } else if (apiErr.status === 404) {
          setError(
            apiErr.message ||
              "Pharmacy or stock history resource was not found."
          );
        } else if (apiErr.status && apiErr.status >= 500) {
          setError(
            apiErr.message ||
              "A backend server error occurred while loading stock history."
          );
        } else {
          setError(apiErr.message || "Failed to load stock history.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [session, logout, debouncedQuery, movementFilter, page]);

  const hasActiveFilters =
    Boolean(debouncedQuery.trim()) || movementFilter !== "all";
  const totalPages = Math.max(1, pagination.totalPages || 1);

  return (
    <PharmacyPortalLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Home", href: "/" },
          { label: "Pharmacy Portal", href: "/pharmacy/dashboard" },
          { label: "Stock History" },
        ]}
        title="Stock Movement History"
        description="Chronological audit log of inward restocks, sales, adjustments, and disposals."
        badge={
          source === "live" ? (
            <Badge variant="success" dot>
              Live API
            </Badge>
          ) : source === "preview" ? (
            <Badge variant="warning" dot>
              UI Preview Data
            </Badge>
          ) : undefined
        }
      />

      {notice && (
        <DemoNoticeBanner
          title={source === "preview" ? "Preview Mode" : "Notice"}
          description={notice}
        />
      )}

      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-3">
          <SearchInput
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setQuery("");
              setDebouncedQuery("");
              setPage(1);
            }}
            placeholder="Search by medicine, reason, or staff..."
            aria-label="Search stock history"
          />
          <div className="w-full sm:w-52 shrink-0">
            <Select
              aria-label="Filter by movement type"
              value={movementFilter}
              onChange={(e) => {
                setMovementFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: "all", label: "All Movement Types" },
                { value: "INWARD", label: "Inward" },
                { value: "OUTWARD", label: "Outward" },
                { value: "ADJUSTMENT", label: "Adjustment" },
                { value: "DISPOSAL", label: "Disposal" },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState
          title={
            errorStatus === 400
              ? "Invalid Request (400)"
              : errorStatus === 403
                ? "Pharmacy Access Denied (403)"
                : errorStatus === 404
                  ? "Stock History Not Found (404)"
                  : errorStatus && errorStatus >= 500
                    ? "Backend Error (500)"
                    : "Unable to load history"
          }
          description={error}
        />
      ) : records.length === 0 ? (
        hasActiveFilters ? (
          <EmptyState
            title="No matching stock movements"
            description="Try clearing your search or movement type filter."
            actionLabel="Reset Filters"
            onAction={() => {
              setQuery("");
              setDebouncedQuery("");
              setMovementFilter("all");
              setPage(1);
            }}
          />
        ) : (
          <EmptyState
            title="No stock movements yet"
            description="No inward restocks, sales, or inventory adjustments have been recorded for this pharmacy."
          />
        )
      ) : (
        <div className="space-y-4">
          <TableContainer>
            <TableHead>
              <tr>
                <TableHeaderCell>Medicine</TableHeaderCell>
                <TableHeaderCell>Movement</TableHeaderCell>
                <TableHeaderCell>Changed</TableHeaderCell>
                <TableHeaderCell>Prev → New</TableHeaderCell>
                <TableHeaderCell>Reason</TableHeaderCell>
                <TableHeaderCell>User</TableHeaderCell>
                <TableHeaderCell>Timestamp</TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {records.map((rec) => (
                <TableRow key={rec.id}>
                  <TableCell className="font-semibold text-slate-900">
                    {rec.medicineName}
                  </TableCell>
                  <TableCell>
                    <Badge variant="neutral">{rec.movementType}</Badge>
                  </TableCell>
                  <TableCell
                    className={cn(
                      "font-mono font-bold",
                      rec.quantityChanged >= 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    )}
                  >
                    {rec.quantityChanged >= 0
                      ? `+${rec.quantityChanged}`
                      : rec.quantityChanged}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-600">
                    {rec.previousQuantity} → {rec.newQuantity}
                  </TableCell>
                  <TableCell className="text-xs">
                    {rec.reason.replace(/_/g, " ")}
                  </TableCell>
                  <TableCell className="text-xs text-slate-700">
                    {rec.actorName}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-500">
                    {new Date(rec.createdAt).toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </TableContainer>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Showing {(pagination.page - 1) * pagination.limit + 1}–
                {Math.min(
                  pagination.page * pagination.limit,
                  pagination.total
                )}{" "}
                of {pagination.total} movements
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pagination.page <= 1}
                >
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                  Previous
                </Button>
                <span className="font-semibold">
                  Page {pagination.page} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={pagination.page >= totalPages}
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </PharmacyPortalLayout>
  );
}
