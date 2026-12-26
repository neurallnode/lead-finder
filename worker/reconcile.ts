import {tx, WORKSPACE} from '../lib/db'
import {publish} from '../lib/actions'
import {refund} from './ledger'

// Resolve a single dispatched operation against an authoritative billing
// record supplied by the operator. No path here can call an external API.
export async function reconcile(id:string,charge:number,reference:string){
 if(!Number.isInteger(charge)||charge<0||charge>9||!/^[a-zA-Z0-9._-]{4,128}$/.test(reference))throw Error('Supply a confirmed whole charge within the hold and opaque billing reference')
 await tx(async db=>{
  const a=(await db.query(`SELECT j.*,a.held,a.cycle_end FROM attempts a JOIN jobs j ON a.job_id=j.id
   WHERE a.id=$1 AND a.state='uncertain' FOR UPDATE OF a,j`,[id])).rows[0]
  if(!a||charge>a.held)throw Error('No matching open hold')
  if((await db.query('SELECT FROM attempts WHERE provider_ref=$1',[reference])).rowCount)throw Error('Reference already used')
  await refund(db,a,a.held-charge,a.cycle_end)
  await db.query("UPDATE attempts SET state='settled',charged=$2,provider_ref=$3,settled_at=now() WHERE id=$1",[id,charge,reference])
  await db.query("UPDATE jobs SET state='done',reason=NULL WHERE id=$1",[a.id])
  if(a.payload.kind!=='phone')await db.query("UPDATE contacts SET status='no_work_email' WHERE apollo_person_id=$1 AND status='unknown_charge'",[a.apollo_person_id])
  if(a.payload.kind!=='phone')await db.query(`UPDATE opportunities SET status=coalesce((SELECT status FROM contacts WHERE apollo_person_id=$2),
    CASE WHEN EXISTS (SELECT FROM candidates WHERE opportunity_id=$1) THEN 'ready' ELSE 'no_work_email' END)
   WHERE id=$1 AND status='unknown_charge'`,[a.opportunity_id,a.apollo_person_id])
  await db.query("UPDATE notices SET active=false WHERE event='unknown_charge' AND NOT EXISTS(SELECT FROM attempts WHERE state='uncertain')")
  await db.query("INSERT INTO audit(workspace_id,action,resource_id) VALUES($1,'reconciled',$2)",[WORKSPACE,id])
  await publish(db,a.run_id)
 })
}
