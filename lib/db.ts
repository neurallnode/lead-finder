import pg, {type PoolClient} from 'pg'
export const WORKSPACE='10000000-0000-4000-8000-000000000001'
export const USER='10000000-0000-4000-8000-000000000002'
export const WORKER='10000000-0000-4000-8000-000000000003'
export const DEMO=process.env.LF_MODE!=='live'
const holder=globalThis as typeof globalThis & {lfPool?:pg.Pool}
type Cleanup = () => void
type Hooks = {commit: Cleanup[], rollback: Cleanup[]}
const pending = new WeakMap<PoolClient,Hooks>()

// A vault entry is not a database row. Never retire the previous entry until
// its replacement is durable, and discard a staged one on a definite rollback.
export function afterTransaction(db:PoolClient, outcome:keyof Hooks, cleanup:Cleanup){
 const hooks=pending.get(db)
 if(!hooks)throw Error('Transaction required')
 hooks[outcome].push(cleanup)
}
function clean(callbacks:Cleanup[]){
 for(const fn of callbacks) {
  try { fn() } catch { console.warn('Vault cleanup pending. Check the local credential store.') }
 }
}
export function pool(){
 if(!process.env.LF_DB_PASSWORD) throw new Error('Run via npm start')
 return holder.lfPool??=new pg.Pool({host:'127.0.0.1',port:Number(process.env.LF_DB_PORT),database:'postgres',
   user:process.env.LF_ROLE==='worker'?'lf_jobs':'lf_web',password:process.env.LF_DB_PASSWORD,
   max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:5000})
}
export async function tx<T>(fn:(db:PoolClient)=>Promise<T>,workspace=WORKSPACE):Promise<T>{
 const db=await pool().connect()
 const worker=process.env.LF_ROLE==='worker'
 const hooks:Hooks={commit:[],rollback:[]}
 let committing=false
 pending.set(db,hooks)
 try{
  await db.query('BEGIN; SET LOCAL search_path=lf,pg_catalog; SET LOCAL statement_timeout=15000; SET LOCAL ROLE '+(worker?'lf_process':'lf_local'))
  await db.query("SELECT set_config('app.workspace_id',$1,true),set_config('app.user_id',$2,true)",[workspace,worker?WORKER:USER])
  // Run progress, holds and notifications are updated together. Serialize these
  // short transitions per workspace before acquiring any of their row locks.
  // Provider requests run outside tx and web reads stay concurrent.
  if(worker)await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,5))",[workspace])
  const result=await fn(db)
  committing=true
  await db.query('COMMIT')
  clean(hooks.commit)
  return result
 }catch(error){
  await db.query('ROLLBACK')
  // A network error during COMMIT does not tell us which entry is active.
  if(!committing)clean(hooks.rollback)
  throw error
 }finally{pending.delete(db);db.release()}
}
