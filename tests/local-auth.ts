import assert from 'node:assert/strict'
import {authenticate,session,makeToken} from '../server/auth'
import {pool, DEMO,tx} from '../lib/db'
import {randomUUID} from 'node:crypto'
import {mock} from 'node:test'
import {Entry} from '@napi-rs/keyring'
import {verifyKey} from '../server/keys'
import {mutation} from '../server/mutations'
import {dashboard,disconnect} from '../lib/actions'
import {creditSummary,providers} from '../lib/sources'

assert.ok(!DEMO&&process.env.LF_DB_PORT==='55942'&&process.env.LF_ALLOW_SPEND==='0')
const spoof=makeToken()
const response=await session(spoof)
const token=response.headers.get('set-cookie')!.split(';')[0].split('=')[1]
assert.notEqual(token,spoof)
const info=await response.json()
assert.equal(info.mode,'live')
assert.deepEqual(Object.keys(info).sort(),['csrf','mode'])
await tx(db=>authenticate(db,token))
await assert.rejects(tx(db=>authenticate(db,spoof)),/session_expired/)
await tx(db=>db.query("UPDATE sessions SET expires_at=now()-interval '1 second'"))
await assert.rejects(tx(db=>authenticate(db,token)),/session_expired/)
const renewed=await session(token)
assert.notEqual((await renewed.json()).csrf,info.csrf)
// Exercise live-mode credential validation with a disposable database.
// Intercept both external HTTP calls and writes to the OS credential store.
const saved=mock.method(Entry.prototype,'setPassword',()=>true)
mock.method(Entry.prototype,'getPassword',()=>null)
mock.method(Entry.prototype,'deleteCredential',()=>true)
const fixtures:Record<string,unknown>={
 'users/api_profile':{id:'fake-user',team_id:'fake-team',num_credits_remaining:5},
 'usage_stats/credit_usage_stats':{credit_usage_stats:{lead_credit:{left_over:4}}},
 'account-information':{response:{remaining_credits:6}},
 'me':{success:true,data:{workspace:{id:8},id:'fake-user'}},
 'credits':{success:true,data:{email_search:{available:8}}},
 'account':{data:{team_id:8,requests:{credits:{remaining:9}}}},
 'account-stats':{data:{id:9}},
 'oauth/access_token':{access_token:'fixture-access'},
 'get-balance':{success:true,data:{balance:'10.00'}}
}
mock.method(globalThis,'fetch',async(input:string|URL)=>{
 const endpoint=Object.keys(fixtures).find(name=>new URL(input).pathname.endsWith('/'+name))
 assert.ok(endpoint,'Only balance checks and authentication are permitted')
 return Response.json(fixtures[endpoint])
})
const base=creditSummary((await tx(dashboard)).connections).total
const ids:string[]=[]
try{
 for(const provider of providers){
  const body={provider,label:'Private '+provider,...(provider==='snov'?
   {clientId:'sample-id',clientSecret:'fixture-secret'}:{apiKey:'fixture-secret'})}
  const grant=await verifyKey(body)
  const key=randomUUID()
  const save=()=>tx(db=>mutation(db,'connections/key',body,token,key,'http://127.0.0.1',grant))
  const {id}=await (await save()).json()
  ids.push(id)
  assert.equal((await (await save()).json()).id,id)
 }
 assert.equal(saved.mock.callCount(),5)
 const data=await tx(dashboard)
 assert.doesNotMatch(JSON.stringify(data),/fixture-secret|sample-id|fake-user/)
 assert.equal(creditSummary(data.connections).total,base+37)
 await assert.rejects(verifyKey({provider:'snov',apiKey:'fixture-secret',label:'wrong format'}))
 await assert.rejects(verifyKey({provider:'hunter',apiKey:'fixture-secret',label:'fixture-secret'}))
 for(const id of ids)await tx(db=>disconnect(db,id))
 assert.equal(creditSummary((await tx(dashboard)).connections).total,base)
 console.log('All five credential flows, redaction, replay, credit aggregation and disconnect passed using simulated APIs and keyring')
}finally{mock.restoreAll()}
await pool().end()
console.log('Direct local access and automatic session renewal passed in live mode with no provider calls')
