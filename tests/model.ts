import assert from 'node:assert/strict'
import {interpret} from '../server/interpret'
import {recommend} from '../lib/intent'
import {profiles} from '../lib/roles'
import {briefLimit,readBrief} from '../lib/brief'

// Separate from the offline unit suite so a failed model install cannot
// silently pass the end-to-end neural inference checks through rule fallback.
const cases = [
 ['I supply boxes to restaurants','procurement'],
 ['Looking for work opportunities','jobs'],
 ['I can create mobile applications for companies','engineering'],
 ['I make promotional videos for brands','video'],
 ['Mujhe fashion brands se collaboration chahiye','brand'],
 ['I sell packaging to restaurants','procurement'],
 ['Need funding for my startup','funding'],
 ['Looking for a frontend developer job','jobs'],
 ['Who is recruiting right now?','jobs'],
 ['Main video editor hu clients chahiye','video'],
 ['\u092e\u0941\u091d\u0947 \u0928\u094c\u0915\u0930\u0940 \u091a\u093e\u0939\u093f\u090f','jobs'],
 ['Looking for a cyber security consulting client','security'],
]
let passed=0
for(const [text,id] of cases){
 assert(!profiles.some(p=>p.examples.includes(text)))
 const scores=await interpret({text})
 assert.equal(scores.engine,'minilm','Run npm run model first')
 const match=recommend(text,scores)
 if(match.id===id)passed++
 else console.error({text,expected:id,actual:match.id})
}
console.log(passed,'of',cases.length,'local interpretation checks passed')
assert.equal(passed,cases.length)

// Directly check neural votes so a keyword-only fallback cannot mask
// truncation or an ignored request beyond the first 128 tokens.
const bio='I spent several years working with a small team. We tested ideas and ran workshops for colleagues. '
for(const [request,id] of [
 ['I can create mobile applications for companies.','engineering'],
 ['Looking for work opportunities. Thank you for your time.','jobs'],
]){
 const text=bio.repeat(Math.floor((briefLimit-request.length)/bio.length))+request
 const prediction=await interpret({text})
 assert.equal(prediction.engine,'minilm')
 assert.equal(prediction.matches[0]?.id,id)
 assert.equal(readBrief(text,prediction).match.id,id)
}
console.log('Passed long biography checks including a request before a closing note')
