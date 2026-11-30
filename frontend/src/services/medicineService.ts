import { apiClient } from "./apiClient.ts";
import type { ApiResponse, ApiError } from "../types/api.ts";
import type {
  Medicine,
  MedicineAvailability,
  MedicineSearchResult,
  PaginatedData,
  PublicPharmacy,
  PublicPharmacyOperatingHour,
} from "../types/medicine.ts";
import {
  DEMO_MEDICINES,
  getDemoAvailabilityForMedicine,
} from "../mock-data/discoveryDemo.ts";

function isPlannedEndpointUnavailable(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const apiErr = err as Partial<ApiError>;
  return (
    apiErr.status === 404 ||
    apiErr.status === 501 ||
    apiErr.code === "API_NOT_CONFIGURED" ||
    apiErr.code === "NETWORK_ERROR"
  );
}

function isCancelledError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as Partial<ApiError>).code === "REQUEST_CANCELLED";
}

export interface SearchMedicinesParams {
  q?: string;
  form?: string;
  page?: number;
  limit?: number;
}

/**
 * Queries GET /api/v1/medicines.
 * Falls back to isolated demo data ONLY when the planned endpoint is not yet live.
 */
export async function searchMedicines(
  params: SearchMedicinesParams,
  signal?: AbortSignal
): Promise<MedicineSearchResult> {
  const { q = "", form, page = 1, limit = 10 } = params;
  const searchParams = new URLSearchParams();
  if (q.trim()) searchParams.set("q", q.trim());
  if (form && form !== "all") searchParams.set("form", form);
  searchParams.set("page", String(page));
  searchParams.set("limit", String(limit));

  try {
    const res = await apiClient.get<
      ApiResponse<
        PaginatedData<Medicine> & {
          didYouMean?: string | null;
          suggestions?: string[];
        }
      >
    >(`/api/v1/medicines?${searchParams.toString()}`, { signal });

    return {
      items: res.data.items,
      pagination: res.data.pagination,
      didYouMean: res.data.didYouMean ?? null,
      suggestions: res.data.suggestions ?? [],
      source: "live",
    };
  } catch (err) {
    if (isCancelledError(err) || !isPlannedEndpointUnavailable(err)) {
      throw err;
    }

    const queryLower = q.trim().toLowerCase();
    const matched = DEMO_MEDICINES.filter((med) => {
      const matchesForm = !form || form === "all" || med.form === form;
      if (!matchesForm) return false;
      if (!queryLower) return true;
      return (
        med.name.toLowerCase().includes(queryLower) ||
        med.genericName.toLowerCase().includes(queryLower) ||
        (med.primaryBrand?.toLowerCase().includes(queryLower) ?? false) ||
        med.brands.some((b) => b.brandName.toLowerCase().includes(queryLower))
      );
    });

    const start = (page - 1) * limit;
    const paged = matched.slice(start, start + limit);

    return {
      items: paged,
      pagination: {
        page,
        limit,
        total: matched.length,
        totalPages: Math.max(1, Math.ceil(matched.length / limit)),
      },
      didYouMean: null,
      suggestions: matched.slice(0, 5).map((m) => m.primaryBrand ?? m.name),
      source: "demo",
      notice:
        "Backend endpoint GET /api/v1/medicines is currently planned. Showing isolated demo data.",
    };
  }
}

export async function getMedicineById(
  id: string,
  signal?: AbortSignal
): Promise<{ medicine: Medicine | null; source: "live" | "demo" }> {
  try {
    const res = await apiClient.get<ApiResponse<Medicine>>(
      `/api/v1/medicines/${encodeURIComponent(id)}`,
      { signal }
    );
    return { medicine: res.data, source: "live" };
  } catch (err) {
    if (isCancelledError(err) || !isPlannedEndpointUnavailable(err)) {
      throw err;
    }
    const found = DEMO_MEDICINES.find((m) => m.id === id) ?? null;
    return { medicine: found, source: "demo" };
  }
}

