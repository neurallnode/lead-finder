-- PostgreSQL 17+ pilot, fresh database. Run as a dedicated, non-runtime migrator with CREATEROLE.
BEGIN;
CREATE ROLE lf_app NOLOGIN NOBYPASSRLS;
CREATE ROLE lf_worker NOLOGIN NOBYPASSRLS;
CREATE SCHEMA lf;
REVOKE ALL ON SCHEMA lf FROM PUBLIC;
GRANT USAGE ON SCHEMA lf TO lf_app, lf_worker;
SET LOCAL search_path = lf, pg_catalog;

CREATE TABLE workspaces (
  workspace_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL
);
CREATE TABLE members (
  workspace_id uuid REFERENCES workspaces NOT NULL,
  user_id uuid NOT NULL,  -- server-verified auth subject, or a dedicated worker principal
  member_role text NOT NULL CHECK (member_role IN ('owner','member','worker')),
  PRIMARY KEY (workspace_id,user_id)
);

-- One budget row per authorized team, including users with more than one credential.
-- A team belongs to one workspace in this pilot. Team IDs come from Apollo.
CREATE TABLE teams (
  workspace_id uuid NOT NULL REFERENCES workspaces,
  team_id text NOT NULL UNIQUE,
  available integer NOT NULL DEFAULT 0 CHECK (available >= 0),
  valid_until timestamptz NOT NULL DEFAULT '-infinity',
  PRIMARY KEY (workspace_id,team_id)
);
CREATE TABLE connections (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  team_id text NOT NULL,
  apollo_user_id text NOT NULL,
  secret_ref uuid NOT NULL,  -- opaque identifier in the server-side credential vault
  enabled boolean NOT NULL DEFAULT false,
  available integer NOT NULL DEFAULT 0 CHECK (available >= 0),
  valid_until timestamptz NOT NULL DEFAULT '-infinity',
  PRIMARY KEY (workspace_id,id),
  UNIQUE (workspace_id,team_id,apollo_user_id),
  FOREIGN KEY (workspace_id,team_id) REFERENCES teams
);
CREATE TABLE folders (
  workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL, label text NOT NULL,
  PRIMARY KEY (workspace_id,id),
  UNIQUE (workspace_id,id,connection_id),
  FOREIGN KEY (workspace_id,connection_id) REFERENCES connections
);
CREATE TABLE campaigns (
  workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  folder_id uuid NOT NULL, connection_id uuid NOT NULL,
  label text NOT NULL, filters jsonb NOT NULL DEFAULT '{}',
  max_per_run integer NOT NULL DEFAULT 0 CHECK (max_per_run >= 0),
  PRIMARY KEY (workspace_id,id),
  UNIQUE (workspace_id,id,connection_id),
  FOREIGN KEY (workspace_id,folder_id,connection_id) REFERENCES folders(workspace_id,id,connection_id)
);
CREATE TABLE runs (
  workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL, connection_id uuid NOT NULL,
  run_key text NOT NULL, remaining integer NOT NULL CHECK (remaining >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  UNIQUE (workspace_id,campaign_id,run_key),
  UNIQUE (workspace_id,id,connection_id),
  FOREIGN KEY (workspace_id,campaign_id,connection_id) REFERENCES campaigns(workspace_id,id,connection_id)
);

CREATE TABLE brands (
  workspace_id uuid NOT NULL REFERENCES workspaces,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  domain text NOT NULL CHECK (domain=lower(domain) AND domain ~ '^[a-z0-9.-]+[.][a-z0-9-]+$'),
  label text NOT NULL, business_summary text, -- only product context from official site
  PRIMARY KEY (workspace_id,id), UNIQUE (workspace_id,domain)
);
CREATE TABLE evidence (
  workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('meta','google')),
  source_key text NOT NULL, url text NOT NULL, market text,
  signal text NOT NULL, observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,brand_id,source,source_key),
  FOREIGN KEY (workspace_id,brand_id) REFERENCES brands
);
CREATE TABLE contacts (
  workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
  apollo_person_id text NOT NULL CHECK (btrim(apollo_person_id)<>''),
  source text NOT NULL DEFAULT 'apollo' CHECK (source='apollo'),
  person_name text, job_title text, current_employer_checked_at timestamptz,
  email_ciphertext bytea, email_status text, email_observed_at timestamptz,
  PRIMARY KEY (workspace_id,apollo_person_id),
  UNIQUE (workspace_id,brand_id,apollo_person_id),
  FOREIGN KEY (workspace_id,brand_id) REFERENCES brands,
  CHECK (email_ciphertext IS NULL OR
    (email_observed_at IS NOT NULL AND email_status IS NOT NULL AND current_employer_checked_at IS NOT NULL))
);
CREATE TABLE suppressions (
  workspace_id uuid NOT NULL REFERENCES workspaces,
  kind text NOT NULL CHECK (kind IN ('domain','person','email')),
  value_key text NOT NULL, -- domain, Apollo person ID or tenant-scoped keyed digest of email
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,kind,value_key)
);

