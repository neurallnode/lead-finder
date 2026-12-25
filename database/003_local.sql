-- Add durable runs and complete the kit's PostgreSQL pilot. Each install is a local workspace.
ALTER TABLE connections ADD COLUMN label text NOT NULL DEFAULT 'Apollo',
 ADD COLUMN status text NOT NULL DEFAULT 'unknown', ADD COLUMN checked_at timestamptz,
 ADD COLUMN cycle_end timestamptz, ADD COLUMN next_check_at timestamptz,
 ADD COLUMN initial_credits integer NOT NULL DEFAULT 0,
 ADD COLUMN version int NOT NULL DEFAULT 0, ADD COLUMN expires_at timestamptz,
 ADD COLUMN owner_id uuid, ADD FOREIGN KEY(workspace_id,owner_id) REFERENCES members;
ALTER TABLE teams ADD COLUMN blocked_until timestamptz, ADD COLUMN revision int NOT NULL DEFAULT 0,
 ADD COLUMN cycle_end timestamptz, ADD COLUMN used int NOT NULL DEFAULT 0, ADD COLUMN period_cap int;
ALTER TABLE folders ADD COLUMN last_served timestamptz;
ALTER TABLE campaigns ALTER COLUMN folder_id DROP NOT NULL, ALTER COLUMN connection_id DROP NOT NULL,
 ADD CHECK ((folder_id IS NULL)=(connection_id IS NULL)),
 ADD COLUMN created_at timestamptz DEFAULT now();
CREATE TABLE settings(workspace_id uuid PRIMARY KEY REFERENCES workspaces, data jsonb NOT NULL DEFAULT '{}');
ALTER TABLE runs ALTER COLUMN connection_id DROP NOT NULL, ADD COLUMN status text NOT NULL DEFAULT 'queued',
 ADD COLUMN blocker text, ADD COLUMN snapshot jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN created_by uuid, ADD FOREIGN KEY(workspace_id,created_by) REFERENCES members,
 ADD COLUMN progress jsonb NOT NULL DEFAULT '{"stage":"queued","brands":0,"contacts":0,"pending":0}',
 ADD COLUMN next_check_at timestamptz, ADD COLUMN seq integer NOT NULL DEFAULT 0,
 ADD FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns;
CREATE TABLE opportunities (
 workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), run_id uuid NOT NULL,
 brand_id uuid NOT NULL, lead jsonb NOT NULL, status text NOT NULL DEFAULT 'pending',
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,run_id,brand_id,id),
 FOREIGN KEY(workspace_id,run_id) REFERENCES runs, FOREIGN KEY(workspace_id,brand_id) REFERENCES brands);
CREATE UNIQUE INDEX unique_program ON opportunities(workspace_id,run_id,brand_id,(lead->>'deal'));
CREATE TABLE candidates (
 workspace_id uuid NOT NULL, opportunity_id uuid NOT NULL, apollo_person_id text NOT NULL,
 rank integer NOT NULL, PRIMARY KEY(workspace_id,opportunity_id,apollo_person_id),
 FOREIGN KEY(workspace_id,opportunity_id) REFERENCES opportunities,
 FOREIGN KEY(workspace_id,apollo_person_id) REFERENCES contacts);
ALTER TABLE contacts ADD COLUMN grant_id uuid, ADD COLUMN email_hash text,
 ADD COLUMN status text NOT NULL DEFAULT 'ready', ADD FOREIGN KEY(workspace_id,grant_id) REFERENCES connections;
ALTER TABLE jobs ALTER COLUMN connection_id DROP NOT NULL, ADD CHECK(connection_id IS NOT NULL OR stage IN ('discover','rank')),
 ADD FOREIGN KEY(workspace_id,run_id) REFERENCES runs, ADD COLUMN opportunity_id uuid,
 ADD FOREIGN KEY(workspace_id,opportunity_id) REFERENCES opportunities,
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(), ADD COLUMN retries integer NOT NULL DEFAULT 0,
 ADD COLUMN payload jsonb NOT NULL DEFAULT '{}', ADD COLUMN reason text;
ALTER TABLE attempts ADD COLUMN sent_at timestamptz, ADD COLUMN settled_at timestamptz, ADD COLUMN cycle_end timestamptz;
CREATE TABLE events(workspace_id uuid NOT NULL, run_id uuid NOT NULL, seq integer NOT NULL, progress jsonb NOT NULL,
 PRIMARY KEY(workspace_id,run_id,seq), FOREIGN KEY(workspace_id,run_id) REFERENCES runs);
