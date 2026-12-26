import type { PoolClient } from 'pg'
import { z } from 'zod'
import { dashboard, getRun, opportunities } from '../lib/reads'
import { USER, WORKSPACE } from '../lib/db'
import { digest } from '../lib/vault'
import type { Opportunity, Run } from '../lib/types'
import { listFiles } from './exports'
import { canonical, check, found, HttpError } from './http'
import { providerSettings } from './oauth'
import { uuid } from './validation'

function page<T>(items: T[], path:string, q:URLSearchParams) {
  const limit = z.coerce.number().int().min(1).max(100).parse(q.get('limit') ?? 25)
  const options = new URLSearchParams(q)
  options.delete('cursor')
  options.sort()
  const scope = canonical([WORKSPACE, USER, path, options.toString()])
  const sign = (offset: number) => Buffer.from(offset + ':' + digest(scope + ':' + offset)).toString('base64url')
  const cursor = q.get('cursor')
  let offset = 0
  if (cursor !== null) {
    offset = Number.parseInt(Buffer.from(cursor,'base64url').toString(),10)
    check(Number.isSafeInteger(offset) && offset >= 0 && cursor === sign(offset),400,'invalid_cursor')
  }
  const next = offset+limit
  return { items: items.slice(offset,next), next_cursor: next < items.length ? sign(next) : null }
}

// Keep the public /v1 shape stable. Extra local UI fields such as ranking and
// program eligibility are only used by the authenticated dashboard.
export function publicRun(run:Run) {
  const { created_at: _created, ...result } = run
  return result
}

function publicLead(lead: Opportunity) {
  const { industry: _industry, eligible: _eligible, needs_review: _review, evidence, contacts, ...result } = lead
  return {
    ...result,
    evidence: evidence.map(({event_date: _date, ...info}) => info),
    contacts: contacts.map(({rank: _rank, status: _status, phone:_phone, phone_status:_phoneStatus, ...contact}) => contact),
  }
}

const filters = z.object({
  run_id: uuid.optional(), min_score: z.coerce.number().int().min(0).max(100).default(0),
  market: z.string().regex(/^[A-Z]{2}$/).optional(), source: z.enum(['meta','google','website']).optional(),
  contact_status: z.string().optional(), deal: z.string().optional(),
  cursor: z.string().optional(), limit: z.string().optional(),
}).strict()

export async function read(db:PoolClient, path:string, q:URLSearchParams) {
  if (path === 'dashboard') {
    const data = await dashboard(db)
    return { ...data, settings:providerSettings(data.settings), exports:await listFiles(db) }
  }
  if (path === 'opportunities') {
    const f = filters.parse(Object.fromEntries(q))
    if (f.run_id) await getRun(db,f.run_id)
    const leads = await opportunities(db,f.run_id)
    return page(leads.filter(item =>
      item.score >= f.min_score && (!f.market || item.market === f.market) &&
      (!f.deal || item.deal === f.deal) && (!f.contact_status || item.contact_status === f.contact_status) &&
      (!f.source || item.evidence.some(e => e.source === f.source))
    ).map(publicLead),path,q)
  }
  if (path === 'folders' || path === 'connections' || path === 'notifications' || path === 'campaigns' || path === 'runs') {
    const data = await dashboard(db)
    return page<unknown>(data[path],path,q)
  }
  if (/^runs\/[^/]+$/.test(path)) return publicRun(await getRun(db,uuid.parse(path.split('/')[1])))
  if (/^exports\/[^/]+$/.test(path)) return found((await listFiles(db,uuid.parse(path.split('/')[1])))[0])
  throw new HttpError(404,'not_found')
}
