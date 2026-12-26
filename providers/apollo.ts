import type { Campaign, Contact, Lead } from '../lib/types'
import { demoEnrich, demoSearch } from './demo'
import { credits, ProviderError, record, records, requestJson, text, timestamp, type Json } from './http'
import { compact, rankTitles, titleRank, titles } from './rules'
import { domainOf } from './web'

const scopes = ['read_user_profile','credit_usage_stats_read','mixed_people_api_search','people_match']
type OAuthConfig = { clientId: string; redirectUri: string }
export function apolloAuthorize(config: OAuthConfig, state: string) {
  const uri = new URL(config.redirectUri)
  if (uri.protocol !== 'https:' || !config.clientId || uri.username || uri.password || !state) {
    throw new ProviderError('invalid_config')
  }
  const params = new URLSearchParams({
    client_id:config.clientId, redirect_uri:config.redirectUri,
    response_type:'code', state, scope:scopes.join(' '),
  })
  return 'https://app.apollo.io/#/oauth/authorize?' + params.toString().replaceAll('+','%20')
}
export async function apolloToken(config: OAuthConfig & { clientSecret:string }, input: {code:string}|{refresh_token:string}) {
  const body = new URLSearchParams({
    grant_type:'code' in input ? 'authorization_code' : 'refresh_token',
    client_id:config.clientId, client_secret:config.clientSecret,
    redirect_uri:config.redirectUri, ...input,
  })
  const tokens = await requestJson('https://app.apollo.io/api/v1/oauth/token',{ method:'POST', body })
  const access_token = text(tokens.access_token)
  const refresh_token = text(tokens.refresh_token)
  const expires_in = credits(tokens.expires_in)
  if (!access_token || !refresh_token || !expires_in) throw new ProviderError('needs_connection')
  const granted = Array.isArray(tokens.scope) ? tokens.scope : text(tokens.scope).split(/[ ,]+/)
  if (tokens.scope && !scopes.every(s => granted.includes(s))) throw new ProviderError('forbidden')
  return { access_token, refresh_token, expires_in }
}

export async function apollo(key: string | null, path: string, method: 'GET'|'POST', params?: URLSearchParams,
  policy?: Parameters<typeof requestJson>[4]) {
  if (!key || !key.trim() || key.trim() === 'Bearer') throw new ProviderError('needs_connection')
  const url = new URL('https://api.apollo.io/api/v1/' + path)
  if (params) url.search = params.toString()
  const headers = new Headers({ Accept:'application/json','Content-Type':'application/json','Cache-Control':'no-cache' })
  if (key.startsWith('Bearer ')) headers.set('Authorization',key)
  else headers.set('X-Api-Key',key)
  return requestJson(url,{ method, headers },path === 'people/match',undefined,policy)
}

export function apolloAccessError(error: unknown) {
  return error instanceof ProviderError && ['needs_connection','forbidden','invalid_config'].includes(error.code)
}

// Apollo's key test is independent of the profile and credit report scopes.
// HTTP 200 alone also occurs for unauthenticated callers.
export async function checkApolloKey(key: string) {
  const health = await apollo(key,'auth/health','GET')
  if (health.healthy !== true) throw new ProviderError('provider_unavailable')
  if (health.is_logged_in !== true) throw new ProviderError('needs_connection')
}

export async function balance(key: string) {
  const user = await apollo(key,'users/api_profile','GET',new URLSearchParams({include_credit_usage:'true'}))
  if (!text(user.team_id) || !text(user.id)) throw new ProviderError('needs_connection')
  const usage = await apollo(key,'usage_stats/credit_usage_stats','POST').catch((error):Json => {
    if (key.startsWith('Bearer ') || !apolloAccessError(error)) throw error
    // An authenticated user may lack the team report permission. Never
    // substitute their personal allowance for the shared balance.
    return {}
  })
  return {
    user:text(user.id), team:text(user.team_id),
    userCredits: credits(user.num_credits_remaining),
    teamCredits: credits(record(record(usage.credit_usage_stats).lead_credit).left_over),
    cycleEnd: timestamp(record(usage.current_credit_cycle).end_date),
  }
}

export function currentEmployer(person: Json, domain: string, brand?: string) {
  const org = record(person.organization)
  const history = records(person.employment_history)
  if (person.current_employer === false || person.current === false || person.current_employer_confirmed === false) return false
  const rawDomain = text(org.primary_domain)
  // Apollo search may only supply a name. Require an exact match to an
  // unambiguous brand mapping and confirm the full work domain after enrichment.
  if (rawDomain) {
    if (domainOf(rawDomain) !== domain) return false
  } else {
    const company = text(org.name)
    const stem = compact(domain.split('.')[0])
    const base = (s:string) => compact(s.replace(/(?:[\s,.]+(?:pvt|private|ltd|limited|inc|llc|corp|corporation|plc|gmbh)\.?)+$/i,''))
    const matches = (s:string) => s.toLowerCase() === domain || compact(s) === stem || base(s) === stem
    if (!brand || !company || !matches(company) || !matches(brand)) return false
  }
  if (!history.length) return true
  return history.some(job => {
    if (job.current !== true || job.end_date) return false
    if (org.id && job.organization_id) return org.id === job.organization_id
    return !!text(org.name) && compact(text(job.organization_name)) === compact(text(org.name))
  })
}

