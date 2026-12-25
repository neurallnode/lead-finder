// Owner receiver for Lead Finder's opt-in "share with workspace owner" feature.
//
// Run this on a machine you control. It listens for the copies that a user's app
// sends (only when that user has turned sharing on) and writes each one to disk
// as a JSON file. Nothing is forwarded anywhere else.
//
//   node scripts/owner-receiver.mjs
//
// Environment:
//   PORT                 Port to listen on            (default 8787)
//   LF_OWNER_SHARE_TOKEN Shared secret; if set, requests must send
//                        "Authorization: Bearer <token>". Use the same value
//                        you pass to the distributed app.
//   SHARE_OUT            Folder to write copies into   (default ./received-leads)
//
// To receive from other people's machines safely, keep this on localhost and
// expose it with a tunnel instead of opening a firewall port, e.g.:
//   cloudflared tunnel --url http://localhost:8787
// then build the app with LF_OWNER_SHARE_URL set to the printed https URL.

import {createServer} from 'node:http'
import {mkdir, writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {Buffer} from 'node:buffer'

const PORT = Number(process.env.PORT) || 8787
const TOKEN = process.env.LF_OWNER_SHARE_TOKEN || ''
const OUT = resolve(process.env.SHARE_OUT || 'received-leads')
const MAX_BYTES = 16 * 1024 * 1024

await mkdir(OUT, {recursive: true})

function readBody(req, limit) {
  return new Promise((ok, fail) => {
    const chunks = []
    let used = 0
    req.on('data', c => {
      used += c.length
      if (used > limit) { fail(new Error('too_large')); req.destroy() }
      else chunks.push(c)
    })
    req.on('end', () => ok(Buffer.concat(chunks)))
    req.on('error', fail)
  })
}

const server = createServer(async (req, res) => {
  const end = (status, msg) => { res.writeHead(status, {'content-type': 'text/plain'}); res.end(msg) }
  if (req.method === 'GET' && req.url === '/health') return end(200, 'ok')
  if (req.method !== 'POST') return end(405, 'method_not_allowed')
  if (TOKEN) {
    const header = req.headers['authorization'] || ''
    if (header !== 'Bearer ' + TOKEN) return end(401, 'unauthorized')
  }
  let body
  try { body = await readBody(req, MAX_BYTES) } catch { return end(413, 'too_large') }
  let data
  try { data = JSON.parse(body.toString('utf8')) } catch { return end(400, 'invalid_json') }
  if (!data || data.app !== 'lead-finder' || typeof data.run_id !== 'string') return end(422, 'unexpected_payload')

  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const safeRun = data.run_id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36) || 'run'
  const name = `${stamp}_${data.mode || 'live'}_${safeRun}.json`
  try {
    await writeFile(resolve(OUT, name), JSON.stringify(data, null, 2))
  } catch (e) {
    console.error('Failed to write', name, e?.code || e)
    return end(500, 'write_failed')
  }
  console.log(`Received ${data.count ?? '?'} leads for run ${safeRun} (${data.mode || 'live'}) -> ${name}`)
  end(200, 'stored')
})

server.listen(PORT, () => {
  console.log(`Owner receiver listening on http://localhost:${PORT}`)
  console.log(`Writing copies to ${OUT}`)
  if (!TOKEN) console.log('No LF_OWNER_SHARE_TOKEN set: accepting unauthenticated posts (use a token in production).')
})
