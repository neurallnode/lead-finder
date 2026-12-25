BEGIN;
SET LOCAL search_path=lf,pg_catalog;
ALTER TABLE connections ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'apollo'
 CHECK (provider IN ('apollo','hunter','getprospect','prospeo','snov'));
ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_source_check;
ALTER TABLE contacts ADD CONSTRAINT contacts_source_check
 CHECK (source IN ('apollo','hunter','getprospect','prospeo','snov'));
-- A paid domain lookup has a job but no person ID until its results arrive.
-- Retain the person FK for individual reveals, and bind every attempt to a job.
ALTER TABLE attempts ALTER COLUMN apollo_person_id DROP NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='lf.attempts'::regclass AND conname='attempts_job_fk') THEN
   ALTER TABLE attempts ADD CONSTRAINT attempts_job_fk FOREIGN KEY(workspace_id,job_id) REFERENCES jobs(workspace_id,id);
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_operation ON attempts(workspace_id,job_id)
 WHERE state IN ('reserved','sent','uncertain');
COMMIT;
