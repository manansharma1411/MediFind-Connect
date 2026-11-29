-- ==============================================================================
-- MediFind Connect Migration: Unified Super Admin Audit Logs Query RPC
-- Migration: 20261129000014_admin_audit_logs_rpc.sql
-- Author: Person B (Backend & Database Architect)
--
-- Notes:
--   - Reuses existing immutable audit tables (`pharmacy_verification_events`,
--     `admin_user_events`, `admin_medicine_events`). No duplicate audit table
--     is created.
--   - Exposes ONLY safe actor/target metadata (never passwords, JWTs, tokens,
--     service-role credentials, or patient PII).
--   - Strictly read-only and granted to `service_role` only.
-- ==============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS idx_pharmacy_verification_events_admin_created
  ON pharmacy_verification_events (admin_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_user_events_admin_created
  ON admin_user_events (admin_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_medicine_events_admin_created
  ON admin_medicine_events (admin_user_id, created_at DESC);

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
    -- 1. Pharmacy verification & operational status audit events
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

    -- 2. User suspension, reactivation & role-change audit events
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

    -- 3. Master Medicine Catalog audit events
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

REVOKE ALL ON FUNCTION get_admin_audit_logs(TEXT, VARCHAR, VARCHAR, UUID, DATE, DATE, VARCHAR, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION get_admin_audit_logs(TEXT, VARCHAR, VARCHAR, UUID, DATE, DATE, VARCHAR, INT, INT) TO service_role;

COMMIT;
