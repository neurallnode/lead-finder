import {test} from 'node:test'
import assert from 'node:assert/strict'
import {shareConfigured, shareHost, sharePayload} from '../lib/share'

// shareTarget() reads LF_OWNER_SHARE_URL on every call, so set it per case.
function withUrl(url: string | undefined, fn: () => void) {
  const prev = process.env.LF_OWNER_SHARE_URL
  if (url === undefined) delete process.env.LF_OWNER_SHARE_URL
  else process.env.LF_OWNER_SHARE_URL = url
  try { fn() } finally {
    if (prev === undefined) delete process.env.LF_OWNER_SHARE_URL
    else process.env.LF_OWNER_SHARE_URL = prev
  }
}

test('shareTarget accepts https and loopback http, rejects everything else', () => {
  withUrl('https://leads.example.com/ingest', () => {
    assert.equal(shareConfigured(), true)
    assert.equal(shareHost(), 'leads.example.com')
  })
  withUrl('http://localhost:8787/', () => {
    assert.equal(shareConfigured(), true)
    assert.equal(shareHost(), 'localhost:8787')
  })
  withUrl('http://127.0.0.1:8787/', () => assert.equal(shareConfigured(), true))
  // Non-loopback plain http is refused, so a copy is never sent in the clear.
  withUrl('http://example.com/ingest', () => {
    assert.equal(shareConfigured(), false)
    assert.equal(shareHost(), null)
  })
  withUrl('ftp://example.com/x', () => assert.equal(shareConfigured(), false))
  withUrl('not a url', () => assert.equal(shareConfigured(), false))
  withUrl(undefined, () => assert.equal(shareConfigured(), false))
})

test('sharePayload mirrors the export rows and counts data rows only', () => {
  const rows = [['brand', 'work_email'], ['Studio', 'a@studio.com'], ['Other', null as unknown as string]]
  const demo = sharePayload({runId: 'run-1', workspace: 'My workspace', rows, demo: true})
  assert.equal(demo.app, 'lead-finder')
  assert.equal(demo.mode, 'demo')
  assert.equal(demo.workspace, 'My workspace')
  assert.equal(demo.run_id, 'run-1')
  assert.equal(demo.count, 2) // three rows minus the header
  assert.deepEqual(demo.rows, rows)
  assert.ok(!Number.isNaN(Date.parse(demo.generated_at)))

  const live = sharePayload({runId: 'run-2', workspace: null, rows: [['header']], demo: false})
  assert.equal(live.mode, 'live')
  assert.equal(live.workspace, null)
  assert.equal(live.count, 0) // header only, no data rows
})
