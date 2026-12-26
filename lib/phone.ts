import type {PoolClient} from 'pg'
import {DEMO,USER,WORKSPACE} from './db'
import {publish,spendEnabled} from './actions'

export const PHONE_CAP=9

// Recheck the same candidate, account and budget at approval and dispatch.
export async function phoneTarget(db:PoolClient,opportunity:string,person:string) {
 if(!await spendEnabled(db)||(!DEMO&&process.env.LF_MAX_PHONE_COST!=='9'))throw Error('spend_disabled')
 const target=(await db.query(`SELECT o.run_id,o.brand_id,r.connection_id,t.team_id,t.cycle_end,
    least(r.remaining,c.available,t.available,coalesce(t.period_cap-t.used,9)) budget,
    c.version,o.lead->>'domain' domain
   FROM opportunities o JOIN runs r ON r.id=o.run_id
   JOIN candidates p ON p.opportunity_id=o.id
   JOIN contacts x ON x.apollo_person_id=p.apollo_person_id AND x.brand_id=o.brand_id
   JOIN connections c ON c.id=r.connection_id AND c.owner_id=r.created_by
   JOIN teams t ON t.team_id=c.team_id
   WHERE o.id=$1 AND p.apollo_person_id=$2 AND r.created_by=$3 AND c.enabled AND c.provider='apollo'
    AND c.expires_at IS NULL AND x.source='apollo' AND c.status='active' AND c.valid_until>now() AND t.valid_until>now()
    AND (t.blocked_until IS NULL OR t.blocked_until<=now())
    AND x.status IN ('ready','verified_work','no_work_email') AND o.status<>'suppressed'
    AND o.lead->>'needs_review' IS DISTINCT FROM 'true' AND r.status IN ('running','completed','queued')
    AND ($4::boolean OR p.checked_at>now()-interval '24 hours')
    AND NOT EXISTS(SELECT FROM suppressions s WHERE (s.kind='domain' AND s.value_key=o.lead->>'domain')
      OR (s.kind='person' AND s.value_key=p.apollo_person_id) OR (s.kind='email' AND s.value_key=x.email_hash))
    AND NOT EXISTS(SELECT FROM attempts WHERE apollo_person_id=$2 AND state IN ('reserved','sent','uncertain'))
   FOR UPDATE OF r,c,t,x`,[opportunity,person,USER,DEMO])).rows[0]
 if(!target||target.budget<PHONE_CAP)throw Error('conflict')
 return target
}

export async function requestPhone(db:PoolClient,id:string,person:string){
 const t=await phoneTarget(db,id,person)
 const job=await db.query(`INSERT INTO jobs(workspace_id,run_id,connection_id,job_key,stage,brand_id,opportunity_id,apollo_person_id,payload)
   SELECT $1,$2,$3,$4,'enrich',$5,$6,$7,$8 WHERE NOT EXISTS (
     SELECT FROM jobs WHERE apollo_person_id=$7 AND payload->>'kind'='phone'
     AND (state IN ('ready','leased','dispatched','unknown_charge') OR (connection_id=$3 AND state='done')))
   ON CONFLICT DO NOTHING`,[WORKSPACE,t.run_id,t.connection_id,'phone:'+person,t.brand_id,id,person,
    {kind:'phone',version:t.version}])
 if(!job.rowCount)throw Error('conflict')
 await publish(db,t.run_id)
 return t.run_id as string
}
