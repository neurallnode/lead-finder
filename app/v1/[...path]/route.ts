import { verifyKey } from '../../../server/keys'
import { interpret } from '../../../server/interpret'
import { tx } from '../../../lib/db'
import { authenticate, session, sessionToken, verifyMutation } from '../../../server/auth'
import { stream } from '../../../server/events'
import { authorizeDownload, listFiles, spreadsheet } from '../../../server/exports'
import { check, found, guardHost, json, readBody, report } from '../../../server/http'
import { mutation } from '../../../server/mutations'
import { completeOAuth } from '../../../server/oauth'
import { beginMcp, completeMcp } from '../../../server/mcp'
import { read } from '../../../server/queries'
import { uuid } from '../../../server/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(request:Request) {
  guardHost(request)
  const {pathname,searchParams} = new URL(request.url)
  const path = pathname.slice('/v1/'.length).toLowerCase()
  const token = sessionToken(request)

  if (request.method === 'POST') {
    const key = verifyMutation(request,token)
    const body = await readBody(request)
    if (/^connections\/[^/]+\/mcp$/.test(path)) {
      return beginMcp(token,key,request.headers.get('origin')!,path.split('/')[1],body)
    }
    if (path === 'interpret') {
      await tx(db => authenticate(db,token))
      return json(await interpret(body))
    }
    // Credential checks only read the selected service's balance. Never hold
    // the workspace transaction lock across an external HTTP request.
    if (path==='connections/key') await tx(db=>authenticate(db,token))
    const grant=path==='connections/key'?await verifyKey(body):undefined
    return tx(async db => {
      await authenticate(db,token)
      return mutation(db,path,body,token,key,request.headers.get('origin')!,grant)
    })
  }
  if (path === 'session') return session(token)
  if (path === 'connections/apollo/mcp/callback') return completeMcp(token,searchParams,request.headers.get('host'))
  if (path === 'connections/apollo/callback') return completeOAuth(token,searchParams)
  if (/^runs\/[^/]+\/events$/.test(path)) return stream(request,token,uuid.parse(path.split('/')[1]))
  if (/^exports\/[^/]+$/.test(path) && searchParams.get('download') === 'true') {
    const id = uuid.parse(path.split('/')[1])
    const input = await tx(async db => {
      await authenticate(db,token)
      return authorizeDownload(db,id)
    })
    const response = await spreadsheet(input)
    // Building a large workbook can take seconds. Recheck access once more
    // after rendering, in case of a concurrent exclusion or session expiry.
    await tx(async db => {
      await authenticate(db,token)
      check(found((await listFiles(db,id))[0]).status === 'ready',410,'export_unavailable')
    })
    return response
  }
  return tx(async db => {
    await authenticate(db,token)
    return json(await read(db,path,searchParams))
  })
}

export async function GET(request: Request) {
  try {
    return await handle(request)
  } catch (error) {
    return report(error)
  }
}

export const POST = GET
