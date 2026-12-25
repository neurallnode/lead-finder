import { createHash } from 'node:crypto'
import type { Campaign, DiscoveryContext } from '../lib/types'
import { ProviderError, record, records, requestJson, text, type Json } from './http'
import { topics } from './rules'
import { stripPersonal } from './web'

export type Query = {
  market: string; language: string; company: string; topic: string; keyword: string
}
const regions = new Intl.DisplayNames('en', { type: 'region',fallback:'none' })
const languages:Record<string,string> = {english:'en',hindi:'hi',hinglish:'en',german:'de',french:'fr',spanish:'es',portuguese:'pt',japanese:'ja',arabic:'ar'}
export const regionName = (market: string) => /^[A-Z]{2}$/.test(market) ? regions.of(market) : undefined

export function makeQueries(c: Campaign): Query[] {
  const queries = new Map<string,Query>()
  const companies = c.companies.length ? c.companies.map(x => stripPersonal(x.replace(/^https?:\/\/(?:www\.)?/i,'').split('/')[0])).filter(Boolean) : ['']
  for (const topic of topics(c)) {
    for (const market of c.markets) {
      for (const company of companies) {
        for (const lang of c.languages) {
          const language = languages[lang.toLowerCase()] || lang.toLowerCase().split('-')[0]
          if (!regionName(market) || !/^[a-z]{2,3}$/.test(language)) throw new ProviderError('invalid_config')
          const intent = c.goal === 'brand' ? stripPersonal(c.platform) + ' ("paid partnership" OR "sponsored by" OR "creator program")' :
            c.goal === 'jobs' ? '' : '("looking for" OR "seeking" OR "hiring" OR "partners")'
          const keyword = [company,topic,c.industry.toLowerCase() === topic.toLowerCase() ? '' : stripPersonal(c.industry), intent]
            .filter(Boolean).join(' ').replace(/\s+/g,' ').trim().slice(0,300)
          queries.set([language,market,keyword].join('|'),{market,language,company,topic,keyword})
          if (queries.size === 20) return [...queries.values()]
        }
      }
    }
  }
  if (!queries.size) throw new ProviderError('invalid_config')
  return [...queries.values()]
}

function checkStatus(code:number) {
  if (code === 40100) throw new ProviderError('google_auth_failed')
  if (code === 40200) throw new ProviderError('google_balance')
  if (code === 40202 || code === 40201) throw new ProviderError('google_rate_limit',60)
  if (code >= 40000 && code < 50000) throw new ProviderError('google_task_rejected')
  throw new ProviderError('google_unavailable')
}

async function postTask(ctx:DiscoveryContext, query:Query, url:string, headers:Headers, key:string) {
  // This call commits local budget use before dispatch. If the process stops
  // between dispatch and saving the returned ID, no subsequent worker resends.
  if (!await ctx.reserveQuery()) return null
  await ctx.saveTask(key,'dispatching')
  let saved = false
  try {
    const json = await requestJson(url + 'task_post', {
      method:'POST', headers, body: JSON.stringify([{
        language_code:query.language, location_name:regionName(query.market),
        keyword:query.keyword, depth:10, priority:1, tag:key,
      }]),
    },true)
    const task = record(records(json.tasks)[0])
    const status = Number(task.status_code ?? json.status_code)
    const id = text(task.id)
    if (!/^[a-f\d-]{16,64}$/i.test(id) || ![20100,20000].includes(status)) {
      if (status >= 40000 && status < 50000) {
        await ctx.saveTask(key,'rejected')
        saved = true
        checkStatus(status)
      }
      throw new ProviderError('uncertain')
    }
    await ctx.saveTask(key,id)
    saved = true
    await ctx.saveCost?.(id,Number(task.cost ?? json.cost ?? 0),status)
    return id
  } catch (e) {
    if (!saved && e instanceof ProviderError && ['needs_connection','forbidden','invalid_config','rate_limit'].includes(e.code)) {
      await ctx.saveTask(key,'rejected')
      throw new ProviderError('google_' + e.code,e.retryAfter)
    }
    if (!saved) throw new ProviderError('uncertain')
    throw e
  }
}

export async function googleResults(c:Campaign, ctx:DiscoveryContext, queries:Query[]) {
  if (!ctx.googleAuth || !/^[^:\r\n]+:[^\r\n]+$/.test(ctx.googleAuth)) throw new ProviderError('google_setup_required')
  const method = c.goal === 'jobs' ? 'jobs' : 'organic'
  const url = 'https://api.dataforseo.com/v3/serp/google/' + method + '/'
  const headers = new Headers({
    Authorization:'Basic ' + Buffer.from(ctx.googleAuth).toString('base64'),
    'Content-Type':'application/json',
  })
  const rows: {query:Query;item:Json}[] = []
  let pending = false
  let total = 0
  for (const query of queries) {
    const key = createHash('sha256').update(method + ':' + JSON.stringify(query)).digest('hex')
    const id = ctx.tasks[key]
    if (!id) {
      let newId: string | null
      try {
        newId = await postTask(ctx,query,url,headers,key)
      } catch (error) {
        // A shared daily cap may be reached halfway through a campaign.
        // Keep polling already-paid tasks instead of discarding their results.
        if (error instanceof ProviderError && error.code === 'google_query_cap' && (pending || total)) break
        throw error
      }
      if (!newId) break
      pending = true
      continue
    }
    if (id === 'rejected') throw new ProviderError('google_task_rejected')
    if (!/^[a-f\d-]{16,64}$/i.test(id)) throw new ProviderError('uncertain')
    const data = await requestJson(url + 'task_get/advanced/' + id, {headers})
    const task = records(data.tasks)[0]
    const status = Number(task?.status_code ?? data.status_code)
    if (status === 40601 || status === 40602 || status === 20100) {
      pending = true
      continue
    }
    if (status !== 20000) checkStatus(status)
    if (!task || !Array.isArray(task.result)) throw new ProviderError('google_invalid_result')
    total++
    for (const result of records(task.result)) {
      for (const item of records(result.items).slice(0,20)) {
        if (item.type === (method === 'jobs' ? 'google_jobs_item' : 'organic')) rows.push({ query, item })
      }
    }
  }
  if (pending) throw new ProviderError('waiting_results',20)
  if (!total) throw new ProviderError('google_query_cap')
  return rows
}
