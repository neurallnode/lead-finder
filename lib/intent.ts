import {profiles} from './roles'
import type {Goal} from './types'

export type Prediction = {
 engine:'minilm'|'rules'
 matches:{id:string,similarity:number,vote:number}[]
}
export const fallback:Prediction={engine:'rules',matches:[]}
const get=(id:string)=>profiles.find(p=>p.id===id)!
const defaults=new Set(['brand','jobs','custom'])
const normalize=(text:string)=>text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim()
const spellings:Record<string,string>={
 jbo:'job',jop:'job',jbos:'jobs',recruter:'recruiter',recrutier:'recruiter',
 vedio:'video',vido:'video',devoloper:'developer',devloper:'developer',
 collabration:'collaboration',colab:'collab',sponser:'sponsor',sponsership:'sponsorship',
 investr:'investor',editting:'editing',marketting:'marketing',packging:'packaging',
}
export function cleanRequest(text:string){
 return text.replace(/\b[a-z]+\b/gi,word=>Object.hasOwn(spellings,word.toLowerCase())?spellings[word.toLowerCase()]:word)
}

// A named role can belong to any field, including one absent from the
// examples. Require an explicit outreach phrase and a short title.
export function requestedTitles(text:string){
 const request=text.match(/\b(?:find|contact|reach(?: out to)?|connect (?:me )?with|speak (?:to|with)|talk to|introduce me to|looking for)\s+(?:(?:a|an|the|some|me)\s+)*([^,;.!?\n]+)/i)
 if(!request)return []
 const role=request[1].split(/\s+(?:in|at|from|for|based|across|to|who|with|working|near|and|or)\s+/i)[0].trim().replace(/\s+/g,' ')
 if(!/^[\p{L}][\p{L}\p{M} &/-]{1,64}$/u.test(role)||role.split(/\s+/).length>6)return []
 if(/^(?:business|sales|new|potential|qualified|b2b) leads$/i.test(role))return []
 const lead=role.match(/^(?:heads?|directors?|VPs?|vice presidents?|managers?|leads?) of (.+)$/i)
 const end=role.match(/^(.+?) (?:directors?|VPs?|managers?|heads?|leads?)$/i)
 const area=lead?.[1]??end?.[1]
 if(!area&&!/\b(?:principals?|owners?|founders?|executives?|officers?|superintendents?|engineers?|scientists?|buyers?|designers?|coordinators?|architects?|specialists?|partners?|producers?|editors?|presidents?)$/i.test(role)&&!/^C[A-Z]{1,3}Os?$/.test(role))return []
 const title=(s:string)=>s.split(' ').map(w=>w==='of'?w:w[0]?.toUpperCase()+w.slice(1)).join(' ')
 const first=title(lead ? role.replace(/s of /i,' of ') : role.replace(/s$/i,''))
 if(!area)return [first]
 const name=title(area)
 return [...new Set([first,'Head of '+name,'Director of '+name,name+' Director',name+' Manager','VP of '+name])]
}

export function recommend(raw:string,prediction:Prediction,selected?:Goal){
 const text=cleanRequest(raw)
 const [first,second]=prediction.matches
 const semantic=first && first.similarity>=0.57 && (!second || first.vote>=second.vote*1.22)
  ? profiles.find(p=>p.id===first.id) : undefined
 const specific=profiles.filter(p=>!defaults.has(p.id)&&p.pattern.test(text))
 const jobs=get('jobs').pattern.test(text)||/\b(?:who is recruiting|who.?s hiring|companies hiring|hiring companies|employment|openings|looking for work)\b/i.test(text)
 const brand=get('brand').pattern.test(text)
 const requested=requestedTitles(text)
 const commercial=!!requested.length||get('custom').pattern.test(text)||/\b(?:sell|supply|offer|pitch|i (?:make|build|edit|write|design)|freelanc\w*|funding|investors?|buyers?)\b/i.test(text)
 const inferred:Goal=jobs?'jobs':brand?'brand':commercial?'custom':
  /\b(?:AI tools?|AI video|AI coding|AI productivity)\b/i.test(text) ? 'brand' :
  semantic ? semantic.goal : specific.length ? 'custom' : 'brand'
 const goal=selected??inferred
 if(goal==='custom'&&requested.length){
  return {goal,id:'direct.'+normalize(requested[0]),label:requested[0],roles:requested,uncertain:false}
 }
 const ranked=specific.sort((a,b)=>Number(b.id===semantic?.id)-Number(a.id===semantic?.id))
 const primary=goal==='custom' ?
  ranked[0]??(semantic?.goal==='custom'?semantic:undefined)??get('custom') : get(goal)
 const groups=goal==='custom'?[primary,...ranked.filter(p=>p!==primary).slice(0,2)]:[primary]
 const roles=[...new Set(groups.flatMap(p=>p.roles))].slice(0,50)
 // Rank an explicitly named decision-maker first, even when the group
 // contains more common titles. Match whole titles, including acronyms.
 const haystack=' '+normalize(text)+' '
 const named=(s:string)=>haystack.includes(' '+normalize(s)+' ')||haystack.includes(' '+normalize(s)+'s ')
 const ordered=roles.sort((a,b)=>Number(named(b))-Number(named(a)))
 const uncertain=!selected&&!jobs&&!brand&&!commercial&&!semantic&&!specific.length
 return {goal,id:primary.id,label:primary.label,roles:ordered,uncertain}
}

export type Corrections={add:string[],remove:string[]}
export function corrections(original:string[],updated:string[]):Corrections{
 const absent=(list:string[])=>(s:string)=>!list.some(t=>normalize(s)===normalize(t))
 return {add:updated.filter(absent(original)),remove:original.filter(absent(updated))}
}
export function applyCorrections(roles:string[],change?:Corrections){
 if(!change)return roles
 const excluded=new Set([...change.remove,...change.add].map(normalize))
 return [...change.add,...roles.filter(r=>!excluded.has(normalize(r)))].slice(0,50)
}
