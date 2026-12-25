import type { Campaign, DiscoveryContext, Lead } from '../lib/types'
import { compact, matches, recent, score, type Signals } from './rules'
import { googleResults, makeQueries, regionName, type Query } from './google'
import { records, requestJson, text, timestamp, type Json } from './http'
import { businessSummary, domainOf, sourceLink, stripPersonal } from './web'

const covered = new Set('AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '))
const platforms = /(^|\.)(instagram|tiktok|fb|facebook|twitter|x|linkedin|youtube|youtu|google|pinterest|indeed|glassdoor|medium|reddit|quora|substack|wikipedia|lever|greenhouse|ashbyhq|amazon|github|crunchbase|g2|capterra|techcrunch|forbes|businesswire|prnewswire|linktr|bit)\.[a-z.]+$/
export type Ad = { id:string; domain:string; name:string; date:string|null; market:string; topic:string }
type Ads = { ads:Ad[]; checked:Set<string> }

function companyDomain(raw: unknown) {
  try {
    const value = text(raw)
    if (!value || /@|\s/.test(value)) return ''
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
    const domain = domainOf(url.hostname)
    return !domain || platforms.test(domain) || url.port || domain.startsWith('jobs.') ? '' : domain
  } catch { return '' }
}
const stem = (domain:string) => domain.replace(/^(?:blog|news|press|careers|go|partners|support)\./,'').split('.')[0]
const byDomain = (domain:string) => stem(domain).replace(/[-_]/g,' ').replace(/(^| )\w/g, ch => ch.toUpperCase())
function companyMatch(company: string, name: string, domain: string) {
  if (!company) return true
  const specified = companyDomain(company)
  return specified ? specified === domain : compact(company) === compact(name) || compact(company) === compact(stem(domain))
}

async function metaResults(c:Campaign, ctx:DiscoveryContext, queries:Query[]):Promise<Ads> {
  const ads:Ad[] = []
  const checked = new Set<string>()
  if (!ctx.metaToken || c.goal === 'jobs') return {ads,checked}
  const seen = new Set<string>()
  for (const q of queries) {
    const key = [q.market,q.company || q.topic].join(':')
    if (seen.has(key) || !covered.has(q.market)) continue
    seen.add(key)
    const url = new URL('https://graph.facebook.com/v26.0/ads_archive')
    url.search = new URLSearchParams({
      ad_reached_countries:JSON.stringify([q.market]), ad_type:'ALL', ad_active_status:'ACTIVE',
      search_terms:q.company || q.topic, limit:'25',
      fields:'id,page_name,ad_delivery_start_time,ad_creative_link_captions',
    }).toString()
    try {
      const raw = await requestJson(url,{headers:{ Authorization:'Bearer ' + ctx.metaToken }})
      if (!Array.isArray(raw.data)) continue
      checked.add(q.market + ':' + q.topic)
      for (const ad of records(raw.data)) {
        const id = text(ad.id)
        const name = stripPersonal(ad.page_name).slice(0,100)
        const domain = Array.isArray(ad.ad_creative_link_captions) ? ad.ad_creative_link_captions.map(companyDomain).find(Boolean) : ''
        if (!name || !domain || !/^\d+$/.test(id) || !companyMatch(q.company,name,domain)) continue
        ads.push({ id, name, domain, date:timestamp(ad.ad_delivery_start_time), market:q.market, topic:q.topic })
      }
    } catch { break } // Missing coverage never disqualifies an advertiser or blocks Google.
  }
  return {ads,checked}
}

function marketFor(q:Query, facts:string):string|null {
  const territory = regionName(q.market) ?? ''
  const denied = /\b(?:US|UK|Canada|Europe|India|Australia)[ -]only\b/.exec(facts)
  if (denied && !matches(denied[0],territory) && !(q.market === 'US' && denied[0].startsWith('US')) &&
    !(q.market === 'GB' && denied[0].startsWith('UK'))) return 'excluded'
  const explicit = matches(facts,territory) || (q.market === 'IN' && /\bindian\b/i.test(facts)) ||
    (q.market === 'US' && /\b(usa|u\.s\.|american)\b/i.test(facts)) || /^(US|GB|IN|AU|CA|DE|FR)$/.test(q.market) && facts.split(/[^A-Z]+/).includes(q.market)
  if (explicit) return q.market
  if (/\b(global|worldwide|international|anywhere in the world)\b/i.test(facts)) return 'global'
  return null
}
function sponsorship(facts:string) {
  if (/\b(?:affiliate|referral commission|referral link)\b/i.test(facts)) return 'affiliate'
  if (/\b(?:gifted|barter|product exchange|free product)\b/i.test(facts)) return 'gifted'
  if (!/\b(?:unpaid|not sponsored|no sponsorship|without sponsorship)\b/i.test(facts) &&
    /\b(paid (?:partnership|collaboration|sponsorship)|sponsored by|sponsored reel|sponsored video)\b/i.test(facts)) return 'paid_sponsorship'
  return 'unknown'
}

