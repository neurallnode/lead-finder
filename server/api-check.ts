// Run only against a disposable local demo. Suppressions revoke old exports.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Dashboard, ExportFile, Opportunity, Run } from '../lib/types'
import {creditSummary,paidSearch} from '../lib/sources'

type Session = { mode:'live'|'demo', csrf:string }
type Id = { id:string }
type Page<T> = { items:T[], next_cursor:string|null }
const url = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:3000')
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname))
const base = url.origin + '/v1/'
let cookie = ''
let csrf = ''
function request(path:string, body?:unknown, key:string = randomUUID(), extra:Record<string,string> = {}) {
  return fetch(base+path, {
    method:body === undefined ? 'GET' : 'POST',
    headers:{ Cookie:cookie, Origin:url.origin, 'Content-Type':'application/json',
      'Idempotency-Key':key, 'X-CSRF-Token':csrf, ...extra },
    body:JSON.stringify(body), redirect:'error', signal:AbortSignal.timeout(30000),
  })
}
async function call<T = Id>(path:string, body?:unknown, key?:string) {
  const response = await request(path,body,key)
  const set = response.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  const data = response.status === 204 ? {} : await response.json()
  assert.ok(response.ok, path + ' returned ' + response.status + ' ' + data?.code)
  assert.match(response.headers.get('cache-control') || '',/no-store/)
  return data as T
}
const all = () => call<Dashboard>('dashboard')
const view = (id:string) => call<Run>('runs/'+id)
const offers = (id:string) => call<Page<Opportunity>>('opportunities?run_id='+id)
async function waitFor(id:string, predicate:(run:Run)=>boolean) {
  const deadline = Date.now() + 60000
  for (;;) {
    const run = await view(id)
    if (predicate(run)) return run
    assert.notEqual(run.status,'failed','Worker failed: '+run.blocker)
    assert.ok(Date.now()<deadline,'Timed out waiting for run '+run.status+' '+run.blocker)
    await sleep(250)
  }
}

