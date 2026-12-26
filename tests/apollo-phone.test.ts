import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { pollPhone, startPhone } from '../providers/apollo-phone'
import { ProviderError } from '../providers/http'

const requestId = '-9045486258674686251'
const person = {id:'person-1',organization:{primary_domain:'studio.com'}}
const started = {
  person, request_id_str:requestId, request_id:Number(requestId),
  phone_enrichment:{status:'pending',request_id:'internal'},
}
const direct = {
  type_cd:'other', direct_dial_source_cd:'contact_trusted', sanitized_number:'+14155550117',
  status_cd:'valid_number', confidence_cd:'high', dnc_status_cd:'not_found',
}
function completed(numbers:unknown[], id = person.id) {
  return {
    request_id:requestId, request_type:'phone', webhook_status:'skipped',
    webhook_result:{status:'success',credits_consumed:1,people:[{id,status:'success',phone_numbers:numbers}]},
  }
}
function intercept(t:TestContext, response:()=>Response) {
  const calls:{url:URL; init:RequestInit}[] = []
  t.mock.method(globalThis,'fetch',async (input:URL,init:RequestInit) => {
    calls.push({url:new URL(input),init})
    return response()
  })
  return calls
}
const start = () => startPhone('fixture',person.id,'studio.com')
const poll = () => pollPhone('fixture',requestId,person.id)

test('phone lookup uses one poll-only match, preserves the signed ID and reads only the matching direct dial',async t => {
  const calls = intercept(t,() => Response.json(calls.length === 1 ? started : completed([direct])))
  assert.deepEqual(await start(),{requestId,charge:null})
  assert.deepEqual(await poll(),{pending:false,phone:direct.sanitized_number,charge:1})
  assert.equal(calls.length,2)
  const [post,get] = calls
  assert.equal(post.init.method,'POST')
  assert.equal(post.url.pathname,'/api/v1/people/match')
  assert.deepEqual(Object.fromEntries(post.url.searchParams),{
    id:person.id,domain:'studio.com',reveal_phone_number:'true',poll_only:'true',
    reveal_personal_emails:'false',run_waterfall_email:'false',run_waterfall_phone:'false',
  })
  assert.equal(get.init.method,'GET')
  assert.equal(get.url.href,'https://api.apollo.io/api/v1/webhook_result/'+requestId)
  for (const {init} of calls) {
    assert.equal(new Headers(init.headers).get('X-Api-Key'),'fixture')
    assert.equal(init.cache,'no-store')
    assert.equal(init.redirect,'error')
  }
})

test('a job requires an exact current employer, person ID, sufficient confidence and pending status',async t => {
  const cases = [
    {person:{...person,id:'other'}}, {person:{id:person.id}}, {person:{...person,current:false}},
    {person:{...person,organization:{primary_domain:'elsewhere.com'}}}, {match_confidence:'low'},
    {phone_enrichment:{status:'skipped'}}, {phone_enrichment:{status:'not_attempted'}},
  ]
  intercept(t,() => Response.json({...started,...cases.shift(),credits_used:1}))
  while (cases.length) assert.deepEqual(await start(),{requestId:null,charge:1})
})

test('invalid input never reaches Apollo and an ambiguous billable response never triggers another request',async t => {
  const calls = intercept(t,() => Response.json({...started,request_id_str:undefined}))
  await assert.rejects(startPhone('fixture','demo.person','studio.com'),{code:'invalid_config'})
  await assert.rejects(startPhone('fixture',person.id,'localhost'),{code:'invalid_config'})
  for (const id of ['../people/match','9223372036854775808','-9223372036854775809','']) {
    await assert.rejects(pollPhone('fixture',id,person.id),{code:'invalid_config'})
  }
  assert.equal(calls.length,0)
  await assert.rejects(start(),{code:'uncertain'})
  assert.equal(calls.length,1)
})

test('only the documented pending 404 invites a retry, with Apollo’s delay',async t => {
  const cases = [
    [404,'RESULT_PENDING'],[404,'REQUEST_ID_UNKNOWN'],[404,'REQUEST_ID_ROUNDED'],[410,'REQUEST_ID_EXPIRED'],
  ] as const
  let next = 0
  intercept(t,() => {
    const [status,reason] = cases[next++]
    return Response.json({error_details:{
      code:'WEBHOOK_RESULT.NOT_FOUND.'+reason,suggestions:[{retry_after_seconds:10}],
    }},{status})
  })
  assert.deepEqual(await poll(),{pending:true,phone:null,charge:null,retryAfter:10})
  while (next < cases.length) await assert.rejects(poll(),{code:'invalid_response'})
})

test('poll rejects unrelated requests and ignores other people, company lines, unsafe and invalid numbers',async t => {
  const result = completed([
    {...direct,type_cd:'corporate'}, {...direct,type_cd:'work'}, {...direct,direct_dial_source_cd:null},
    {...direct,dnc_status_cd:'found'}, {...direct,confidence_cd:'low'}, {...direct,status_cd:'invalid_number'},
    {...direct,sanitized_number:'+14155550117 ext 1'}, {...direct,sanitized_number:'123'},
  ])
  const cases = [
    {...result,request_id:'1'}, {...result,request_type:'waterfall'}, completed([direct],'other'), result,
    {...result,webhook_result:{...result.webhook_result,credits_consumed:null,people:[]}},
    completed([{...direct,type_cd:'mobile',direct_dial_source_cd:null}]),
  ]
  intercept(t,() => Response.json(cases.shift()))
  await assert.rejects(poll(),{code:'invalid_response'})
  await assert.rejects(poll(),{code:'invalid_response'})
  assert.deepEqual(await poll(),{pending:false,phone:null,charge:1})
  assert.deepEqual(await poll(),{pending:false,phone:null,charge:1})
  assert.deepEqual(await poll(),{pending:false,phone:null,charge:null})
  assert.equal((await poll()).phone,direct.sanitized_number)
})

test('transport failures remain redacted and distinguish the billable start from the read-only poll',async t => {
  const calls = intercept(t,() => { throw new Error('private response') })
  await assert.rejects(start(),err => err instanceof ProviderError && err.message === 'uncertain')
  await assert.rejects(poll(),err => err instanceof ProviderError && err.message === 'provider_unavailable')
  assert.equal(calls.length,2)
})
