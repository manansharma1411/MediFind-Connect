import { getServiceSupabaseClient } from '../config/supabase.js';
import { AppError } from '../types/index.js';
import { AnalyticsPeriod } from '../validators/adminAnalyticsValidators.js';

export interface PlatformAnalyticsFilters {
  from: string;
  to: string;
  period: AnalyticsPeriod;
  city: string | null;
}

export interface PharmacyNetworkAnalytics {
  totalRegistered: number;
  verified: number;
  pendingVerification: number;
  rejected: number;
  suspended: number;
  active: number;
  newRegistrationsInPeriod: number;
}

export interface MedicineAvailabilityAnalytics {
  totalCanonicalMedicines: number;
  activeCanonicalMedicines: number;
  availableMedicines: number;
  lowStockMedicines: number;
  outOfStockMedicines: number;
  coveragePercent: number | null;
}

export interface DemandTrendPoint {
  date: string;
  searchVolume: number;
  unmetSignals: number | null;
}

export interface PopularCategoryMetric {
  category: string;
  searchVolume: number;
}

export interface RegionalDemandMetric {
  city: string;
  searchVolume: number;
  unmetSignals: number | null;
}

export interface PatientDemandAnalytics {
  privacyThreshold: number;
  isVolumeSuppressed: boolean;
  totalSearchVolume: number | null;
  unmetDemandSignals: number | null;
  unmetDemandRatePercent: number | null;
  suppressedTrendBuckets: number;
  trends: DemandTrendPoint[];
  popularCategories: PopularCategoryMetric[];
  regionalDemand: RegionalDemandMetric[];
}

export interface CollaborationAnalytics {
  totalRequests: number;
  pendingRequests: number;
  completedTransfers: number;
  rejectedOrCancelled: number;
  completionRatePercent: number | null;
}

export interface RegionalInsightEntry {
  city: string;
  pharmacyCount: number;
  verifiedPharmacyCount: number;
  availableMedicinesCount: number;
  demandSignals: number | null;
  unmetSignals: number | null;
  supplyDemandGapPercent: number | null;
}

export interface AdminPlatformAnalyticsDto {
  filters: PlatformAnalyticsFilters;
  pharmacyNetwork: PharmacyNetworkAnalytics;
  medicineAvailability: MedicineAvailabilityAnalytics;
  patientDemand: PatientDemandAnalytics;
  collaboration: CollaborationAnalytics;
  regionalInsights: RegionalInsightEntry[];
  generatedAt: string;
  cacheHit?: boolean;
}

export interface IAdminAnalyticsRepository {
  getPlatformAnalytics(params: {
    from: string;
    to: string;
    period: AnalyticsPeriod;
    city: string | null;
    minThreshold: number;
  }): Promise<Omit<AdminPlatformAnalyticsDto, 'generatedAt' | 'cacheHit'>>;
}

export class SupabaseAdminAnalyticsRepository implements IAdminAnalyticsRepository {
  private getClient() {
    const client = getServiceSupabaseClient();
    if (!client) {
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection is not configured.');
    }
    return client;
  }

  async getPlatformAnalytics(params: {
    from: string;
    to: string;
    period: AnalyticsPeriod;
    city: string | null;
    minThreshold: number;
  }): Promise<Omit<AdminPlatformAnalyticsDto, 'generatedAt' | 'cacheHit'>> {
    const client = this.getClient();
    const { data, error } = await client.rpc('get_admin_platform_analytics', {
      p_from: params.from,
      p_to: params.to,
      p_period: params.period,
      p_city: params.city,
      p_min_threshold: params.minThreshold,
    });

    if (error) {
      throw new AppError(
        500,
        'DATABASE_ERROR',
        `Failed to compute platform analytics: ${error.message}`
      );
    }

    const payload = (data || {}) as Record<string, unknown>;
    return {
      filters: (payload.filters as PlatformAnalyticsFilters) ?? {
        from: params.from,
        to: params.to,
        period: params.period,
        city: params.city,
      },
      pharmacyNetwork: (payload.pharmacyNetwork as PharmacyNetworkAnalytics) ?? {
        totalRegistered: 0,
        verified: 0,
        pendingVerification: 0,
        rejected: 0,
        suspended: 0,
        active: 0,
        newRegistrationsInPeriod: 0,
      },
      medicineAvailability: (payload.medicineAvailability as MedicineAvailabilityAnalytics) ?? {
        totalCanonicalMedicines: 0,
        activeCanonicalMedicines: 0,
        availableMedicines: 0,
        lowStockMedicines: 0,
        outOfStockMedicines: 0,
        coveragePercent: null,
      },
      patientDemand: (payload.patientDemand as PatientDemandAnalytics) ?? {
        privacyThreshold: params.minThreshold,
        isVolumeSuppressed: true,
        totalSearchVolume: null,
        unmetDemandSignals: null,
        unmetDemandRatePercent: null,
        suppressedTrendBuckets: 0,
        trends: [],
        popularCategories: [],
        regionalDemand: [],
      },
      collaboration: (payload.collaboration as CollaborationAnalytics) ?? {
        totalRequests: 0,
        pendingRequests: 0,
        completedTransfers: 0,
        rejectedOrCancelled: 0,
        completionRatePercent: null,
      },
      regionalInsights: (payload.regionalInsights as RegionalInsightEntry[]) ?? [],
    };
  }
}

export const adminAnalyticsRepository = new SupabaseAdminAnalyticsRepository();
