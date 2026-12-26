import {randomBytes,randomUUID} from 'node:crypto'
import {existsSync,readFileSync,mkdirSync,realpathSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import pg from 'pg'
import EmbeddedPostgres from 'embedded-postgres'
import {secretOnce} from '../lib/vault'
import {WORKSPACE,USER,WORKER} from '../lib/db'
const rand=()=>randomBytes(32).toString('hex')
export async function cluster(mode:'demo'|'live'|'test'){
 const test=mode==='test'
 const dir=resolve('.local',test?'test-'+randomUUID():mode)
 mkdirSync(dir,{recursive:true})
 const pw=test?rand():secretOnce('postgres-'+mode)
 const key=test?rand():secretOnce('encryption-'+mode)
 const port=test?55942:mode==='demo'?55940:55941
 const server=new EmbeddedPostgres({databaseDir:dir,user:'postgres',password:pw,port,persistent:true,
  initdbFlags:['--encoding=UTF8','--locale=C'],autoRehydrateSymlinks:true,
  postgresFlags:['-h','127.0.0.1','-c','log_min_error_statement=panic','-c','log_parameter_max_length_on_error=0'],
  authMethod:'scram-sha-256',onLog:(msg:string)=>{if(/FATAL|PANIC/.test(msg)) console.error(msg)}})
 if(!existsSync(resolve(dir,'PG_VERSION')))await server.initialise()
 await server.start()
 const stop=async()=>{
   const arch=process.platform==='win32'?'windows':process.platform
   const {pg_ctl}=await import('@embedded-postgres/'+arch+'-'+process.arch)
   const result=spawnSync(pg_ctl,['-D',dir,'stop','-m','fast','-w'],{windowsHide:true,stdio:'pipe'})
   if(result.status!==0)await server.stop()
   if(test && result.status===0 && realpathSync(dir)===dir && !existsSync(resolve(dir,'postmaster.pid'))){
    // Only this invocation's newly generated disposable test cluster.
    await rm(dir,{recursive:true,maxRetries:8,retryDelay:300})
   }
 }
 const client=new pg.Client({host:'127.0.0.1',user:'postgres',port,password:pw,database:'postgres'})
 const web=rand(),jobs=rand()
 try {
  await client.connect()
  if(test){
   await client.query('CREATE DATABASE lf_test_race')
   const race=spawnSync(process.execPath,['kit/Lead_Finder/database/race-test.mjs'],{stdio:'inherit',env:{...process.env,
    LF_EMPTY_LOCAL_CLUSTER:'yes',PGHOST:'127.0.0.1',PGPORT:String(port),PGUSER:'postgres',PGDATABASE:'lf_test_race',PGPASSWORD:pw}})
   if(race.status!==0) throw new Error('PostgreSQL credit race failed')
  }
  const sql=(p:string)=>readFileSync(p,'utf8')
  const check=await client.query("SELECT to_regnamespace('lf') AS base,to_regclass('lf.settings') AS extra")
  if(!check.rows[0].base){
   const core=sql('kit/Lead_Finder/database/001_schema.sql')
   await client.query(test?core.replace(/^CREATE ROLE lf_.*;/gm,''):core)
  }
  if(!check.rows[0].extra){
   await client.query('BEGIN; SET LOCAL search_path=lf,pg_catalog')
   await client.query(sql('server/auth.sql'))
   await client.query(sql('database/003_local.sql'))
   await client.query('INSERT INTO workspaces VALUES($1,$2)',[WORKSPACE,mode==='live'?'Personal':'Demo workspace'])
   await client.query("INSERT INTO members VALUES($1,$2,'owner'),($1,$3,'worker')",[WORKSPACE,USER,WORKER])
   await client.query('INSERT INTO settings VALUES($1,$2)',[WORKSPACE,{spendEnabled:mode!=='live'}])
   await client.query('CREATE ROLE lf_web LOGIN NOINHERIT; CREATE ROLE lf_jobs LOGIN NOINHERIT; GRANT lf_local TO lf_web; GRANT lf_process TO lf_jobs; COMMIT')
   console.log('Local schema and access policies installed')
  }
  await client.query(sql('database/004_observations.sql'))
   await client.query(sql('database/005_providers.sql'))
   await client.query(sql('database/006_share.sql'))
   await client.query(sql('database/007_apollo_mcp.sql'))
  // Passwords are newly generated hex strings, only held for this process tree.
  await client.query("ALTER ROLE lf_web PASSWORD '"+web+"'; ALTER ROLE lf_jobs PASSWORD '"+jobs+"'")
 }catch(error){await client.end(); await stop();throw error}
 await client.end()
 const env={LF_MODE:mode==='live'?'live':'demo',LF_DB_PORT:String(port),LF_KEY:key,NEXT_TELEMETRY_DISABLED:'1'}
 return {stop,web:{...env,LF_ROLE:'web',LF_DB_PASSWORD:web},worker:{...env,LF_ROLE:'worker',LF_DB_PASSWORD:jobs}}
}
