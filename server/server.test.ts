import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import Excel from 'exceljs'
import type { ExportFile, Opportunity } from '../lib/types'
import { verifyMutation } from './auth'
import { exportRows, spreadsheet } from './exports'
import { canonical, digest, guardHost, readBody } from './http'
import { campaign, revealInput } from './validation'
import { reconciled } from '../worker/grants'

test('credit reconciliation handles initial unknowns, overlapping holds and stale provider data', () => {
  assert.equal(reconciled(20,0,0,false,0),20)
  assert.equal(reconciled(20,2,0,false,0,true),20)
  assert.equal(reconciled(20,0,0,false,1),0)
  assert.equal(reconciled(8,7,1,false,1),7)
  assert.equal(reconciled(8,3,1,false,5),3)
  assert.equal(reconciled(8,0,1,true,5),7)
  assert.equal(reconciled(0,3,5,true,0),0)
  assert.equal(reconciled(8,0,1,false,0),0)
})

test('origin, CSRF, cookie binding and key length are enforced independently', () => {
  const origin = 'http://127.0.0.1:3000'
  const token = randomUUID()
  const request = (extra:Record<string,string>) => new Request(origin+'/v1/campaigns',{
    method:'POST', headers:{ host:'127.0.0.1:3000',origin,'X-CSRF-Token':digest('csrf:'+token),'Idempotency-Key':randomUUID(),...extra },
  })
  guardHost(request({}))
  verifyMutation(request({}),token)
  assert.throws(() => guardHost(request({origin:'https://other.example'})), /invalid_origin/)
  assert.throws(() => guardHost(request({host:'other.example'})), /invalid_host/)
  assert.throws(() => verifyMutation(request({}),'different'), /csrf_failed/)
  assert.throws(() => verifyMutation(request({'Idempotency-Key':'short'}),token), /idempotency_key_required/)
})

test('request parser rejects invalid or oversized data and normalizes property ordering', async () => {
  const parse = (body:string) => readBody(new Request('http://localhost',{method:'POST',headers:{'Content-Type':'application/json'},body}))
  await assert.rejects(parse('["not an object"]'),/invalid_json/)
  await assert.rejects(parse('x'.repeat(65537)),/input_too_large/)
  assert.equal(canonical(await parse('{"b":true,"a":{"c":[]}}')), canonical({a:{c:[]},b:true}))
  assert.notEqual(canonical([1,2]),canonical([2,1]))
})

test('local goal settings support company-only research and reject unsafe contact overrides', () => {
  const input = {
    goal:'jobs',topics:['editor'],folder_id:null,companies:['Fictional Design'],markets:['IN'],
    allow_global_eligible:true,platform:'',deal:'hiring',schedule:'0 9 * * *',timezone:'Asia/Kolkata',
    contact_source:'apollo',auto_reveal_score:70,primary_per_brand:1,backup_per_brand:0,
    max_credits_per_run:0,on_zero_credits:'wait',auto_reveal:false,
  }
  assert.equal(campaign.parse(input).goal,'jobs')
  for (const change of [{contact_source:'web'}, {work_email:'test@example.org'}, {timezone:'invalid'}, {schedule:'77 12 * * *'}]) {
    assert.equal(campaign.safeParse({...input,...change}).success,false)
  }
  assert.equal(revealInput.safeParse({mode:'first',max_credits:1,apollo_person_ids:['1']}).success,false)
  assert.equal(revealInput.safeParse({mode:'selected',max_credits:1,apollo_person_ids:['1','1']}).success,false)
})

test('CSV and XLSX sanitize formulas and omit unverified and unsupported provider emails', async () => {
  const row = {
    brand:' \t=1+2', domain:'acme.example', industry:'+fake', business_summary:'a,"b"',market:'IN',
    deal:'hiring', score:89, evidence:[],contact_status:'ready',
    contacts:[
      {source:'apollo',apollo_person_id:'p1',name:'@first',work_email:'private@acme.example',email_status:'unknown'},
      {source:'google',apollo_person_id:'p2',name:'someone',work_email:'other@acme.example',email_status:'verified'},
    ],
  } as unknown as Opportunity
  const rows = exportRows([row])
  assert.equal(rows.length,2)
  assert.equal(rows[1][0],"' \t=1+2")
  const info:ExportFile = { id:randomUUID(),status:'ready',run_id:randomUUID(),format:'csv',status_url:'' }
  const csv = await (await spreadsheet({info,rows})).text()
  assert.ok(csv.includes('a,""b""'))
  assert.ok(!csv.includes('@acme.example'))
  const xlsx = await spreadsheet({info:{...info,format:'xlsx'},rows})
  const workbook = new Excel.Workbook()
  await workbook.xlsx.load(await xlsx.arrayBuffer())
  const sheet = workbook.worksheets[0]
  assert.equal(sheet.getCell('A2').type,Excel.ValueType.String)
  assert.equal(sheet.getCell('K2').value,"'@first")
  assert.equal(sheet.getCell('M2').text,'')
})
