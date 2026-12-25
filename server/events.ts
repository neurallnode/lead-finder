import { setTimeout as sleep } from 'node:timers/promises'
import { tx, WORKSPACE } from '../lib/db'
import { getRun } from '../lib/reads'
import type { Progress } from '../lib/types'
import { authenticate } from './auth'
import { check, privateResponse } from './http'

type Entry = { seq: string, progress: Progress }
async function entries(id: string, token: string, last: string | null) {
  return tx(async db => {
    await authenticate(db, token)
    const run = await getRun(db, id)
    const changes = last === null
      ? await db.query<Entry>('SELECT seq,progress FROM events WHERE workspace_id=$1 AND run_id=$2 ORDER BY seq DESC LIMIT 1', [WORKSPACE,id])
      : await db.query<Entry>('SELECT seq,progress FROM events WHERE workspace_id=$1 AND run_id=$2 AND seq>$3 ORDER BY seq LIMIT 100', [WORKSPACE,id,last])
    const rows = changes.rows
    if (last === null && !rows.length) rows.push({ seq:'0', progress: run.progress })
    return rows
  })
}

export async function stream(request: Request, token: string, id: string) {
  let cursor = request.headers.get('last-event-id')
  check(cursor === null || (/^\d{1,10}$/.test(cursor) && Number(cursor)<=2147483647), 400, 'invalid_event_id')
  let batch = await entries(id, token, cursor)
  const encoder = new TextEncoder()
  const abort = new AbortController()
  const stop = () => abort.abort()
  request.signal.addEventListener('abort',stop,{ once:true })
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (let iteration=0; !abort.signal.aborted && iteration<120; iteration++) {
          if (!batch.length && iteration%10===0) controller.enqueue(encoder.encode(': heartbeat\n\n'))
          for (const row of batch) {
            const { stage, brands, contacts, pending } = row.progress
            const data = JSON.stringify({ stage,brands,contacts,pending })
            cursor = String(row.seq)
            controller.enqueue(encoder.encode('id: ' + cursor + '\nevent: progress\ndata: ' + data + '\n\n'))
          }
          if (batch.length < 100) await sleep(1000,undefined,{ signal:abort.signal })
          batch = await entries(id, token, cursor)
        }
      } catch { /* A reconnect checks the active session and replays durable updates. */ }
      finally {
        request.signal.removeEventListener('abort',stop)
        if (!abort.signal.aborted) controller.close()
      }
    },
    cancel: stop,
  })
  return privateResponse(body,200,{ 'Content-Type':'text/event-stream; charset=utf-8', 'X-Accel-Buffering':'no' })
}
