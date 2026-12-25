BEGIN;
SET LOCAL search_path=lf,pg_catalog;
-- Opt-in "share a copy with the workspace owner" feature. The worker records the
-- run sequence it last delivered so a completed run is sent once per new result,
-- not on every job. No contact data is stored here; this only tracks delivery.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS shared_seq integer;
COMMIT;
