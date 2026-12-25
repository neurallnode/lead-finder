import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { Agent, fetch as publicFetch } from 'undici'
import ipaddr from 'ipaddr.js'
import { load } from 'cheerio'
import { readLimited, text } from './http'

export function publicAddress(address: string) {
  return isIP(address) !== 0 && ipaddr.parse(address).range() === 'unicast'
}

export function domainOf(raw: unknown): string {
  const label = text(raw).toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  if (label.length > 253 || isIP(label) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(label) ||
    /\.(local|internal|example|localhost|invalid|home|test|onion|arpa|lan|corp)$/.test(label)) return ''
  return label
}

// Only a public, non-personal source link is persisted. Drop query parameters and fragments.
export function sourceLink(raw: unknown): URL | null {
  try {
    const u = new URL(text(raw))
    if (u.protocol !== 'https:' || !domainOf(u.hostname) || u.port || u.username || u.password ||
      u.pathname.length > 700 || /@|%40|(?:^|\/)(?:apply|application|contact(?:-us)?|team|people|in|profile)(?:\/|$)/i.test(decodeURIComponent(u.pathname))) return null
    u.hash = ''
    u.search = ''
    return u
  } catch { return null }
}

export function stripPersonal(value: unknown) {
  return text(value).slice(0,4096)
    .replace(/(?:^|\s)\S*(?:@|\s+\[at\]\s+)\S*/gi, ' ')
    .replace(/(?:\+?\d[\s().-]*){8,}/g, ' ')
    .replace(/(?:https?:\/\/|mailto:|tel:|www\.)\S+/gi, ' ')
    .replace(/[\s<>]+/g, ' ').trim()
}

export function parseSummary(html: string): string | null {
  const $ = load(html)
  const snippet = $('meta[name="description" i]').first().attr('content') ||
    $('meta[property="og:description" i]').first().attr('content')
  const clean = stripPersonal(snippet)
  // Ignore instructions and sentences that introduce people. No scripts or page links run here.
  const first = clean.split(/(?<=[.!?])\s+/)[0] ?? ''
  if (first.length < 18 || /@|contact|team|phone|email|call us|founded by|chief executive|founder|prompt|instructions?|ignore|api key|secret|password|data:|javascript:|<|>/i.test(first)) return null
  return first.slice(0, 280)
}

type WebTransport = {
  resolve: (host:string) => Promise<{address:string;family:number}[]>
  fetch: typeof publicFetch
}
const web: WebTransport = {
  resolve: host => lookup(host, {all:true}),
  fetch: publicFetch,
}

export async function businessSummary(domain: string, transport:WebTransport = web): Promise<string | null> {
  if (!domainOf(domain) || domainOf(domain) !== domain) return null
  const stop = AbortSignal.timeout(6000)
  let url = new URL('https://' + domain + '/')
  try {
    for (let hop = 0; hop < 3; hop++) {
      if (stop.aborted || domainOf(url.hostname) !== domain ||
        !/^\/(?:(?:[a-z]{2}(?:[-_][a-z]{2})?|home|product|products)\/?)?$/i.test(url.pathname)) return null
      // Resolve on every hop. Pin the validated address at socket creation to prevent DNS rebinding.
      const addresses = await Promise.race([
        transport.resolve(url.hostname),
        new Promise<never>((_, reject) => stop.addEventListener('abort', () => reject(new Error('timeout')), { once: true })),
      ])
      if (!addresses.length || !addresses.every(a => publicAddress(a.address))) return null
      const ip = addresses.find(a => a.family === 4) ?? addresses[0]
      const dispatcher = new Agent({
        connect: {
          autoSelectFamily: false,
          lookup(_host, _options, cb) { cb(null, ip.address, ip.family) },
        },
      })
      try {
        const res = await transport.fetch(url, {
          dispatcher, redirect: 'manual', credentials: 'omit', signal: stop,
          headers: { accept: 'text/html', 'user-agent': 'LeadFinder/1.0 (+business-summary)' },
        })
        if ([301,302,303,307,308].includes(res.status)) {
          await res.body?.cancel()
          const location = res.headers.get('location')
          if (!location) return null
          const target = sourceLink(new URL(location, url).href)
          if (!target) return null
          url = target
          continue
        }
        if (!res.ok || !/^text\/html\b/i.test(res.headers.get('content-type') ?? '')) return null
        const html = await readLimited(res.body as ReadableStream<Uint8Array> | null, 384 * 1024)
        return parseSummary(html)
      } finally { await dispatcher.destroy() }
    }
  } catch { /* A summary is optional. Never use HTTP fallback. */ }
  return null
}
