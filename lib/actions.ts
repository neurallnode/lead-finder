import type {Provider} from './types'
import {randomUUID} from 'node:crypto'
import type {PoolClient as DB} from 'pg'
import {afterTransaction,DEMO,WORKSPACE as W,USER} from './db'
import {digest,getSecret,setSecret,removeSecret} from './vault'
import {required} from './reads'
export {getRun,opportunities,dashboard} from './reads'

export function retireGrant(db:DB,ref:string,outcome:'commit'|'rollback'='commit'){
 for(const entry of [ref,ref+'-refresh']){
  afterTransaction(db,outcome,()=>{if(getSecret(entry))removeSecret(entry)})
 }
}
export function stageGrant(db:DB,ref:string,key:string,refresh?:string){
 retireGrant(db,ref,'rollback')
 setSecret(ref,key)
 if(refresh)setSecret(ref+'-refresh',refresh)
}

export async function createConnection(db:DB,input:{label:string;credits:number;provider?:Provider;unknown?:boolean;team?:string;user?:string;key?:string;oauth?:{refresh_token:string;expires_in:number}}){
 const team=input.team||randomUUID(), user=input.user||randomUUID(), ref=randomUUID()
 const credits=input.credits
 if(!DEMO&&!input.key)throw Error('missing_setup')
 if(!DEMO){
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[JSON.stringify([W,team,user])])
  stageGrant(db,ref,input.key!,input.oauth?.refresh_token)
 }
 const until=DEMO?'infinity':new Date(Date.now()+60000)
 await db.query(`INSERT INTO teams(workspace_id,team_id,available,valid_until,period_cap) VALUES($1,$2,$3,$4,$5)
 ON CONFLICT(workspace_id,team_id) DO NOTHING`,[W,team,credits,until,DEMO?null:Math.max(0,Number(process.env.LF_PERIOD_CAP||50))])
 const old=(await db.query('SELECT secret_ref FROM connections WHERE team_id=$1 AND apollo_user_id=$2 FOR UPDATE',[team,user])).rows[0]
 const id=(await db.query(`INSERT INTO connections(workspace_id,team_id,apollo_user_id,secret_ref,enabled,available,valid_until,
 label,status,checked_at,initial_credits,owner_id,expires_at,next_check_at,provider)
 VALUES($1,$2,$3,$4,true,$5,$6,$7,$8,now(),$5,$9,$10,$11,$12)
 ON CONFLICT(workspace_id,team_id,apollo_user_id) DO UPDATE SET
 label=excluded.label,secret_ref=excluded.secret_ref,valid_until=now(),version=connections.version+1,enabled=true,status=excluded.status,
 expires_at=excluded.expires_at,next_check_at=now() RETURNING id`,
 [W,team,user,ref,credits,until,input.label,input.unknown?'unknown':credits?'active':'waiting_credit',USER,input.oauth?new Date(Date.now()+input.oauth.expires_in*1000):null,DEMO?null:new Date(),input.provider??'apollo'])).rows[0].id
 if(old&&!DEMO)retireGrant(db,old.secret_ref)
 return id as string
}

