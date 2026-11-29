-- ==============================================================================
-- MediFind Connect Migration: Admin User & Role Management Audit Log
-- Migration: 20261129000011_admin_user_audit_events.sql
-- Author: Person B (Backend & Database Architect)
--
-- Notes:
--   - Reuses Supabase `auth.users`, `platform_administrators`, `pharmacies`,
--     and `pharmacy_staff`. No duplicate user or role tables created.
--   - Adds immutable `admin_user_events` audit log for suspension,
--     reactivation, and role changes.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS admin_user_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  target_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action VARCHAR(30) NOT NULL CHECK (action IN ('SUSPEND', 'REACTIVATE', 'ROLE_CHANGE')),
  previous_role VARCHAR(30),
  new_role VARCHAR(30),
  previous_status VARCHAR(20),
  new_status VARCHAR(20),
  admin_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_user_events_target
  ON admin_user_events (target_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_admin_user_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_user_events is immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_admin_user_events_update ON admin_user_events;
CREATE TRIGGER trg_prevent_admin_user_events_update
  BEFORE UPDATE OR DELETE ON admin_user_events
  FOR EACH ROW EXECUTE FUNCTION prevent_admin_user_events_mutation();

-- Strict RLS (service_role only)
ALTER TABLE admin_user_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_user_events FROM anon, authenticated;
GRANT ALL ON TABLE admin_user_events TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

COMMIT;