CREATE TABLE jobs (
  workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL, connection_id uuid NOT NULL, job_key text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('discover','rank','search','enrich')),
  state text NOT NULL DEFAULT 'ready' CHECK (state IN
    ('ready','leased','waiting_credit','needs_connection','dispatched','unknown_charge','done','failed','cancelled')),
  brand_id uuid, apollo_person_id text, next_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz, lease_token uuid,
  PRIMARY KEY (workspace_id,id), UNIQUE (workspace_id,run_id,job_key),
  UNIQUE (workspace_id,id,apollo_person_id),
  FOREIGN KEY (workspace_id,run_id,connection_id) REFERENCES runs(workspace_id,id,connection_id),
  FOREIGN KEY (workspace_id,brand_id) REFERENCES brands,
  FOREIGN KEY (workspace_id,brand_id,apollo_person_id) REFERENCES contacts(workspace_id,brand_id,apollo_person_id),
  CHECK (stage <> 'enrich' OR (brand_id IS NOT NULL AND apollo_person_id IS NOT NULL)),
  CHECK (state <> 'leased' OR (lease_until IS NOT NULL AND lease_token IS NOT NULL))
);
CREATE INDEX jobs_ready ON jobs(workspace_id,next_at,id) WHERE state='ready';
CREATE INDEX jobs_waiting ON jobs(workspace_id,connection_id,next_at) WHERE state='waiting_credit';
CREATE TABLE attempts (
  workspace_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL, apollo_person_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('reserved','sent','uncertain','settled','void')),
  held integer NOT NULL CHECK (held > 0), charged integer,
  provider_ref text, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,job_id,apollo_person_id) REFERENCES jobs(workspace_id,id,apollo_person_id),
  CHECK ((state IN ('settled','void')) = (charged IS NOT NULL)),
  CHECK (charged IS NULL OR charged BETWEEN 0 AND held),
  CHECK (state <> 'void' OR charged=0)
);
CREATE UNIQUE INDEX attempts_one_open ON attempts(workspace_id,apollo_person_id)
  WHERE state IN ('reserved','sent','uncertain');
CREATE UNIQUE INDEX attempts_one_settled_per_job ON attempts(workspace_id,job_id)
  WHERE state='settled';

-- Server sets both claims transaction-locally, after authentication. No direct client DB access.
CREATE FUNCTION tenant() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.workspace_id',true),'')::uuid $$;
CREATE FUNCTION actor() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id',true),'')::uuid $$;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE members FORCE ROW LEVEL SECURITY;
CREATE POLICY self_only ON members FOR SELECT TO lf_app, lf_worker
  USING (workspace_id=lf.tenant() AND user_id=lf.actor() AND
    ((current_user='lf_worker' AND member_role='worker') OR
     (current_user='lf_app' AND member_role IN ('owner','member'))));
