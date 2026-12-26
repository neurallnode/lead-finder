import {cluster} from './cluster'
process.env.LF_MODE='live'
const system=await cluster('live')
Object.assign(process.env,system.worker)
const {pool,tx}=await import('../lib/db')
try{
 const args=process.argv.slice(2)
 if(!args.length){
  const holds=await tx(async db=>(await db.query(`SELECT a.id attempt,j.run_id,c.label connection,b.domain,a.sent_at,a.held
   FROM attempts a JOIN jobs j ON j.id=a.job_id JOIN connections c ON c.id=j.connection_id JOIN brands b ON b.id=j.brand_id
   WHERE a.state='uncertain' ORDER BY a.sent_at`)).rows)
  console.table(holds)
 }else{
  if(args.length!==4||args[3]!=='--confirmed'||!/^\d$/.test(args[1]))throw Error('Expected attempt ID, confirmed cost within the hold, billing reference and --confirmed')
  const {reconcile}=await import('../worker/reconcile')
  await reconcile(args[0],Number(args[1]),args[2])
  console.log('Hold settled. No external call made.')
 }
}finally{await pool().end();await system.stop()}
