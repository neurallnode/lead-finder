import {fork,spawn,type ChildProcess} from 'node:child_process'
import {existsSync,writeFileSync,unlinkSync} from 'node:fs'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {cluster} from './cluster'

const command=process.argv[2]??'start'
const test=['test','integration'].includes(command)
const mode=test?'test':process.argv.includes('--live')?'live':'demo'
const dev=command==='dev'
const serve=['dev','start','integration'].includes(command)
const children=new Set<ChildProcess>()
const base={...process.env,NEXT_TELEMETRY_DISABLED:'1'}
async function run(file:string,env:Record<string,string>,args:string[]=[]){
 const child=spawn(process.execPath,['--import','tsx',file,...args],{stdio:'inherit',env:{...base,...env},windowsHide:true})
 if((await once(child,'exit'))[0]!==0)throw new Error(file+' failed')
}
if(serve&&!dev&&!existsSync('.next/BUILD_ID'))await run('scripts/build.mjs',{})
const port=Number(process.env.PORT||(test?3098:3000))
if(serve){
 const probe=createServer().listen(port,'127.0.0.1')
 await once(probe,'listening')
 await new Promise<void>(res=>probe.close(()=>res()))
}
const db=await cluster(mode)
const marker='.local/'+mode+'.pid'
let stopping=false
async function stop(){
 if(stopping)return
 stopping=true
 for(const p of children){
  if(p.connected)p.send('stop')
  else p.kill('SIGTERM')
 }
 for(let i=0;i<60&&children.size;i++)await wait(100)
 for(const p of children)p.kill()
 await db.stop()
 if(serve&&!test&&existsSync(marker))unlinkSync(marker)
}
process.once('SIGINT',()=>void stop())
process.once('SIGTERM',()=>void stop())
try{
 if(mode!=='live'){
  await run('scripts/seed.ts',db.web)
  await run('worker/main.ts',db.worker,['--seed'])
 }
 if(command==='test'){
  await run('tests/database.ts',{...db.worker,LF_TEST_WEB:db.web.LF_DB_PASSWORD})
  await run('tests/local-auth.ts',{...db.web,LF_MODE:'live',LF_ALLOW_SPEND:'0'})
 }
 if(serve){
  const worker=fork('worker/main.ts',[],{execArgv:['--import','tsx'],env:{...base,...db.worker},windowsHide:true})
  const web=spawn(process.execPath,['node_modules/next/dist/bin/next',dev?'dev':'start',...(dev?['--webpack']:[]),'--hostname','127.0.0.1','--port',String(port)],{
   env:{...base,...db.web},stdio:'inherit',windowsHide:true})
  const url='http://127.0.0.1:'+port
  console.log('Lead Finder',mode,'at',url)
  if(!test){
   writeFileSync(marker,String(process.pid))
   const watcher=setInterval(()=>{if(!existsSync(marker)){clearInterval(watcher);void stop()}},500)
   watcher.unref()
  }
  for(const p of [worker,web]){
   children.add(p)
   p.once('exit',()=>{children.delete(p); if(!stopping){process.exitCode=1;void stop()}})
  }
  if(command==='integration'){
   let ready=false
   for(let i=0;i<90;i++){
    try{if((await fetch(url+'/v1/session')).ok){ready=true;break}}catch{ /* waiting for web */ }
    await wait(1000)
   }
   if(!ready)throw Error('Web app failed to start')
   await run('tests/browser.ts',{BASE_URL:url})
   await run('server/api-check.ts',{BASE_URL:url})
   await stop()
  }
 }else await stop()
}catch(e){await stop();throw e}
