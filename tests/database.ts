import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {tx,pool,WORKSPACE as W,DEMO} from '../lib/db'
import {dashboard,getRun,opportunities,reveal,startRun} from '../lib/actions'
import {syncBalance} from '../worker/grants'
import {reconcile} from '../worker/reconcile'
import {recover,schedule,tick} from '../worker/queue'

assert.ok(DEMO && process.env.LF_TEST_WEB && process.env.LF_DB_PORT==='55942','Requires the isolated test database')
const snapshot=await tx(dashboard)
const run=snapshot.runs[0]
assert.equal(run.progress.brands,19)
assert.equal(run.credits_spent,5)
assert.equal(snapshot.opportunities.find(o=>o.domain==='cutroom.example')?.score,85)
const untrusted=randomUUID()
assert.deepEqual(await tx(db=>opportunities(db),untrusted),[])
await assert.rejects(tx(db=>getRun(db,run.id),untrusted),/not_found/)
await assert.rejects(tx(db=>db.query("INSERT INTO notices(workspace_id,event) VALUES($1,'unauthorized')",[W]),untrusted),/row-level security/)
await assert.rejects(tx(db=>db.query('SELECT * FROM sessions')),/permission denied/)
console.log('Cross-workspace reads, writes, and worker credential access blocked')

const ids=snapshot.opportunities.filter(o=>o.contact_status==='ready'&&o.contacts.length).slice(0,5).map(o=>o.id)
const queue=(id:string)=>tx(db=>reveal(db,id,{mode:'first',max_credits:1}))
const connection=snapshot.connections[0].id
await tx(async db=>{
 await db.query('UPDATE teams SET available=1')
 await db.query('UPDATE connections SET available=1')
})
await Promise.all([queue(ids[0]),queue(ids[1]),queue(ids[1])])
await Promise.all([tick(),tick()])
const paused=await tx(db=>getRun(db,run.id))
assert.equal(paused.status,'waiting_credit')
assert.equal(paused.credits_spent,6)
await syncBalance(connection)
assert.equal((await tx(dashboard)).connections[0].available,0,'A stale same-cycle balance cannot restore the last credit')
await syncBalance(connection,true)
await tick()
assert.equal((await tx(db=>getRun(db,run.id))).credits_spent,7)
console.log('Two queue consumers, one credit, replay, stale balance and confirmed renewal passed')

async function interrupt(id:string,sent:boolean){
 await queue(id)
 await tx(async db=>{
  const job=(await db.query("UPDATE jobs SET state='leased',lease_token=gen_random_uuid(),lease_until=now()+interval '60 seconds' WHERE opportunity_id=$1 AND stage='enrich' RETURNING *",[id])).rows[0]
  await db.query('SELECT lf.reserve_email($1,$2,1)',[job.id,job.lease_token])
  await db.query("UPDATE attempts SET created_at=now()-interval '90 seconds',sent_at=now()-interval '80 seconds',state=$2 WHERE job_id=$1",[job.id,sent?'sent':'reserved'])
 })
 await recover()
 await tick()
}
await interrupt(ids[2],false)
assert.equal((await tx(db=>getRun(db,run.id))).credits_spent,8)
await interrupt(ids[3],true)
await recover()
assert.equal(await tick(),false)
const held=await tx(db=>getRun(db,run.id))
assert.equal(held.credits_held,1)
assert.equal(held.credits_spent,8)
assert.equal(held.status,'needs_review')
console.log('Crash before dispatch recovered exactly once. Ambiguous dispatch retained its hold.')
const attempt=await tx(async db=>(await db.query("SELECT id FROM attempts WHERE state='uncertain'")).rows[0].id)
await reconcile(attempt,1,'fixture-confirmed-charge')
await assert.rejects(reconcile(attempt,1,'fixture-confirmed-charge'),/No matching open hold/)
const settled=await tx(db=>getRun(db,run.id))
assert.equal(settled.credits_held,0)
assert.equal(settled.credits_spent,9)
console.log('Confirmed billing evidence settled the hold without resubmitting')
await tx(async db=>{
 await db.query("UPDATE folders SET last_served=NULL")
 await db.query("UPDATE connections SET available=2")
})
const duplicate=await Promise.all([1,2].map(()=>tx(db=>startRun(db,run.campaign_id,'schedule-slot'))))
assert.equal(duplicate[0],duplicate[1])
await tx(db=>db.query("UPDATE jobs SET state='leased',lease_token=gen_random_uuid(),lease_until=now()-interval '1 second' WHERE run_id=$1",[duplicate[0]]))
await recover()
assert.equal(await tick(),true)
assert.ok((await tx(db=>getRun(db,duplicate[0]))).progress.brands)
await schedule()
console.log('Schedule replay and abandoned lease recovery passed')
await pool().end()
