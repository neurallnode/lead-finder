import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { Campaign, Lead } from '../lib/types'
import { searchMcp } from '../providers/apollo-mcp'

const campaign = {
  contact_source:'apollo',goal:'custom',roles:['CEO','VP Marketing'],markets:['IN'],primary_per_brand:1,backup_per_brand:0,
} as Campaign
const lead = {brand:'Brightstudio',domain:'brightstudio.com',deal:'custom'} as Lead
const person = {id:'a',first_name:'Ari',last_name_obfuscated:'S***',title:'CEO',organization:{name:'Bright Studio Pvt Ltd'}}
const tool = 'apollo_mixed_people_api_search'
const fields = {q_organization_domains_list:{},'person_titles[]':{},'contact_email_status[]':{},include_similar_titles:{},page:{},per_page:{}}

function intercept(t:TestContext,reply:(id:number)=>Response,properties:object=fields) {
  const calls:{name:string;arguments:Record<string,unknown>}[] = []
  t.mock.method(globalThis,'fetch',(url:string,init:RequestInit)=>{
    assert.equal(url,'https://mcp.apollo.io/mcp')
    assert.equal(init.redirect,'error')
    const headers = new Headers(init.headers)
    assert.equal(headers.get('authorization'),'Bearer fixture')
    const {id,method,params} = JSON.parse(String(init.body))
    const respond = (result:object)=>Response.json({jsonrpc:'2.0',id,result})
    if(method==='initialize')return Response.json({jsonrpc:'2.0',id,result:{protocolVersion:'2025-06-18'}},{headers:{'mcp-session-id':'session'}})
    assert.equal(headers.get('mcp-session-id'),'session')
    assert.equal(headers.get('mcp-protocol-version'),'2025-06-18')
    if(method==='notifications/initialized'){
      assert.equal(id,undefined)
      return new Response(null,{status:202})
    }
    if(method==='tools/list'){
      if(!params.cursor)return respond({tools:[{name:'apollo_people_match'}],nextCursor:'page2'})
      return respond({tools:[{name:tool,inputSchema:{properties}}]})
    }
    assert.equal(method,'tools/call')
    calls.push(params)
    return reply(id)
  })
  return calls
}

test('MCP only calls People Search, preserves masks and enforces current employer and role', async t=>{
  const people = [person,person,{...person,id:'x',title:'Intern'},{...person,id:'y',employment_history:[{current:false}]},
    {...person,id:'z',organization:{name:'Bright Studio',primary_domain:'other.com'}},
    {...person,id:'b',organization:{primary_domain:lead.domain},title:'Vice President of Marketing',has_email:true,email:'hidden@brightstudio.com'}]
  const calls=intercept(t,id=>Response.json({id,result:{structuredContent:{data:{people}}}}))
  const results=await searchMcp(campaign,lead,'fixture')
  assert.deepEqual(results.map(p=>p.apollo_person_id),['a','b'])
  assert.equal(results[0].name,'Ari S***')
  assert.ok(results.every(p=>p.source==='apollo' && !p.work_email && !p.phone))
  assert.deepEqual(calls,[{name:tool,arguments:{q_organization_domains_list:[lead.domain],'person_titles[]':campaign.roles,
    'contact_email_status[]':['verified'],include_similar_titles:false,page:1,per_page:25}}])
})

test('MCP accepts streamed JSON text, ignores notifications and stops on the matching response',async t=>{
  const calls=intercept(t,id=>{
    const payload = {people:[{...person,title:'Technical Recruiter'},person]}
    const result = {content:[{type:'text',text:JSON.stringify(payload)}]}
    const body=new ReadableStream<Uint8Array>({start(controller){
      for(const chunk of [': ping\r\n\r\ndata: {"id":999}\n\n','data: '+JSON.stringify({id,result})+'\r','\n\r\n']){
        controller.enqueue(new TextEncoder().encode(chunk))
      }
    }})
    return new Response(body,{headers:{'content-type':'text/event-stream'}})
  },{'q_organization_domains_list[]':{}})
  const jobs:Campaign = {...campaign,goal:'jobs',roles:['Recruiter']}
  assert.deepEqual(await searchMcp(jobs,lead,'fixture'),[])
  assert.deepEqual(await searchMcp(jobs,{...lead,deal:'hiring',needs_review:true},'fixture'),[])
  const result=await searchMcp(jobs,{...lead,deal:'hiring'},'fixture')
  assert.deepEqual(result.map(p=>p.job_title),['Technical Recruiter'])
  assert.deepEqual(calls,[{name:tool,arguments:{'q_organization_domains_list[]':[lead.domain]}}])
})

test('MCP rejects unscoped searches and distinguishes access, throttling, malformed data and empty results',async t=>{
  const calls=intercept(t,()=>assert.fail(),{page:{}})
  await assert.rejects(searchMcp(campaign,lead,'fixture'),{code:'invalid_response'})
  assert.deepEqual(calls,[])
  t.mock.restoreAll()
  let status = 401
  intercept(t,id=>status ? new Response('secret',{status}) : Response.json({id,result:{isError:true,content:[{text:'Permission denied secret'}]}}))
  for(status of [401,403,0,429,502]){
    const code = status===429?'rate_limit':status===502?'provider_unavailable':'mcp_access_denied'
    await assert.rejects(searchMcp(campaign,lead,'fixture'),{code,message:code})
  }
  t.mock.restoreAll()
  intercept(t,id=>Response.json({id,result:{structuredContent:{unknown:true}}}))
  await assert.rejects(searchMcp(campaign,lead,'fixture'),{code:'invalid_response'})
  t.mock.restoreAll()
  const empty=intercept(t,id=>Response.json({id,result:{structuredContent:{people:[]}}}))
  assert.deepEqual(await searchMcp(campaign,lead,'fixture'),[])
  assert.deepEqual(empty.map(q=>q.arguments.include_similar_titles),[false,true])
})
