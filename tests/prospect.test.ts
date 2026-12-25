import {test, type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import type {Campaign, Lead} from '../lib/types'
import {workEmail} from '../providers/contract'
import * as prospeo from '../providers/prospeo'
import * as getprospect from '../providers/getprospect'

const key='fixture'
const domain='studio.com'
const id='64f1a2b3c4d5e6f7a8b9c0d1'
const title='Creative Director'
const address='person@studio.com'
const campaign:Campaign={
  id:'pilot',goal:'custom',contact_source:'prospeo',allow_paid_search:true,name:'Test',description:'',
  industry:'Media',topics:['Video editing'],roles:[title,'Head of Content'],companies:[],markets:['IN'],languages:['en'],
  folder_id:null,allow_global_eligible:false,platform:'',deal:'custom',schedule:'0 9 * * *',timezone:'Asia/Kolkata',
  scheduled:false,daily_brand_target:10,auto_reveal_score:80,primary_per_brand:1,backup_per_brand:1,
  auto_reveal:false,max_credits_per_run:5,on_zero_credits:'wait',
}
const gp:Campaign={...campaign,contact_source:'getprospect',allow_paid_search:false}
const lead:Lead={brand:'Studio',domain,business_summary:null,deal:'custom',market:'IN',industry:'Media',
  meta_coverage:'unknown',score:85,eligible:true,evidence:[],score_breakdown:{}}
const person={person_id:id,current_job_title:title,full_name:'A Person',email:{status:'VERIFIED',revealed:true,email:address}}
const profile={id,primary_position:{company:{website:domain},job_title:title},full_name:'A Person',
  email:{status:'valid',revealed:true,address}}

function mock(t:TestContext,...responses:Response[]){
  const original=globalThis.fetch
  const requests:{url:string;init:RequestInit}[]=[]
  globalThis.fetch=async(url,init={})=>{
    requests.push({url:String(url),init})
    const next=responses.shift()
    if(!next)throw new Error('Unexpected request')
    return next
  }
  const expected=responses.length
  t.after(()=>{
    globalThis.fetch=original
    assert.equal(requests.length,expected)
    for(const {url,init} of requests){
      const host=new URL(url).hostname
      assert.ok(['api.prospeo.io','api.getprospect.com'].includes(host))
      assert.equal(init.redirect,'error')
      assert.equal(init.cache,'no-store')
      assert.equal(new Headers(init.headers).get(host==='api.prospeo.io'?'X-KEY':'x-api-key'),key)
      assert(!url.includes(key))
    }
  })
  return requests
}

test('Prospeo wallet and GetProspect workspace, user and email-only credit balance',async t=>{
  const cycleEnd='2027-01-01T00:00:00.000Z'
  const calls=mock(t,
    Response.json({error:false,response:{remaining_credits:10,next_quota_renewal_date:'2027-01-01 00:00:00+00:00'}}),
    Response.json({success:true,data:{id:'user',workspace:{id:42},email:address}}),
    Response.json({success:true,data:{email_search:{available:0},phone_search:{available:20},reset_at:cycleEnd}}))
  assert.deepEqual(await prospeo.account(key),{remaining:10,team:null,user:null,cycleEnd})
  assert.deepEqual(await getprospect.account(key),{remaining:0,team:'42',user:'user',cycleEnd})
  assert.deepEqual(calls.map(c=>new URL(c.url).pathname),['/account-information','/v2/me','/v2/credits'])
})

test('Prospeo requests one page, checks current role, sorts and strips revealed data',async t=>{
  const row={person,company:{domain}}
  const calls=mock(t,Response.json({error:false,free:false,results:[
    {person:{...person,person_id:'second',current_job_title:'Head of Content'},company:{domain}},
    row,row,{person:{...person,person_id:'stale',job_history:[{current:false}]},company:{domain}},
    {person:{...person,person_id:'wrong'},company:{domain:'other.com'}},
  ]}),Response.json({error:false,free:true,results:[row]}))
  const result=await prospeo.lookup(campaign,lead,key)
  assert.equal(result.charge,1)
  assert.deepEqual(result.people.map(p=>p.apollo_person_id),[id,'second'])
  assert(!JSON.stringify(result.people).includes(address))
  assert.equal(calls[0].url,'https://api.prospeo.io/search-person')
  assert.deepEqual(JSON.parse(String(calls[0].init.body)),{page:1,filters:{
    company:{websites:{include:[domain]}},person_job_title:{include:campaign.roles,match_mode:'CONTAINS'},
    person_contact_details:{email:['VERIFIED']}}})
  assert.equal((await prospeo.lookup(campaign,lead,key)).charge,0)
})

test('Prospeo only reveals matching verified work addresses and preserves billing flags',async t=>{
  const data={error:false,free_enrichment:false,person,company:{domain}}
  const calls=mock(t,Response.json(data),
    Response.json({...data,free_enrichment:true,person:{...person,person_id:'other'}}),
    Response.json({...data,person:{...person,email:{...person.email,status:'UNAVAILABLE'}}}),
    Response.json({...data,person:{...person,email:{...person.email,email:'test@different.com'}}}))
  const result=await prospeo.reveal(id,domain,key,campaign)
  assert.equal(result.contact?.work_email,address)
  assert.equal(result.charge,1)
  assert.equal(calls[0].url,'https://api.prospeo.io/enrich-person')
  assert.deepEqual(JSON.parse(String(calls[0].init.body)),{data:{person_id:id},only_verified_email:true,enrich_mobile:false})
  for(const charge of [0,1,1])assert.deepEqual(await prospeo.reveal(id,domain,key,campaign),{charge,contact:null})
})

test('GetProspect v2 searches one page without enrichment and checks employer per position',async t=>{
  const calls=mock(t,Response.json({success:true,data:[
    profile,profile,
    {...profile,id:'mismatch',primary_position:{company:{domain},job_title:'Sales'},
      other_positions:[{company:{domain:'other.com'},job_title:title}]},
    {...profile,id:'other',primary_position:null,other_positions:[{company:{domain},job_title:'Head of Content'}]},
  ]}))
  const result=await getprospect.lookup(gp,lead,key)
  assert.equal(result.charge,0)
  assert.deepEqual(result.people.map(p=>p.apollo_person_id),[id,'other'])
  assert(!JSON.stringify(result).includes(address))
  assert.equal(calls[0].url,'https://api.getprospect.com/v2/people/search')
  assert.deepEqual(JSON.parse(String(calls[0].init.body)),{page:1,per_page:25,enrich_email:false,enrich_phone:false,filters:{
    company:{domain:{include:[domain],match_mode:'PRIMARY'}},person_job_title:{include:campaign.roles,match_mode:'CONTAINS'},
    contact_details:{email:{status:['valid']}}}})
})

test('GetProspect reveals the requested ID only and never treats the account balance as the charge',async t=>{
  const data={success:true,data:profile,metadata:{credits:{email_search:80}}}
  const calls=mock(t,Response.json(data),
    Response.json({...data,data:{...profile,id:'other'}}),
    Response.json({...data,data:{...profile,email:{...profile.email,status:'accept_all'}}}),
    Response.json({...data,data:{...profile,email:{...profile.email,address:'test@other.com'}}}),
    Response.json({...data,data:{...profile,primary_position:{company:{domain},job_title:'Sales'}}}),
    Response.json({success:false,data:null,errors:[{name:'NOT_FOUND'}]}))
  const result=await getprospect.reveal(id,domain,key,gp)
  assert.equal(result.contact?.work_email,address)
  assert.equal(result.charge,null)
  assert.equal(calls[0].url,'https://api.getprospect.com/v2/people/enrich')
  assert.deepEqual(JSON.parse(String(calls[0].init.body)),{data:{id},enrich_email:true,enrich_phone:false})
  for(const charge of [null,null,null,null,0])assert.deepEqual(await getprospect.reveal(id,domain,key,gp),{charge,contact:null})
})

test('Provider failures distinguish free misses, exhausted balances and uncertain outcomes',async t=>{
  const reject=(error_code:string)=>Response.json({error:true,error_code,message:'do not expose'},{status:400})
  mock(t,reject('NO_RESULTS'),reject('NO_MATCH'),reject('INVALID_API_KEY'),reject('INSUFFICIENT_CREDITS'),
    reject('INTERNAL_ERROR'),new Response('',{status:402}),new Response('',{status:500}))
  assert.deepEqual(await prospeo.lookup(campaign,lead,key),{people:[],charge:0})
  assert.deepEqual(await prospeo.reveal(id,domain,key,campaign),{contact:null,charge:0})
  await assert.rejects(prospeo.account(key),{message:'needs_connection'})
  await assert.rejects(prospeo.lookup(campaign,lead,key),{message:'waiting_credit'})
  await assert.rejects(prospeo.reveal(id,domain,key,campaign),{message:'uncertain'})
  await assert.rejects(getprospect.reveal(id,domain,key,gp),{message:'waiting_credit'})
  await assert.rejects(getprospect.reveal(id,domain,key,gp),{message:'uncertain'})
})

test('No dispatch for unreviewed companies, non-hiring job leads or invalid domains',async t=>{
  mock(t)
  for(const adapter of [prospeo,getprospect]){
    assert.deepEqual(await adapter.lookup({...campaign,goal:'jobs'},lead,key),{people:[],charge:0})
    assert.deepEqual(await adapter.lookup(campaign,{...lead,needs_review:true},key),{people:[],charge:0})
    await assert.rejects(adapter.reveal(id,'localhost',key,campaign),{code:'invalid_config'})
  }
  assert.equal(workEmail('gmail.com','person@gmail.com'),null)
  assert.equal(workEmail(domain,'p*****@studio.com'),null)
})