CREATE TABLE notices(workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), event text NOT NULL,
 pending int NOT NULL DEFAULT 0, created_at timestamptz DEFAULT now(), active boolean DEFAULT true, PRIMARY KEY(workspace_id,id));
CREATE UNIQUE INDEX notice_once ON notices(workspace_id,event) WHERE active;
CREATE TABLE notice_reads(workspace_id uuid NOT NULL, notice_id uuid NOT NULL, user_id uuid NOT NULL,
 PRIMARY KEY(workspace_id,notice_id,user_id),FOREIGN KEY(workspace_id,user_id) REFERENCES members,
 FOREIGN KEY(workspace_id,notice_id) REFERENCES notices);
CREATE TABLE search_tasks(workspace_id uuid NOT NULL, job_id uuid NOT NULL, query text NOT NULL, provider_id text,
 cost numeric, status int, created_at timestamptz DEFAULT now(),
 PRIMARY KEY(workspace_id,job_id,query),FOREIGN KEY(workspace_id,job_id) REFERENCES jobs);
CREATE TABLE audit(workspace_id uuid NOT NULL,id uuid DEFAULT gen_random_uuid(), action text, resource_id uuid,
 created_at timestamptz DEFAULT now(), PRIMARY KEY(workspace_id,id));
CREATE INDEX jobs_run ON jobs(workspace_id,run_id,state);
CREATE INDEX matches_by_person ON candidates(workspace_id,apollo_person_id);
CREATE INDEX due_connections ON connections(next_check_at) WHERE enabled;
-- The original composite foreign keys skip NULL on a discovery-only run. Enforce exact binding.
CREATE FUNCTION ensure_binding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected uuid;
BEGIN
 IF TG_TABLE_NAME='runs' THEN
  SELECT connection_id INTO STRICT expected FROM campaigns WHERE workspace_id=NEW.workspace_id AND id=NEW.campaign_id;
 ELSE
  SELECT connection_id INTO STRICT expected FROM runs WHERE workspace_id=NEW.workspace_id AND id=NEW.run_id;
 END IF;
 IF expected IS DISTINCT FROM NEW.connection_id THEN RAISE EXCEPTION 'invalid_binding'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bind_run BEFORE INSERT OR UPDATE OF connection_id,campaign_id ON runs FOR EACH ROW EXECUTE FUNCTION ensure_binding();
CREATE TRIGGER bind_job BEFORE INSERT OR UPDATE OF connection_id,run_id ON jobs FOR EACH ROW EXECUTE FUNCTION ensure_binding();

CREATE ROLE lf_local NOLOGIN NOBYPASSRLS;
CREATE ROLE lf_process NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA lf TO lf_local,lf_process;
GRANT EXECUTE ON FUNCTION tenant(),actor() TO lf_local,lf_process;
GRANT EXECUTE ON FUNCTION reserve_email(uuid,uuid,integer) TO lf_process;
GRANT SELECT ON ALL TABLES IN SCHEMA lf TO lf_local,lf_process;
REVOKE SELECT ON sessions,idempotency,oauth_state FROM lf_process;
GRANT INSERT,UPDATE,DELETE ON sessions,idempotency,oauth_state,exports,export_audit TO lf_local;
GRANT INSERT,UPDATE ON campaigns,folders,suppressions,notice_reads,settings TO lf_local;
GRANT INSERT,UPDATE ON jobs,runs,audit,connections,teams,events,notices TO lf_local,lf_process;
GRANT INSERT,UPDATE ON brands,evidence,opportunities,candidates,contacts,search_tasks,attempts,folders TO lf_process;
GRANT UPDATE(status) ON opportunities,contacts TO lf_local;
CREATE POLICY local_members ON members FOR SELECT TO lf_local,lf_process USING (
 workspace_id=tenant() AND user_id=actor() AND
 ((current_user='lf_local' AND member_role='owner') OR (current_user='lf_process' AND member_role='worker')));
DO $$
DECLARE t text;
BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='lf' AND tablename<>'members' LOOP
  EXECUTE format('ALTER TABLE lf.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE lf.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY local_scope ON lf.%I TO lf_local,lf_process USING (workspace_id=lf.tenant() AND EXISTS (SELECT FROM lf.members)) WITH CHECK (workspace_id=lf.tenant() AND EXISTS (SELECT FROM lf.members))',t);
 END LOOP;
END $$;
