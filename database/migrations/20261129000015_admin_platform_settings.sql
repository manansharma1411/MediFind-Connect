-- ==============================================================================
-- MediFind Connect Migration: Super Admin Platform Settings & Audit Log
-- Migration: 20261129000015_admin_platform_settings.sql
-- Author: Person B (Backend & Database Architect)
--
-- Notes:
--   - Creates singleton `platform_settings` table (id = 1) with strict RLS
--     (`service_role` only).
--   - Creates immutable `admin_settings_events` audit table and atomic RPC
--     `update_platform_settings_atomic`.
--   - Extends `get_admin_audit_logs` to include `SETTINGS` events from
--     `admin_settings_events` alongside pharmacy, user, and medicine audits.
-- ==============================================================================

BEGIN;

-- 1. Singleton Platform Settings Table
CREATE TABLE IF NOT EXISTS platform_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Pharmacy Verification Policy
  require_manual_verification BOOLEAN NOT NULL DEFAULT true,
  allow_pending_pharmacy_collaboration BOOLEAN NOT NULL DEFAULT false,
  -- Platform Operations
  maintenance_mode BOOLEAN NOT NULL DEFAULT false,
  maintenance_message TEXT,
  platform_status VARCHAR(20) NOT NULL DEFAULT 'OPERATIONAL' CHECK (
    platform_status IN ('OPERATIONAL', 'DEGRADED', 'MAINTENANCE')
  ),
  -- Notifications
  admin_alerts_enabled BOOLEAN NOT NULL DEFAULT true,
  new_pharmacy_registration_alert BOOLEAN NOT NULL DEFAULT true,
  shortage_alert_threshold_level VARCHAR(20) NOT NULL DEFAULT 'MEDIUM_AND_HIGH' CHECK (
    shortage_alert_threshold_level IN ('HIGH_ONLY', 'MEDIUM_AND_HIGH', 'ALL')
  ),
  -- Session & Access Policy
  admin_session_timeout_minutes INT NOT NULL DEFAULT 60 CHECK (
    admin_session_timeout_minutes BETWEEN 15 AND 480
  ),
  enforce_strict_admin_rbac BOOLEAN NOT NULL DEFAULT true CHECK (
    enforce_strict_admin_rbac = true
  ),
  require_audit_reason_on_sensitive_actions BOOLEAN NOT NULL DEFAULT true CHECK (
    require_audit_reason_on_sensitive_actions = true
  ),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed default singleton row if not already present
INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE platform_settings FROM anon, authenticated;
GRANT ALL ON TABLE platform_settings TO service_role;

