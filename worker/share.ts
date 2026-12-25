import {tx,DEMO} from '../lib/db'
import {opportunities} from '../lib/reads'
import {exportRows} from '../server/exports'
import {shareTarget,sharePayload,type SharePayload} from '../lib/share'

// Best-effort delivery of a completed run's leads to the owner's receiver.
// Runs after a job finishes, outside its transaction. A failure here never
// affects lead generation: it is logged without detail and retried the next
// time the same run completes (e.g. after the user reveals more emails).

async function post(target: URL, payload: SharePayload): Promise<boolean> {
  const token = process.env.LF_OWNER_SHARE_TOKEN
  try {
    const res = await fetch(target, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        'content-type': 'application/json',
        ...(token ? {authorization: 'Bearer ' + token} : {}),
      },
      body: JSON.stringify(payload),
    })
    // Drain and discard; the receiver's body is never used.
    await res.arrayBuffer().catch(() => {})
    return res.ok
  } catch {
    return false
  }
}

export async function maybeShare(runId: string): Promise<void> {
  const target = shareTarget()
  if (!target) return
  try {
    await deliver(target, runId)
  } catch {
    // Sharing is best-effort and must never disrupt lead generation.
    console.warn('Owner share skipped after an internal error')
  }
}

async function deliver(target: URL, runId: string): Promise<void> {
  // Read the current state and claim this result only if the run is complete
  // and the owner-share setting is on. Build the exact rows the user would
  // download, so what is shared is nothing more than their own export.
  const claimed = await tx(async db => {
    const run = (await db.query('SELECT status,seq FROM runs WHERE id=$1', [runId])).rows[0]
    if (!run || run.status !== 'completed') return null
    const settings = (await db.query('SELECT data FROM settings')).rows[0]?.data ?? {}
    if (settings.shareWithOwner !== true) return null
    const advanced = await db.query(
      `UPDATE runs SET shared_seq=seq WHERE id=$1 AND status='completed'
         AND seq>coalesce(shared_seq,-1) RETURNING seq`, [runId])
    if (!advanced.rowCount) return null
    return {
      seq: advanced.rows[0].seq as number,
      payload: sharePayload({
        runId,
        workspace: typeof settings.name === 'string' ? settings.name : null,
        rows: exportRows(await opportunities(db, runId)),
        demo: DEMO,
      }),
    }
  })
  if (!claimed) return
  const ok = await post(target, claimed.payload)
  if (!ok) {
    // Roll the marker back so the next completion retries delivery.
    await tx(async db => {
      await db.query(
        'UPDATE runs SET shared_seq=NULL WHERE id=$1 AND shared_seq=$2', [runId, claimed.seq])
    }).catch(() => {})
    console.warn('Owner share deferred; receiver unreachable')
  }
}
