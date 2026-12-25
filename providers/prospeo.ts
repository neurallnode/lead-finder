import type {Campaign, Contact, Lead} from '../lib/types'
import {workEmail, type Lookup, type Reveal, type Wallet} from './contract'
import {credits, ProviderError, record, records, requestJson, text, timestamp, type Json} from './http'
import {rankTitles, titleRank, titles} from './rules'
import {domainOf, stripPersonal} from './web'

const identifier = /^[a-z0-9_-]{1,128}$/i
type Endpoint = 'account-information' | 'search-person' | 'enrich-person'

async function call(path:Endpoint,key:string,body?:Json) {
  if (!key.trim()) throw new ProviderError('needs_connection')
  // Prospeo uses HTTP 400 even for empty queries. Never retry a billable
  // call with an unrecognized error as though it were a confirmed rejection.
  return requestJson('https://api.prospeo.io/'+path,{
    method:body?'POST':'GET',headers:{'X-KEY':key,'Content-Type':'application/json'},
    body:body && JSON.stringify(body),
  },!!body,undefined,{
    onStatus(status,result){
      if (status!==400) return
      switch (result.error_code) {
        case 'INVALID_API_KEY': throw new ProviderError('needs_connection')
        case 'INSUFFICIENT_CREDITS': throw new ProviderError('waiting_credit')
        case 'PLAN_REQUIRED': throw new ProviderError('forbidden')
        case 'INVALID_REQUEST':
        case 'INVALID_FILTERS':
        case 'INVALID_DATAPOINTS': throw new ProviderError('invalid_config')
        case 'NO_RESULTS': if (path==='search-person') return {results:[],free:true}; break
        case 'NO_MATCH': if (path==='enrich-person') return {free_enrichment:true}; break
      }
      throw new ProviderError(body?'uncertain':'provider_unavailable')
    },
  })
}

// https://prospeo.io/api-docs/account-information
export async function account(key:string):Promise<Wallet> {
  const info = record((await call('account-information',key)).response)
  const remaining = credits(info.remaining_credits)
  if (remaining===null) throw new ProviderError('invalid_response')
  // The published schema gives a team size, which cannot identify a team.
  return {team:text(info.team_id)||null,user:text(info.user_id)||null,remaining,
    cycleEnd:timestamp(info.next_quota_renewal_date)}
}

// https://prospeo.io/api-docs/person-object
function candidate(row:Json,domain:string,rank:(title:string)=>number):Contact|null {
  const person = record(row.person)
  const company = record(row.company)
  const id = text(person.person_id)
  const title = stripPersonal(person.current_job_title)
  const priority = rank(title)
  if (!identifier.test(id) || !priority || domainOf(company.domain)!==domain ||
      record(person.email).status!=='VERIFIED') return null
  const jobs = records(person.job_history)
  if (jobs.length && !jobs.some(job=>job.current===true && !job.end_year && !job.end_month &&
      (!person.current_job_key || job.job_key===person.current_job_key) &&
      (!company.company_id || !job.company_id || company.company_id===job.company_id))) return null
  return {apollo_person_id:id,source:'prospeo',name:stripPersonal(person.full_name)||null,job_title:title,
    work_email:null,email_status:null,status:'ready',rank:priority,observed_at:new Date().toISOString()}
}

// https://prospeo.io/api-docs/search-person
// https://prospeo.io/api-docs/filters-documentation
export async function lookup(c:Campaign,lead:Lead,key:string):Promise<Lookup> {
  const domain = domainOf(lead.domain)
  const terms = titles(c).filter(s=>s.length>=2 && s.length<=100)
  if (!domain || !terms.length || lead.needs_review || (c.goal==='jobs' && lead.deal!=='hiring')) {
    return {people:[],charge:0}
  }
  const result = await call('search-person',key,{page:1,filters:{
    company:{websites:{include:[domain]}},
    person_job_title:{include:terms,match_mode:'CONTAINS'},
    person_contact_details:{email:['VERIFIED']},
  }})
  if (!Array.isArray(result.results)) throw new ProviderError('uncertain')
  const rank = rankTitles(c,terms)
  const found = new Map<string,Contact>()
  for (const row of records(result.results).slice(0,25)) {
    const p = candidate(row,domain,rank)
    if (p && !found.has(p.apollo_person_id)) found.set(p.apollo_person_id,p)
  }
  // One paid results page at most, even when all its rows are filtered out.
  const charge = !result.results.length || result.free===true ? 0 : result.free===false ? 1 : null
  return {people:[...found.values()].sort((a,b)=>(b.rank??0)-(a.rank??0)),charge}
}

// https://prospeo.io/api-docs/enrich-person
export async function reveal(id:string,domain:string,key:string,c:Campaign):Promise<Reveal> {
  if (!identifier.test(id) || !domain || domainOf(domain)!==domain) throw new ProviderError('invalid_config')
  const result = await call('enrich-person',key,{
    data:{person_id:id},only_verified_email:true,enrich_mobile:false,
  })
  const charge = result.free_enrichment===true ? 0 : result.free_enrichment===false ? 1 : null
  const p = candidate(result,domain,title=>titleRank(c,title))
  const email = record(record(result.person).email)
  const address = email.revealed===true ? workEmail(domain,email.email) : null
  if (p?.apollo_person_id!==id || !address) return {contact:null,charge}
  return {contact:{...p,work_email:address,email_status:'verified',status:'verified_work'},charge}
}
