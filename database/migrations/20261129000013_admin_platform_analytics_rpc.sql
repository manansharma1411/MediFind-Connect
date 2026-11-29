-- ==============================================================================
-- MediFind Connect Migration: Super Admin Platform Analytics Aggregate RPC
-- Migration: 20261129000013_admin_platform_analytics_rpc.sql
-- Author: Person B (Backend & Database Architect)
--
-- Notes:
--   - Performs all counts, sums, and groupings inside PostgreSQL so raw
--     records are never loaded into Node.js.
--   - Avoids double-counting across pharmacy/location/inventory joins via
--     pre-aggregated CTEs.
--   - Enforces Phase 8 k-anonymity minimum aggregation threshold (`p_min_threshold`)
--     on all patient demand totals, trends, categories, and regional gaps.
--   - Strictly granted to `service_role` only.
-- ==============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS idx_pharmacies_created_at
  ON pharmacies (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_created_at
  ON stock_transfers (created_at DESC);

CREATE OR REPLACE FUNCTION get_admin_platform_analytics(
  p_from DATE,
  p_to DATE,
  p_period VARCHAR DEFAULT '30d',
  p_city VARCHAR DEFAULT NULL,
  p_min_threshold INT DEFAULT 5
)
RETURNS JSONB AS $$
DECLARE
  v_city TEXT := NULLIF(trim(COALESCE(p_city, '')), '');
  v_threshold INT := GREATEST(COALESCE(p_min_threshold, 5), 3);
  v_bucket_unit TEXT := CASE WHEN p_period = '90d' THEN 'week' ELSE 'day' END;

  v_pharmacy_network JSONB;
  v_medicine_availability JSONB;
  v_patient_demand JSONB;
  v_collaboration JSONB;
  v_regional_insights JSONB;
BEGIN
  -- 1. Pharmacy Network Summary (deduplicated at pharmacy_id grain)
  WITH scoped_pharmacies AS (
    SELECT DISTINCT
      p.id,
      p.verification_status,
      p.is_licensed_verified,
      p.is_active,
      p.created_at
    FROM pharmacies p
    LEFT JOIN pharmacy_locations pl ON pl.pharmacy_id = p.id
    WHERE v_city IS NULL OR lower(COALESCE(pl.city, '')) = lower(v_city)
  )
  SELECT jsonb_build_object(
    'totalRegistered', COUNT(*),
    'verified', COUNT(*) FILTER (WHERE verification_status = 'VERIFIED' OR is_licensed_verified = true),
    'pendingVerification', COUNT(*) FILTER (WHERE verification_status = 'PENDING'),
    'rejected', COUNT(*) FILTER (WHERE verification_status = 'REJECTED'),
    'suspended', COUNT(*) FILTER (WHERE verification_status = 'SUSPENDED'),
    'active', COUNT(*) FILTER (WHERE is_active = true),
    'newRegistrationsInPeriod', COUNT(*) FILTER (WHERE created_at::date BETWEEN p_from AND p_to)
  )
  INTO v_pharmacy_network
  FROM scoped_pharmacies;

  -- 2. Medicine Availability Summary (aggregated per canonical medicine_id)
  WITH scoped_pharmacies AS (
    SELECT DISTINCT p.id
    FROM pharmacies p
    LEFT JOIN pharmacy_locations pl ON pl.pharmacy_id = p.id
    WHERE p.is_active = true
      AND (v_city IS NULL OR lower(COALESCE(pl.city, '')) = lower(v_city))
  ),
  med_stock AS (
    SELECT
      m.id AS medicine_id,
      m.is_active,
      COALESCE(SUM(GREATEST(pi.quantity_available - pi.quantity_reserved, 0)), 0) AS total_net_qty,
      COALESCE(SUM(pi.reorder_threshold), 0) AS total_threshold,
      COUNT(pi.id) AS batch_count
    FROM medicines m
    LEFT JOIN pharmacy_inventory pi
      ON pi.medicine_id = m.id
      AND pi.expiry_date >= CURRENT_DATE
      AND pi.pharmacy_id IN (SELECT id FROM scoped_pharmacies)
    GROUP BY m.id, m.is_active
  ),
  med_stats AS (
    SELECT
      COUNT(*) AS total_canonical,
      COUNT(*) FILTER (WHERE is_active = true) AS active_canonical,
      COUNT(*) FILTER (WHERE is_active = true AND total_net_qty > 0) AS available_count,
      COUNT(*) FILTER (WHERE is_active = true AND total_net_qty > 0 AND total_net_qty <= total_threshold) AS low_stock_count,
      COUNT(*) FILTER (WHERE is_active = true AND total_net_qty = 0) AS out_of_stock_count
    FROM med_stock
  )
  SELECT jsonb_build_object(
    'totalCanonicalMedicines', total_canonical,
    'activeCanonicalMedicines', active_canonical,
    'availableMedicines', available_count,
    'lowStockMedicines', low_stock_count,
    'outOfStockMedicines', out_of_stock_count,
    'coveragePercent', CASE
      WHEN active_canonical = 0 THEN NULL
      ELSE ROUND((available_count::numeric / active_canonical::numeric) * 100, 2)
    END
  )
  INTO v_medicine_availability
  FROM med_stats;

  -- 3. Patient Demand (k-anonymous & threshold-suppressed)
  WITH scoped_demand AS (
    SELECT
      dda.bucket_date,
      dda.medicine_id,
      dda.city,
      dda.search_outcome,
      dda.signal_count,
      COALESCE(m.therapeutic_class, 'Uncategorized') AS category
    FROM demand_daily_aggregates dda
    LEFT JOIN medicines m ON m.id = dda.medicine_id
    WHERE dda.bucket_date BETWEEN p_from AND p_to
      AND (v_city IS NULL OR lower(dda.city) = lower(v_city))
  ),
  overall_totals AS (
    SELECT
      COALESCE(SUM(signal_count), 0) AS total_signals,
      COALESCE(SUM(signal_count) FILTER (
        WHERE search_outcome IN ('NO_MATCH', 'NO_ELIGIBLE_NEARBY_STOCK', 'PARTIAL_AVAILABILITY')
      ), 0) AS unmet_signals
    FROM scoped_demand
  ),
  trend_buckets AS (
    SELECT
      date_trunc(v_bucket_unit, bucket_date)::date AS bucket,
      SUM(signal_count) AS signals,
      SUM(signal_count) FILTER (
        WHERE search_outcome IN ('NO_MATCH', 'NO_ELIGIBLE_NEARBY_STOCK', 'PARTIAL_AVAILABILITY')
      ) AS unmet_signals
    FROM scoped_demand
    GROUP BY 1
    ORDER BY 1 ASC
  ),
  category_buckets AS (
    SELECT
      category,
      SUM(signal_count) AS signals
    FROM scoped_demand
    GROUP BY category
    ORDER BY signals DESC
  ),
  city_demand_buckets AS (
    SELECT
      city,
      SUM(signal_count) AS signals,
      SUM(signal_count) FILTER (
        WHERE search_outcome IN ('NO_MATCH', 'NO_ELIGIBLE_NEARBY_STOCK', 'PARTIAL_AVAILABILITY')
      ) AS unmet_signals
    FROM scoped_demand
    WHERE city <> 'UNKNOWN'
    GROUP BY city
    ORDER BY signals DESC
  )
  SELECT jsonb_build_object(
    'privacyThreshold', v_threshold,
    'isVolumeSuppressed', (SELECT total_signals < v_threshold FROM overall_totals),
    'totalSearchVolume', (SELECT CASE WHEN total_signals >= v_threshold THEN total_signals ELSE NULL END FROM overall_totals),
    'unmetDemandSignals', (SELECT CASE WHEN total_signals >= v_threshold AND unmet_signals >= v_threshold THEN unmet_signals ELSE NULL END FROM overall_totals),
    'unmetDemandRatePercent', (
      SELECT CASE
        WHEN total_signals < v_threshold OR total_signals = 0 THEN NULL
        WHEN unmet_signals < v_threshold THEN NULL
        ELSE ROUND((unmet_signals::numeric / total_signals::numeric) * 100, 2)
      END
      FROM overall_totals
    ),
    'suppressedTrendBuckets', (SELECT COUNT(*) FROM trend_buckets WHERE signals < v_threshold),
    'trends', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'date', to_char(bucket, 'YYYY-MM-DD'),
        'searchVolume', signals,
        'unmetSignals', CASE WHEN unmet_signals >= v_threshold THEN unmet_signals ELSE NULL END
      ) ORDER BY bucket ASC)
      FROM trend_buckets
      WHERE signals >= v_threshold
    ), '[]'::jsonb),
    'popularCategories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'category', category,
        'searchVolume', signals
      ) ORDER BY signals DESC)
      FROM (SELECT * FROM category_buckets WHERE signals >= v_threshold LIMIT 10) c
    ), '[]'::jsonb),
    'regionalDemand', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'city', city,
        'searchVolume', signals,
        'unmetSignals', CASE WHEN unmet_signals >= v_threshold THEN unmet_signals ELSE NULL END
      ) ORDER BY signals DESC)
      FROM (SELECT * FROM city_demand_buckets WHERE signals >= v_threshold LIMIT 20) r
    ), '[]'::jsonb)
  )
  INTO v_patient_demand;

  -- 4. Collaboration / Stock Transfers Summary
  WITH scoped_transfers AS (
    SELECT DISTINCT
      st.id,
      st.status
    FROM stock_transfers st
    LEFT JOIN pharmacy_locations req_loc ON req_loc.pharmacy_id = st.requesting_pharmacy_id
    LEFT JOIN pharmacy_locations sup_loc ON sup_loc.pharmacy_id = st.supplying_pharmacy_id
    WHERE st.created_at::date BETWEEN p_from AND p_to
      AND (
        v_city IS NULL
        OR lower(COALESCE(req_loc.city, '')) = lower(v_city)
        OR lower(COALESCE(sup_loc.city, '')) = lower(v_city)
      )
  )
  SELECT jsonb_build_object(
    'totalRequests', COUNT(*),
    'pendingRequests', COUNT(*) FILTER (WHERE status IN ('REQUESTED', 'APPROVED', 'DISPATCHED')),
    'completedTransfers', COUNT(*) FILTER (WHERE status = 'RECEIVED'),
    'rejectedOrCancelled', COUNT(*) FILTER (WHERE status IN ('REJECTED', 'CANCELLED')),
    'completionRatePercent', CASE
      WHEN COUNT(*) = 0 THEN NULL
      ELSE ROUND((COUNT(*) FILTER (WHERE status = 'RECEIVED')::numeric / COUNT(*)::numeric) * 100, 2)
    END
  )
  INTO v_collaboration
  FROM scoped_transfers;

  -- 5. Regional Insights (City-wise pharmacy coverage + availability + thresholded supply-demand gap)
  WITH city_pharmacies AS (
    SELECT
      pl.city,
      COUNT(DISTINCT p.id) AS pharmacy_count,
      COUNT(DISTINCT p.id) FILTER (WHERE p.verification_status = 'VERIFIED' OR p.is_licensed_verified = true) AS verified_count,
      COUNT(DISTINCT pi.medicine_id) FILTER (
        WHERE p.is_active = true
          AND pi.expiry_date >= CURRENT_DATE
          AND (pi.quantity_available - pi.quantity_reserved) > 0
      ) AS available_medicines_count
    FROM pharmacy_locations pl
    JOIN pharmacies p ON p.id = pl.pharmacy_id
    LEFT JOIN pharmacy_inventory pi ON pi.pharmacy_id = p.id
    WHERE v_city IS NULL OR lower(pl.city) = lower(v_city)
    GROUP BY pl.city
  ),
  city_demand AS (
    SELECT
      dda.city,
      SUM(dda.signal_count) AS total_signals,
      SUM(dda.signal_count) FILTER (
        WHERE dda.search_outcome IN ('NO_MATCH', 'NO_ELIGIBLE_NEARBY_STOCK', 'PARTIAL_AVAILABILITY')
      ) AS unmet_signals
    FROM demand_daily_aggregates dda
    WHERE dda.bucket_date BETWEEN p_from AND p_to
      AND dda.city <> 'UNKNOWN'
      AND (v_city IS NULL OR lower(dda.city) = lower(v_city))
    GROUP BY dda.city
  ),
  combined_cities AS (
    SELECT
      COALESCE(cp.city, cd.city) AS city,
      COALESCE(cp.pharmacy_count, 0) AS pharmacy_count,
      COALESCE(cp.verified_count, 0) AS verified_count,
      COALESCE(cp.available_medicines_count, 0) AS available_medicines_count,
      COALESCE(cd.total_signals, 0) AS total_signals,
      COALESCE(cd.unmet_signals, 0) AS unmet_signals
    FROM city_pharmacies cp
    FULL OUTER JOIN city_demand cd ON lower(cp.city) = lower(cd.city)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'city', city,
    'pharmacyCount', pharmacy_count,
    'verifiedPharmacyCount', verified_count,
    'availableMedicinesCount', available_medicines_count,
    'demandSignals', CASE WHEN total_signals >= v_threshold THEN total_signals ELSE NULL END,
    'unmetSignals', CASE WHEN total_signals >= v_threshold AND unmet_signals >= v_threshold THEN unmet_signals ELSE NULL END,
    'supplyDemandGapPercent', CASE
      WHEN total_signals < v_threshold OR total_signals = 0 THEN NULL
      WHEN unmet_signals < v_threshold THEN NULL
      ELSE ROUND((unmet_signals::numeric / total_signals::numeric) * 100, 2)
    END
  ) ORDER BY pharmacy_count DESC, city ASC), '[]'::jsonb)
  INTO v_regional_insights
  FROM combined_cities;

  RETURN jsonb_build_object(
    'filters', jsonb_build_object(
      'from', to_char(p_from, 'YYYY-MM-DD'),
      'to', to_char(p_to, 'YYYY-MM-DD'),
      'period', p_period,
      'city', v_city
    ),
    'pharmacyNetwork', v_pharmacy_network,
    'medicineAvailability', v_medicine_availability,
    'patientDemand', v_patient_demand,
    'collaboration', v_collaboration,
    'regionalInsights', v_regional_insights
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

REVOKE ALL ON FUNCTION get_admin_platform_analytics(DATE, DATE, VARCHAR, VARCHAR, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION get_admin_platform_analytics(DATE, DATE, VARCHAR, VARCHAR, INT) TO service_role;

COMMIT;
