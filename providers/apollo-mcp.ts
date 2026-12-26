import type { Campaign, Contact, Lead } from '../lib/types'
import { searchPeople } from './apollo'
import { ProviderError, readLimited, record, records, text, type Json } from './http'

const endpoint = 'https://mcp.apollo.io/mcp'
const maxBytes = 4 * 1024 * 1024
const invalid = () => new ProviderError('invalid_response')

function parseJson(raw:string) {
  try { return record(JSON.parse(raw)) } catch { throw invalid() }
}

// A server can leave the SSE stream open after the response. Stop at our
// matching JSON-RPC id, ignoring progress events and comments.
async function readReply(response:Response,id:number): Promise<Json> {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    return parseJson(await readLimited(response.body,maxBytes))
  }
  if (!response.body) throw invalid()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '', bytes = 0
  try {
    for (;;) {
      const {done,value} = await reader.read()
      bytes += value?.length ?? 0
      if (bytes > maxBytes) throw invalid()
      buffer += decoder.decode(value,{stream:!done})
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = done ? '' : frames.pop()!
      for (const frame of frames) {
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n')
        if (!data) continue
        const msg = parseJson(data)
        if (msg.id === id) return msg
      }
      if (done) throw invalid()
    }
  } finally { await reader.cancel().catch(()=>{}) }
}

function toolError(raw:string): never {
  if (/rate.?limit|too many requests|\b429\b/i.test(raw)) throw new ProviderError('rate_limit',60)
  if (/forbidden|not authorized|unauthori[sz]ed|permission|access denied|requires a paid|scope|expired token|\b40[13]\b/i.test(raw)) {
    throw new ProviderError('mcp_access_denied')
  }
  throw invalid()
}

function session(accessToken:string) {
  if (!accessToken.trim() || /[\r\n]/.test(accessToken)) throw new ProviderError('mcp_access_denied')
  const headers:Record<string,string> = {
    'content-type':'application/json',accept:'application/json, text/event-stream',
    authorization:'Bearer '+accessToken,
  }
  let sequence = 0
  // Bound the whole search to the worker lease, including tool discovery.
  const deadline = AbortSignal.timeout(45000)
  async function rpc(method:string,params:Json,notify=false):Promise<Json> {
    const id = ++sequence
    try {
      const response = await fetch(endpoint,{
        method:'POST', redirect:'error', cache:'no-store', headers:{...headers},
        signal:AbortSignal.any([deadline,AbortSignal.timeout(15000)]),
        body:JSON.stringify({jsonrpc:'2.0',id:notify?undefined:id,method,params}),
      })
      if (!response.ok || notify) await response.body?.cancel().catch(()=>{})
      if (response.status===401 || response.status===403) throw new ProviderError('mcp_access_denied')
      if (response.status===429) {
        const wait = Number(response.headers.get('retry-after'))
        throw new ProviderError('rate_limit',Number.isFinite(wait) && wait>0 ? Math.ceil(wait) : 60)
      }
      if (!response.ok) throw response.status>=500 ? new ProviderError('provider_unavailable') : invalid()
      if (notify) return {}
      const reply = await readReply(response,id)
      if (reply.id!==id) throw invalid()
      if (reply.error) toolError(JSON.stringify(reply.error))
      const result = record(reply.result)
      if (result.isError) toolError(records(result.content).map(c=>text(c.text)).join(' '))
      if (method==='initialize') {
        const sessionId = response.headers.get('mcp-session-id')
        if (sessionId) headers['mcp-session-id']=sessionId
        const version = text(result.protocolVersion)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(version)) throw invalid()
        headers['mcp-protocol-version']=version
      }
      return result
    } catch (error) {
      if (error instanceof ProviderError) throw error
      throw new ProviderError('provider_unavailable')
    }
  }
  return rpc
}

async function initialize(accessToken:string) {
  const rpc = session(accessToken)
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'lead-finder-local',version:'1.0.0'}})
  await rpc('notifications/initialized',{},true)
  let cursor = ''
  for (let i=0;i<10;i++) {
    const result = await rpc('tools/list',cursor?{cursor}:{})
    if (!Array.isArray(result.tools)) throw invalid()
    const tool = records(result.tools).find(t=>/^(apollo_)?mixed_people_api_search$/.test(text(t.name)))
    if (tool) {
      const fields = record(record(tool.inputSchema).properties)
      const arrayKey = (name:string) => [name,name+'[]'].find(k=>Object.hasOwn(fields,k))
      const domain = arrayKey('q_organization_domains_list')
      if (!domain) throw invalid()
      return {rpc, name:text(tool.name), fields, domain, titles:arrayKey('person_titles'), emails:arrayKey('contact_email_status')}
    }
    cursor = text(result.nextCursor)
    if (!cursor) break
  }
  throw new ProviderError('mcp_access_denied')
}

function profiles(result:Json):Json {
  const blocks = [record(result.structuredContent)]
  for (const item of records(result.content)) {
    const raw = text(item.text)
    if (item.type==='text' && raw.startsWith('{')) blocks.push(parseJson(raw))
  }
  for (const block of blocks) {
    for (const body of [block,record(block.data),record(block.results)]) {
      if (body.error) toolError(JSON.stringify(body.error))
      if (Array.isArray(body.people)) return body
    }
  }
  toolError(records(result.content).map(c=>text(c.text)).join(' '))
}

export async function searchMcp(c:Campaign,lead:Lead,accessToken:string):Promise<Contact[]> {
  let tool: Awaited<ReturnType<typeof initialize>> | undefined
  return searchPeople(c,lead,false,'mcp',async (terms,similar,page,pageSize)=>{
    tool ??= await initialize(accessToken)
    const {fields} = tool
    if (page>1 && !fields.page) return null
    if (similar && !(tool.titles && fields.include_similar_titles)) return null
    const args:Json = {[tool.domain]:[lead.domain]}
    if (tool.titles) args[tool.titles] = terms
    if (tool.emails) args[tool.emails] = ['verified']
    if (tool.titles && fields.include_similar_titles) args.include_similar_titles = similar
    if (fields.page) args.page = page
    if (fields.per_page) args.per_page = pageSize
    return profiles(await tool.rpc('tools/call',{name:tool.name,arguments:args}))
  })
}
