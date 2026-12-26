import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {CronExpressionParser} from 'cron-parser'
import {tx,DEMO} from '../lib/db'
import type {Campaign,Lead} from '../lib/types'
import {publish,startRun,notice} from '../lib/actions'
import {ProviderError} from '../providers'
import {checkDue,credential} from './grants'
import {research,candidates,owned} from './research'
import {charge,creditNotice,uncertain,voidAttempt} from './ledger'
import {maybeShare} from './share'
import {chargePhone,finishPhone,pollNextPhone} from './phone'

export type Job={
 id:string;run_id:string;stage:string;connection_id:string;lease_token:string
 brand_id:string;opportunity_id:string;apollo_person_id:string
 snapshot:Campaign;lead:Lead;retries:number;payload:{auto?:boolean;refreshed?:boolean;kind?:string;version?:string;requestId?:string;initialCharge?:number|null};created_at:Date
}

async function claim(){
 return tx(async db=>{
  const j:Job=(await db.query(`SELECT j.*,r.snapshot,o.lead FROM jobs j JOIN runs r ON j.run_id=r.id
    LEFT JOIN opportunities o ON o.id=j.opportunity_id
    LEFT JOIN folders f ON f.id=(r.snapshot->>'folder_id')::uuid
    LEFT JOIN connections c ON c.id=j.connection_id LEFT JOIN teams t ON t.team_id=c.team_id
    WHERE r.status NOT IN ('paused','cancelled') AND j.state='ready' AND j.next_at<=now()
    AND (j.stage='discover' OR (c.enabled AND (t.blocked_until IS NULL OR t.blocked_until<=now())))
    ORDER BY f.last_served NULLS FIRST,j.created_at,j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED`)).rows[0]
  if(!j)return null
  j.lease_token=randomUUID()
  await db.query(`UPDATE jobs SET state='leased',lease_token=$2,lease_until=now()+interval '60 seconds',reason=NULL WHERE id=$1`,[j.id,j.lease_token])
  if(j.snapshot.folder_id)await db.query('UPDATE folders SET last_served=clock_timestamp() WHERE id=$1',[j.snapshot.folder_id])
  await publish(db,j.run_id)
  return j
 })
}
async function fail(j:Job,error:unknown){
 const e=error instanceof ProviderError?error:null
 const raw=error instanceof Error?error.message:''
 const safe=['waiting_credit','check_connection_or_credit','run_cap','period_cap','stale_employer','needs_connection','ineligible']
 const reason=!DEMO&&j.stage==='search'&&j.snapshot.contact_source==='apollo'&&e?.code==='forbidden'
   ?'apollo_search_denied':e?.code??(safe.includes(raw)?raw:'worker_error')
 if(reason==='worker_error')console.error('Worker operation failed',j.stage,(error as {code?:string})?.code??'unknown',j.id)
 let refreshed=false
 if(!DEMO&&reason==='needs_connection'&&j.connection_id&&!j.payload.refreshed&&j.stage!=='discover'){
  try{refreshed=!!(await credential(j.connection_id,true))?.startsWith('Bearer ')}catch{ /* Explicit reconnect below */ }
 }
 await tx(async db=>{
  if(!await owned(db,j))return
  const pending=reason==='waiting_results'&&Date.now()-j.created_at.getTime()<3600000
  const retry=refreshed||pending||reason==='paused'||(j.retries<4&&['refresh_in_progress','provider_unavailable','rate_limit','google_rate_limit','google_unavailable','worker_error'].includes(reason))
  const credit=['waiting_credit','check_connection_or_credit','run_cap','period_cap'].includes(reason)
  const state=retry?'ready':credit?'waiting_credit':reason==='uncertain'?'unknown_charge':
    ['needs_connection','forbidden','apollo_search_denied','mcp_access_denied','google_setup_required','google_auth_failed'].includes(reason)?'needs_connection':'failed'
  // A permission denial applies to this Apollo key, not just the first company.
  if(reason==='apollo_search_denied'||reason==='mcp_access_denied'){
   await db.query(`WITH blocked AS (
     UPDATE jobs SET state='needs_connection',reason=$3
     WHERE run_id=$1 AND connection_id=$2 AND stage='search' AND state='ready' RETURNING opportunity_id)
     UPDATE opportunities SET status='needs_connection' WHERE id IN (SELECT opportunity_id FROM blocked)
     AND status<>'suppressed'`,[j.run_id,j.connection_id,reason])
  }
  const wait=retry?(e?.retryAfter??(refreshed?1:2**(j.retries+1))):0
  if(reason==='rate_limit'&&j.stage!=='discover')await db.query(`UPDATE teams SET blocked_until=now()+$2*interval '1 second'
   WHERE team_id=(SELECT team_id FROM connections WHERE id=$1)`,[j.connection_id,e?.retryAfter??60])
  await db.query(`UPDATE jobs SET state=$2,reason=$3,lease_until=NULL,lease_token=NULL,next_at=now()+$4*interval '1 second',
    retries=retries+$5,payload=payload || $6::jsonb WHERE id=$1`,[j.id,state,reason,wait,pending?0:1,refreshed?{refreshed:true}:{}])
  if(!retry){
   if(j.opportunity_id)await db.query("UPDATE opportunities SET status=$2 WHERE id=$1 AND status<>'suppressed'",[j.opportunity_id,state])
   if(j.apollo_person_id)await db.query("UPDATE contacts SET status=$2 WHERE apollo_person_id=$1 AND status<>'suppressed'",[j.apollo_person_id,state])
   if(credit)await creditNotice(db)
   else await notice(db,reason)
  }
  await publish(db,j.run_id)
 })
}

