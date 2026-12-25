import test from 'node:test'
import {strict as a} from 'node:assert'
import {readFile} from 'node:fs/promises'
import {assess,rankCandidates} from './discovery.mjs'
const f=JSON.parse(await readFile(new URL('../examples/fixture.json',import.meta.url)))
const d=f.discovery
test('paid Reel premise and score are reproducible',()=>{
 const s=assess(d,f.now)
 a.equal(s.score,85);a.equal(s.eligible,true)
 a.equal(assess({...d,facts:[...d.facts,d.facts[0]]},f.now).score,85)
})
test('a website cannot create a sponsorship or contact',()=>{
 const s=assess({...d,facts:[{...d.facts[0],source:'website',email:'ignored@demo.example'}]},f.now)
 a.equal(s.eligible,false);a.equal(s.points.campaign,0);a(!JSON.stringify(s).includes('@'))
})
test('ad-only evidence is not sufficient, missing Meta coverage is unknown',()=>{
 a(!assess({...d,facts:[d.facts[1]]},f.now).eligible)
 a.equal(assess({...d,facts:[d.facts[0]]},f.now).metaCoverage,'unknown')
})
test('stale, future, affiliate-only or unresolved evidence never auto-reveals',()=>{
 for(const delta of [{deal:'affiliate'},{market:'unknown'},{companyConfirmed:false},{categoryFit:false}])
   a(!assess({...d,...delta},f.now).eligible)
 for(const date of ['2025-01-01','2027-03-01']) a(!assess(d,date).eligible)
})
test('review uncertain employers, reject former employees and deduplicate',()=>{
 const list=[...f.people,...f.people, {...f.people[0],id:'p4',currentEmployerConfirmed:null}]
 a.deepEqual(rankCandidates(list,f.brand).map(p=>p.id),['p1','p2'])
})
test('suppression, no available email and sales titles stay out',()=>{
 for(const patch of [{suppressed:true},{has_email:false},{title:'Brand Partnerships Sales'}])
  a.equal(rankCandidates([{...f.people[0],...patch}],f.brand).length,0)
})
