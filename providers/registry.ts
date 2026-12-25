import {digest} from '../lib/vault'
import type {Campaign,Contact,Lead,Provider} from '../lib/types'
import {paidSearch} from '../lib/sources'
import {balance,search,enrich} from './apollo'
import {demoSearch,demoEnrich} from './demo'
import {ProviderError} from './http'
import {titleRank,titles} from './rules'
import type {Lookup,Reveal} from './contract'
import * as prospeo from './prospeo'
import * as hunter from './hunter'
import * as snov from './snov'
import * as getprospect from './getprospect'

const adapters={prospeo,hunter,snov,getprospect}
export async function readBalance(provider:Provider,key:string){
 if(provider==='apollo')return balance(key)
 const wallet=await adapters[provider].account(key)
 // Keep raw account IDs off the dashboard and separate provider namespaces.
 // If a service lacks a stable team identifier, use one pool per service.
 const identity=(kind:string,value:string)=>provider+':'+digest(kind+':'+value)
 return {
  team:identity('team',wallet.team||'unidentified'),user:identity('user',wallet.user||key),
  userCredits:wallet.remaining,teamCredits:wallet.remaining,cycleEnd:wallet.cycleEnd,
  ungrouped:!wallet.team
 }
}

const namespace=(provider:Provider,id:string)=>provider==='apollo'?id:provider+':'+id
export async function findContacts(c:Campaign,lead:Lead,key:string|null,demo:boolean):Promise<Lookup>{
 const provider=c.contact_source
 if(provider==='apollo')return {people:await search(c,lead,key,demo),charge:0}
 if(lead.needs_review||(c.goal==='jobs'&&lead.deal!=='hiring')||!titles(c).length)return {people:[],charge:0}
 let result:Lookup
 if(demo){
  const people=demoSearch(c,lead).map(p=>({...p,source:provider}))
  result={people,charge:paidSearch(provider)&&people.length?1:0}
  if(provider==='hunter')result.people=people.flatMap(p=>{
   const contact=demoEnrich(p.apollo_person_id,lead.domain)
   return contact?.work_email?[{...p,...contact,source:provider}]:[]
  })
 }else{
  if(!key)throw new ProviderError('needs_connection')
  result=await adapters[provider].lookup(c,lead,key)
 }
 const people:Contact[]=[]
 for(const p of result.people){
  if(p.source!==provider||!p.apollo_person_id||!titleRank(c,p.job_title||''))continue
  const id=namespace(provider,p.apollo_person_id)
  if(provider==='hunter'&&(!p.work_email||p.email_status!=='verified'||!p.work_email.toLowerCase().endsWith('@'+lead.domain)))continue
  people.push({...p,apollo_person_id:id})
 }
 return {charge:result.charge,people}
}

export async function revealContact(id:string,domain:string,key:string|null,demo:boolean,c:Campaign):Promise<Reveal>{
 const provider=c.contact_source
 if(provider==='apollo')return enrich(id,domain,key,demo,c)
 if(provider==='hunter'||!id.startsWith(provider+':'))throw new ProviderError('invalid_config')
 const upstream=id.slice(provider.length+1)
 let result:Reveal
 if(demo){
  const person=demoEnrich(upstream,domain)
  result={contact:person?{...person,source:provider}:null,charge:1}
 }else{
  if(!key)throw new ProviderError('needs_connection')
  result=await adapters[provider].reveal(upstream,domain,key,c)
 }
 const p=result.contact
 if(!p||p.source!==provider||p.apollo_person_id!==upstream||
   (p.job_title&&!titleRank(c,p.job_title)))return {contact:null,charge:result.charge}
 return {contact:{...p,apollo_person_id:id},charge:result.charge}
}
