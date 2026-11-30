"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Map as MapIcon,
  MapPin,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/States";
import { LocationPicker } from "@/features/location/LocationPicker";
import { PharmacyMapPanel } from "@/features/location/PharmacyMapPanel";
import { listPublicPharmacies } from "@/services/medicineService";
import type {
  PaginationMeta,
  PublicPharmacy,
  UserLocationState,
} from "@/types/medicine";
import type { ApiError } from "@/types/api";
import { cn } from "@/lib/cn";

const PAGE_SIZE = 20;

export default function PharmaciesPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [area, setArea] = useState("all");
  const [only24x7, setOnly24x7] = useState(false);
  const [radiusKm, setRadiusKm] = useState<string>("25");
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<"split" | "list">("split");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [location, setLocation] = useState<UserLocationState>({
    status: "idle",
    coords: null,
    label: "No location selected",
    source: "none",
  });

  const [pharmacies, setPharmacies] = useState<PublicPharmacy[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const fetchPharmacies = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const parsedRadius =
          location.coords && radiusKm !== "all" ? Number(radiusKm) : undefined;

        const res = await listPublicPharmacies(
          {
            ...(debouncedSearch.trim()
              ? { search: debouncedSearch.trim() }
              : {}),
            area,
            ...(only24x7 ? { is24x7: true } : {}),
            coords: location.coords,
            ...(parsedRadius ? { radiusKm: parsedRadius } : {}),
            page,
            limit: PAGE_SIZE,
          },
          signal
        );
        if (signal?.aborted) return;
        setPharmacies(res.items);
        setPagination(res.pagination);
        setIsLoaded(true);
        setError(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED" || signal?.aborted) return;
        setPharmacies([]);
        setIsLoaded(false);
        setError(
          apiErr.message || "Unable to load pharmacies from the server."
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [debouncedSearch, area, only24x7, location.coords, radiusKm, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return fetchPharmacies(controller.signal);
      }
      return undefined;
    });
    return () => controller.abort();
  }, [fetchPharmacies]);

  const handleRetry = useCallback(() => {
    setIsLoading(true);
    setError(null);
    void fetchPharmacies();
  }, [fetchPharmacies]);

  const handleLocationChange = useCallback((next: UserLocationState) => {
    setLocation(next);
    setPage(1);
  }, []);

  const hasActiveFilters =
    Boolean(debouncedSearch.trim()) ||
    area !== "all" ||
    only24x7 ||
    Boolean(location.coords);

  const totalPages = Math.max(1, pagination.totalPages || 1);

  return (
    <PageContainer className="py-8 sm:py-12 space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Pharmacies" }]}
        title="Partner Pharmacies"
        description="Locate verified community pharmacies, operating hours, and coordinates across the network."
        badge={
          isLoaded && !error ? (
            <Badge variant="success" dot>
              Live API
            </Badge>
          ) : undefined
        }
      />

      <LocationPicker location={location} onChange={handleLocationChange} />

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="w-full sm:w-64">
                <SearchInput
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  onClear={() => {
                    setSearchQuery("");
                    setDebouncedSearch("");
                    setPage(1);
                  }}
                  placeholder="Search pharmacy, city, or PIN..."
                  aria-label="Search pharmacies"
                />
              </div>

              <div className="w-full sm:w-48">
                <Select
                  aria-label="Filter by area"
                  value={area}
                  onChange={(e) => {
                    setArea(e.target.value);
                    setPage(1);
                  }}
                  options={[
                    { value: "all", label: "All Areas" },
                    { value: "MP Nagar Zone-I", label: "MP Nagar Zone-I" },
                    { value: "Arera Colony", label: "Arera Colony" },
                    { value: "New Market", label: "New Market" },
                  ]}
                />
              </div>

              {location.coords && (
                <div className="w-full sm:w-40">
                  <Select
                    aria-label="Filter by radius"
                    value={radiusKm}
                    onChange={(e) => {
                      setRadiusKm(e.target.value);
                      setPage(1);
                    }}
                    options={[
                      { value: "5", label: "Within 5 km" },
                      { value: "10", label: "Within 10 km" },
                      { value: "25", label: "Within 25 km" },
                      { value: "50", label: "Within 50 km" },
                      { value: "all", label: "Any Distance" },
                    ]}
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setOnly24x7((prev) => !prev);
                  setPage(1);
                }}
                className={cn(
                  "h-11 px-4 rounded-xl text-xs font-semibold border transition-colors cursor-pointer",
                  only24x7
                    ? "bg-teal-600 text-white border-teal-600"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                )}
              >
                24x7 Stores Only
              </button>
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 self-start">
              <button
                type="button"
                onClick={() => setViewMode("split")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer",
                  viewMode === "split"
                    ? "bg-white text-teal-700 shadow-xs"
                    : "text-slate-600"
                )}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Map & List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer",
                  viewMode === "list"
                    ? "bg-white text-teal-700 shadow-xs"
                    : "text-slate-600"
                )}
              >
                <List className="w-3.5 h-3.5" />
                <span>List Only</span>
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState
          title="Unable to load pharmacies"
          description={error}
          actionLabel="Retry"
          onAction={handleRetry}
        />
      ) : pharmacies.length === 0 ? (
        <EmptyState
          title={
            hasActiveFilters
              ? "No matching pharmacies"
              : "No pharmacies registered yet"
          }
          description={
            hasActiveFilters
              ? "Try clearing your search, area, radius, or 24x7 filter."
              : "No verified partner pharmacies were returned by the directory."
          }
          actionLabel={hasActiveFilters ? "Show All" : undefined}
          onAction={
            hasActiveFilters
              ? () => {
                  setSearchQuery("");
                  setDebouncedSearch("");
                  setArea("all");
                  setOnly24x7(false);
                  setRadiusKm("25");
                  setPage(1);
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          <div
            className={cn(
              "grid grid-cols-1 gap-6 items-start",
              viewMode === "split" && "lg:grid-cols-12"
            )}
          >
            <div
              className={cn(
                "space-y-4",
                viewMode === "split"
                  ? "lg:col-span-6"
                  : "grid grid-cols-1 md:grid-cols-2 gap-4 space-y-0"
              )}
            >
              {pharmacies.map((pharm) => (
                <Card
                  key={pharm.id}
                  interactive
                  onClick={() => setSelectedId(pharm.id)}
                  className={cn(
                    "cursor-pointer",
                    selectedId === pharm.id &&
                      "border-teal-500 ring-2 ring-teal-500/20"
                  )}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          {pharm.is24x7 && <Badge variant="brand">24x7</Badge>}
                          {(pharm.verificationStatus === "VERIFIED" ||
                            pharm.isLicensedVerified) && (
                            <Badge variant="success">
                              <ShieldCheck className="w-3 h-3 mr-1" />
                              Verified
                            </Badge>
                          )}
                          {typeof pharm.isOpenNow === "boolean" &&
                            !pharm.is24x7 && (
                              <Badge
                                variant={
                                  pharm.isOpenNow ? "success" : "neutral"
                                }
                                dot
                              >
                                {pharm.isOpenNow ? "Open Now" : "Closed"}
                              </Badge>
                            )}
                        </div>
                        <CardTitle>{pharm.name}</CardTitle>
                        <CardDescription className="flex items-center gap-1.5 mt-1">
                          <MapPin className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          <span>
                            {[
                              pharm.location.address,
                              pharm.location.area,
                              pharm.location.city,
                              pharm.location.pincode,
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        </CardDescription>
                      </div>
                      {typeof pharm.location.distanceKm === "number" && (
                        <span className="text-xs font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-100 shrink-0">
                          {pharm.location.distanceKm} km
                        </span>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="pt-0 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    {pharm.operatingHoursLabel && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {pharm.operatingHoursLabel}
                      </span>
                    )}
                    {pharm.phone && (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        {pharm.phone}
                      </span>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>

            {viewMode === "split" && (
              <div className="lg:col-span-6 lg:sticky lg:top-24">
                <PharmacyMapPanel
                  selectedId={selectedId}
                  onSelectMarker={setSelectedId}
                  markers={pharmacies
                    .filter(
                      (p) =>
                        typeof p.location.lat === "number" &&
                        typeof p.location.lng === "number"
                    )
                    .map((p) => ({
                      id: p.id,
                      name: p.name,
                      area: p.location.area,
                      address: p.location.address,
                      lat: p.location.lat,
                      lng: p.location.lng,
                      distanceKm: p.location.distanceKm ?? null,
                      statusLabel: p.is24x7
                        ? "24x7"
                        : (p.operatingHoursLabel ?? undefined),
                    }))}
                />
              </div>
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Showing {(pagination.page - 1) * pagination.limit + 1}–
                {Math.min(
                  pagination.page * pagination.limit,
                  pagination.total
                )}{" "}
                of {pagination.total} pharmacies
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
    </PageContainer>
  );
}