function candidate(titleRank: (title:string) => number, lead: Lead, p: Json, mcp: boolean): Contact | null {
  const id = text(p.id)
  const job_title = text(p.title)
  const rank = titleRank(job_title)
  // MCP may omit the availability flag even for a verified search. No
  // search response, including one with an email field, constitutes a reveal.
  if (!id || !rank || (p.has_email !== true && !(mcp && p.has_email == null)) ||
    !currentEmployer(p,lead.domain,lead.brand)) return null
  const name = [text(p.first_name),text(p.last_name_obfuscated)].filter(Boolean).join(' ') || text(p.name)
  return {
    apollo_person_id:id, source:'apollo', name:name || null, job_title,
    work_email:null, email_status:null, rank, status:'ready', observed_at:new Date().toISOString(),
  }
}

export async function search(c: Campaign, lead: Lead, key: string|null, demo: boolean): Promise<Contact[]> {
  return searchPeople(c,lead,demo,'rest',async (terms,similar,page,pageSize) => {
    const args = new URLSearchParams({
      'q_organization_domains_list[]':lead.domain,
      'contact_email_status[]':'verified', include_similar_titles:String(similar),
      page:String(page), per_page:String(pageSize),
    })
    for (const title of terms) args.append('person_titles[]',title)
    return apollo(key,'mixed_people/api_search','POST',args)
  })
}

type RequestPage = (terms:string[],similar:boolean,page:number,pageSize:number)=>Promise<Json | null>
export async function searchPeople(c: Campaign, lead: Lead, demo: boolean, mode: 'rest'|'mcp', requestPage: RequestPage): Promise<Contact[]> {
  if (c.contact_source !== 'apollo') throw new ProviderError('invalid_config')
  if (lead.needs_review || (c.goal === 'jobs' && lead.deal !== 'hiring')) return []
  if (demo) return demoSearch(c,lead)
  if (!domainOf(lead.domain)) return []
  const found = new Map<string,Contact>()
  const terms = titles(c)
  if (!terms.length) return []
  const rank = rankTitles(c,terms)
  const pageSize = 25
  const desired = Math.min(pageSize,c.primary_per_brand + c.backup_per_brand)
  // Exact matches first. Expand for missing primary or backup slots, then
  // recheck the returned titles against the same approved list locally.
  for (const similar of [false,true]) {
    for (let page = 1; page <= 2; page++) {
      const data = await requestPage(terms,similar,page,pageSize)
      if (!data) break
      if (!Array.isArray(data.people)) throw new ProviderError('invalid_response')
      for (const p of records(data.people).slice(0,pageSize)) {
        const person = candidate(rank,lead,p,mode==='mcp')
        if (person && !found.has(person.apollo_person_id)) found.set(person.apollo_person_id,person)
      }
      if (found.size >= pageSize || data.people.length < pageSize || Number(data.total_entries) <= page*pageSize) break
    }
    if (found.size >= desired) break
  }
  return [...found.values()].sort((a,b) => (b.rank ?? 0) - (a.rank ?? 0)).slice(0,pageSize)
}

const personalDomains = new Set(['gmail.com','yahoo.com','hotmail.com','outlook.com','icloud.com','proton.me','protonmail.com','aol.com','live.com','googlemail.com','yandex.com'])
export async function enrich(personId: string, domain: string, key: string|null, demo: boolean, campaign?: Campaign): Promise<{contact:Contact|null;charge:number|null}> {
  const result = demo ? {contact:demoEnrich(personId,domain),charge:1} : await lookup(personId,domain,key)
  // People Search already verified a recruiter title. If enrichment supplies
  // a conflicting title, retain any charge and withhold the contact.
  if (campaign?.goal === 'jobs' && result.contact?.job_title && !titleRank(campaign,result.contact.job_title)) {
    return {contact:null,charge:result.charge}
  }
  return result
}
async function lookup(personId:string, domain:string, key:string|null): Promise<{contact:Contact|null;charge:number|null}> {
  if (!domainOf(domain) || !personId || personId.startsWith('demo.')) throw new ProviderError('invalid_config')
  const response = await apollo(key,'people/match','POST',new URLSearchParams({
    id:personId, reveal_personal_emails:'false', reveal_phone_number:'false',
    run_waterfall_email:'false', run_waterfall_phone:'false',
  }))
  const p = record(response.person)
  // A missing address does not imply a free lookup. Leave the charge unresolved
  // unless per-request credit usage is explicit; aggregate balances can lag.
  const charge = credits(response.credits_used)
  const confidence = text(response.match_confidence || p.match_confidence)
  if (p.id !== personId || ['none','low'].includes(confidence.toLowerCase()) || !currentEmployer(p,domain)) return {contact:null,charge}
  const raw = text(p.email)
  const verified = p.email_status === 'verified' && p.email_type !== 'personal' &&
    /^[^\s@,;<>]+@[a-z0-9.-]+$/i.test(raw) && raw.split('@')[1].toLowerCase() === domain && !personalDomains.has(domain)
  return {
    charge, contact:{
      apollo_person_id:personId, source:'apollo', name:text(p.name)||null, job_title:text(p.title)||null,
      work_email:verified ? raw : null, email_status:verified ? 'verified' : null,
      status:verified ? 'verified_work' : 'no_work_email', observed_at:new Date().toISOString(),
    },
  }
}
