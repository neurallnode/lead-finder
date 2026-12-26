import type {PoolClient} from 'pg'
import type {Job} from './queue'
import {DEMO,tx} from '../lib/db'
import {notice,publish,reveal,spendEnabled} from '../lib/actions'
import {digest,encrypt} from '../lib/vault'
import {revealContact} from '../providers/registry'
import {ProviderError} from '../providers'
import {credential,syncBalance} from './grants'
import {owned,done} from './research'

async function reserve(j:Job){
 return tx(async db=>{
  if(!await owned(db,j))return
  const r=(await db.query('SELECT status FROM runs WHERE id=$1 FOR UPDATE',[j.run_id])).rows[0]
  if(r.status!=='running')throw new ProviderError('paused')
  if(!await spendEnabled(db))throw new ProviderError('spend_disabled')
  const team=(await db.query(`SELECT t.* FROM teams t JOIN connections c USING(workspace_id,team_id)
    WHERE c.id=$1 AND c.enabled AND c.provider=$2 FOR UPDATE OF t`,[j.connection_id,j.snapshot.contact_source])).rows[0]
  if(!team)throw Error('needs_connection')
  if(team.blocked_until>new Date())throw new ProviderError('rate_limit',60)
  if(team.period_cap!==null&&team.used>=team.period_cap)throw Error('period_cap')
  const person=(await db.query(`SELECT status,current_employer_checked_at FROM contacts WHERE apollo_person_id=$1 FOR UPDATE`,[j.apollo_person_id])).rows[0]
  if(!person||!['pending','waiting_credit'].includes(person.status))return done(db,j)
  if(!DEMO&&Date.now()-person.current_employer_checked_at.getTime()>86400000)throw Error('stale_employer')
  const amount=DEMO?1:Number(process.env.LF_MAX_REVEAL_COST)
  if(!Number.isSafeInteger(amount)||amount!==1)throw new ProviderError('price_unconfirmed')
  const aid=(await db.query('SELECT lf.reserve_email($1,$2,$3) AS id',[j.id,j.lease_token,amount])).rows[0].id
  await db.query('UPDATE teams SET used=used+$1,revision=revision+1 WHERE team_id=$2',[amount,team.team_id])
  await db.query('UPDATE attempts SET cycle_end=$2 WHERE id=$1',[aid,team.cycle_end])
  return aid as string
 })
}

