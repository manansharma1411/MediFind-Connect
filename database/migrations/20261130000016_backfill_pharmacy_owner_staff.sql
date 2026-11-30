-- ==============================================================================
-- MediFind Connect Migration: Pharmacy Staff Active Flag & Owner Backfill
-- Migration: 20261130000016_backfill_pharmacy_owner_staff.sql
-- Author: Person B (Backend & Database Architect)
--
-- Notes:
--   - Adds `is_active` to `pharmacy_staff` so staff memberships can be
--     activated/deactivated without deleting historical audit references.
--   - Backfills missing `owner` rows in `pharmacy_staff` for any existing
--     pharmacies that have `owner_user_id` set.
-- ==============================================================================

BEGIN;

ALTER TABLE pharmacy_staff
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_pharmacy_staff_user_active
  ON pharmacy_staff (user_id, is_active);

-- Safe idempotent backfill for existing registered pharmacies
INSERT INTO pharmacy_staff (pharmacy_id, user_id, staff_role, is_active)
SELECT p.id, p.owner_user_id, 'owner', true
FROM pharmacies p
WHERE p.owner_user_id IS NOT NULL
ON CONFLICT (pharmacy_id, user_id) DO NOTHING;

COMMIT;
