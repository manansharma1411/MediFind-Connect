import { env } from '../config/env.js';
import {
  adminAnalyticsRepository,
  AdminPlatformAnalyticsDto,
  IAdminAnalyticsRepository,
} from '../repositories/adminAnalyticsRepository.js';
import { applyKAnonymityThreshold } from './demandPrivacyEngine.js';
import { AppError } from '../types/index.js';
import { AnalyticsPeriod } from '../validators/adminAnalyticsValidators.js';

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function resolveDateRange(input: {
  from?: string;
  to?: string;
  period: AnalyticsPeriod;
  now?: Date;
}): { from: string; to: string } {
  const now = input.now ?? new Date();
  const to = input.to ?? formatUtcDate(now);

  if (input.from) {
    const fromMs = Date.parse(`${input.from}T00:00:00Z`);
    const toMs = Date.parse(`${to}T00:00:00Z`);
    if (fromMs > toMs) {
      throw new AppError(400, 'VALIDATION_ERROR', 'from date must not be after to date.');
    }
    const diffDays = Math.ceil((toMs - fromMs) / 86_400_000);
    if (diffDays > 365) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Date range cannot exceed 365 days.');
    }
    return { from: input.from, to };
  }

  const days = input.period === '7d' ? 6 : input.period === '90d' ? 89 : 29;
  const toDate = new Date(`${to}T00:00:00Z`);
  const fromDate = new Date(toDate.getTime() - days * 86_400_000);
  return { from: formatUtcDate(fromDate), to };
}

interface CacheEntry {
  value: AdminPlatformAnalyticsDto;
  expiresAt: number;
}

export class AdminAnalyticsService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly repo: IAdminAnalyticsRepository = adminAnalyticsRepository,
    private readonly minThreshold: number = env.DEMAND_MIN_THRESHOLD,
    private readonly cacheTtlMs: number = 60_000
  ) {}

  clearCache(): void {
    this.cache.clear();
  }

  async getPlatformAnalytics(query: {
    from?: string;
    to?: string;
    period: AnalyticsPeriod;
    city?: string;
  }): Promise<AdminPlatformAnalyticsDto> {
    const { from, to } = resolveDateRange({
      from: query.from,
      to: query.to,
      period: query.period,
    });
    const city = query.city?.trim() || null;
    const cacheKey = `${from}::${to}::${query.period}::${(city ?? '').toLowerCase()}::${this.minThreshold}`;

    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, cacheHit: true };
    }

    const raw = await this.repo.getPlatformAnalytics({
      from,
      to,
      period: query.period,
      city,
      minThreshold: this.minThreshold,
    });

    // Defense-in-depth Phase 8 k-anonymity enforcement
    const threshold = this.minThreshold;
    const trendsRes = applyKAnonymityThreshold(
      raw.patientDemand.trends.map((t) => ({ ...t, signalCount: t.searchVolume })),
      threshold
    );
    const categoriesRes = applyKAnonymityThreshold(
      raw.patientDemand.popularCategories.map((c) => ({ ...c, signalCount: c.searchVolume })),
      threshold
    );
    const regionalRes = applyKAnonymityThreshold(
      raw.patientDemand.regionalDemand.map((r) => ({ ...r, signalCount: r.searchVolume })),
      threshold
    );

    const totalVolume =
      raw.patientDemand.totalSearchVolume !== null &&
      raw.patientDemand.totalSearchVolume >= threshold
        ? raw.patientDemand.totalSearchVolume
        : null;

    const unmetVolume =
      totalVolume !== null &&
      raw.patientDemand.unmetDemandSignals !== null &&
      raw.patientDemand.unmetDemandSignals >= threshold
        ? raw.patientDemand.unmetDemandSignals
        : null;

    const unmetRate =
      totalVolume !== null && unmetVolume !== null && totalVolume > 0
        ? Math.round((unmetVolume / totalVolume) * 10000) / 100
        : null;

    const result: AdminPlatformAnalyticsDto = {
      filters: raw.filters,
      pharmacyNetwork: raw.pharmacyNetwork,
      medicineAvailability: raw.medicineAvailability,
      patientDemand: {
        privacyThreshold: threshold,
        isVolumeSuppressed: totalVolume === null,
        totalSearchVolume: totalVolume,
        unmetDemandSignals: unmetVolume,
        unmetDemandRatePercent: unmetRate,
        suppressedTrendBuckets:
          raw.patientDemand.suppressedTrendBuckets + trendsRes.suppressedCount,
        trends: trendsRes.visible.map(({ date, searchVolume, unmetSignals }) => ({
          date,
          searchVolume,
          unmetSignals: unmetSignals !== null && unmetSignals >= threshold ? unmetSignals : null,
        })),
        popularCategories: categoriesRes.visible.map(({ category, searchVolume }) => ({
          category,
          searchVolume,
        })),
        regionalDemand: regionalRes.visible.map(({ city: c, searchVolume, unmetSignals }) => ({
          city: c,
          searchVolume,
          unmetSignals: unmetSignals !== null && unmetSignals >= threshold ? unmetSignals : null,
        })),
      },
      collaboration: raw.collaboration,
      regionalInsights: raw.regionalInsights.map((r) => {
        const safeDemand =
          r.demandSignals !== null && r.demandSignals >= threshold ? r.demandSignals : null;
        const safeUnmet =
          safeDemand !== null && r.unmetSignals !== null && r.unmetSignals >= threshold
            ? r.unmetSignals
            : null;
        const safeGap =
          safeDemand !== null && safeUnmet !== null && safeDemand > 0
            ? Math.round((safeUnmet / safeDemand) * 10000) / 100
            : null;
        return {
          ...r,
          demandSignals: safeDemand,
          unmetSignals: safeUnmet,
          supplyDemandGapPercent: safeGap,
        };
      }),
      generatedAt: new Date().toISOString(),
      cacheHit: false,
    };

    if (this.cacheTtlMs > 0) {
      this.cache.set(cacheKey, {
        value: result,
        expiresAt: Date.now() + this.cacheTtlMs,
      });
    }

    return result;
  }
}

export const adminAnalyticsService = new AdminAnalyticsService();
