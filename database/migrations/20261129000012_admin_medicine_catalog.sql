-- ==============================================================================
-- MediFind Connect Migration: Super Admin Master Medicine Catalog & Audit Log
-- Migration: 20261129000012_admin_medicine_catalog.sql
-- Author: Person B (Backend & Database Architect)
--
-- Notes:
--   - Reuses existing `medicines`, `medicine_brands`, and `pharmacy_inventory`
--     tables. Never creates a duplicate medicine registry or breaks inventory FKs.
--   - Adds `is_active`, `created_by`, and `updated_by` columns to `medicines` so
--     administrators can deactivate/reactivate canonical medicines without
--     physical deletion.
--   - Updates `search_medicines_ranked` so patient search returns active
--     canonical medicines (`m.is_active = true`).
--   - Adds immutable `admin_medicine_events` audit log and atomic RPCs
--     (`admin_create_medicine_atomic`, `admin_update_medicine_atomic`).
-- ==============================================================================

BEGIN;

-- 1. Extend canonical `medicines` table with soft-activation & actor tracking
ALTER TABLE medicines
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_medicines_is_active
  ON medicines (is_active);

-- 2. Ensure patient medicine search only surfaces active canonical medicines
CREATE OR REPLACE FUNCTION search_medicines_ranked(
  p_query TEXT,
  p_form TEXT DEFAULT NULL,
  p_limit INT DEFAULT 20,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  generic_name VARCHAR,
  display_name VARCHAR,
  therapeutic_class VARCHAR,
  dosage_form VARCHAR,
  strength VARCHAR,
  pack_size VARCHAR,
  is_prescription_required BOOLEAN,
  storage_condition VARCHAR,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  match_rank INT,
  similarity_score REAL,
  total_count BIGINT
) AS $$
DECLARE
  v_clean TEXT := lower(trim(regexp_replace(COALESCE(p_query, ''), '\s+', ' ', 'g')));
BEGIN
  RETURN QUERY
  WITH scored AS (
    SELECT
      m.*,
      CASE
        WHEN v_clean = '' THEN 1
        WHEN lower(m.generic_name) = v_clean THEN 1
        WHEN EXISTS (
          SELECT 1 FROM medicine_brands mb
          WHERE mb.medicine_id = m.id AND lower(mb.brand_name) = v_clean
        ) THEN 2
        WHEN lower(m.generic_name) LIKE v_clean || '%'
          OR lower(m.display_name) LIKE v_clean || '%'
          OR EXISTS (
            SELECT 1 FROM medicine_brands mb
            WHERE mb.medicine_id = m.id AND lower(mb.brand_name) LIKE v_clean || '%'
          ) THEN 3
        WHEN lower(m.generic_name) LIKE '%' || v_clean || '%'
          OR lower(m.display_name) LIKE '%' || v_clean || '%'
          OR EXISTS (
            SELECT 1 FROM medicine_brands mb
            WHERE mb.medicine_id = m.id AND lower(mb.brand_name) LIKE '%' || v_clean || '%'
          ) THEN 4
        ELSE 5
      END AS m_rank,
      GREATEST(
        similarity(lower(m.generic_name), v_clean),
        similarity(lower(m.display_name), v_clean),
        COALESCE((
          SELECT MAX(similarity(lower(mb.brand_name), v_clean))
          FROM medicine_brands mb WHERE mb.medicine_id = m.id
        ), 0::REAL)
      ) AS sim_score
    FROM medicines m
    WHERE m.is_active = true
      AND (p_form IS NULL OR lower(m.dosage_form) = lower(p_form))
      AND (
        v_clean = ''
        OR lower(m.generic_name) LIKE '%' || v_clean || '%'
        OR lower(m.display_name) LIKE '%' || v_clean || '%'
        OR EXISTS (
          SELECT 1 FROM medicine_brands mb
          WHERE mb.medicine_id = m.id AND lower(mb.brand_name) LIKE '%' || v_clean || '%'
        )
        OR similarity(lower(m.generic_name), v_clean) >= 0.25
        OR similarity(lower(m.display_name), v_clean) >= 0.25
        OR EXISTS (
          SELECT 1 FROM medicine_brands mb
          WHERE mb.medicine_id = m.id AND similarity(lower(mb.brand_name), v_clean) >= 0.25
        )
      )
  )
  SELECT
    s.id,
    s.generic_name,
    s.display_name,
    s.therapeutic_class,
    s.dosage_form,
    s.strength,
    s.pack_size,
    s.is_prescription_required,
    s.storage_condition,
    s.created_at,
    s.updated_at,
    s.m_rank,
    s.sim_score,
    COUNT(*) OVER() AS total_count
  FROM scored s
  ORDER BY s.m_rank ASC, s.sim_score DESC, s.display_name ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

