import { createHash } from 'node:crypto'
import type { Campaign, Contact, Lead } from '../lib/types'
import { compact, normalized, score, titleRank, titles, topics } from './rules'
import { stripPersonal } from './web'

const directory = [
  ['Cutroom AI', 'AI video', 'A video editor that turns long recordings into short, captioned Reels.'],
  ['Framebird', 'AI video', 'A shared production suite for editing short videos and reviewing cuts.'],
  ['Keyloom', 'AI coding', 'A coding assistant that explains code reviews and suggests test cases.'],
  ['Foldnote', 'AI productivity', 'Meeting notes with searchable summaries and suggested follow-ups.'],
  ['Prismwell', 'AI video', 'A motion graphics library for creators building product demos.'],
  ['Stackmint', 'AI coding', 'A developer workspace for debugging and documenting APIs.'],
  ['Paperkite', 'AI productivity', 'Project planning and task management for small remote teams.'],
  ['Dubhouse', 'AI video', 'A multilingual dubbing tool for podcasts and vertical video.'],
  ['Patchlane', 'AI coding', 'Automated checks for open source contributors and engineering teams.'],
  ['Quietdesk', 'AI productivity', 'A focus calendar that groups tasks and protects deep work time.'],
  ['Clipnest', 'AI video', 'A library of reusable clips and sound bites for editors.'],
  ['Codetide', 'AI coding', 'Interactive sandboxes for testing and publishing code examples.'],
  ['Threadbox', 'AI productivity', 'Inbox summaries and shared project updates for small teams.'],
  ['Motionbay', 'AI video', 'Templates and a browser-based animation editor for product explainers.'],
  ['Branchlight', 'AI coding', 'Code search and onboarding guides for software teams.'],
  ['Dayboard', 'AI productivity', 'A shared workspace for briefs and decisions across projects.'],
  ['Lenspark', 'AI video', 'A storyboard editor that helps creators plan video shoots.'],
  ['Flowbrick', 'AI coding', 'Tools for prototyping and reviewing mobile interfaces.'],
  ['Briefwell', 'AI productivity', 'A research assistant for collecting and organizing industry reports.'],
]
const names = [
  'Aanya Shah', 'Kabir Rao', 'Avni Menon', 'Rohan Verma', 'Maya Patel', 'Rhea Kapoor',
  'Eli Carter', 'Arjun Nair', 'Mina Sen', 'Isha Joshi', 'Tariq Ali', 'Noah Reed',
  'Sara Khanna', 'Jia Lin', 'Nina Wells', 'Ishan Bose', 'Anya Das', 'Amelia Lewis',
  'Leo Martin', 'Theo Price', 'Aditi Singh', 'Samira Kumar', 'Felix Moore', 'Zoe Mitchell',
]

