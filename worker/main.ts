import {tx,pool,DEMO} from '../lib/db'
import {loop,tick} from './queue'
import {reveal} from '../lib/actions'
const controller=new AbortController()
process.once('SIGTERM',()=>controller.abort())
process.once('SIGINT',()=>controller.abort())
process.once('disconnect',()=>controller.abort())
process.on('message',msg=>{if(msg==='stop')controller.abort()})
if(process.argv.includes('--seed')){
 if(!DEMO)throw Error('Only demo may be seeded')
 const id=await tx(async db=>(await db.query("SELECT id FROM runs WHERE run_key='welcome' AND status='queued'")).rows[0]?.id)
 if(id){
  for(let i=0;i<100&&await tick();i++) { /* Finish discovery before first login. */ }
  await tx(async db=>{
   const rows=await db.query(`SELECT id FROM opportunities WHERE run_id=$1 AND status='ready'
     AND lead->>'domain' NOT IN ('cutroom.example','clipnest.example') ORDER BY (lead->>'score')::int DESC LIMIT 5`,[id])
   for(const o of rows.rows)await reveal(db,o.id,{mode:'first',max_credits:1})
  })
  for(let i=0;i<10&&await tick();i++){ /* Seed verified examples via the ledger. */ }
  const r=await tx(async db=>(await db.query('SELECT progress,status,blocker FROM runs WHERE id=$1',[id])).rows[0])
  console.log('Demo ready',r)
  if(r.status!=='completed'||!r.progress.contacts)throw Error('Synthetic seed failed')
 }
}else await loop(controller.signal)
await pool().end()
if(process.connected)process.disconnect()