-- 3. Immutable Admin Medicine Audit Log
CREATE TABLE IF NOT EXISTS admin_medicine_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  medicine_id UUID NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
  action VARCHAR(30) NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'DEACTIVATE', 'REACTIVATE')),
  admin_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason TEXT,
  changes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_medicine_events_med_created
  ON admin_medicine_events (medicine_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_admin_medicine_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_medicine_events is immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_admin_medicine_events_update ON admin_medicine_events;
CREATE TRIGGER trg_prevent_admin_medicine_events_update
  BEFORE UPDATE OR DELETE ON admin_medicine_events
  FOR EACH ROW EXECUTE FUNCTION prevent_admin_medicine_events_mutation();

ALTER TABLE admin_medicine_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_medicine_events FROM anon, authenticated;
GRANT ALL ON TABLE admin_medicine_events TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 4. Atomic Transactional RPC: Create Canonical Medicine + Brand Aliases + Audit Event
CREATE OR REPLACE FUNCTION admin_create_medicine_atomic(
  p_admin_user_id UUID,
  p_generic_name VARCHAR,
  p_display_name VARCHAR,
  p_therapeutic_class VARCHAR DEFAULT NULL,
  p_dosage_form VARCHAR DEFAULT 'Tablet',
  p_strength VARCHAR DEFAULT '',
  p_pack_size VARCHAR DEFAULT 'Standard Pack',
  p_is_prescription_required BOOLEAN DEFAULT false,
  p_storage_condition VARCHAR DEFAULT 'Ambient',
  p_is_active BOOLEAN DEFAULT true,
  p_brands JSONB DEFAULT '[]'::jsonb,
  p_reason TEXT DEFAULT 'Initial catalog entry'
)
RETURNS UUID AS $$
DECLARE
  v_medicine_id UUID;
  v_brand JSONB;
BEGIN
  INSERT INTO medicines (
    generic_name,
    display_name,
    therapeutic_class,
    dosage_form,
    strength,
    pack_size,
    is_prescription_required,
    storage_condition,
    is_active,
    created_by,
    updated_by
  )
  VALUES (
    p_generic_name,
    p_display_name,
    p_therapeutic_class,
    p_dosage_form,
    p_strength,
    p_pack_size,
    COALESCE(p_is_prescription_required, false),
    COALESCE(p_storage_condition, 'Ambient'),
    COALESCE(p_is_active, true),
    p_admin_user_id,
    p_admin_user_id
  )
  RETURNING id INTO v_medicine_id;

  IF p_brands IS NOT NULL AND jsonb_typeof(p_brands) = 'array' THEN
    FOR v_brand IN SELECT * FROM jsonb_array_elements(p_brands)
    LOOP
      INSERT INTO medicine_brands (medicine_id, brand_name, manufacturer)
      VALUES (
        v_medicine_id,
        trim(v_brand->>'brandName'),
        COALESCE(NULLIF(trim(v_brand->>'manufacturer'), ''), 'Generic / Unspecified')
      );
    END LOOP;
  END IF;

  INSERT INTO admin_medicine_events (
    medicine_id,
    action,
    admin_user_id,
    reason,
    changes
  )
  VALUES (
    v_medicine_id,
    'CREATE',
    p_admin_user_id,
    p_reason,
    jsonb_build_object(
      'genericName', p_generic_name,
      'displayName', p_display_name,
      'dosageForm', p_dosage_form,
      'strength', p_strength,
      'packSize', p_pack_size,
      'isActive', COALESCE(p_is_active, true),
      'brandCount', COALESCE(jsonb_array_length(p_brands), 0)
    )
  );

  RETURN v_medicine_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Atomic Transactional RPC: Update Canonical Medicine + Optional Brand Sync + Audit Event
CREATE OR REPLACE FUNCTION admin_update_medicine_atomic(
  p_medicine_id UUID,
  p_admin_user_id UUID,
  p_generic_name VARCHAR DEFAULT NULL,
  p_display_name VARCHAR DEFAULT NULL,
  p_therapeutic_class VARCHAR DEFAULT NULL,
  p_clear_therapeutic_class BOOLEAN DEFAULT false,
  p_dosage_form VARCHAR DEFAULT NULL,
  p_strength VARCHAR DEFAULT NULL,
  p_pack_size VARCHAR DEFAULT NULL,
  p_is_prescription_required BOOLEAN DEFAULT NULL,
  p_storage_condition VARCHAR DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT NULL,
  p_replace_brands BOOLEAN DEFAULT false,
  p_brands JSONB DEFAULT '[]'::jsonb,
  p_reason TEXT DEFAULT 'Catalog update'
)
RETURNS UUID AS $$
DECLARE
  v_existing medicines%ROWTYPE;
  v_action VARCHAR(30);
  v_brand JSONB;
BEGIN
  SELECT * INTO v_existing
  FROM medicines
  WHERE id = p_medicine_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEDICINE_NOT_FOUND:%', p_medicine_id USING ERRCODE = 'P0002';
  END IF;

  IF p_is_active IS NOT NULL AND p_is_active IS DISTINCT FROM v_existing.is_active THEN
    v_action := CASE WHEN p_is_active THEN 'REACTIVATE' ELSE 'DEACTIVATE' END;
  ELSE
    v_action := 'UPDATE';
  END IF;

  UPDATE medicines
  SET
    generic_name = COALESCE(p_generic_name, generic_name),
    display_name = COALESCE(p_display_name, display_name),
    therapeutic_class = CASE
      WHEN p_clear_therapeutic_class THEN NULL
      ELSE COALESCE(p_therapeutic_class, therapeutic_class)
    END,
    dosage_form = COALESCE(p_dosage_form, dosage_form),
    strength = COALESCE(p_strength, strength),
    pack_size = COALESCE(p_pack_size, pack_size),
    is_prescription_required = COALESCE(p_is_prescription_required, is_prescription_required),
    storage_condition = COALESCE(p_storage_condition, storage_condition),
    is_active = COALESCE(p_is_active, is_active),
    updated_by = p_admin_user_id,
    updated_at = now()
  WHERE id = p_medicine_id;

  IF p_replace_brands THEN
    DELETE FROM medicine_brands WHERE medicine_id = p_medicine_id;

    IF p_brands IS NOT NULL AND jsonb_typeof(p_brands) = 'array' THEN
      FOR v_brand IN SELECT * FROM jsonb_array_elements(p_brands)
      LOOP
        INSERT INTO medicine_brands (medicine_id, brand_name, manufacturer)
        VALUES (
          p_medicine_id,
          trim(v_brand->>'brandName'),
          COALESCE(NULLIF(trim(v_brand->>'manufacturer'), ''), 'Generic / Unspecified')
        );
      END LOOP;
    END IF;
  END IF;

  INSERT INTO admin_medicine_events (
    medicine_id,
    action,
    admin_user_id,
    reason,
    changes
  )
  VALUES (
    p_medicine_id,
    v_action,
    p_admin_user_id,
    p_reason,
    jsonb_build_object(
      'previousIsActive', v_existing.is_active,
      'newIsActive', COALESCE(p_is_active, v_existing.is_active),
      'replacedBrands', p_replace_brands
    )
  );

  RETURN p_medicine_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

REVOKE ALL ON FUNCTION admin_create_medicine_atomic(UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, BOOLEAN, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_create_medicine_atomic(UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, BOOLEAN, JSONB, TEXT) TO service_role;

REVOKE ALL ON FUNCTION admin_update_medicine_atomic(UUID, UUID, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, BOOLEAN, BOOLEAN, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_update_medicine_atomic(UUID, UUID, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, VARCHAR, VARCHAR, BOOLEAN, VARCHAR, BOOLEAN, BOOLEAN, JSONB, TEXT) TO service_role;

COMMIT;
