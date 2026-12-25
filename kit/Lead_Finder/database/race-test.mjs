// Dedicated, fresh local test CLUSTER only. Uses pg 8 and a test superuser.
// Creates two cluster roles, a schema and synthetic test data. Never use on shared infra.
import pg from 'pg'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
const env=process.env
assert(env.LF_EMPTY_LOCAL_CLUSTER==='yes' && /^lf_test_[a-z0-9_]+$/.test(env.PGDATABASE || '')
  && ['localhost','127.0.0.1','::1'].includes(env.PGHOST),'Local disposable cluster required')
const opts={host:env.PGHOST, port:Number(env.PGPORT||5432),database:env.PGDATABASE, user:env.PGUSER,
  password:env.PGPASSWORD, connectionTimeoutMillis:3000, statement_timeout:8000}
const [admin,a,b]=Array.from({length:3},()=>new pg.Client(opts))
const sql=name=>readFile(new URL(name,import.meta.url),'utf8')
const id=n=>'00000000-0000-0000-0000-00000000000'+n
try {
 await admin.connect()
 const check=await admin.query("select current_database() as db, current_setting('server_version') as v, to_regnamespace('lf') as existing")
 assert.equal(check.rows[0].db,env.PGDATABASE)
 assert.equal(check.rows[0].existing,null,'Refuse to run over an existing schema')
 console.log('PostgreSQL',check.rows[0].v)
 await admin.query(await sql('001_schema.sql'))
 const tests=await sql('002_selfcheck.sql')
 await admin.query(tests)
 console.log('Migration and isolation self-check passed')
 const seed=tests.split('SET LOCAL ROLE lf_app;')[0]
 assert(seed.endsWith('\n') && seed.includes('END $seed$;') && !seed.includes('ROLLBACK;'))
 await admin.query(seed+'COMMIT;')
 await Promise.all([a.connect(),b.connect()])
 for(const c of [a,b]) {
   await c.query('BEGIN; SET LOCAL ROLE lf_worker;')
   await c.query("SELECT set_config('app.workspace_id',$1,true),set_config('app.user_id',$2,true)",[id(1),id(3)])
 }
 const reserve=(c,n)=>c.query('SELECT lf.reserve_email($1,$1,1)',[id(n)])
 await reserve(a,1)
 // The second session must wait on the actual row lock, then see the new balance.
 const second=reserve(b,2).then(()=>({error:'unexpected success'}),e=>({error:e.message}))
 let waited=false
 for(let n=0;n<100;n++){
   const q=await admin.query('SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS waits',[a.processID,b.processID])
   if(q.rows[0].waits){ waited=true; break }
   await sleep(15)
 }
 await a.query('COMMIT')
 const outcome=await second
 await b.query('ROLLBACK')
 assert(waited,'Expected to observe overlapping transactions')
 assert.equal(outcome.error,'waiting_credit')
 const result=await admin.query("select available,(select count(*)::int from lf.attempts) as attempts from lf.teams where team_id='alpha'")
 assert.deepEqual(result.rows,[{available:0,attempts:1}])
 console.log('Two overlapping workers, one last credit, one reservation. Second worker paused.')
} finally {
 await Promise.allSettled([a.end(),b.end(),admin.end()])
}
