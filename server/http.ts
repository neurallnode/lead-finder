import { createHash, randomUUID } from 'node:crypto'
import { ZodError } from 'zod'

export class HttpError extends Error {
  constructor(public status: number, public code: string) {
    super(code)
  }
}

export function check(condition: unknown, status = 422, code = 'invalid_input'): asserts condition {
  if (!condition) throw new HttpError(status, code)
}

export function found<T>(row: T | undefined | null): T {
  check(row, 404, 'not_found')
  return row
}

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (!value || typeof value !== 'object') return JSON.stringify(value)
  return '{' + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}'
}

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

export function privateResponse(body: BodyInit | null, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, { status, headers: { ...PRIVATE_HEADERS, ...headers } })
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return privateResponse(status === 204 ? null : JSON.stringify(data), status, {
    'Content-Type': 'application/json',
    ...headers,
  })
}

const knownErrors = new Map<string, number>([
  ['not_found',404], ['conflict',409], ['invalid_input',422],
  ['missing_setup',409], ['spend_disabled',403], ['apollo_required',422],
])
export function report(error: unknown) {
  const request_id = randomUUID()
  let problem: HttpError
  if (error instanceof HttpError) problem = error
  else if (error instanceof ZodError) problem = new HttpError(422, 'invalid_input')
  else if (error instanceof Error && knownErrors.has(error.message)) {
    problem = new HttpError(knownErrors.get(error.message)!, error.message)
  }
  else {
    const sql = String((error as { code?: unknown })?.code)
    if (sql === '23505') problem = new HttpError(409, 'already_exists')
    else if (sql === '23503' || sql === '23514' || sql === '22P02') problem = new HttpError(422, 'invalid_input')
    else {
      const safeCode = /^[A-Z0-9]{5}$/.test(sql) ? sql : 'internal_error'
      console.error('Request failed', { request_id, code: safeCode })
      problem = new HttpError(500, 'internal_error')
    }
  }
  return json({ status: problem.status, code: problem.code, request_id }, problem.status, {
    'Content-Type': 'application/problem+json',
    ...(problem.status === 429 ? { 'Retry-After': '60' } : {}),
  })
}

// Only the loopback web app can issue browser requests. Never use a forwarded
// host as a source of authority for a request to a self-hosted installation.
export function guardHost(request: Request) {
  const host = request.headers.get('host')?.toLowerCase()
  check(host && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host), 403, 'invalid_host')
  const origin = request.headers.get('origin')
  if (origin || request.method === 'POST') {
    check(origin === 'http://' + host || origin === 'https://' + host, 403, 'invalid_origin')
  }
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'none' && site !== 'same-origin') {
    check(request.method === 'GET' && ['/v1/connections/apollo/callback','/v1/connections/apollo/mcp/callback'].includes(new URL(request.url).pathname), 403, 'cross_site')
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.body) return {}
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    bytes += chunk.value.length
    if (bytes > 65536) {
      await reader.cancel()
      throw new HttpError(413, 'input_too_large')
    }
    chunks.push(chunk.value)
  }
  if (!bytes) return {}
  check(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json', 415, 'json_required')
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch { /* Invalid JSON or non-object payloads share one error code. */ }
  throw new HttpError(400, 'invalid_json')
}
