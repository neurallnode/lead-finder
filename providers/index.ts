import type { Campaign, DiscoveryContext, Lead } from '../lib/types'
import {domainOf} from './web'
import { demoDiscover } from './demo'

export { apolloAuthorize, apolloToken, balance, search, enrich } from './apollo'
export { ProviderError } from './http'

export async function discover(c: Campaign, ctx: DiscoveryContext): Promise<Lead[]> {
  if (ctx.demo) return demoDiscover(c)
  // Explicit domains in a client search need no third-party discovery.
  // They carry no hiring or sponsorship evidence and cannot auto-reveal.
  const domains=c.companies.map(value=>domainOf(value.replace(/^https?:\/\//i,'').split('/')[0]))
  if(c.goal==='custom'&&domains.length&&domains.every(Boolean)){
    return [...new Set(domains)].slice(0,c.daily_brand_target).map(domain=>({
      brand:domain,domain,deal:'custom',market:null,industry:c.industry,business_summary:null,
      meta_coverage:'unknown',score:0,score_breakdown:{},eligible:false,evidence:[]
    }))
  }
  const { liveDiscover } = await import('./discovery')
  return liveDiscover(c,ctx)
}
