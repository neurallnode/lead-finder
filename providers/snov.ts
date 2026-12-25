import {setTimeout as wait} from 'node:timers/promises'
import type {Campaign, Contact, Lead} from '../lib/types'
import {workEmail, type Lookup, type Reveal, type Wallet} from './contract'
import {ProviderError, record, records, requestJson, text, type Json} from './http'
import {rankTitles, titleRank, titles} from './rules'
import {domainOf, stripPersonal} from './web'

// https://snov.io/api?lang=en
// https://snov.io/knowledgebase/how-to-use-domain-search-api/
const api = 'https://api.snov.io'
const prospects = api + '/v2/domain-search/prospects'
const emails = prospects + '/search-emails'
const hash = /^[a-f0-9]{16,200}$/i

async function authorize(key:string) {
  let raw:Json
  try { raw = record(JSON.parse(key)) } catch { throw new ProviderError('needs_connection') }
  const client_id = text(raw.clientId), client_secret = text(raw.clientSecret)
  if (!client_id || !client_secret) throw new ProviderError('needs_connection')
  const grant = await requestJson(api+'/v1/oauth/access_token',{
    method:'POST', body:new URLSearchParams({grant_type:'client_credentials',client_id,client_secret}),
  })
  const token = text(grant.access_token)
  if (!token || /\s/.test(token)) throw new ProviderError('needs_connection')
  return {user:client_id,headers:{Authorization:'Bearer '+token}}
}

export async function account(key:string):Promise<Wallet> {
  const {headers,user} = await authorize(key)
  const result = await requestJson(api+'/v1/get-balance',{headers})
  const balance = record(result.data).balance
  if (result.success !== true || !['string','number'].includes(typeof balance) ||
      !/^\d+(?:\.\d+)?$/.test(String(balance)) || !Number.isSafeInteger(Math.floor(Number(balance)))) {
    throw new ProviderError('invalid_response')
  }
  // The balance API gives a team membership flag and a relative reset
  // interval. Neither identifies the shared team or the exact reset instant.
  return {user, team:null, remaining:Math.floor(Number(balance)), cycleEnd:null}
}

async function task(key:string, type:'profiles'|'email', input:URLSearchParams|string) {
  const {headers} = await authorize(key)
  const base = type === 'profiles' ? prospects : emails
  const suffix = typeof input === 'string' ? '/'+input : ''
  const start = await requestJson(base+'/start'+suffix, {
    method:'POST', headers, body:typeof input === 'string' ? undefined : input,
  },true)
  const id = text(record(start.meta).task_hash)
  if (!hash.test(id)) throw new ProviderError('uncertain')
  // Only read the existing task after the billable POST. An error or timeout
  // here must never be interpreted as permission to submit a second task.
  for (let attempt=0;attempt<6;attempt++) {
    if (attempt) await wait(Math.min(4000,500 * 2 ** (attempt-1)))
    const result = await requestJson(base+'/result/'+id,{headers})
      .catch(() => { throw new ProviderError('uncertain') })
    if (text(record(result.meta).task_hash) !== id) throw new ProviderError('uncertain')
    if (result.status === 'completed') return result
    if (!/^in[ _-]progress$/i.test(text(result.status))) break
  }
  throw new ProviderError('uncertain')
}

export async function lookup(c:Campaign,lead:Lead,key:string):Promise<Lookup> {
  const domain = domainOf(lead.domain)
  const terms = titles(c).slice(0,10)
  if (!domain || lead.needs_review || (c.goal==='jobs' && lead.deal!=='hiring') || !terms.length) {
    return {people:[],charge:0}
  }
  const body = new URLSearchParams({domain,page:'1'})
  for (const term of terms) body.append('positions[]',term)
  const result = await task(key,'profiles',body)
  if (domainOf(record(result.meta).domain) !== domain || !Array.isArray(result.data)) throw new ProviderError('uncertain')
  const found = new Map<string,Contact>()
  const rank = rankTitles(c,terms)
  for (const p of records(result.data).slice(0,20)) {
    const job_title = stripPersonal(p.position)
    const priority = rank(job_title)
    const url = text(p.search_emails_start)
    const prefix = emails+'/start/'
    const id = url.slice(prefix.length)
    // Extract a hash only. Never request a URL supplied in a response.
    if (!priority || !url.startsWith(prefix) || !hash.test(id) || found.has(id)) continue
    const name = [stripPersonal(p.first_name),stripPersonal(p.last_name)].filter(Boolean).join(' ')
    found.set(id,{apollo_person_id:id,source:'snov',name:name || null,job_title,
      work_email:null,email_status:null,rank:priority,status:'ready',observed_at:new Date().toISOString()})
  }
  // Billing is based on raw profiles, including those rejected locally.
  const people = [...found.values()].sort((a,b)=>(b.rank ?? 0)-(a.rank ?? 0))
  return {people,charge:result.data.length ? 1 : 0}
}

export async function reveal(id:string,domain:string,key:string,c:Campaign):Promise<Reveal> {
  if (!hash.test(id) || !domain || domainOf(domain)!==domain) throw new ProviderError('invalid_config')
  const result = await task(key,'email',id)
  const data = record(result.data)
  if (!Array.isArray(data.emails)) throw new ProviderError('uncertain')
  const rows = records(data.emails)
  const charge = rows.some(e=>['valid','unknown'].includes(text(e.smtp_status))) ? 1 : data.emails.length ? null : 0
  const job_title = stripPersonal(data.position)
  const meta = record(result.meta)
  if ((meta.domain && domainOf(meta.domain)!==domain) || (meta.prospect_hash && meta.prospect_hash!==id) ||
      (job_title && !titleRank(c,job_title))) return {contact:null,charge}
  const address = rows.filter(e=>e.smtp_status==='valid').map(e=>workEmail(domain,e.email)).find(Boolean)
  if (!address) return {contact:null,charge}
  return {charge,contact:{apollo_person_id:id,source:'snov',name:null,job_title:job_title || null,
    work_email:address,email_status:'verified',status:'verified_work',observed_at:new Date().toISOString()}}
}