const daysAgo = (n: number) => new Date(Date.now() - 86400000 * n).toISOString()
export function demoDiscover(c: Campaign) {
  const terms = topics(c)
  const requested = c.companies.map(raw => stripPersonal(raw.replace(/^https?:\/\/(?:www\.)?/i,'').split('/')[0]).replace(/\.[a-z]{2,}$/i,'')).filter(Boolean)
  const isAi = c.goal === 'brand' && /^(ai( tools?)?|artificial intelligence|technology|tech|software|)$/i.test(c.industry)
  const specific = terms.filter(t => directory.some(d => normalized(d[1]).includes(normalized(t))))
  const leads = new Map<string, Lead>()
  const rows = requested.length ? requested.map(name => directory.find(([b]) =>
    compact(b) === compact(name) || (b === 'Cutroom AI' && compact(name) === 'cutroom')
  ) ?? [name,'','']) : directory
  rows.forEach(([brand,category,summary], idx) => {
    if (!requested.length && isAi && specific.length && !specific.some(t => normalized(category).includes(normalized(t)))) return
    const pos = directory.findIndex(d => d[0] === brand)
    const i = pos >= 0 ? pos : idx
    const domain = (brand === 'Cutroom AI' ? 'cutroom' : compact(brand).replace(/[^a-z0-9]/g, '').slice(0,50) || 'company' + idx) + '.example'
    const market = c.allow_global_eligible && i % 4 === 3 ? 'global' : c.markets[i % c.markets.length] || 'IN'
    const term = terms[i % terms.length] ?? c.industry
    const industry = isAi && category && specific.length ? category : c.industry || term
    const format = c.platform || 'Instagram Reels'
    let deal = 'paid_sponsorship'
    let signal = 'Disclosed paid ' + format + ' campaign'
    let repeats = i % 4 === 1
    let activeAd = i % 5 === 0 || i % 7 === 0
    let demand = true
    if (c.goal === 'jobs') {
      deal = 'hiring'
      signal = 'Hiring for ' + term + ' roles'
      activeAd = repeats = false
    } else if (c.goal === 'custom') {
      deal = 'custom'
      demand = i % 3 !== 2
      signal = (demand ? 'Seeking partners for ' : 'Relevant business activity in ') + term
      activeAd = repeats = false
    } else if (i > 1 && i % 5 === 2) {
      deal = 'affiliate'
      signal = 'Referral commission only'
      activeAd = repeats = false
    } else if (i % 8 === 4) {
      deal = 'gifted'
      signal = 'Product access offered to creators'
      activeAd = repeats = false
    } else if (i % 8 === 6) {
      deal = 'ad_only'
      activeAd = true
      repeats = false
    } else if (i % 8 === 3) {
      deal = 'unknown'
      signal = 'Creator collaboration, compensation unclear'
      activeAd = repeats = false
    }
    const paid = deal === 'paid_sponsorship'
    const evidence: Lead['evidence'] = []
    if (activeAd) evidence.push({
      source:'meta', url:'https://ads.example/' + domain, signal:'Active campaign in ' + market,
      market, observed_at: daysAgo(i % 4), event_date: daysAgo(5 + i % 12),
    })
    if (deal !== 'ad_only') {
      evidence.push({
        source:'google', url:'https://news.example/' + domain, signal,
        market, observed_at: daysAgo(i % 5), event_date: daysAgo(5 + i % 19),
      })
      if (repeats) evidence.push({
        source:'google', url:'https://creators.example/' + domain, signal:'Second disclosed sponsorship',
        market, observed_at: daysAgo(i % 4), event_date: daysAgo(23 + i % 6),
      })
    }
    leads.set(domain,score(c,{
      domain, brand, industry, deal, market, evidence,
      business_summary: isAi && category && specific.length ? summary : brand + ' is a fictional ' + industry + ' company in this ' + term + ' search.',
      meta_coverage: activeAd ? 'observed' : 'unknown',
      category:true, format: deal !== 'ad_only' && i % 6 !== 4, activeAd,
      paid: paid ? (repeats ? 2 : 1) : 0, creator: deal !== 'ad_only',
      demand, roleFit: true, specific: !!requested.length || i % 4 === 0,
    }))
  })
  return [...leads.values()].sort((a,b) => b.score - a.score).slice(0, c.daily_brand_target)
}

function demoContact(domain: string, position: number, title: string, enriched: boolean): Contact {
  const hash = createHash('sha256').update(domain).digest()
  const name = names[(hash.readUInt16LE() + position * 5) % names.length]
  const id = ['demo',hash.toString('hex').slice(0,12),position,Buffer.from(title).toString('base64url')].join('.')
  return {
    apollo_person_id: id, source: 'apollo', name, job_title:title,
    work_email: enriched ? name.toLowerCase().replace(' ','.') + '@' + domain : null,
    email_status: enriched ? 'verified' : null,
    status: enriched ? 'verified_work' : 'ready', observed_at:new Date().toISOString(),
  }
}

export function demoSearch(c: Campaign, lead: Lead): Contact[] {
  if (!lead.domain.endsWith('.example') || lead.domain === 'branchlight.example') return []
  const options = titles(c)
  const seed = createHash('sha256').update(lead.domain).digest()[0]
  const primary = lead.domain === 'cutroom.example' || c.roles.length ? 0 : seed % Math.min(3,options.length)
  const second = c.goal === 'brand' && !c.roles.length ? 7 : (primary + 1) % options.length
  return [...new Set([options[primary],options[second]])].filter(t => titleRank(c,t) > 0).map((title, i) => ({
    ...demoContact(lead.domain,i,title,false), rank:titleRank(c,title),
  })).sort((a,b) => b.rank - a.rank)
}

export function demoEnrich(id: string, domain: string) {
  const [, , position, encoded] = id.split('.')
  if (!encoded || !domain.endsWith('.example') || !/^[01]$/.test(position)) return null
  const title = Buffer.from(encoded,'base64url').toString('utf8')
  const contact = demoContact(domain, Number(position),title,true)
  if (contact.apollo_person_id !== id) return null
  if (domain === 'clipnest.example' && position === '0') {
    return { ...contact, work_email:null, email_status:null, status:'no_work_email' }
  }
  return contact
}