-- 2. Immutable Admin Settings Audit Log
CREATE TABLE IF NOT EXISTS admin_settings_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action VARCHAR(30) NOT NULL DEFAULT 'UPDATE' CHECK (action IN ('UPDATE')),
  admin_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason TEXT,
  changes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_settings_events_admin_created
  ON admin_settings_events (admin_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_admin_settings_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_settings_events is immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_admin_settings_events_update ON admin_settings_events;
CREATE TRIGGER trg_prevent_admin_settings_events_update
  BEFORE UPDATE OR DELETE ON admin_settings_events
  FOR EACH ROW EXECUTE FUNCTION prevent_admin_settings_events_mutation();

ALTER TABLE admin_settings_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_settings_events FROM anon, authenticated;
GRANT ALL ON TABLE admin_settings_events TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 3. Atomic RPC: Update Platform Settings + Record Immutable Audit Event
CREATE OR REPLACE FUNCTION update_platform_settings_atomic(
  p_admin_user_id UUID,
  p_require_manual_verification BOOLEAN DEFAULT NULL,
  p_allow_pending_pharmacy_collaboration BOOLEAN DEFAULT NULL,
  p_maintenance_mode BOOLEAN DEFAULT NULL,
  p_maintenance_message TEXT DEFAULT NULL,
  p_clear_maintenance_message BOOLEAN DEFAULT false,
  p_platform_status VARCHAR DEFAULT NULL,
  p_admin_alerts_enabled BOOLEAN DEFAULT NULL,
  p_new_pharmacy_registration_alert BOOLEAN DEFAULT NULL,
  p_shortage_alert_threshold_level VARCHAR DEFAULT NULL,
  p_admin_session_timeout_minutes INT DEFAULT NULL,
  p_reason TEXT DEFAULT 'Platform settings updated',
  p_changes JSONB DEFAULT '{}'::jsonb
)
RETURNS platform_settings AS $$
DECLARE
  v_updated platform_settings%ROWTYPE;
BEGIN
  INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  UPDATE platform_settings
  SET
    require_manual_verification = COALESCE(p_require_manual_verification, require_manual_verification),
    allow_pending_pharmacy_collaboration = COALESCE(p_allow_pending_pharmacy_collaboration, allow_pending_pharmacy_collaboration),
    maintenance_mode = COALESCE(p_maintenance_mode, maintenance_mode),
    maintenance_message = CASE
      WHEN p_clear_maintenance_message THEN NULL
      ELSE COALESCE(p_maintenance_message, maintenance_message)
    END,
    platform_status = COALESCE(p_platform_status, platform_status),
    admin_alerts_enabled = COALESCE(p_admin_alerts_enabled, admin_alerts_enabled),
    new_pharmacy_registration_alert = COALESCE(p_new_pharmacy_registration_alert, new_pharmacy_registration_alert),
    shortage_alert_threshold_level = COALESCE(p_shortage_alert_threshold_level, shortage_alert_threshold_level),
    admin_session_timeout_minutes = COALESCE(p_admin_session_timeout_minutes, admin_session_timeout_minutes),
    updated_by = p_admin_user_id,
    updated_at = now()
  WHERE id = 1
  RETURNING * INTO v_updated;

  INSERT INTO admin_settings_events (
    action,
    admin_user_id,
    reason,
    changes
  )
  VALUES (
    'UPDATE',
    p_admin_user_id,
    COALESCE(NULLIF(trim(p_reason), ''), 'Platform settings updated'),
    COALESCE(p_changes, '{}'::jsonb)
  );

  RETURN v_updated;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

REVOKE ALL ON FUNCTION update_platform_settings_atomic(UUID, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, BOOLEAN, VARCHAR, BOOLEAN, BOOLEAN, VARCHAR, INT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION update_platform_settings_atomic(UUID, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, BOOLEAN, VARCHAR, BOOLEAN, BOOLEAN, VARCHAR, INT, TEXT, JSONB) TO service_role;

-- 4. Extend `get_admin_audit_logs` to include `SETTINGS` events
CREATE OR REPLACE FUNCTION get_admin_audit_logs(
  p_q TEXT DEFAULT NULL,
  p_action VARCHAR DEFAULT NULL,
  p_target_type VARCHAR DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL,
  p_from DATE DEFAULT NULL,
  p_to DATE DEFAULT NULL,
  p_sort_order VARCHAR DEFAULT 'desc',
  p_limit INT DEFAULT 20,
  p_offset INT DEFAULT 0
)
RETURNS JSONB AS $$
DECLARE
  v_q TEXT := NULLIF(lower(trim(COALESCE(p_q, ''))), '');
  v_action TEXT := NULLIF(upper(trim(COALESCE(p_action, ''))), '');
  v_target TEXT := NULLIF(upper(trim(COALESCE(p_target_type, ''))), '');
  v_sort TEXT := CASE WHEN lower(COALESCE(p_sort_order, 'desc')) = 'asc' THEN 'asc' ELSE 'desc' END;
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_items JSONB;
  v_total BIGINT;
BEGIN
  IF v_action = 'ALL' THEN v_action := NULL; END IF;
  IF v_action = 'REOPEN' THEN v_action := 'REACTIVATE'; END IF;
  IF v_target = 'ALL' THEN v_target := NULL; END IF;

  WITH unified_events AS (
    SELECT
      ('pharmacy:' || pve.id::text) AS event_id,
      pve.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      CASE WHEN pve.action = 'REOPEN' THEN 'REACTIVATE' ELSE pve.action END AS action_type,
      'PHARMACY'::text AS target_entity_type,
      pve.pharmacy_id AS target_entity_id,
      p.name::text AS target_label,
      pve.reason,
      pve.created_at,
      jsonb_build_object(
        'previousStatus', pve.previous_status,
        'newStatus', pve.new_status,
        'rawAction', pve.action
      ) AS metadata
    FROM pharmacy_verification_events pve
    LEFT JOIN auth.users actor ON actor.id = pve.admin_user_id
    LEFT JOIN pharmacies p ON p.id = pve.pharmacy_id

    UNION ALL

    SELECT
      ('user:' || aue.id::text) AS event_id,
      aue.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      aue.action::text AS action_type,
      'USER'::text AS target_entity_type,
      aue.target_user_id AS target_entity_id,
      COALESCE(
        NULLIF(trim(tgt.raw_user_meta_data->>'full_name'), ''),
        tgt.email::text
      ) AS target_label,
      aue.reason,
      aue.created_at,
      jsonb_strip_nulls(jsonb_build_object(
        'previousRole', aue.previous_role,
        'newRole', aue.new_role,
        'previousStatus', aue.previous_status,
        'newStatus', aue.new_status
      )) AS metadata
    FROM admin_user_events aue
    LEFT JOIN auth.users actor ON actor.id = aue.admin_user_id
    LEFT JOIN auth.users tgt ON tgt.id = aue.target_user_id

    UNION ALL

    SELECT
      ('medicine:' || ame.id::text) AS event_id,
      ame.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      ame.action::text AS action_type,
      'MEDICINE'::text AS target_entity_type,
      ame.medicine_id AS target_entity_id,
      m.display_name::text AS target_label,
      ame.reason,
      ame.created_at,
      COALESCE(ame.changes, '{}'::jsonb) AS metadata
    FROM admin_medicine_events ame
    LEFT JOIN auth.users actor ON actor.id = ame.admin_user_id
    LEFT JOIN medicines m ON m.id = ame.medicine_id

    UNION ALL

    SELECT
      ('settings:' || ase.id::text) AS event_id,
      ase.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      ase.action::text AS action_type,
      'SETTINGS'::text AS target_entity_type,
      '00000000-0000-0000-0000-000000000001'::uuid AS target_entity_id,
      'Platform Settings'::text AS target_label,
      ase.reason,
      ase.created_at,
      COALESCE(ase.changes, '{}'::jsonb) AS metadata
    FROM admin_settings_events ase
    LEFT JOIN auth.users actor ON actor.id = ase.admin_user_id
  ),
  filtered AS (
    SELECT *
    FROM unified_events u
    WHERE (v_action IS NULL OR u.action_type = v_action)
      AND (v_target IS NULL OR u.target_entity_type = v_target)
      AND (p_admin_id IS NULL OR u.actor_id = p_admin_id)
      AND (p_from IS NULL OR u.created_at::date >= p_from)
      AND (p_to IS NULL OR u.created_at::date <= p_to)
      AND (
        v_q IS NULL
        OR lower(u.actor_id::text) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.actor_email, '')) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.actor_name, '')) LIKE '%' || v_q || '%'
        OR lower(u.target_entity_id::text) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.target_label, '')) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.reason, '')) LIKE '%' || v_q || '%'
      )
  )
  SELECT COUNT(*) INTO v_total FROM filtered;

  WITH unified_events AS (
    SELECT
      ('pharmacy:' || pve.id::text) AS event_id,
      pve.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      CASE WHEN pve.action = 'REOPEN' THEN 'REACTIVATE' ELSE pve.action END AS action_type,
      'PHARMACY'::text AS target_entity_type,
      pve.pharmacy_id AS target_entity_id,
      p.name::text AS target_label,
      pve.reason,
      pve.created_at,
      jsonb_build_object(
        'previousStatus', pve.previous_status,
        'newStatus', pve.new_status,
        'rawAction', pve.action
      ) AS metadata
    FROM pharmacy_verification_events pve
    LEFT JOIN auth.users actor ON actor.id = pve.admin_user_id
    LEFT JOIN pharmacies p ON p.id = pve.pharmacy_id

    UNION ALL

    SELECT
      ('user:' || aue.id::text) AS event_id,
      aue.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      aue.action::text AS action_type,
      'USER'::text AS target_entity_type,
      aue.target_user_id AS target_entity_id,
      COALESCE(
        NULLIF(trim(tgt.raw_user_meta_data->>'full_name'), ''),
        tgt.email::text
      ) AS target_label,
      aue.reason,
      aue.created_at,
      jsonb_strip_nulls(jsonb_build_object(
        'previousRole', aue.previous_role,
        'newRole', aue.new_role,
        'previousStatus', aue.previous_status,
        'newStatus', aue.new_status
      )) AS metadata
    FROM admin_user_events aue
    LEFT JOIN auth.users actor ON actor.id = aue.admin_user_id
    LEFT JOIN auth.users tgt ON tgt.id = aue.target_user_id

    UNION ALL

    SELECT
      ('medicine:' || ame.id::text) AS event_id,
      ame.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      ame.action::text AS action_type,
      'MEDICINE'::text AS target_entity_type,
      ame.medicine_id AS target_entity_id,
      m.display_name::text AS target_label,
      ame.reason,
      ame.created_at,
      COALESCE(ame.changes, '{}'::jsonb) AS metadata
    FROM admin_medicine_events ame
    LEFT JOIN auth.users actor ON actor.id = ame.admin_user_id
    LEFT JOIN medicines m ON m.id = ame.medicine_id

    UNION ALL

    SELECT
      ('settings:' || ase.id::text) AS event_id,
      ase.admin_user_id AS actor_id,
      actor.email::text AS actor_email,
      COALESCE(
        NULLIF(trim(actor.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(actor.raw_user_meta_data->>'name'), ''),
        split_part(COALESCE(actor.email, ''), '@', 1)
      ) AS actor_name,
      ase.action::text AS action_type,
      'SETTINGS'::text AS target_entity_type,
      '00000000-0000-0000-0000-000000000001'::uuid AS target_entity_id,
      'Platform Settings'::text AS target_label,
      ase.reason,
      ase.created_at,
      COALESCE(ase.changes, '{}'::jsonb) AS metadata
    FROM admin_settings_events ase
    LEFT JOIN auth.users actor ON actor.id = ase.admin_user_id
  ),
  filtered AS (
    SELECT *
    FROM unified_events u
    WHERE (v_action IS NULL OR u.action_type = v_action)
      AND (v_target IS NULL OR u.target_entity_type = v_target)
      AND (p_admin_id IS NULL OR u.actor_id = p_admin_id)
      AND (p_from IS NULL OR u.created_at::date >= p_from)
      AND (p_to IS NULL OR u.created_at::date <= p_to)
      AND (
        v_q IS NULL
        OR lower(u.actor_id::text) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.actor_email, '')) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.actor_name, '')) LIKE '%' || v_q || '%'
        OR lower(u.target_entity_id::text) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.target_label, '')) LIKE '%' || v_q || '%'
        OR lower(COALESCE(u.reason, '')) LIKE '%' || v_q || '%'
      )
  ),
  paged AS (
    SELECT *
    FROM filtered
    ORDER BY
      CASE WHEN v_sort = 'asc' THEN created_at END ASC,
      CASE WHEN v_sort = 'desc' THEN created_at END DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', event_id,
    'actorId', actor_id,
    'actorEmail', actor_email,
    'actorName', actor_name,
    'action', action_type,
    'targetEntityType', target_entity_type,
    'targetEntityId', target_entity_id,
    'targetLabel', target_label,
    'reason', reason,
    'createdAt', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'metadata', metadata
  )), '[]'::jsonb)
  INTO v_items
  FROM paged;

  RETURN jsonb_build_object(
    'items', v_items,
    'total', v_total
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;

COMMIT;
