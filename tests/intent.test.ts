import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyCorrections,corrections,cleanRequest,fallback,recommend} from '../lib/intent'
import {interpret} from '../server/interpret'
import {briefLimit} from '../lib/brief'
import {campaign} from '../server/validation'

test('Explicit choices take precedence over model votes and uncertain input falls back',()=>{
 const prediction={engine:'minilm' as const,matches:[{id:'procurement',similarity:0.92,vote:1}]}
 assert.equal(recommend('I supply boxes to restaurants',prediction).id,'procurement')
 assert.equal(recommend('I supply boxes to restaurants',prediction,'jobs').id,'jobs')
 assert.equal(recommend('looking for a sales job',prediction).goal,'jobs')
 assert.equal(recommend('xyz qwerty',fallback).uncertain,true)
 assert.equal(recommend('AI video',prediction).goal,'brand')
 assert.equal(recommend('client for SEO and video editing',fallback).roles.includes('Creative Director'),true)
 assert.equal(recommend('Need CMO for marketing',fallback).roles[0],'CMO')
 assert.equal(cleanRequest('vedio editting jbo'),'video editing job')
})
test('Open-ended roles keep explicit titles and expand related department leaders',()=>{
 const leaders=recommend('Connect me with heads of sustainability at hotels',fallback)
 assert.equal(leaders.goal,'custom')
 assert.equal(leaders.roles[0],'Head of Sustainability')
 assert.ok(leaders.roles.includes('Sustainability Manager'))
 assert.deepEqual(recommend('Reach school principals in London',fallback).roles,['School Principal'])
 assert.equal(recommend('Find a packaging designer job',fallback).id,'jobs')
 assert.equal(recommend('Find heads of operations',fallback).roles[0],'Head of Operations')
 assert.equal(recommend('Find CMO',fallback).roles[0],'CMO')
})
test('Remembered additions and removals preserve new recommendations',()=>{
 const delta=corrections(['Founder','Head of Video'],['Head of Video','Producer'])
 assert.deepEqual(applyCorrections(['Founder','Head of Video','Director'],delta),['Producer','Head of Video','Director'])
 assert.deepEqual(applyCorrections(['Founder']),['Founder'])
})
test('Offline mode and validation work without model files',async()=>{
 const prev=process.env.LF_SKIP_MODEL
 try{
  process.env.LF_SKIP_MODEL='1'
  assert.deepEqual(await interpret({text:'test'}),fallback)
  await assert.rejects(interpret({text:'  '}))
  assert.deepEqual(await interpret({text:'x'.repeat(briefLimit)}),fallback)
  await assert.rejects(interpret({text:'x'.repeat(briefLimit+1)}))
  await assert.rejects(interpret({text:'test',url:'https://example.org'}))
 }finally{
  if(prev===undefined)delete process.env.LF_SKIP_MODEL
  else process.env.LF_SKIP_MODEL=prev
 }
})
test('Campaign validation preserves long biographies up to the same limit as interpretation',()=>{
 const description='A'.repeat(briefLimit)
 const draft={
  folder_id:null,description,topics:['Cooking'],markets:['IN'],allow_global_eligible:true,
  platform:'Instagram Reels',deal:'paid_sponsorship',schedule:'0 9 * * *',timezone:'Asia/Kolkata',
  contact_source:'apollo',auto_reveal_score:70,primary_per_brand:1,backup_per_brand:1,
  auto_reveal:false,max_credits_per_run:0,on_zero_credits:'wait'
 }
 assert.equal(briefLimit,12000)
 assert.equal(campaign.parse(draft).description,description)
 assert.equal(campaign.safeParse({...draft,description:description+'a'}).success,false)
})
