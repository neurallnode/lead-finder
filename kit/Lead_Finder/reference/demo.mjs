import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {Scheduler} from './scheduler.mjs'
import {assess,rankCandidates} from './discovery.mjs'
const x=JSON.parse(await readFile(new URL('../examples/fixture.json',import.meta.url)))
const score=assess(x.discovery,x.now)
const candidates=rankCandidates(x.people,x.brand)
assert.equal(score.score,85)
assert(score.eligible)
assert.deepEqual(candidates.map(p=>p.id),['p1','p2'])
const s=new Scheduler()
s.register({workspace:'demo',folder:'Reels',connection:'mock',team:'demo-team',user:'creator',budget:1})
s.snapshot('demo-team',1,1,{creator:1})
s.submit({id:'reel01',workspace:'demo',folder:'Reels',person:candidates[0].id,domain:x.domain})
const ticket=s.claim()
s.settle(ticket,{charge:1,record:x.normalizedResponse})
const result=s.inspect('demo','reel01')
assert.equal(result.state,'verified_work')
console.log(JSON.stringify({mode:'SYNTHETIC — no network or real credits',brand:x.brand,score,candidates,result,alerts:s.sweep()},null,2))
