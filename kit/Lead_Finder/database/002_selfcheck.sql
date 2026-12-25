-- Run with psql -v ON_ERROR_STOP=1 as a test superuser in a disposable database.
-- UUIDs are deterministic. All fixtures roll back.
BEGIN;
SET LOCAL search_path = lf, pg_catalog;
DO $seed$
DECLARE
  w uuid:='00000000-0000-0000-0000-000000000001';
  b uuid:='00000000-0000-0000-0000-000000000002';
  worker uuid:='00000000-0000-0000-0000-000000000003';
  second_conn uuid:='00000000-0000-0000-0000-000000000004';
BEGIN
  INSERT INTO workspaces VALUES (w,'A'),(b,'B');
  INSERT INTO members VALUES (w,w,'owner'),(b,b,'member'),(w,worker,'worker');
  INSERT INTO teams VALUES (w,'alpha',1,now()+interval '1 hour'),(b,'beta',10,now()+interval '1 hour');
  INSERT INTO connections VALUES
    (w,w,'alpha','a1',gen_random_uuid(),true,3,now()+interval '1 hour'),
    (w,second_conn,'alpha','a2',gen_random_uuid(),true,5,now()+interval '1 hour');
  INSERT INTO folders VALUES(w,w,w,'Folder');
  INSERT INTO campaigns VALUES(w,w,w,w,'Campaign','{}',3);
  INSERT INTO runs(workspace_id,id,campaign_id,connection_id,run_key,remaining) VALUES(w,w,w,w,'pilot',3);
  INSERT INTO brands VALUES (w,w,'a.example','A',NULL),(b,b,'b.example','B',NULL);
  INSERT INTO contacts(workspace_id,brand_id,apollo_person_id,current_employer_checked_at)
    VALUES (w,w,'p1',now()),(w,w,'p2',now()),(w,w,'p3',now());
  INSERT INTO jobs(workspace_id,id,run_id,connection_id,job_key,stage,state,brand_id,apollo_person_id,lease_until,lease_token)
    VALUES (w,w,w,w,'first','enrich','leased',w,'p1',now()+interval '5 min',w),
           (w,b,w,w,'second','enrich','leased',w,'p2',now()+interval '5 min',b),
           (w,worker,w,w,'third','enrich','leased',w,'p3',now()+interval '5 min',worker);
  INSERT INTO suppressions(workspace_id,kind,value_key) VALUES(w,'person','p3');
END $seed$;

SET LOCAL ROLE lf_app;
SET LOCAL app.workspace_id = '00000000-0000-0000-0000-000000000001';
SET LOCAL app.user_id = '00000000-0000-0000-0000-000000000001';
DO $app$
BEGIN
  IF (SELECT count(*) FROM lf.brands)<>1 THEN RAISE EXCEPTION 'isolation failed'; END IF;
  BEGIN
    PERFORM secret_ref FROM lf.connections;
    RAISE EXCEPTION 'vault reference exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE lf.contacts SET person_name='prohibited';
    RAISE EXCEPTION 'app contact mutation allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('app.workspace_id','00000000-0000-0000-0000-000000000002',true);
  IF EXISTS(SELECT FROM lf.brands) THEN RAISE EXCEPTION 'foreign membership accepted'; END IF;
END $app$;
RESET ROLE;
SET LOCAL ROLE lf_worker;
SET LOCAL app.workspace_id = '00000000-0000-0000-0000-000000000001';
SET LOCAL app.user_id = '00000000-0000-0000-0000-000000000003';
DO $worker$
DECLARE w uuid:=lf.tenant(); b uuid:='00000000-0000-0000-0000-000000000002'; worker uuid:=lf.actor();
BEGIN
  BEGIN
    INSERT INTO lf.contacts(workspace_id,brand_id,apollo_person_id,source) VALUES(w,w,'bad','website');
    RAISE EXCEPTION 'contact source guard failed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO lf.jobs(workspace_id,run_id,connection_id,job_key,stage)
      VALUES(w,w,'00000000-0000-0000-0000-000000000004','wrong','search');
    RAISE EXCEPTION 'run binding failed';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    PERFORM lf.reserve_email(worker,worker,1);
    RAISE EXCEPTION 'suppressed lookup';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'ineligible' THEN RAISE; END IF; END;
  PERFORM lf.reserve_email(w,w,1);
  BEGIN
    PERFORM lf.reserve_email(w,w,1);
    RAISE EXCEPTION 'duplicate reservation';
  EXCEPTION WHEN no_data_found THEN NULL; END;
  BEGIN
    PERFORM lf.reserve_email(b,b,1);
    RAISE EXCEPTION 'last-credit guard failed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'waiting_credit' THEN RAISE; END IF; END;
  IF (SELECT count(*) FROM lf.attempts)<>1 OR (SELECT available FROM lf.teams)<>0
    OR (SELECT available FROM lf.connections WHERE id=w)<>2 OR (SELECT remaining FROM lf.runs)<>2
    THEN RAISE EXCEPTION 'accounting mismatch'; END IF;
END $worker$;
ROLLBACK;
