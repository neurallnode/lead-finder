import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readBrief,briefLimit} from '../lib/brief'
import {fallback} from '../lib/intent'

test('A biography is saved separately from search terms',()=>{
 const history='I previously had a sales job at Acme in London. My email is me@example.com.\n'.repeat(40)
 const closing='I want to find paid collaborations with fashion brands in India.\nThanks!'
 const result=readBrief(history+closing,fallback)
 assert.equal(result.match.goal,'brand')
 assert.deepEqual(result.markets,['IN'])
 assert.deepEqual(result.companies,[])
 assert.equal(result.topics,'Fashion')
 assert.doesNotMatch(result.topics,/Acme|@|London/i)
})
test('Matching keeps relevant experience and a specific final goal',()=>{
 const description='I specialize in video editing, storyboarding and short films.\nI want clients in the US.'
 const result=readBrief(description,{engine:'minilm',matches:[{id:'marketing',similarity:0.77,vote:1}]})
 assert.equal(result.match.id,'video')
 assert.equal(result.topics,'Video editing')
 assert.deepEqual(result.markets,['US'])
})
test('Long unclassified text and lists do not overflow keyword or label limits',()=>{
 for(const text of ['x'.repeat(briefLimit),'unknown, '.repeat(1300),'I look at designs, products, and images.\n'.repeat(200)]){
  const {topics}=readBrief(text,fallback,'custom','Music')
  assert.ok(topics.length>0&&topics.length<120)
  assert.ok(!topics.includes('unknown'))
 }
 assert.equal(readBrief('AI video, AI coding',fallback,'brand').topics,'AI video, AI coding')
})