export interface MedicineAvailabilityPayload {
  medicine?: Medicine | null;
  pharmacies: MedicineAvailability[];
}

export interface MedicinePricesPayload {
  medicine?: Medicine | null;
  comparisons: MedicineAvailability[];
}

export async function getMedicineAvailability(
  id: string,
  coords?: { lat: number; lng: number } | null,
  radiusKm = 10,
  signal?: AbortSignal
): Promise<{
  medicine: Medicine | null;
  pharmacies: MedicineAvailability[];
  source: "live" | "demo";
}> {
  const qs = new URLSearchParams();
  if (coords) {
    qs.set("lat", String(coords.lat));
    qs.set("lng", String(coords.lng));
    qs.set("radiusKm", String(radiusKm));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  try {
    const res = await apiClient.get<ApiResponse<MedicineAvailabilityPayload>>(
      `/api/v1/medicines/${encodeURIComponent(id)}/availability${suffix}`,
      { signal }
    );
    return {
      medicine: res.data.medicine ?? null,
      pharmacies: res.data.pharmacies,
      source: "live",
    };
  } catch (err) {
    if (isCancelledError(err) || !isPlannedEndpointUnavailable(err)) {
      throw err;
    }
    const found = DEMO_MEDICINES.find((m) => m.id === id) ?? null;
    return {
      medicine: found,
      pharmacies: getDemoAvailabilityForMedicine(id, coords),
      source: "demo",
    };
  }
}

export async function getMedicinePrices(
  id: string,
  coords?: { lat: number; lng: number } | null,
  signal?: AbortSignal
): Promise<{
  medicine: Medicine | null;
  comparisons: MedicineAvailability[];
  source: "live" | "demo";
}> {
  const qs = new URLSearchParams();
  if (coords) {
    qs.set("lat", String(coords.lat));
    qs.set("lng", String(coords.lng));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  try {
    const res = await apiClient.get<ApiResponse<MedicinePricesPayload>>(
      `/api/v1/medicines/${encodeURIComponent(id)}/prices${suffix}`,
      { signal }
    );
    return {
      medicine: res.data.medicine ?? null,
      comparisons: res.data.comparisons,
      source: "live",
    };
  } catch (err) {
    if (isCancelledError(err) || !isPlannedEndpointUnavailable(err)) {
      throw err;
    }
    const found = DEMO_MEDICINES.find((m) => m.id === id) ?? null;
    return {
      medicine: found,
      comparisons: getDemoAvailabilityForMedicine(id, coords),
      source: "demo",
    };
  }
}

interface BackendPublicPharmacyRecord {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  area?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  lat?: number | null;
  lng?: number | null;
  distanceKm?: number | null;
  isActive?: boolean;
  is24x7?: boolean;
  operatingHours?: PublicPharmacyOperatingHour[] | null;
  operatingHoursLabel?: string | null;
  isOpenNow?: boolean | null;
  verificationStatus?: string;
  isLicensedVerified?: boolean;
  tier?: PublicPharmacy["tier"];
  updatedAt?: string;
  location?: {
    address?: string | null;
    area?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    lat?: number | null;
    lng?: number | null;
    distanceKm?: number | null;
  } | null;
}

function formatPublicOperatingHoursLabel(
  is24x7: boolean,
  explicitLabel?: string | null,
  entries?: PublicPharmacyOperatingHour[] | null
): string | null {
  if (explicitLabel) return explicitLabel;
  if (is24x7) return "Open 24 Hours";
  if (!Array.isArray(entries) || entries.length === 0) return null;

  const openEntry = entries.find(
    (e) => !e.isClosed && e.openTime && e.closeTime
  );
  if (openEntry?.openTime && openEntry?.closeTime) {
    return `${openEntry.openTime.slice(0, 5)} - ${openEntry.closeTime.slice(0, 5)}`;
  }
  return null;
}

export function mapBackendPublicPharmacy(
  raw: BackendPublicPharmacyRecord
): PublicPharmacy {
  const loc = raw.location;
  const lat =
    typeof loc?.lat === "number"
      ? loc.lat
      : typeof raw.lat === "number"
        ? raw.lat
        : null;
  const lng =
    typeof loc?.lng === "number"
      ? loc.lng
      : typeof raw.lng === "number"
        ? raw.lng
        : null;
  const distanceKm =
    typeof loc?.distanceKm === "number"
      ? loc.distanceKm
      : typeof raw.distanceKm === "number"
        ? raw.distanceKm
        : null;

  const is24x7 = Boolean(raw.is24x7);

  return {
    id: String(raw.id),
    name: raw.name ?? "",
    phone: raw.phone ?? "",
    isActive: raw.isActive ?? true,
    is24x7,
    operatingHours: Array.isArray(raw.operatingHours)
      ? raw.operatingHours
      : null,
    operatingHoursLabel: formatPublicOperatingHoursLabel(
      is24x7,
      raw.operatingHoursLabel,
      raw.operatingHours
    ),
    isOpenNow: raw.isOpenNow ?? null,
    verificationStatus: raw.verificationStatus,
    isLicensedVerified: raw.isLicensedVerified,
    tier: raw.tier ?? "standard",
    updatedAt: raw.updatedAt ?? "",
    location: {
      address: loc?.address ?? raw.address ?? "",
      area: loc?.area ?? raw.area ?? "",
      city: loc?.city ?? raw.city ?? "",
      state: loc?.state ?? raw.state ?? "",
      pincode: loc?.pincode ?? raw.pincode ?? "",
      lat,
      lng,
      distanceKm,
    },
  };
}

export interface ListPublicPharmaciesParams {
  search?: string;
  city?: string;
  area?: string;
  pincode?: string;
  is24x7?: boolean;
  coords?: { lat: number; lng: number } | null;
  radiusKm?: number;
  page?: number;
  limit?: number;
}

export async function listPublicPharmacies(
  params: ListPublicPharmaciesParams = {},
  signal?: AbortSignal
): Promise<{
  items: PublicPharmacy[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  source: "live";
}> {
  const {
    search,
    city,
    area,
    pincode,
    is24x7,
    coords,
    radiusKm,
    page = 1,
    limit = 20,
  } = params;

  const qs = new URLSearchParams();
  if (search?.trim()) qs.set("search", search.trim());
  if (city?.trim()) qs.set("city", city.trim());
  if (area && area !== "all") qs.set("area", area);
  if (pincode?.trim()) qs.set("pincode", pincode.trim());
  if (typeof is24x7 === "boolean") qs.set("is24x7", String(is24x7));
  if (coords) {
    qs.set("lat", String(coords.lat));
    qs.set("lng", String(coords.lng));
    if (typeof radiusKm === "number" && radiusKm > 0) {
      qs.set("radiusKm", String(radiusKm));
    }
  }
  qs.set("page", String(page));
  qs.set("limit", String(limit));

  const res = await apiClient.get<
    ApiResponse<{
      items?: BackendPublicPharmacyRecord[] | null;
      pagination?: {
        page?: number;
        limit?: number;
        total?: number;
        totalPages?: number;
      } | null;
    }>
  >(`/api/v1/pharmacies?${qs.toString()}`, { signal });

  const rawItems = Array.isArray(res.data?.items) ? res.data.items : [];
  const mapped = rawItems.map(mapBackendPublicPharmacy);

  if (coords) {
    mapped.sort((a, b) => {
      const da = a.location.distanceKm;
      const db = b.location.distanceKm;
      if (typeof da === "number" && typeof db === "number") return da - db;
      if (typeof da === "number") return -1;
      if (typeof db === "number") return 1;
      return 0;
    });
  }

  const rawPag = res.data?.pagination;

  return {
    items: mapped,
    pagination: {
      page: rawPag?.page ?? page,
      limit: rawPag?.limit ?? limit,
      total: rawPag?.total ?? mapped.length,
      totalPages: rawPag?.totalPages ?? (mapped.length > 0 ? 1 : 0),
    },
    source: "live",
  };
}