export async function tick(){
 if(!DEMO&&await pollNextPhone())return true
 const j=await claim()
 if(!j)return false
 const timer=setInterval(()=>void tx(async db=>{
  await db.query("UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND state='leased'",[j.id,j.lease_token])
 }).catch(()=>{}),20000)
 try{
  if(!DEMO && j.snapshot.contact_source!=='apollo')throw new ProviderError('apollo_required')
  if(j.stage==='discover')await research(j)
  else if(j.stage==='search')await candidates(j)
  else if(j.stage==='enrich'&&j.payload.kind==='phone')await chargePhone(j)
  else if(j.stage==='enrich')await charge(j)
  else throw new ProviderError('invalid_stage')
 }catch(e){
  if(j.payload.kind==='phone')await tx(db=>finishPhone(db,j,null,null))
  else await fail(j,e)
 }
 finally{clearInterval(timer)}
 // Deliver a copy to the owner if the run just completed and sharing is on.
 await maybeShare(j.run_id)
 return true
}
export async function recover(){
 await tx(async db=>{
  await db.query(`UPDATE jobs SET state='ready',lease_until=NULL,lease_token=NULL WHERE state='leased' AND lease_until<now()`)
  const stuck=await db.query(`SELECT j.*,a.id attempt_id,a.state attempt_state,a.held,a.cycle_end FROM attempts a
   JOIN jobs j ON j.id=a.job_id WHERE (a.state='sent' AND a.sent_at<now()-CASE
    WHEN j.payload->>'kind'='phone' AND j.payload ? 'requestId' THEN interval '30 minutes'
    WHEN EXISTS(SELECT FROM connections c WHERE c.id=j.connection_id AND c.provider<>'apollo') THEN interval '150 seconds' ELSE interval '60 seconds' END)
   OR (a.state='reserved' AND a.created_at<now()-interval '60 seconds') FOR UPDATE OF a SKIP LOCKED`)
  for(const row of stuck.rows){
   if(row.payload.kind==='phone')await finishPhone(db,row,null,null)
   else if(row.attempt_state==='sent')await uncertain(db,row)
   else await voidAttempt(db,row,{id:row.attempt_id,held:row.held,cycle_end:row.cycle_end},'reserved_recovery')
  }
 })
}
export async function schedule(now=new Date()){
 await tx(async db=>{
  const campaigns=await db.query("SELECT * FROM campaigns WHERE filters->>'scheduled'='true'")
  for(const c of campaigns.rows){
   if(!DEMO && c.filters.contact_source!=='apollo')continue
   const slot=CronExpressionParser.parse(c.filters.schedule,{tz:c.filters.timezone,currentDate:new Date(+now+1)}).prev().toDate()
   if(slot>=c.created_at)await startRun(db,c.id,slot.toISOString())
  }
 })
}
export async function loop(signal:AbortSignal){
 let due=0,scheduled=0
 while(!signal.aborted){
  try{
   if(Date.now()>due){due=Date.now()+3000;await recover();await checkDue()}
   if(Date.now()>scheduled){scheduled=Date.now()+15000;await schedule()}
   if(!await tick())await sleep(650)
  }catch(e){
   console.error('Worker paused briefly', (e as {code?:string})?.code??'local_error')
   await sleep(2500)
  }
 }
}
