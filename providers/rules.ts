import type { Campaign, Goal, Lead } from '../lib/types'
import { profiles } from '../lib/roles'
import { stripPersonal } from './web'

const DAY = 86400000
export const normalized = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const compact = (s: string) => normalized(s).replaceAll(' ', '')

export function topics(c: Campaign): string[] {
  const input = c.topics.length ? c.topics : [c.description || c.industry]
  return [...new Set(input.map(v => stripPersonal(v)
    .replace(/\b(?:mujhe|mere|mera|ki|liye|ke|chahiye|chahie|dhundo|dhoondo|mein|wali|wale|karne|waale|karo|hain|hai|find|please|looking for|i want|i need)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim().slice(0,100)).filter(Boolean))]
}
export function matches(text: string, phrase: string) {
  const haystack = ' ' + normalized(text) + ' '
  return normalized(phrase).split(' ').filter(Boolean).every(word => haystack.includes(' ' + word + ' ') || haystack.includes(' ' + word + 's '))
}
export function recent(date: string | null | undefined, days: number, now = Date.now()) {
  const age = now - Date.parse(date ?? '')
  return age >= 0 && age <= days * DAY
}

// These aliases only affect filtering. Display the title supplied by Apollo verbatim.
const aliases = new Map(Object.entries({
  cmo:'chief marketing officer',cto:'chief technology officer',ceo:'chief executive officer',
  coo:'chief operating officer',cfo:'chief financial officer',cio:'chief information officer',
  ciso:'chief information security officer',chro:'chief human resources officer',hr:'human resources',
  vp:'vice president',svp:'senior vice president',evp:'executive vice president',
  mgr:'manager',dir:'director',sr:'senior',mktg:'marketing',bizdev:'business development',
  cofounder:'co founder',partnerships:'partnership',purchasing:'procurement',
  recruiting:'recruitment',recruiters:'recruiter',
}))
function titleWords(title:string) {
  const words = normalized(title).replace(/\bta (?=partner|specialist|lead|manager|recruiter)\b/g,'talent acquisition ')
    .replace(/\b[a-z](?: [a-z]){1,3}\b/g,s => aliases.has(s.replaceAll(' ','')) ? s.replaceAll(' ','') : s)
  return words.split(' ').flatMap(word => (aliases.get(word) ?? word).split(' '))
    .filter(word => word && word !== 'of' && word !== 'and' && word !== 'the')
}
function permitted(goal: Goal, words: string[]) {
  const title = words.join(' ')
  if (!title || /\b(?:intern|internship|trainee|assistant to|former|founder s? ?office)\b/.test(title)) return false
  const recruitment = /\b(?:recruiter|recruitment|talent (?:acquisition|sourcer|sourcing)|staffing specialist)\b/.test(title)
  if (goal === 'jobs') return recruitment && !/\b(?:junior|jr|assistant|engineer|developer|sales|marketing)\b/.test(title)
  if (goal === 'brand') return !recruitment && !/\b(?:sales|reseller)\b/.test(title)
  return true
}
export function titles(c: Campaign): string[] {
  let options = c.roles
  if (!options.length) {
    const intent = [c.industry, ...topics(c), c.description].join(' ')
    const defaults = profiles.find(p => p.id === c.goal)
    const matched = profiles.find(p => p.goal === c.goal && p !== defaults && p.pattern.test(intent))
    options = [...(matched?.roles ?? []), ...(defaults?.roles ?? [])]
  }
  const approved = new Map<string,string>()
  for (const raw of options) {
    const role = stripPersonal(raw).slice(0,120)
    const key = normalized(role)
    if (!approved.has(key) && permitted(c.goal,titleWords(role))) approved.set(key,role)
    if (approved.size === 50) break
  }
  return [...approved.values()]
}

export function rankTitles(c:Campaign, terms:string[]) {
  const filters = terms.map(titleWords)
  return (title:string) => {
    if (!title || /\b(?:office of|assistant to|advisor to|adviser to)\b/i.test(title)) return 0
    const words = titleWords(title)
    if (!permitted(c.goal,words)) return 0
    // Apollo may return similar jobs. Require the function and level the user
    // selected, including reordered titles like "Director of Creative".
    const index = filters.findIndex(required => required.every(word => words.includes(word)))
    if (index >= 0) {
      const regional = /\b(india|apac)\b/i.test(title) && c.markets.includes('IN')
      return 100 - index + (regional ? 2 : 0)
    }
    if (c.roles.length) return 0
    if (c.goal === 'jobs') return 18
    if (c.goal === 'brand') {
      if (/creator|influencer/i.test(title)) return 32
      if (/partnership|social media|marketing lead/i.test(title)) return 22
    }
    return 0
  }
}
export function titleRank(c: Campaign, title: string) {
  return rankTitles(c,titles(c))(title)
}

export type Signals = {
  brand: string; domain: string; industry: string; business_summary: string | null
  evidence: Lead['evidence']; deal: string; market: string | null
  meta_coverage: Lead['meta_coverage']; needs_review?: boolean
  paid: number; activeAd: boolean; creator: boolean; category: boolean; format: boolean
  roleFit: boolean; demand: boolean; specific: boolean
}

export function score(c: Campaign, s: Signals, now = Date.now()): Lead {
  const { brand, domain, industry, business_summary, evidence, deal, market, meta_coverage, needs_review } = s
  const freshness = evidence.some(e => recent(e.event_date,30,now))
  const exactMarket = !!market && c.markets.includes(market)
  const global = market === 'global' && c.allow_global_eligible
  const marketFit = exactMarket ? 15 : global ? 8 : 0
  const points: Record<string,number> = {}
  let qualifies = false
  switch (c.goal) {
    case 'brand':
      points.campaign = s.paid > 1 ? 40 : s.paid === 1 ? 25 : s.creator ? 10 : 0
      points.audience = (s.category ? 15 : 0) + (s.format ? 10 : 0)
      points.market = marketFit
      points.active = s.activeAd && evidence.some(e => e.source === 'meta' && recent(e.observed_at,14,now)) ? 10 : 0
      points.freshness = freshness ? 10 : 0
      qualifies = deal === 'paid_sponsorship' && s.paid > 0 && s.category
      break
    case 'jobs':
      points.hiring = s.demand ? 35 : 0
      points.role = s.roleFit ? 25 : 0
      points.market = marketFit
      points.industry = s.category ? 10 : 0
      points.freshness = freshness ? 15 : 0
      qualifies = s.demand && s.roleFit && freshness
      break
    case 'custom':
      points.fit = s.category ? 30 : 0
      points.demand = s.demand ? 30 : 0
      points.market = marketFit
      points.company = s.specific ? 15 : 0
      points.freshness = freshness ? 10 : 0
      qualifies = s.demand && s.category && freshness
      break
  }
  const value = Object.values(points).reduce((total,x) => total + x,0)
  return {
    domain, brand, industry, business_summary, market, deal, meta_coverage, evidence,
    score: value, score_breakdown: points, needs_review: !!needs_review,
    eligible: qualifies && !needs_review && marketFit > 0 && value >= c.auto_reveal_score,
  }
}
