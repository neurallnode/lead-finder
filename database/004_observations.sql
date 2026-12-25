BEGIN;
SET LOCAL search_path=lf,pg_catalog;
-- Keep the actual Apollo search result for each opportunity separate from
-- a potentially more detailed enrichment on another grant.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS search_name text,
 ADD COLUMN IF NOT EXISTS search_title text,
 ADD COLUMN IF NOT EXISTS checked_at timestamptz;
UPDATE candidates p SET search_name=c.person_name,search_title=c.job_title,checked_at=c.current_employer_checked_at
 FROM contacts c,opportunities o,runs r WHERE p.checked_at IS NULL
 AND p.workspace_id=c.workspace_id AND p.apollo_person_id=c.apollo_person_id
 AND (o.workspace_id,o.id)=(p.workspace_id,p.opportunity_id)
 AND (r.workspace_id,r.id)=(o.workspace_id,o.run_id) AND c.grant_id=r.connection_id;
ALTER TABLE candidates ALTER COLUMN checked_at SET DEFAULT now();
COMMIT;
