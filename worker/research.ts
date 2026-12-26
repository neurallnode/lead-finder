import {tx,WORKSPACE as W,DEMO} from '../lib/db'
import {publish,reveal,spendEnabled} from '../lib/actions'
import {digest,encrypt,getSecret} from '../lib/vault'
import {syncBalance,mcpCredential} from './grants'
import {searchMcp} from '../providers/apollo-mcp'
import {findContacts} from '../providers/registry'
import {paidSearch} from '../lib/sources'
import {reserveSearch,settleSearch,searchFailed} from './search-budget'
import {discover,ProviderError} from '../providers'
import type {Job} from './queue'
import {credential} from './grants'
import type {PoolClient} from 'pg'

export async function owned(db:PoolClient,j:Job){
 return !!(await db.query(`SELECT FROM jobs WHERE id=$1 AND lease_token=$2 AND state='leased' AND lease_until>now() FOR UPDATE`,[j.id,j.lease_token])).rowCount
}
export async function done(db:PoolClient,j:Job){
 await db.query("UPDATE jobs SET state='done',reason=NULL,lease_token=NULL,lease_until=NULL WHERE id=$1",[j.id])
 await publish(db,j.run_id)
}
async function context(j:Job){
 const tasks=await tx(async db=>(await db.query('SELECT query,provider_id FROM search_tasks WHERE job_id=$1',[j.id])).rows)
 return {
  demo:DEMO,metaToken:DEMO?undefined:getSecret('meta')??undefined,googleAuth:DEMO?undefined:getSecret('google')??undefined,
  tasks:Object.fromEntries(tasks.map(t=>[t.query,t.provider_id])),
  reserveQuery:async()=>true, // The durable reservation is made by saveTask, with the actual query key.
  saveTask:(query:string,id:string)=>tx(async db=>{
   if(!await owned(db,j))throw new ProviderError('cancelled')
   if(id==='dispatching'){
    await db.query('SELECT pg_advisory_xact_lock(481592)')
    const run=(await db.query("SELECT status FROM runs WHERE id=$1 FOR UPDATE",[j.run_id])).rows[0]
    if(!['queued','running'].includes(run.status)||!await spendEnabled(db))throw new ProviderError('spend_disabled')
    const used=(await db.query("SELECT count(*)::int n FROM search_tasks WHERE created_at>=date_trunc('day',now())")).rows[0].n
    if(used>=20)throw new ProviderError('google_query_cap')
    await db.query('INSERT INTO search_tasks(workspace_id,job_id,query,provider_id) VALUES($1,$2,$3,$4)',[W,j.id,query,id])
   }else await db.query('UPDATE search_tasks SET provider_id=$3 WHERE job_id=$1 AND query=$2',[j.id,query,id])
  }),
  saveCost:(id:string,cost:number,status:number)=>tx(async db=>{
   await db.query('UPDATE search_tasks SET cost=$3,status=$4 WHERE job_id=$1 AND provider_id=$2',[j.id,id,cost,status])
  })
 }
}
export async function research(j:Job){
 const leads=await discover(j.snapshot,await context(j))
 await tx(async db=>{
  if(!await owned(db,j))return
  for(const lead of leads.slice(0,j.snapshot.daily_brand_target)){
   if((await db.query("SELECT FROM suppressions WHERE kind='domain' AND value_key=$1",[lead.domain])).rowCount)continue
   const brand=(await db.query(`INSERT INTO brands(workspace_id,domain,label,business_summary) VALUES($1,$2,$3,$4)
     ON CONFLICT(workspace_id,domain) DO UPDATE SET label=excluded.label,business_summary=excluded.business_summary RETURNING id`,
    [W,lead.domain,lead.brand,lead.business_summary])).rows[0].id
   const status=lead.needs_review?'needs_review':!j.connection_id?'needs_connection':'pending'
   const o=(await db.query(`INSERT INTO opportunities(workspace_id,run_id,brand_id,lead,status) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT DO NOTHING RETURNING id`,[W,j.run_id,brand,lead,status])).rows[0]
   if(!o||status!=='pending')continue
   await db.query(`INSERT INTO jobs(workspace_id,run_id,connection_id,job_key,stage,opportunity_id,brand_id)
    VALUES($1,$2,$3,$4,'search',$5,$6)`,[W,j.run_id,j.connection_id,'search:'+o.id,o.id,brand])
  }
  await done(db,j)
 })
}

