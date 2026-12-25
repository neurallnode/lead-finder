import { providers } from '../lib/sources'
import { CronExpressionParser } from 'cron-parser'
import { z } from 'zod'
import { briefLimit } from '../lib/brief'

export const uuid = z.string().regex(/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i).toLowerCase()
const label = z.string().trim().min(1).max(120)
const tags = z.array(label).max(50)
const unique = (items: string[]) => new Set(items).size === items.length
const topics = tags.min(1).refine(unique)
const languages = z.array(z.string().trim().min(2).max(60)).min(1).max(20).refine(unique)
const markets = z.array(z.string().regex(/^[A-Z]{2}$/)).min(1).max(50).refine(unique)
const timezone = label.refine(zone => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch { return false }
})
const creditCap = z.number().int().min(0).max(1000000)
export const folder = z.object({ name: label, connection_id: uuid }).strict()
export const demoConnection = z.object({ label, credits: creditCap.default(1), provider:z.enum(providers).default('apollo') }).strict()
export const schedule = z.object({ enabled: z.boolean() }).strict()
export const file = z.object({ run_id: uuid, format: z.enum(['csv', 'xlsx']) }).strict()
export const profile = z.object({
  name: label, markets, languages, timezone, topics, spendEnabled: z.boolean(),
  shareWithOwner: z.boolean(),
}).partial().strict()
export const suppression = z.object({
  kind: z.enum(['domain','person','email']), value: z.string().trim().min(1).max(320),
}).strict().refine(v =>
  v.kind === 'domain' ? /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v.value)
    : v.kind === 'email' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.value) : true)

export const campaign = z.object({
  name: label.default('Saved search'), folder_id: uuid.nullable(), goal: z.enum(['brand','jobs','custom']).default('brand'),
  companies: tags.default([]), roles: tags.default([]), description: z.string().trim().max(briefLimit).default(''),
  industry: z.string().trim().max(180).default(''), topics, markets, languages: languages.default(['en']),
  allow_global_eligible: z.boolean(), platform: z.string().trim().max(120), deal: label,
  schedule: label.regex(/^\S+(\s+\S+){4}$/), timezone, scheduled: z.boolean().default(false),
  contact_source: z.enum(providers), allow_paid_search:z.boolean().default(false), daily_brand_target: z.number().int().min(1).max(500).default(50),
  auto_reveal_score: z.number().int().min(0).max(100), primary_per_brand: z.number().int().min(1).max(100),
  backup_per_brand: z.number().int().min(0).max(100), auto_reveal: z.boolean(),
  max_credits_per_run: creditCap, on_zero_credits: z.literal('wait'),
}).strict().refine(c => {
  if (c.goal === 'brand' && !c.platform) return false
  try {
    CronExpressionParser.parse(c.schedule, { tz:c.timezone }).next()
    return true
  } catch { return false }
})

export const revealInput = z.object({
  mode: z.enum(['first','selected','all_eligible']),
  max_credits: creditCap.min(1),
  apollo_person_ids: z.array(z.string().min(1).max(2048)).min(1).max(500).refine(unique).optional(),
}).strict().refine(data => (data.mode === 'selected') === !!data.apollo_person_ids)
