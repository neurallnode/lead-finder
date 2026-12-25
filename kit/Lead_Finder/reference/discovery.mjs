// Offline pure functions on normalized, already redacted inputs. No I/O.
const DAY = 86400000
const clean = s => typeof s === 'string' ? s.toLowerCase().trim().replace(/\s+/g, ' ') : ''
const recent = (date, now, days) => {
  if (!date) return false
  const delta = Date.parse(now) - Date.parse(date)
  return delta >= 0 && delta <= DAY * days
}

export function assess({ facts, categoryFit, market, companyConfirmed, deal }, now, threshold=70) {
  const source = facts.filter(f => ['google','meta'].includes(f.source) && f.id && f.url?.startsWith('https://'))
  const lastMonth = source.filter(f => recent(f.eventDate,now,30))
  const paid = new Set(lastMonth.filter(f => f.paid === true && f.campaignId).map(f => f.campaignId))
  const active = source.some(f => f.relevantMarket === true && f.activeAd === true && recent(f.checkedAt,now,14))
  const points = {
    campaign: paid.size > 1 ? 40 : paid.size ? 25 : source.some(f => f.creatorCampaign === true) ? 10 : 0,
    audience: (categoryFit === true ? 15 : 0) + (source.some(f => f.formatMatch === true) ? 10 : 0),
    market: market === 'target' ? 15 : market === 'global' ? 8 : 0,
    active: active ? 10 : 0,
    freshness: lastMonth.length ? 10 : 0
  }
  const score = Object.values(points).reduce((sum,x)=>sum+x,0)
  const eligible = score >= threshold && categoryFit === true && companyConfirmed === true &&
    deal === 'paid_sponsorship' && paid.size > 0 && points.market > 0
  return {score,points,eligible,metaCoverage:source.some(f=>f.source==='meta' && f.relevantMarket === true)?'observed':'unknown'}
}

// The adapter has already resolved a unique company. Uncertain employment is a review case.
// Exact organization name here is only an extra guard for this synthetic fixture.
export function rankCandidates(people, brand, smallTeam=false) {
  const seen = new Set()
  const result=[]
  for (const p of people) {
    if (!p.id || !clean(brand) || !p.currentEmployerConfirmed || p.currentEmployerConfirmed !== true ||
        clean(p.organization?.name) !== clean(brand) || p.has_email !== true ||
        seen.has(p.id) || p.suppressed) continue
    const t=clean(p.title)
    if (/intern\b|recruit|sales|reseller/.test(t)) continue
    const role = /creator partnerships|influencer marketing|creator marketing/.test(t)?40:
      /brand partnerships|social media|integrated marketing/.test(t)?30:
      /regional partnerships|india marketing|apac brand/.test(t)?25:
      smallTeam && /founder|head of growth|head of marketing|cmo/.test(t)?10:0
    if (!role) continue
    seen.add(p.id)
    result.push({id:p.id, title:p.title, rank:role + (/\b(india|apac)\b/.test(t)?8:0)})
  }
  return result.sort((a,b)=>b.rank-a.rank || a.id.localeCompare(b.id))
}