export async function refreshConnection(db:DB,id:string){
 const r=await db.query('UPDATE connections SET next_check_at=now() WHERE id=$1 AND owner_id=$2 AND enabled',[id,USER])
 if(!r.rowCount)throw Error('not_found')
}
export async function unlinkMcp(db:DB,id:string){
 const current=required((await db.query("SELECT mcp_ref FROM connections WHERE id=$1 AND owner_id=$2 FOR UPDATE",[id,USER])).rows[0])
 await db.query("DELETE FROM oauth_state WHERE workspace_id=$1 AND mcp->>'id'=$2",[W,id])
 await db.query("UPDATE connections SET mcp_ref=NULL,mcp_expires_at=NULL,mcp_refresh_started=NULL WHERE id=$1",[id])
 if(current.mcp_ref)retireGrant(db,current.mcp_ref)
}
export async function disconnect(db:DB,id:string){
 await unlinkMcp(db,id)
 const row=required((await db.query(`UPDATE connections SET enabled=false,status='disabled',next_check_at=NULL,version=version+1 WHERE id=$1 AND owner_id=$2 RETURNING secret_ref`,[id,USER])).rows[0])
 if(!DEMO)retireGrant(db,row.secret_ref)
 await db.query(`UPDATE campaigns SET filters=jsonb_set(filters,'{scheduled}','false') WHERE connection_id=$1`,[id])
 await cancelPending(db,'j.connection_id=$1',id)
}
export async function readNotice(db:DB,id:string){
 const r=await db.query('INSERT INTO notice_reads SELECT workspace_id,id,$2 FROM notices WHERE id=$1 ON CONFLICT DO NOTHING',[id,USER])
 if(!r.rowCount&&!(await db.query('SELECT 1 FROM notices WHERE id=$1',[id])).rowCount)throw Error('not_found')
}
export async function notice(db:DB,event:string,pending=0){
 await db.query(`INSERT INTO notices(workspace_id,event,pending) VALUES($1,$2,$3)
 ON CONFLICT(workspace_id,event) WHERE active DO UPDATE SET pending=excluded.pending`,[W,event,pending])
}
export async function publish(db:DB,id:string){
 const run=required((await db.query('SELECT status FROM runs WHERE id=$1 FOR UPDATE',[id])).rows[0])
 const {rows}=await db.query(`SELECT stage,state,reason,next_at FROM jobs WHERE run_id=$1 AND state NOT IN ('done','cancelled')
 ORDER BY CASE state WHEN 'leased' THEN 1 WHEN 'ready' THEN 2 WHEN 'dispatched' THEN 3 WHEN 'failed' THEN 9 ELSE 4 END,next_at`,[id])
 const counts=(await db.query(`SELECT count(distinct o.id)::int brands,count(distinct c.apollo_person_id)::int contacts
 FROM opportunities o LEFT JOIN candidates p ON p.opportunity_id=o.id
 LEFT JOIN contacts c ON c.apollo_person_id=p.apollo_person_id AND c.status='verified_work'
  AND c.grant_id=(SELECT connection_id FROM runs WHERE id=$1)
 WHERE o.run_id=$1 AND o.status<>'suppressed'`,[id])).rows[0]
 const active=rows[0],pending=rows.filter(r=>r.state!=='failed').length
 const status=['paused','cancelled'].includes(run.status)?run.status:!active?'completed':
 active.state==='unknown_charge'?'needs_review':['failed','waiting_credit','needs_connection'].includes(active.state)?active.state:'running'
 const stage=['paused','cancelled','failed'].includes(status)?status:!active?'done':
 ({discover:'discovery',search:'search',rank:'ranking',enrich:'enrichment'} as Record<string,string>)[active.stage]
 const progress={stage,...counts,pending}
 await db.query(`WITH changed AS (UPDATE runs SET status=$1,progress=$2,seq=seq+1,blocker=$3,next_check_at=$4 WHERE id=$5
 RETURNING workspace_id,id,seq,progress) INSERT INTO events SELECT * FROM changed`,[status,progress,active?.reason||null,
 active?.next_at>new Date()?active.next_at:null,id])
}
export async function startRun(db:DB,campaignId:string,slot:string=randomUUID()):Promise<string>{
 const c=required((await db.query('SELECT * FROM campaigns WHERE id=$1',[campaignId])).rows[0])
 if(!DEMO && c.filters.contact_source!=='apollo')throw Error('apollo_required')
 const r=await db.query(`INSERT INTO runs(workspace_id,campaign_id,connection_id,run_key,remaining,snapshot,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,[W,c.id,c.connection_id,slot,c.max_per_run,{...c.filters,id:c.id},USER])
 if(!r.rowCount)return (await db.query('SELECT id FROM runs WHERE campaign_id=$1 AND run_key=$2',[c.id,slot])).rows[0].id
 const id=r.rows[0].id
 await db.query(`INSERT INTO jobs(workspace_id,run_id,connection_id,job_key,stage) VALUES($1,$2,$3,'discover','discover')`,[W,id,c.connection_id])
 await db.query(`INSERT INTO events SELECT workspace_id,id,0,progress FROM runs WHERE id=$1`,[id])
 return id
}

async function cancelPending(db:DB,where:string,value:string){
 const r=await db.query(`UPDATE jobs j SET state='cancelled',lease_token=NULL,lease_until=NULL WHERE (`+where+`)
 AND state IN ('ready','waiting_credit','needs_connection','leased') RETURNING run_id,apollo_person_id,payload`,[value])
 for(const j of r.rows)if(j.apollo_person_id&&j.payload.kind!=='phone')await db.query("UPDATE contacts SET status='ready' WHERE apollo_person_id=$1 AND status IN ('pending','waiting_credit')",[j.apollo_person_id])
 for(const id of new Set(r.rows.map(j=>j.run_id)))await publish(db,id)
}
export async function restoreCandidates(db:DB,jobs:{apollo_person_id?:string|null}[]){
 const people=jobs.map(j=>j.apollo_person_id).filter(Boolean)
 if(!people.length)return
 await db.query(`UPDATE contacts SET status='pending'
  WHERE apollo_person_id=ANY($1::text[]) AND status IN ('waiting_credit','failed','needs_connection')`,[people])
}
export async function controlRun(db:DB,id:string,action:'pause'|'resume'|'cancel'){
 const r=required((await db.query('SELECT status FROM runs WHERE id=$1 FOR UPDATE',[id])).rows[0])
 if(['cancelled','completed'].includes(r.status)) throw Error('conflict')
 if(action==='resume'){
  const jobs=await db.query(`UPDATE jobs SET state='ready',reason=NULL,next_at=now() WHERE run_id=$1
   AND state IN ('waiting_credit','needs_connection','failed')
   AND payload->>'kind' IS DISTINCT FROM 'phone'
   AND NOT EXISTS(SELECT FROM attempts WHERE job_id=jobs.id AND state IN ('reserved','sent','uncertain','settled'))
   RETURNING apollo_person_id`,[id])
  await restoreCandidates(db,jobs.rows)
 }
 await db.query('UPDATE runs SET status=$2 WHERE id=$1',[id,action==='cancel'?'cancelled':action==='pause'?'paused':'running'])
 if(action==='cancel')await cancelPending(db,'j.run_id=$1',id)
 await publish(db,id)
}
export async function suppress(db:DB,kind:string,value:string){
 const key=kind==='email'?digest(value.trim().toLowerCase()):value.trim()
 await db.query('INSERT INTO suppressions VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[W,kind,key])
 if(kind==='domain'){
  await db.query("UPDATE opportunities SET status='suppressed' WHERE lead->>'domain'=$1",[key])
  await cancelPending(db,'j.brand_id IN (SELECT id FROM brands WHERE domain=$1)',key)
 }else{
  const cond=kind==='email'?'email_hash=$1':'apollo_person_id=$1'
  await db.query("UPDATE contacts SET status='suppressed' WHERE "+cond,[key])
  await cancelPending(db,'j.apollo_person_id IN (SELECT apollo_person_id FROM contacts WHERE '+cond+')',key)
 }
}
export async function spendEnabled(db:DB){
 return (DEMO||process.env.LF_ALLOW_SPEND==='1')&&(await db.query("SELECT data->'spendEnabled' spend FROM settings")).rows[0]?.spend===true
}
export async function reveal(db:DB,id:string,body:{mode:'first'|'selected'|'all_eligible';max_credits:number;apollo_person_ids?:string[];auto?:boolean}){
 const r=required((await db.query(`SELECT o.*,r.status run_status,r.connection_id,r.remaining,r.snapshot,g.enabled
 FROM opportunities o JOIN runs r ON r.id=o.run_id LEFT JOIN connections g ON g.id=r.connection_id
 WHERE o.id=$1 AND r.created_by=$2 FOR UPDATE OF r`,[id,USER])).rows[0])
 if(!DEMO && r.snapshot.contact_source!=='apollo')throw Error('apollo_required')
 if(r.snapshot.contact_source==='hunter')throw Error('conflict')
 if(!r.enabled||r.status==='suppressed'||r.lead.needs_review||['cancelled','failed','paused'].includes(r.run_status))throw Error('conflict')
 if(!await spendEnabled(db)||(!DEMO&&process.env.LF_MAX_REVEAL_COST!=='1'))throw Error('spend_disabled')
 const rows=(await db.query(`SELECT c.apollo_person_id,c.status FROM candidates p JOIN contacts c USING(workspace_id,apollo_person_id)
  WHERE p.opportunity_id=$1 AND c.source=$2 AND c.brand_id=$3 ORDER BY p.rank DESC FOR UPDATE OF c`,[id,r.snapshot.contact_source,r.brand_id])).rows
 if(body.apollo_person_ids?.some(x=>!rows.some(c=>c.apollo_person_id===x)))throw Error('not_found')
 const limit=Math.min(body.max_credits,r.remaining,body.mode==='first'?1:rows.length)
 let added=0
 for(const c of rows){
  if(added>=limit)break
  if(body.apollo_person_ids&&!body.apollo_person_ids.includes(c.apollo_person_id))continue
  if((await db.query(`SELECT FROM jobs WHERE apollo_person_id=$1 AND payload->>'kind'='phone'
    AND state IN ('ready','leased','dispatched','unknown_charge')`,[c.apollo_person_id])).rowCount){
   if(body.mode==='selected')throw Error('conflict')
   continue
  }
  if(c.status!=='ready'){
   await db.query("INSERT INTO audit(workspace_id,action,resource_id) VALUES($1,'duplicate',$2)",[W,id])
   if(body.mode==='first')break
   continue
  }
  const jobs=await db.query(`INSERT INTO jobs(workspace_id,run_id,connection_id,job_key,stage,brand_id,opportunity_id,apollo_person_id,payload)
  VALUES($1,$2,$3,$4,'enrich',$5,$6,$7,$8) ON CONFLICT DO NOTHING`,[W,r.run_id,r.connection_id,'reveal:'+c.apollo_person_id,r.brand_id,id,c.apollo_person_id,{auto:!!body.auto}])
  if(jobs.rowCount){
   await db.query("UPDATE contacts SET status='pending' WHERE apollo_person_id=$1",[c.apollo_person_id])
   added++
  }
 }
 if(!added&&limit<=0)throw Error('conflict')
 if(added){
  await db.query("UPDATE opportunities SET status='pending' WHERE id=$1",[id])
  await publish(db,r.run_id)
 }
 return r.run_id as string
}