async function checkApi() {
  assert.equal((await request('dashboard')).status,401)
  const signed=await call<Session>('session')
  assert.equal(signed.mode,'demo')
  csrf=signed.csrf
  assert.deepEqual(await call<Session>('session'),signed)
  assert.equal((await request('campaigns',{},undefined,{'X-CSRF-Token':'bad'})).status,403)
  assert.equal((await request('folders',{},undefined,{Origin:'https://other.example'})).status,403)
  assert.equal((await request('folders',{},'short')).status,400)
  assert.equal((await request('runs/'+randomUUID())).status,404)
  const suffix = randomUUID().slice(0,8)
  const id = randomUUID()
  const grantBody = {label:'Test '+suffix, credits:1}
  const [first,again] = await Promise.all([
    call('connections/demo',grantBody,id),
    call('connections/demo',{credits:1,label:grantBody.label},id),
  ])
  assert.equal(first.id,again.id)
  assert.equal((await request('connections/demo',{...grantBody,credits:2},id)).status,409)
  const folder = await call('folders',{name:'Editors '+suffix,connection_id:first.id})
  const input = {
    name:'Job check '+suffix,goal:'jobs',industry:'Media',companies:['Local Studio '+suffix,'Paper Studio '+suffix],
    topics:['Video editing'],markets:['IN'],folder_id:folder.id,allow_global_eligible:true,platform:'',deal:'hiring',
    schedule:'0 9 * * *',timezone:'Asia/Kolkata',scheduled:false,contact_source:'apollo',auto_reveal_score:70,
    primary_per_brand:1,backup_per_brand:1,max_credits_per_run:5,on_zero_credits:'wait',auto_reveal:false,
  }
  assert.equal((await request('campaigns',{...input,contact_source:'google'})).status,422)
  assert.equal((await request('campaigns',{...input,folder_id:randomUUID()})).status,404)
  const campaign = await call('campaigns',input)
  const runPath = 'campaigns/'+campaign.id+'/runs'
  const key = randomUUID()
  const run = await call<Run>(runPath,{},key)
  const control = 'runs/'+run.id+'/'
  const paused = await call<Run>(control+'pause',{})
  assert.equal(paused.status,'paused')
  assert.equal((await call(runPath,{},key)).id,run.id)
  await call(control+'resume',{})
  await waitFor(run.id,r=>r.status==='completed')
  const sse = await request(control+'events')
  assert.equal(sse.status,200)
  const reader = sse.body!.getReader()
  const text = new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  assert.match(text,/event: progress/)
  assert.doesNotMatch(text,/email|job_title|example|person_id|Studio|https:/)
  const leads = await offers(run.id)
  assert.equal(leads.items.length,2)
  const lead = leads.items[0]
  assert.ok(lead.contacts.length>0)
  assert.match(lead.contacts[0].job_title ?? '', /talent|recruit|HR/i)
  const path = 'opportunities/'+lead.id+'/reveal'
  assert.ok([404,422].includes((await request(path,{mode:'selected',max_credits:1,apollo_person_ids:['not-a-result']})).status))
  const revealKey = randomUUID()
  const action = {mode:'first',max_credits:1}
  await Promise.all([call(path,action,revealKey),call(path,action,revealKey)])
  await waitFor(run.id,r=>r.credits_spent===1)
  const updated = await offers(run.id)
  const verified = updated.items.find(item=>item.id===lead.id)?.contacts.find(c => c.work_email)
  assert.ok(verified?.work_email)
  assert.ok(verified.work_email.endsWith('.example'))
  assert.equal(verified.email_status,'verified')
  await call('opportunities/'+leads.items[1].id+'/reveal',action)
  await waitFor(run.id,r=>r.status==='waiting_credit')
  assert.equal((await view(run.id)).credits_spent,1)

  const files = await Promise.all(['csv','xlsx'].map(format=>call<ExportFile>('exports',{format,run_id:run.id})))
  for (const file of files) {
    assert.equal(file.status,'ready')
    const data = await request('exports/'+file.id+'?download=true')
    assert.equal(data.status,200)
    assert.match(data.headers.get('content-disposition') || '', /attachment/)
    if (file.format==='csv') assert.ok((await data.text()).includes(verified.work_email))
    else assert.equal(Buffer.from(await data.arrayBuffer()).toString('ascii',0,2),'PK')
  }
  await call('suppressions',{kind:'domain',value:lead.domain})
  assert.ok(!(await offers(run.id)).items.some(c => c.domain===lead.domain))
  for (const file of files) assert.equal((await request('exports/'+file.id+'?download=true')).status,410)
  await call(control+'cancel',{})
  const second = await call('connections/demo',{label:'Second '+suffix,credits:1})
  const secondFolder = await call('folders',{name:'Clients '+suffix,connection_id:second.id})
  const other = await call('campaigns',{...input,folder_id:secondFolder.id,goal:'custom',deal:'custom',
    companies:['Design Works '+suffix],name:'Custom check '+suffix,roles:['Creative Director'],auto_reveal:true})
  const otherRun = await call<Run>('campaigns/'+other.id+'/runs',{})
  await waitFor(otherRun.id,r=>r.status==='completed' && r.credits_spent===1)
  assert.equal((await view(run.id)).credits_spent,1)
  assert.equal((await view(run.id)).status,'cancelled')
  for (const connection of [first,second]) await call('connections/'+connection.id+'/disconnect',{})
  assert.ok(!(await offers(otherRun.id)).items.some(item=>item.contacts.length))
  assert.equal((await request('connections/key',{provider:'hunter',label:'Blocked',apiKey:'fake'})).status,403)
  const total=async()=>creditSummary((await all()).connections).total
  const starting=await total()
  const accounts:Id[]=[]
  let extra=0
  for(const provider of ['hunter','prospeo','getprospect','snov'] as const){
    const g=await call('connections/demo',{provider,label:provider+' '+suffix,credits:3})
    accounts.push(g)
    const f=await call('folders',{name:provider+' '+suffix,connection_id:g.id})
    const spec={...input,name:provider+' test '+suffix,folder_id:f.id,contact_source:provider,goal:'custom',
      deal:'custom',companies:['Studio '+provider+suffix],roles:['Creative Director'],allow_paid_search:true,max_credits_per_run:2}
    assert.equal((await request('campaigns',{...spec,contact_source:'apollo'})).status,422)
    if(paidSearch(provider))assert.equal((await request('campaigns',{...spec,allow_paid_search:false})).status,422)
    const campaign=await call('campaigns',spec)
    const r=await call<Run>('campaigns/'+campaign.id+'/runs',{})
    const initial=await waitFor(r.id,x=>x.status==='completed')
    assert.equal(initial.credits_spent,Number(paidSearch(provider)))
    const item=(await offers(r.id)).items[0]
    assert.equal(item.contacts[0].source,provider)
    const expected=provider==='hunter'||provider==='getprospect'?1:2
    if(provider!=='hunter')await call('opportunities/'+item.id+'/reveal',action)
    await waitFor(r.id,x=>x.status==='completed'&&x.credits_spent===expected)
    const address=(await offers(r.id)).items[0].contacts.find(p=>p.work_email)?.work_email
    assert.ok(address?.endsWith('.example'))
    const file=await call<ExportFile>('exports',{format:'csv',run_id:r.id})
    const csv=await (await request('exports/'+file.id+'?download=true')).text()
    assert.ok(csv.includes(provider)&&csv.includes(address!))
    extra+=3-expected
    assert.equal(await total(),starting+extra)
  }
  for(const g of accounts)await call('connections/'+g.id+'/disconnect',{})
  assert.equal(await total(),starting)
  const before = await all()
  assert.equal(before.campaigns.find(c=>c.id===campaign.id)?.folder_id,folder.id)
  cookie = ''
  assert.equal((await request('dashboard')).status,401)
  console.log('API checks passed: sessions, CSRF, replay, pause/resume, event stream, jobs, last credit, CSV/XLSX, suppression, custom discovery, isolation, disconnect.')
}

await checkApi()