export async function candidates(j:Job){
 const provider=j.snapshot.contact_source
 if(!DEMO&&provider!=='apollo')throw new ProviderError('apollo_required')
 const paid=paidSearch(provider)
 const bound=await tx(async db=>(await db.query('SELECT provider,mcp_ref FROM connections WHERE id=$1 AND enabled',[j.connection_id])).rows[0])
 if(!bound||bound.provider!==provider)throw new ProviderError('needs_connection')
 if(paid&&!DEMO)await syncBalance(j.connection_id)
 const mcp=!DEMO && provider==='apollo' && bound.mcp_ref ? await mcpCredential(j.connection_id) : null
 const key=mcp?null:await credential(j.connection_id)
 const attempt=paid?await reserveSearch(j):undefined
 if(paid&&!attempt)return
 let result
 try{result=mcp?{people:await searchMcp(j.snapshot,j.lead,mcp.token),charge:0}:await findContacts(j.snapshot,j.lead,key,DEMO)}
 catch(error){
  if(attempt)return searchFailed(j,attempt,error)
  throw error
 }
 const {people,charge}=result
 await tx(async db=>{
  if(!attempt&&!await owned(db,j))return
  const billing=attempt?await settleSearch(db,j,attempt,charge):'settled'
  if(billing==='closed')return
  const source=await db.query(`SELECT FROM opportunities o,connections c WHERE o.id=$1 AND o.status<>'suppressed' AND c.id=$2 AND c.enabled
    AND c.mcp_ref IS NOT DISTINCT FROM $3`,[j.opportunity_id,j.connection_id,mcp?.ref??null])
  if(!source.rowCount)return billing==='held'?undefined:done(db,j)
  let count=0,usable=false
  for(const c of people){
   if(c.source!==provider||!c.apollo_person_id)continue
   if((await db.query("SELECT FROM suppressions WHERE kind='person' AND value_key=$1",[c.apollo_person_id])).rowCount)continue
   const email=provider==='hunter'&&c.email_status==='verified'?c.work_email:null
   const hash=email?digest(email.toLowerCase()):null
   if(hash&&(await db.query("SELECT FROM suppressions WHERE kind='email' AND value_key=$1",[hash])).rowCount)continue
   const saved=await db.query(`INSERT INTO contacts(workspace_id,brand_id,apollo_person_id,person_name,job_title,current_employer_checked_at,grant_id,source)
    VALUES($1,$2,$3,$4,$5,now(),$6,$7) ON CONFLICT(workspace_id,apollo_person_id) DO UPDATE
    SET current_employer_checked_at=now(),job_title=excluded.job_title,
    person_name=CASE WHEN contacts.status='verified_work' THEN contacts.person_name ELSE excluded.person_name END,
    grant_id=CASE WHEN contacts.status='ready' THEN excluded.grant_id ELSE contacts.grant_id END
    WHERE contacts.source=excluded.source AND contacts.brand_id=excluded.brand_id AND contacts.status<>'suppressed' RETURNING status`,
    [W,j.brand_id,c.apollo_person_id,c.name,c.job_title,j.connection_id,provider])
   if(!saved.rowCount)continue
   if(email){
    await db.query("UPDATE contacts SET status='verified_work',email_status='verified',email_ciphertext=$1,email_hash=$2,email_observed_at=now(),grant_id=$3 WHERE apollo_person_id=$4 AND status<>'suppressed'",
     [Buffer.from(encrypt(email)),hash,j.connection_id,c.apollo_person_id])
   }
   usable ||= !!email||saved.rows[0].status==='verified_work'
   await db.query('INSERT INTO candidates(workspace_id,opportunity_id,apollo_person_id,rank,search_name,search_title) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[W,j.opportunity_id,c.apollo_person_id,c.rank??0,c.name,c.job_title])
   count++
  }
  // Keep the returned contacts if billing metadata was missing. The original
  // hold and review state remain in place, with no automatic follow-up.
  if(billing==='held')return publish(db,j.run_id)
  await db.query('UPDATE opportunities SET status=$2 WHERE id=$1',[j.opportunity_id,count?'ready':'no_match'])
  await done(db,j)
  const c=j.snapshot
  if(!mcp&&provider!=='hunter'&&!usable&&count&&c.auto_reveal&&j.lead.eligible&&j.lead.score>=c.auto_reveal_score&&
   (DEMO||process.env.LF_MAX_REVEAL_COST==='1')&&await spendEnabled(db)){
   const r=(await db.query("SELECT remaining,status FROM runs WHERE id=$1 FOR UPDATE",[j.run_id])).rows[0]
   if(r.remaining>0&&!['paused','cancelled','failed'].includes(r.status))
    await reveal(db,j.opportunity_id,{mode:'all_eligible',max_credits:c.primary_per_brand,auto:true})
  }
 })
}
