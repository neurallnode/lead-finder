import {createHash} from 'node:crypto'
import type {Campaign, Contact, Lead} from '../lib/types'
import {workEmail, type Lookup, type Wallet} from './contract'
import {credits, ProviderError, record, records, requestJson, timestamp} from './http'
import {rankTitles, titles} from './rules'
import {domainOf, stripPersonal} from './web'

const api = 'https://api.hunter.io/v2/'
function auth(key:string) {
  if (!key.trim() || /\s/.test(key)) throw new ProviderError('needs_connection')
  return {'X-API-KEY':key}
}

// https://hunter.io/api-documentation/v2/#account
export async function account(key:string):Promise<Wallet> {
  const headers = auth(key)
  const data = record((await requestJson(api+'account',{headers})).data)
  const stats = record((await requestJson(api+'account-stats',{headers})).data)
  const user = credits(stats.id), team = credits(data.team_id)
  if (!user || !team) throw new ProviderError('invalid_response')
  const requests = record(data.requests)
  // A unified pool can include fractional verification credits. Never sum
  // searches and verifications or count a fraction as a usable search.
  const balance = record(requests.credits ?? requests.searches).remaining
  const remaining = typeof balance === 'number' ? credits(Math.floor(balance)) : null
  return {user:String(user),team:String(team),remaining,cycleEnd:timestamp(data.reset_date)}
}

// https://hunter.io/api-documentation/v2/#domain-search
export async function lookup(c:Campaign,lead:Lead,key:string):Promise<Lookup> {
  const domain = domainOf(lead.domain)
  const terms = titles(c)
  if (!domain || lead.needs_review || (c.goal==='jobs' && lead.deal!=='hiring') || !terms.length) {
    return {people:[],charge:0}
  }
  // Hunter calls a named employee's work address "personal" as opposed to
  // a generic mailbox. Apply title and verification filters locally to
  // avoid per-address pricing. Request a single page of ten at most.
  const url = new URL(api+'domain-search')
  url.search = new URLSearchParams({domain,limit:'10',type:'personal',required_field:'full_name,position'}).toString()
  if (c.goal==='jobs') url.searchParams.set('department','hr')
  if (c.goal==='brand') url.searchParams.set('department','marketing,communication')
  let charge:number|null = null
  const response = await requestJson(url,{headers:auth(key)},true,headers=>{
    const amount = headers.get('x-credits-used') ?? ''
    const unit = headers.get('x-credits-unit')
    if (/^[01](?:\.0+)?$/.test(amount) && (!unit || ['credit','search'].includes(unit))) charge = Number(amount)
  })
  const data = record(response.data)
  if (!Array.isArray(data.emails)) throw new ProviderError('uncertain')
  if (data.webmail || data.disposable || domainOf(data.domain)!==domain) return {people:[],charge}
  const rank = rankTitles(c,terms)
  const found = new Map<string,Contact>()
  for (const row of records(data.emails).slice(0,10)) {
    const work_email = workEmail(domain,row.value)
    const job_title = stripPersonal(row.position) || stripPersonal(row.position_raw)
    const priority = rank(job_title)
    if (!priority || !work_email || row.type!=='personal' || record(row.verification).status!=='valid') continue
    // Domain Search does not expose a person ID. Keep the address out of
    // identifiers, logs and URLs while deduplicating repeated rows locally.
    const id = createHash('sha256').update(work_email.toLowerCase()).digest('hex')
    if (found.has(id)) continue
    const name = [stripPersonal(row.first_name),stripPersonal(row.last_name)].filter(Boolean).join(' ')
    found.set(id,{apollo_person_id:id,source:'hunter',name:name || null,job_title,work_email,
      email_status:'verified',rank:priority,status:'verified_work',observed_at:new Date().toISOString()})
  }
  return {people:[...found.values()].sort((a,b)=>(b.rank ?? 0)-(a.rank ?? 0)),charge}
}