function extract(c:Campaign,q:Query,item:Json,ads:Ads):Signals|null {
  const job = c.goal === 'jobs'
  const url = sourceLink(job ? item.source_url : item.url)
  if (!url) return null
  const facts = stripPersonal([item.title,item.description,item.location].map(text).join(' ')).slice(0,2000)
  const adMatch = ads.ads.find(a => a.market === q.market && matches(facts,a.name))
  const social = platforms.test(url.hostname)
  const domain = job ? companyDomain(item.employer_url) :
    social ? adMatch?.domain || (q.company && matches(facts,stem(q.company)) ? companyDomain(q.company) : '') :
    companyDomain(url.hostname).replace(/^(?:blog|news|press|careers|go|partners|support)\./,'')
  if (!domainOf(domain)) return null
  const brand = job ? stripPersonal(item.employer_name).slice(0,100) :
    adMatch?.domain === domain ? adMatch.name : q.company && !companyDomain(q.company) ? q.company : byDomain(domain)
  if (!brand || !companyMatch(q.company,job ? brand : byDomain(domain),domain)) return null
  const market = marketFor(q,facts)
  if (market === 'excluded' || (market === 'global' && !c.allow_global_eligible)) return null
  const eventDate = timestamp(item.timestamp)
  if (job && eventDate && !recent(eventDate,45)) return null
  const deal = job ? 'hiring' : c.goal === 'custom' ? 'custom' : sponsorship(facts)
  const category = matches(facts,q.topic) || (!!c.industry && matches(facts,c.industry))
  const roleFit = job && matches(text(item.title),q.topic)
  const demand = job || /\b(hiring|seeking|looking for|request for proposal|accepting proposals|seeks)\b/i.test(facts)
  const format = !!c.platform && matches(facts,c.platform)
  const creator = /\b(creator|collaboration|influencer|partnership|sponsored|sponsorship)s?\b/i.test(facts)
  const signals:Record<string,string> = {
    paid_sponsorship: 'Disclosed sponsorship mention',
    affiliate: 'Affiliate or referral program', gifted:'Gifted product program',
    unknown: creator ? 'Creator activity, compensation unconfirmed' : 'Business activity, sponsorship unconfirmed',
    custom: demand ? 'Potential demand for ' + q.topic : 'Industry match for ' + q.topic,
    hiring: roleFit ? 'Hiring evidence for ' + q.topic : 'Related hiring result, confirm role fit',
  }
  // No arbitrary snippets, posting text, application forms, or people are copied into evidence.
  const evidence:Lead['evidence'] = [{
    source:'google',url:url.href,market,signal:signals[deal],
    observed_at:new Date().toISOString(), event_date:eventDate,
  }]
  const attributed = job || !!adMatch || !!q.company || matches(facts,stem(domain))
  return {
    domain, brand, evidence, deal, market, industry:c.industry || q.topic,
    needs_review: !attributed || (!job && !category) || (job && !roleFit),
    business_summary:null, meta_coverage: ads.checked.has(q.market + ':' + q.topic) ? 'no_result_in_covered_scope' : 'unknown',
    category, format, activeAd:false, paid:deal === 'paid_sponsorship' && recent(eventDate,30) ? 1 : 0,
    creator, demand, roleFit, specific:!!q.company,
  }
}

export function rankResults(c: Campaign, rows:{query: Query;item:Json}[], ads:Ads) {
  const groups = new Map<string, Signals>()
  for (const row of rows) {
    const item = extract(c,row.query,row.item,ads)
    if (!item) continue
    const key = item.domain + ':' + item.deal
    const group = groups.get(key)
    if (!group) { groups.set(key,item); continue }
    if (group.evidence.some(ev => ev.url === item.evidence[0].url)) continue
    // Syndication can duplicate a single campaign. Only count separate event dates.
    if (item.paid && !group.evidence.some(ev => ev.event_date?.slice(0,10) === item.evidence[0].event_date?.slice(0,10))) {
      group.paid += item.paid
    }
    group.evidence.push(...item.evidence)
    group.roleFit ||= item.roleFit
    group.needs_review &&= item.needs_review
    group.category ||= item.category
    group.format ||= item.format
    group.demand ||= item.demand
    if (!group.market || (group.market === 'global' && item.market)) group.market = item.market
  }
  for (const ad of ads.ads) {
    const related = [...groups.values()].filter(item => item.domain === ad.domain)
    if (!related.length) {
      const item: Signals = {
        brand:ad.name, domain:ad.domain, industry:c.industry || ad.topic, deal:'ad_only', market:ad.market,
        evidence:[], meta_coverage:'observed', business_summary:null, needs_review:compact(ad.name) !== compact(stem(ad.domain)),
        category:true, format:false, activeAd:true, paid:0, creator:false, demand:false, roleFit:false,specific:false,
      }
      groups.set(ad.domain + ':ad_only', item)
      related.push(item)
    }
    for (const item of related) {
      const url = 'https://www.facebook.com/ads/library/?id=' + ad.id
      if (item.evidence.some(ev => ev.url === url)) continue
      item.meta_coverage = 'observed'
      item.activeAd = true
      item.evidence.push({
        source:'meta',url,observed_at:new Date().toISOString(),event_date:ad.date,market:ad.market,signal:'Active ad in ' + ad.market,
      })
    }
  }
  return [...groups.values()].map(s => score(c,s)).sort((a,b) => b.score - a.score).slice(0,c.daily_brand_target)
}

export async function liveDiscover(c: Campaign,ctx: DiscoveryContext): Promise<Lead[]> {
  const queries = makeQueries(c)
  const ads = await metaResults(c,ctx,queries)
  const rows = await googleResults(c,ctx,queries)
  const leads = rankResults(c,rows,ads)
  // Keep optional website I/O bounded, deduplicated, and independent of eligibility.
  const domains = [...new Set(leads.filter(l => !l.needs_review).map(l => l.domain))].slice(0,12)
  for (let n = 0; n < domains.length; n += 4) {
    await Promise.all(domains.slice(n,n+4).map(async domain => {
      const summary = await businessSummary(domain)
      for (const lead of leads) if (lead.domain === domain) lead.business_summary = summary
    }))
  }
  return leads
}
