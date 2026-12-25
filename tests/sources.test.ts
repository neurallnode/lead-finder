import {test, type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import type {Campaign, Lead} from '../lib/types'
import * as hunter from '../providers/hunter'
import * as snov from '../providers/snov'

const c:Campaign = {
  id:'search',name:'Hiring',goal:'jobs',folder_id:null,industry:'SaaS',companies:[],roles:[],description:'',
  topics:['Product Designer'],markets:['IN'],languages:['en'],allow_global_eligible:true,platform:'',deal:'hiring',
  schedule:'0 9 * * *',timezone:'Asia/Kolkata',scheduled:false,contact_source:'hunter',daily_brand_target:1,
  auto_reveal_score:70,primary_per_brand:1,backup_per_brand:0,auto_reveal:false,max_credits_per_run:2,
  on_zero_credits:'wait',allow_paid_search:true,
}
const s:Campaign = {...c,contact_source:'snov'}
const domain = 'studio.com'
const lead:Lead = {domain,brand:'Studio',industry:'SaaS',business_summary:null,deal:'hiring',market:'IN',
  meta_coverage:'unknown',score:80,score_breakdown:{},evidence:[],eligible:true}
const snovKey = JSON.stringify({clientId:'user-id',clientSecret:'fixture-secret'})
const task = 'a'.repeat(32), id = 'b'.repeat(104)
const snovPath = '/v2/domain-search/prospects'
const revealPath = snovPath+'/search-emails'
const started = {meta:{task_hash:task},links:{result:'https://another.site/trap'}}
const done = {status:'completed',meta:{task_hash:task,domain}}

function intercept(t:TestContext, fn:(url:URL,init:RequestInit)=>Response) {
  const original = globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  globalThis.fetch = async (input,init={})=>{
    const url = new URL(String(input))
    assert.equal(init.redirect,'error')
    assert.equal(url.protocol,'https:')
    assert.ok(!url.href.includes('fixture-secret'))
    const headers = new Headers(init.headers)
    if (url.host==='api.snov.io') {
      if (url.pathname==='/v1/oauth/access_token') {
        const body = new URLSearchParams(String(init.body))
        assert.equal(body.get('client_secret'),'fixture-secret')
        assert.equal(body.get('grant_type'),'client_credentials')
        return Response.json({access_token:'fixture-token'})
      }
      assert.equal(headers.get('authorization'),'Bearer fixture-token')
    } else {
      assert.equal(url.host,'api.hunter.io')
      assert.equal(headers.get('x-api-key'),'fixture-secret')
    }
    return fn(url,init)
  }
}

test('Hunter uses account identity and a single remaining balance, Snov avoids invented team and cycle data',async t=>{
  let shared = true
  intercept(t,url=>{
    if (url.pathname==='/v2/account-stats') return Response.json({data:{id:13,email:'drop@studio.com'}})
    if (url.pathname==='/v2/account') return Response.json({data:{
      team_id:21,reset_date:'2027-01-10',requests:{
        credits:shared?{remaining:3.8}:undefined,searches:{remaining:9},verifications:{remaining:7},
      },
    }})
    assert.equal(url.pathname,'/v1/get-balance')
    return Response.json({success:true,data:{teamwork:true,balance:'27.00',limit_resets_in:10}})
  })
  assert.deepEqual(await hunter.account('fixture-secret'),{user:'13',team:'21',remaining:3,cycleEnd:'2027-01-10T00:00:00.000Z'})
  shared = false
  assert.equal((await hunter.account('fixture-secret')).remaining,9)
  assert.deepEqual(await snov.account(snovKey),{user:'user-id',team:null,remaining:27,cycleEnd:null})
})

test('Hunter bills at most one ten-result page and keeps only verified, relevant work addresses',async t=>{
  const row = {value:'a@studio.com',type:'personal',first_name:'Alex',last_name:'Jones',
    verification:{status:'valid'},position:'Recruiter',phone_number:'omit'}
  let calls = 0
  intercept(t,url=>{
    calls++
    assert.equal(url.pathname,'/v2/domain-search')
    assert.equal(url.searchParams.get('department'),'hr')
    assert.equal(url.searchParams.get('limit'),'10')
    assert.equal(url.searchParams.get('domain'),domain)
    for (const k of ['verification_status','job_titles','location','seniority']) assert.equal(url.searchParams.has(k),false)
    return Response.json({data:{domain,emails:[
      {...row,position:'Talent Acquisition Partner',value:'b@studio.com'},row,{...row,value:'A@studio.com'},
      {...row,type:'generic',value:'generic@studio.com'},{...row,value:'a@elsewhere.com'},
      {...row,value:'c@studio.com',verification:{status:'accept_all'}},{...row,value:'d@studio.com',position:'HR Manager'},
    ]}},{headers:{'X-Credits-Used':'1','X-Credits-Unit':'search'}})
  })
  const {people,charge} = await hunter.lookup(c,lead,'fixture-secret')
  assert.equal(charge,1)
  assert.equal(calls,1)
  assert.deepEqual(people.map(p=>p.work_email),['a@studio.com','b@studio.com'])
  assert.ok(people.every(p=>p.source==='hunter' && p.status==='verified_work' && !p.apollo_person_id.includes('@')))
  assert.ok(!JSON.stringify(people).includes('omit'))
})

test('Hunter distinguishes reported zero charge from missing billing headers',async t=>{
  let calls = 0
  intercept(t,()=>Response.json({data:{domain:null,emails:[]}},{headers:++calls===1?{'X-Credits-Used':'0'}:undefined}))
  assert.deepEqual(await hunter.lookup(c,lead,'fixture-secret'),{people:[],charge:0})
  assert.deepEqual(await hunter.lookup(c,lead,'fixture-secret'),{people:[],charge:null})
})

test('Snov limits title filters and profiles, polls the same task and never follows returned URLs',async t=>{
  const row = {first_name:'Alex',last_name:'Jones',position:'Recruiter',search_emails_start:'https://api.snov.io'+revealPath+'/start/'+id}
  let posts=0, polls=0
  intercept(t,(url,init)=>{
    if (init.method==='POST') {
      posts++
      assert.equal(url.pathname,snovPath+'/start')
      const filters = new URLSearchParams(String(init.body))
      assert.equal(filters.get('domain'),domain)
      assert.equal(filters.getAll('positions[]').length,10)
      return Response.json(started)
    }
    polls++
    assert.equal(url.pathname,snovPath+'/result/'+task)
    if (polls===1) return Response.json({...done,status:'in progress'})
    return Response.json({...done,data:[
      {...row,search_emails_start:'https://another.site/start/'+id},
      {...row,position:'HR Manager',search_emails_start:row.search_emails_start+'b'},row,row,
    ]})
  })
  const result = await snov.lookup(s,lead,snovKey)
  assert.equal(posts,1)
  assert.equal(polls,2)
  assert.equal(result.charge,1)
  assert.equal(result.people.length,1)
  assert.equal(result.people[0].apollo_person_id,id)
  assert.equal(result.people[0].work_email,null)
  assert.equal(result.people[0].source,'snov')
})

test('Snov counts yellow results as paid but displays only valid employer-domain emails',async t=>{
  const good = {email:'a@studio.com',smtp_status:'valid'}
  const cases = [[good],[{...good,smtp_status:'unknown'}],[{...good,email:'a@other.com'}],[]]
  intercept(t,(url,init)=>{
    if (init.method==='POST') {
      assert.equal(url.pathname,revealPath+'/start/'+id)
      return Response.json(started)
    }
    assert.equal(url.pathname,revealPath+'/result/'+task)
    return Response.json({...done,data:{emails:cases.shift()}})
  })
  const ok = await snov.reveal(id,domain,snovKey,s)
  assert.equal(ok.charge,1)
  assert.equal(ok.contact?.work_email,good.email)
  for (const charge of [1,1,0]) assert.deepEqual(await snov.reveal(id,domain,snovKey,s),{contact:null,charge})
})

test('malformed IDs and non-hiring leads never dispatch, paid failures never resubmit or expose secrets',async t=>{
  let posts = 0, calls = 0
  intercept(t,(_url,init)=>{
    calls++
    if (init.method==='POST') {posts++;return Response.json(started)}
    throw new Error('fixture-secret')
  })
  await assert.rejects(snov.reveal('../other',domain,snovKey,s),{code:'invalid_config'})
  assert.equal((await snov.lookup(s,{...lead,needs_review:true},snovKey)).charge,0)
  assert.equal((await hunter.lookup(c,{...lead,deal:'other'},'fixture-secret')).charge,0)
  assert.equal(calls,0)
  await assert.rejects(snov.lookup(s,lead,snovKey),{message:'uncertain'})
  await assert.rejects(hunter.lookup(c,lead,'fixture-secret'),{message:'uncertain'})
  assert.equal(posts,1)
  assert.equal(calls,3)
})
