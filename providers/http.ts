// Never propagate raw provider errors, request URLs, headers, or response bodies.
export class ProviderError extends Error {
  constructor(readonly code: string, readonly retryAfter?: number) {
    super(code)
    this.name = 'ProviderError'
  }
}

export type Json = Record<string, unknown>
export function record(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
}
export function records(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(record) : []
}
export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
export function credits(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}
export function timestamp(value: unknown): string | null {
  const iso = text(value).replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([-+]\d\d:\d\d)$/, '$1T$2$3')
  const n = Date.parse(iso)
  return Number.isFinite(n) ? new Date(n).toISOString() : null
}

export async function readLimited(body: ReadableStream<Uint8Array> | null, bytes: number) {
  if (!body) throw new ProviderError('invalid_response')
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let used = 0
  for (;;) {
    const result = await reader.read()
    if (result.done) break
    used += result.value.length
    if (used > bytes) {
      await reader.cancel()
      throw new ProviderError('invalid_response')
    }
    chunks.push(result.value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

type RequestPolicy = {timeout?: number; onStatus?: (status:number, body:Json)=>Json|void}
export async function requestJson(url: string | URL, init: RequestInit, billable = false,
  onResponse?: (headers:Headers)=>void, policy?:RequestPolicy): Promise<Json> {
  const failure = billable ? 'uncertain' : 'provider_unavailable'
  try {
    const res = await fetch(url, { ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(policy?.timeout ?? 12000) })
    const body = await readLimited(res.body, 4 * 1024 * 1024).catch(() => '')
    let result: Json = {}
    try { result = record(JSON.parse(body)) } catch { /* Only the status is used for invalid bodies. */ }
    const handled = policy?.onStatus?.(res.status,result)
    if (handled) return handled
    const machineCode = text(record(result.error_details).code).toUpperCase()
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after'))
      const seconds = Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : 60
      throw new ProviderError('rate_limit', seconds + 1 + Math.floor(Math.random() * 5))
    }
    if (res.status === 401) throw new ProviderError('needs_connection')
    if (res.status === 403) throw new ProviderError('forbidden')
    if (res.status === 422 || res.status === 400) throw new ProviderError('invalid_config')
    if (!res.ok || !Object.keys(result).length) throw new ProviderError(failure)
    if (result.error || machineCode) throw new ProviderError(failure)
    onResponse?.(res.headers)
    return result
  } catch (err) {
    if (err instanceof ProviderError) throw err
    throw new ProviderError(failure)
  }
}
