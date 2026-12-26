import type { Campaign, Dashboard, Opportunity } from './types'

// Only group direct-domain client searches. Hiring and brand searches need
// their own evidence checks, and a saved company list may contain exclusions.
export function apolloBatch(d: Dashboard, rows: Opportunity[], focus?: Opportunity): Omit<Campaign,'id'> | undefined {
  const accounts = d.connections.filter(a => a.provider === 'apollo' && a.status === 'active')
  if (accounts.length !== 1) return
  const folders = d.folders.filter(f => f.connection_id === accounts[0].id)
  if (folders.length !== 1) return
  const campaigns = new Map(d.campaigns.map(c => [c.id,c]))
  const sources = new Map(d.runs.map(r => [r.id,campaigns.get(r.campaign_id)]))
  const eligible = (o: Opportunity) => {
    const c = sources.get(o.run_id)
    return c && !c.folder_id && c.goal === 'custom' && o.contact_status === 'companies_only' &&
      !o.needs_review && !o.contacts.length && o.domain.length <= 120 && c.companies.includes(o.domain)
  }
  const first = focus ?? rows.find(eligible)
  if (!first || !eligible(first)) return
  const source = sources.get(first.run_id)!
  const intent = (c: Campaign) => JSON.stringify([c.description.trim() || c.id,c.roles,c.topics,c.markets,c.languages])
  const key = intent(source)
  const domains = new Set<string>()
  const industries = new Set<string>()
  for (const o of [first,...rows]) {
    const c = sources.get(o.run_id)
    if (!c || !eligible(o) || intent(c) !== key) continue
    domains.add(o.domain)
    if (c.industry) industries.add(c.industry)
    if (domains.size === 50) break
  }
  const {id: _id,...input} = source
  return {
    ...input, name: ('Apollo · ' + (source.description || source.name)).slice(0,120),
    companies: [...domains], industry: [...industries].join(', ').slice(0,180),
    daily_brand_target: domains.size, folder_id: folders[0].id, contact_source: 'apollo',
    scheduled: false, allow_paid_search: false, auto_reveal: false, max_credits_per_run: 0,
  }
}