// A reservation and an outbound dispatch are separate, durable transitions.
export async function refund(db:PoolClient,j:Job,amount:number,cycle:Date|null){
 if(!amount)return
 const team=await db.query(`UPDATE teams t SET available=t.available+$1,used=greatest(0,used-$1),revision=revision+1
  FROM connections c WHERE c.id=$2 AND c.team_id=t.team_id AND t.cycle_end IS NOT DISTINCT FROM $3::timestamptz`,[amount,j.connection_id,cycle])
 if(team.rowCount)await db.query('UPDATE connections SET available=available+$1 WHERE id=$2',[amount,j.connection_id])
 await db.query('UPDATE runs SET remaining=remaining+$1 WHERE id=$2',[amount,j.run_id])
}
export async function uncertain(db:PoolClient,j:Job){
 const r=await db.query("UPDATE attempts SET state='uncertain' WHERE job_id=$1 AND state='sent'",[j.id])
 if(!r.rowCount)return
 await db.query("UPDATE jobs SET state='unknown_charge',reason='unknown_charge' WHERE id=$1",[j.id])
 await db.query("UPDATE contacts SET status='unknown_charge' WHERE apollo_person_id=$1 AND status<>'suppressed'",[j.apollo_person_id])
 await db.query("UPDATE opportunities SET status='unknown_charge' WHERE id=$1 AND status<>'suppressed'",[j.opportunity_id])
 await notice(db,'unknown_charge',1)
 await publish(db,j.run_id)
}
export async function charge(j:Job){
 if(!DEMO&&j.snapshot.contact_source!=='apollo')throw new ProviderError('apollo_required')
 if(!DEMO)await syncBalance(j.connection_id)
 const key=await credential(j.connection_id)
 const id=await reserve(j)
 if(!id)return
 const send=await tx(async db=>{
  const a=(await db.query("SELECT * FROM attempts WHERE id=$1 AND state='reserved' FOR UPDATE",[id])).rows[0]
  if(!a)return false
  const allowed=await db.query(`SELECT FROM runs r JOIN connections c ON r.connection_id=c.id JOIN teams t USING(team_id)
   JOIN contacts p ON p.apollo_person_id=$2 JOIN brands b ON b.id=p.brand_id
   WHERE r.id=$1 AND r.status='running' AND c.enabled AND c.valid_until>now() AND t.valid_until>now()
   AND (t.blocked_until IS NULL OR t.blocked_until<=now())
   AND p.status<>'suppressed' AND NOT EXISTS(SELECT FROM suppressions s WHERE
    (s.kind='domain' AND s.value_key=b.domain) OR (s.kind='person' AND s.value_key=p.apollo_person_id))
   FOR UPDATE OF r,c,p`,[j.run_id,j.apollo_person_id])
  if(!allowed.rowCount||!await spendEnabled(db)){
   await voidAttempt(db,j,a,'dispatch_blocked')
   return false
  }
  return (await db.query("UPDATE attempts SET state='sent',sent_at=now() WHERE id=$1 AND state='reserved'",[id])).rowCount===1
 })
 if(!send)return
 let result
 try{ result=await revealContact(j.apollo_person_id,j.lead.domain,key,DEMO,j.snapshot) }
 catch(error){
  if(error instanceof ProviderError&&['needs_connection','forbidden','invalid_config','rate_limit','waiting_credit'].includes(error.code)){
   await tx(async db=>{
    const a=(await db.query("SELECT * FROM attempts WHERE id=$1 AND state='sent' FOR UPDATE",[id])).rows[0]
    if(a)await voidAttempt(db,j,a,error.code,error.retryAfter)
   })
  }else await tx(db=>uncertain(db,j))
  return
 }
 await tx(async db=>{
  const a=(await db.query("SELECT * FROM attempts WHERE id=$1 AND state='sent' FOR UPDATE",[id])).rows[0]
  if(!a)return
  const {charge:cost,contact:c}=result
  const known=cost!==null&&cost>=0&&cost<=a.held
  if(known){
   await db.query("UPDATE attempts SET state='settled',charged=$2,settled_at=now() WHERE id=$1",[id,cost])
   await refund(db,j,a.held-cost,a.cycle_end)
  }else await uncertain(db,j)
  const email=c?.work_email&&c.apollo_person_id===j.apollo_person_id&&c.source===j.snapshot.contact_source&&c.email_status==='verified'&&
    c.work_email.toLowerCase().endsWith('@'+j.lead.domain)?c.work_email:null
  const hash=email?digest(email.toLowerCase()):null
  const excluded=(await db.query(`SELECT FROM suppressions WHERE (kind='email' AND value_key=$1) OR
   (kind='person' AND value_key=$2) OR (kind='domain' AND value_key=$3) UNION ALL
   SELECT FROM connections WHERE id=$4 AND NOT enabled`,[hash,j.apollo_person_id,j.lead.domain,j.connection_id])).rowCount
  const status=excluded?'suppressed':email?'verified_work':known?'no_work_email':'unknown_charge'
  await db.query(`UPDATE contacts SET status=$2,grant_id=$3,person_name=coalesce($4,person_name),
   job_title=coalesce($5,job_title),email_ciphertext=$6,email_hash=$7,email_observed_at=now(),email_status=$8
   WHERE apollo_person_id=$1 AND status<>'suppressed'`,
   [j.apollo_person_id,status,j.connection_id,excluded?null:c?.name,excluded?null:c?.job_title,
    email&&!excluded?Buffer.from(encrypt(email)):null,hash,email&&!excluded?'verified':null])
  await db.query("UPDATE opportunities SET status=$2 WHERE id=$1 AND status<>'suppressed'",[j.opportunity_id,excluded?'no_match':status])
  if(known)await done(db,j)
  else await publish(db,j.run_id)
  const credits=(await db.query(`SELECT least(c.available,t.available) AS n FROM connections c JOIN teams t USING(team_id) WHERE c.id=$1`,[j.connection_id])).rows[0]
  if(!credits.n)await creditNotice(db)
  if(known&&!email&&!excluded&&j.payload.auto&&j.snapshot.backup_per_brand){
   const r=(await db.query(`SELECT r.remaining,r.status,(SELECT count(*) FROM jobs WHERE stage='enrich' AND payload->>'kind' IS DISTINCT FROM 'phone' AND opportunity_id=$2)::int n
    FROM runs r WHERE r.id=$1`,[j.run_id,j.opportunity_id])).rows[0]
   if(r.remaining&&r.n<j.snapshot.primary_per_brand+j.snapshot.backup_per_brand&&['running','completed'].includes(r.status)&&await spendEnabled(db))
    await reveal(db,j.opportunity_id,{mode:'all_eligible',max_credits:1,auto:true})
  }
 })
}
export async function creditNotice(db:PoolClient){
 const all=(await db.query(`SELECT bool_and(least(c.available,t.available)=0 AND c.status IN ('active','waiting_credit')) depleted
 FROM connections c JOIN teams t USING(team_id) WHERE enabled`)).rows[0].depleted
 const pending=(await db.query("SELECT count(*)::int n FROM jobs WHERE state='waiting_credit'")).rows[0].n
 await notice(db,all?'all_credits_exhausted':'waiting_credit',pending)
}
export async function voidAttempt(db:PoolClient,j:Job,a:{id:string;held:number;cycle_end:Date|null},reason:string,retry=60){
 await refund(db,j,a.held,a.cycle_end)
 await db.query("UPDATE attempts SET state='void',charged=0,settled_at=now() WHERE id=$1",[a.id])
 const r=(await db.query("SELECT status FROM runs WHERE id=$1",[j.run_id])).rows[0]
 const state=r.status==='cancelled'?'cancelled':reason==='rate_limit'||reason==='reserved_recovery'||r.status==='paused'?'ready':
  reason==='invalid_config'?'failed':reason==='waiting_credit'?'waiting_credit':'needs_connection'
 if(state==='waiting_credit'){
  await db.query("UPDATE connections SET status='waiting_credit',available=0,valid_until=now(),next_check_at=now() WHERE id=$1",[j.connection_id])
  await creditNotice(db)
 }
 if(state==='cancelled')await db.query("UPDATE contacts SET status='ready' WHERE apollo_person_id=$1 AND status='pending'",[j.apollo_person_id])
 if(reason==='rate_limit')await db.query(`UPDATE teams SET blocked_until=now()+$2*interval '1 second'
  WHERE team_id=(SELECT team_id FROM connections WHERE id=$1)`,[j.connection_id,retry])
 await db.query("UPDATE jobs SET state=$2,reason=$3,next_at=now()+$4*interval '1 second' WHERE id=$1",[j.id,state,reason,reason==='rate_limit'?retry:0])
 await publish(db,j.run_id)
}
