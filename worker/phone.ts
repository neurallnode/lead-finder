import type {PoolClient} from 'pg'
import {DEMO,tx,WORKSPACE} from '../lib/db'
import {publish,notice} from '../lib/actions'
import {encrypt} from '../lib/vault'
import {phoneTarget,PHONE_CAP} from '../lib/phone'
import {startPhone,pollPhone} from '../providers/apollo-phone'
import {ProviderError} from '../providers/http'
import {credential,syncBalance} from './grants'
import {owned} from './research'
import {refund} from './ledger'
import type {Job} from './queue'

// Once marked sent, only poll the original provider request. Never reissue
// a paid match after a restart, an ambiguous response or a timeout.
async function dispatch(db:PoolClient,j:Job){
 if(!await owned(db,j))return false
 const target=await phoneTarget(db,j.opportunity_id,j.apollo_person_id)
 if(target.connection_id!==j.connection_id||target.run_id!==j.run_id||target.version!==j.payload.version||
    target.domain!==j.lead.domain||target.brand_id!==j.brand_id)throw Error('conflict')
 await db.query('UPDATE teams SET available=available-$2,used=used+$2,revision=revision+1 WHERE team_id=$1',[target.team_id,PHONE_CAP])
 await db.query('UPDATE connections SET available=available-$2 WHERE id=$1',[j.connection_id,PHONE_CAP])
 await db.query('UPDATE runs SET remaining=remaining-$2 WHERE id=$1',[j.run_id,PHONE_CAP])
 await db.query(`INSERT INTO attempts(workspace_id,job_id,apollo_person_id,state,held,sent_at,cycle_end)
    VALUES($1,$2,$3,'sent',$4,now(),$5)`,[WORKSPACE,j.id,j.apollo_person_id,PHONE_CAP,target.cycle_end])
 await db.query("UPDATE jobs SET state='dispatched',lease_token=NULL,lease_until=NULL WHERE id=$1",[j.id])
 return true
}

export async function finishPhone(db:PoolClient,j:Job,phone:string|null,cost:number|null,reason?:string){
 const attempt=(await db.query("SELECT * FROM attempts WHERE job_id=$1 AND state='sent' FOR UPDATE",[j.id])).rows[0]
 if(!attempt)return
 const known=cost!==null&&Number.isInteger(cost)&&cost>=0&&cost<=attempt.held
 if(known){
  await refund(db,j,attempt.held-cost,attempt.cycle_end)
  await db.query("UPDATE attempts SET state='settled',charged=$2,settled_at=now() WHERE id=$1",[attempt.id,cost])
 }else{
  await db.query("UPDATE attempts SET state='uncertain' WHERE id=$1",[attempt.id])
  await notice(db,'unknown_charge',1)
 }
 const allowed=phone && (await db.query(`SELECT FROM connections g JOIN runs r ON r.connection_id=g.id
  JOIN opportunities o ON o.run_id=r.id JOIN contacts c ON c.brand_id=o.brand_id
  WHERE g.id=$1 AND g.enabled AND g.version=$2 AND o.id=$3 AND r.status<>'cancelled'
    AND c.apollo_person_id=$4 AND c.status<>'suppressed' AND o.status<>'suppressed'
    AND NOT EXISTS (SELECT FROM suppressions s WHERE (s.kind='person' AND s.value_key=c.apollo_person_id)
      OR (s.kind='domain' AND s.value_key=o.lead->>'domain') OR (s.kind='email' AND s.value_key=c.email_hash))`,
  [j.connection_id,j.payload.version,j.opportunity_id,j.apollo_person_id])).rowCount
 const state=known?(reason?'failed':'done'):'unknown_charge'
 await db.query(`UPDATE jobs SET state=$2,reason=$3,payload=(payload-'requestId'-'initialCharge') || $4::jsonb
  WHERE id=$1`,[j.id,state,reason??(known?null:'unknown_charge'),allowed?{phoneCipher:encrypt(phone!)}:{}])
 if(reason)await notice(db,reason)
 await publish(db,j.run_id)
}

export async function chargePhone(j:Job){
 let key:string|null
 try{
  if(!DEMO)await syncBalance(j.connection_id)
  key=await credential(j.connection_id)
  if(!DEMO&&(!key||key.startsWith('Bearer ')))throw Error('api_key_required')
  if(!await tx(db=>dispatch(db,j)))return
 }catch{
  await tx(async db=>{
   if(!await owned(db,j))return
   await db.query("UPDATE jobs SET state='failed',reason='phone_dispatch_blocked',lease_token=NULL,lease_until=NULL WHERE id=$1",[j.id])
   await publish(db,j.run_id)
  })
  return
 }
 if(DEMO)return tx(db=>finishPhone(db,j,'+12025550123',8))
 let result
 try{result=await startPhone(key!,j.apollo_person_id,j.lead.domain)}
 catch(error){
  const denied=error instanceof ProviderError&&['forbidden','needs_connection','invalid_config','waiting_credit','rate_limit'].includes(error.code)
  return tx(db=>finishPhone(db,j,null,denied?0:null,denied?'phone_access_denied':undefined))
 }
 const {requestId,charge}=result
 if(!requestId)return tx(db=>finishPhone(db,j,null,charge))
 await tx(db=>db.query(`UPDATE jobs SET payload=payload || $2::jsonb,next_at=now()+interval '3 seconds'
    WHERE id=$1 AND state='dispatched'`,[j.id,{requestId,initialCharge:charge}]))
}

export async function pollNextPhone(){
 const j=await tx(async db=>(await db.query(`UPDATE jobs SET next_at=now()+interval '60 seconds'
 WHERE id=(SELECT j.id FROM jobs j WHERE state='dispatched' AND payload->>'kind'='phone'
   AND payload ? 'requestId' AND next_at<=now() ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING *`)).rows[0] as Job|undefined)
 if(!j)return false
 const auth=await tx(async db=>(await db.query(`SELECT FROM connections g JOIN runs r ON g.id=r.connection_id
  JOIN opportunities o ON o.run_id=r.id JOIN contacts c ON c.brand_id=o.brand_id
  WHERE g.id=$1 AND g.enabled AND g.version=$2 AND r.status<>'cancelled' AND o.id=$3 AND o.status<>'suppressed'
  AND c.apollo_person_id=$4 AND c.status<>'suppressed'`,[j.connection_id,j.payload.version,j.opportunity_id,j.apollo_person_id])).rowCount)
 let delay=0
 if(auth){
  try{
   const key=await credential(j.connection_id)
   if(!key||key.startsWith('Bearer '))throw Error('api_key_required')
   const result=await pollPhone(key,j.payload.requestId!,j.apollo_person_id)
   if(result.pending)delay=result.retryAfter??10
   else{
    const base=j.payload.initialCharge
    const cost=base!=null&&base>=0&&base<=1&&result.charge!==null?base+result.charge:null
    await tx(db=>finishPhone(db,j,result.phone,cost))
    return true
   }
  }catch(e){
   if(e instanceof ProviderError&&['provider_unavailable','rate_limit'].includes(e.code))delay=e.retryAfter??30
  }
 }
 if(delay>0)await tx(db=>db.query("UPDATE jobs SET next_at=now()+$2*interval '1 second' WHERE id=$1 AND state='dispatched'",[j.id,Math.max(3,delay)]))
 else await tx(db=>finishPhone(db,j,null,null,'phone_poll_unavailable'))
 return true
}