DO $policies$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['workspaces','teams','connections','folders','campaigns','runs',
      'brands','evidence','contacts','suppressions','jobs','attempts']
  LOOP
    EXECUTE format('ALTER TABLE lf.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('ALTER TABLE lf.%I FORCE ROW LEVEL SECURITY',tab);
    EXECUTE format('CREATE POLICY tenant_scope ON lf.%I TO lf_app,lf_worker
      USING (workspace_id=lf.tenant() AND EXISTS (SELECT 1 FROM lf.members))
      WITH CHECK (workspace_id=lf.tenant() AND EXISTS (SELECT 1 FROM lf.members))',tab);
  END LOOP;
END $policies$;

-- Only the trusted provisioner (outside these roles) may attach accounts or create memberships.
GRANT SELECT ON members,workspaces,folders,campaigns,runs,brands,evidence,jobs TO lf_app,lf_worker;
GRANT SELECT (workspace_id,id,enabled,available,valid_until) ON connections TO lf_app;
GRANT SELECT (workspace_id,brand_id,apollo_person_id,source,person_name,job_title,email_status,
  email_observed_at,current_employer_checked_at) ON contacts TO lf_app;
GRANT INSERT ON campaigns,suppressions TO lf_app;
GRANT UPDATE(label,filters,max_per_run) ON campaigns TO lf_app;
GRANT SELECT ON teams,connections,contacts,suppressions,attempts TO lf_worker;
GRANT INSERT ON brands,evidence,contacts,runs,jobs,attempts TO lf_worker;
GRANT UPDATE (label,business_summary) ON brands TO lf_worker;
GRANT UPDATE (observed_at,signal,market,url) ON evidence TO lf_worker;
GRANT UPDATE (person_name,job_title,current_employer_checked_at,email_ciphertext,email_status,
  email_observed_at) ON contacts TO lf_worker;
GRANT UPDATE (available,valid_until) ON teams,connections TO lf_worker;
GRANT UPDATE (remaining) ON runs TO lf_worker;
GRANT UPDATE (state,next_at,lease_until,lease_token) ON jobs TO lf_worker;
GRANT UPDATE (state,charged,provider_ref) ON attempts TO lf_worker;

-- An exception rolls back every debit atomically. One authorized email-only lookup per call.
-- Run this once after a local lease. Do not dispatch until the reservation commits.
CREATE FUNCTION reserve_email(p_job uuid,p_lease uuid,p_max integer)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog,lf AS $$
DECLARE w uuid:=lf.tenant(); j lf.jobs%ROWTYPE; team text; reservation uuid;
BEGIN
  IF p_max IS NULL OR p_max <= 0 THEN RAISE EXCEPTION 'invalid_cap'; END IF;
  SELECT * INTO STRICT j FROM lf.jobs WHERE workspace_id=w AND id=p_job
    AND state='leased' AND stage='enrich' AND lease_token=p_lease AND lease_until>clock_timestamp()
    FOR UPDATE;
  IF NOT EXISTS (
    SELECT FROM lf.contacts c JOIN lf.brands b ON (b.workspace_id,b.id)=(c.workspace_id,c.brand_id)
      WHERE c.workspace_id=w AND c.apollo_person_id=j.apollo_person_id
      AND c.email_ciphertext IS NULL AND c.current_employer_checked_at IS NOT NULL
      AND NOT EXISTS (SELECT FROM lf.suppressions s WHERE s.workspace_id=w AND
        ((s.kind='domain' AND s.value_key=b.domain) OR (s.kind='person' AND s.value_key=c.apollo_person_id)))
  ) THEN RAISE EXCEPTION 'ineligible'; END IF;
  SELECT team_id INTO STRICT team FROM lf.connections WHERE workspace_id=w AND id=j.connection_id;
  UPDATE lf.teams SET available=available-p_max WHERE workspace_id=w AND team_id=team
    AND valid_until>clock_timestamp() AND available>=p_max;
  IF NOT FOUND THEN RAISE EXCEPTION 'waiting_credit'; END IF;
  UPDATE lf.connections SET available=available-p_max WHERE workspace_id=w AND id=j.connection_id
    AND enabled AND valid_until>clock_timestamp() AND available>=p_max;
  IF NOT FOUND THEN RAISE EXCEPTION 'check_connection_or_credit'; END IF;
  UPDATE lf.runs SET remaining=remaining-p_max WHERE workspace_id=w AND id=j.run_id AND remaining>=p_max;
  IF NOT FOUND THEN RAISE EXCEPTION 'run_cap'; END IF;
  INSERT INTO lf.attempts(workspace_id,job_id,apollo_person_id,state,held)
    VALUES (w,j.id,j.apollo_person_id,'reserved',p_max) RETURNING id INTO reservation;
  UPDATE lf.jobs SET state='dispatched',lease_until=NULL,lease_token=NULL WHERE workspace_id=w AND id=j.id;
  RETURN reservation;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA lf FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tenant(),actor() TO lf_app,lf_worker;
GRANT EXECUTE ON FUNCTION reserve_email(uuid,uuid,integer) TO lf_worker;
COMMIT;
