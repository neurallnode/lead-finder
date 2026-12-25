import type {Campaign, Contact, Lead} from '../lib/types'
import {workEmail, type Lookup, type Reveal, type Wallet} from './contract'
import {credits, ProviderError, record, records, requestJson, text, timestamp, type Json} from './http'
import {rankTitles, titleRank, titles} from './rules'
import {domainOf, stripPersonal} from './web'

const identifier = /^[a-z0-9_-]{1,128}$/i
type Endpoint = 'me' | 'credits' | 'people/search' | 'people/enrich'

async function call(path:Endpoint,key:string,body?:Json) {
  if (!key.trim()) throw new ProviderError('needs_connection')
  const billable = path==='people/enrich'
  const result = await requestJson('https://api.getprospect.com/v2/'+path,{
    method:body?'POST':'GET',headers:{'x-api-key':key,'Content-Type':'application/json'},
    body:body && JSON.stringify(body),
  },billable,undefined,{
    timeout:billable?100000:12000,
    onStatus(status){
      if (status===402) throw new ProviderError('waiting_credit')
      // A provider-issued 408 is explicitly free. A local timeout is
      // ambiguous and requestJson will instead flag that call for review.
      if (billable && status===408) throw new ProviderError('rate_limit',180)
    },
  })
  if (result.success!==true) {
    if (billable && result.success===false && result.data===null &&
        records(result.errors)[0]?.name==='NOT_FOUND') return result
    throw new ProviderError(billable?'uncertain':'invalid_response')
  }
  return result
}

// https://getprospect.com/api-docs/me and https://getprospect.com/api-docs/credits
export async function account(key:string):Promise<Wallet> {
  const me = record((await call('me',key)).data)
  const id = record(me.workspace).id
  const team = credits(id)!==null ? String(id) : text(id)
  const user = text(me.id)
  if (!team || !user) throw new ProviderError('invalid_response')
  const balances = record((await call('credits',key)).data)
  const remaining = credits(record(balances.email_search).available)
  if (remaining===null) throw new ProviderError('invalid_response')
  return {team,user,remaining,cycleEnd:timestamp(balances.reset_at)}
}

// https://getprospect.com/api-docs/person-object
function employer(company:Json) {
  if (company.domain) return domainOf(company.domain)
  const site = text(company.website)
  if (!site) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(site)?site:'https://'+site)
    return url.username || url.password ? '' : domainOf(url.hostname)
  } catch { return '' }
}

function candidate(p:Json,domain:string,rank:(title:string)=>number):Contact|null {
  const id = text(p.id)
  if (!identifier.test(id) || record(p.email).status!=='valid') return null
  // Compare title and company on the same current position. People can
  // have several jobs and the provider may reorder them during enrichment.
  let best:Contact|null = null
  for (const job of [record(p.primary_position),...records(p.other_positions)]) {
    if (job.current===false || job.end_date || employer(record(job.company))!==domain) continue
    const title = stripPersonal(job.job_title)
    const priority = rank(title)
    if (priority<=(best?.rank??0)) continue
    best = {apollo_person_id:id,source:'getprospect',name:stripPersonal(p.full_name)||null,job_title:title,
      work_email:null,email_status:null,status:'ready',rank:priority,observed_at:new Date().toISOString()}
  }
  return best
}

// https://getprospect.com/api-docs/people-search
export async function lookup(c:Campaign,lead:Lead,key:string):Promise<Lookup> {
  const domain = domainOf(lead.domain)
  const terms = titles(c).filter(s=>s.length>=2 && s.length<=100)
  if (!domain || !terms.length || lead.needs_review || (c.goal==='jobs' && lead.deal!=='hiring')) {
    return {people:[],charge:0}
  }
  const result = await call('people/search',key,{
    page:1,per_page:25,enrich_email:false,enrich_phone:false,
    filters:{
      company:{domain:{include:[domain],match_mode:'PRIMARY'}},
      person_job_title:{include:terms,match_mode:'CONTAINS'},
      contact_details:{email:{status:['valid']}},
    },
  })
  if (!Array.isArray(result.data)) throw new ProviderError('invalid_response')
  const rank = rankTitles(c,terms)
  const found = new Map<string,Contact>()
  for (const row of records(result.data).slice(0,25)) {
    const p = candidate(row,domain,rank)
    if (p && !found.has(p.apollo_person_id)) found.set(p.apollo_person_id,p)
  }
  return {people:[...found.values()].sort((a,b)=>(b.rank??0)-(a.rank??0)),charge:0}
}

// https://getprospect.com/api-docs/people-enrich
// https://getprospect.com/api-docs/credits-and-limits
export async function reveal(id:string,domain:string,key:string,c:Campaign):Promise<Reveal> {
  if (!identifier.test(id) || !domain || domainOf(domain)!==domain) throw new ProviderError('invalid_config')
  const result = await call('people/enrich',key,{data:{id},enrich_email:true,enrich_phone:false})
  if (result.success===false) return {contact:null,charge:0}
  const person = record(result.data)
  const email = record(person.email)
  if (email.status==='searching') throw new ProviderError('rate_limit',credits(email.retry_after)||60)
  // metadata.credits contains the workspace balance. An already unlocked
  // address is free, so never infer one credit just from an email being present.
  const usage = record(result.metadata).credits_used
  const used = credits(record(usage).email_search) ?? credits(usage)
  const charge = used===1 || used===0 ? used : email.status==='not_found' ? 0 : null
  const p = candidate(person,domain,title=>titleRank(c,title))
  const address = email.revealed===true ? workEmail(domain,email.address) : null
  if (p?.apollo_person_id!==id || !address) return {contact:null,charge}
  return {contact:{...p,work_email:address,email_status:'verified',status:'verified_work'},charge}
}
