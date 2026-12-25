import {suggestFilters} from './filters'
import {cleanRequest, recommend, fallback as rulesOnly, type Prediction} from './intent'
import type {Goal} from './types'

export const briefLimit = 12000

export function lastRequest(text:string){
 const sentences=text.split(/[\r\n]+|(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean)
 return sentences.findLast(s=>/\b(?:looking for|want|need|seeking|find|connect|reach|looking to|interested in|mujhe|chahiye|dhundo|searching for|my goal|targeting)\b/i.test(s))
}

// In a biography, previous employers and work history are often unrelated
// to the new search. Prefer the last explicit request when one is present.
export function readBrief(input:string, prediction:Prediction, selected?:Goal, sector?:string){
 const text=cleanRequest(input.trim())
 const long=text.length>100||/[\n]|[.!?]\s/.test(text)
 const request=long?lastRequest(text):undefined
 const all=recommend(text,prediction,selected)
 // The model has seen the full biography. Only let a specific closing
 // request override its classification, not the same vote applied twice.
 const focused=request?recommend(request,rulesOnly,selected):undefined
 const match=focused&&!focused.uncertain&&!(focused.id==='custom'&&all.goal==='custom') ? focused : all
 const context=suggestFilters(text,match.goal)
 const target=request?suggestFilters(request,match.goal):undefined
 const industry=sector??target?.industry??context.industry??''
 const companies=long?(target?.companies??[]):context.companies
 const markets=target?.markets.length?target.markets:context.markets
 const extracted=target?.topics.length?target.topics:context.topics
 // The full description stays in the campaign. Provider keywords and
 // dashboard labels must be short, even for a multi-page request.
 let topics=text
 if(match.id.startsWith('direct.'))topics=match.label
 else if(long){
  const fallback=match.goal==='jobs'?'Job openings':match.goal==='brand'?'Brand partnerships':match.label
  topics=(match.goal==='brand'&&industry?industry:extracted.slice(0,4).join(', ')||industry||fallback)
   .split(/[,;\n]/).map(s=>s.trim().slice(0,100)).filter(Boolean).slice(0,4).join(', ')||fallback
 }else if(extracted.length&&(match.goal!=='brand'||extracted[0]===context.industry)&&(!text.includes(',')||companies.length)){
  topics=extracted.join(', ')
 }
 return {match,industry,companies,markets,topics}
}
