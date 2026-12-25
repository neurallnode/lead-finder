import type {PoolClient} from 'pg'
import {tx,DEMO,WORKSPACE} from '../lib/db'
import {spendEnabled} from '../lib/actions'
import {ProviderError} from '../providers/http'
import type {Job} from './queue'
import {owned} from './research'
import {refund,uncertain,voidAttempt} from './ledger'

// Paid domain searches use the same wallet, holds and run cap as reveals.
// A crash after this commit must never lead to a second automatic request.
export async function reserveSearch(j:Job){
 return tx(async db=>{
  if(!await owned(db,j))return
  if(!j.snapshot.allow_paid_search||!await spendEnabled(db)||(!DEMO&&process.env.LF_MAX_REVEAL_COST!=='1'))
   throw new ProviderError('spend_disabled')
  const row=(await db.query(`SELECT t.*,c.provider,r.status run_status FROM runs r
   JOIN connections c ON r.connection_id=c.id JOIN teams t USING(team_id)
   JOIN opportunities o ON o.run_id=r.id
   WHERE r.id=$1 AND o.id=$2 AND c.enabled AND o.status<>'suppressed'
   AND NOT EXISTS(SELECT FROM suppressions WHERE kind='domain' AND value_key=$3)
   FOR UPDATE OF t,c,r,o`,[j.run_id,j.opportunity_id,j.lead.domain])).rows[0]
  if(!row||row.provider!==j.snapshot.contact_source)throw new ProviderError('needs_connection')
  if(row.run_status!=='running')throw new ProviderError('paused')
  if(row.blocked_until>new Date())throw new ProviderError('rate_limit',60)
  if(row.period_cap!==null&&row.used>=row.period_cap)throw new ProviderError('period_cap')
  if(!(await db.query(`UPDATE teams SET available=available-1,used=used+1,revision=revision+1
     WHERE team_id=$1 AND valid_until>now() AND available>=1`,[row.team_id])).rowCount)throw new ProviderError('waiting_credit')
  if(!(await db.query(`UPDATE connections SET available=available-1
     WHERE id=$1 AND enabled AND valid_until>now() AND available>=1`,[j.connection_id])).rowCount)throw new ProviderError('waiting_credit')
  if(!(await db.query('UPDATE runs SET remaining=remaining-1 WHERE id=$1 AND remaining>=1',[j.run_id])).rowCount)
   throw new ProviderError('run_cap')
  const attempt=(await db.query(`INSERT INTO attempts(workspace_id,job_id,state,held,sent_at,cycle_end)
    VALUES ($1,$2,'sent',1,now(),$3) RETURNING id`,[WORKSPACE,j.id,row.cycle_end])).rows[0]
  await db.query("UPDATE jobs SET state='dispatched',lease_token=NULL,lease_until=NULL WHERE id=$1",[j.id])
  return attempt.id as string
 })
}
export async function searchFailed(j:Job,id:string,error:unknown){
 await tx(async db=>{
  const a=(await db.query("SELECT * FROM attempts WHERE id=$1 AND state='sent' FOR UPDATE",[id])).rows[0]
  if(!a)return
  if(error instanceof ProviderError&&['needs_connection','forbidden','invalid_config','rate_limit','waiting_credit'].includes(error.code))
   await voidAttempt(db,j,a,error.code,error.retryAfter)
  else await uncertain(db,j)
 })
}
export async function settleSearch(db:PoolClient,j:Job,id:string,charge:number|null){
 const a=(await db.query("SELECT * FROM attempts WHERE id=$1 AND state='sent' FOR UPDATE",[id])).rows[0]
 if(!a)return 'closed'
 if(charge!==0&&charge!==1){
  await uncertain(db,j)
  return 'held'
 }
 await db.query("UPDATE attempts SET state='settled',charged=$2,settled_at=now() WHERE id=$1",[id,charge])
 await refund(db,j,a.held-charge,a.cycle_end)
 return 'settled'
}
