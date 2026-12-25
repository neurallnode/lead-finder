import { randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import { DEMO, USER, WORKSPACE, tx } from '../lib/db'
import { check, digest, json } from './http'

const cookieName = '__Host-lf_session'
export const makeToken = () => randomBytes(32).toString('base64url')

export function sessionToken(request: Request) {
  const token = request.headers.get('cookie')?.split(/;\s*/).find(row => row.startsWith(cookieName + '='))?.split('=')[1]
  return token && /^[\w-]{43}$/.test(token) ? token : ''
}

function sessionInfo(token: string) {
  const csrf = digest('csrf:' + token)
  const cookie = cookieName + '=' + token + '; HttpOnly; Path=/; Secure; SameSite=Lax; Max-Age=28800'
  return json({ csrf, mode: DEMO ? 'demo' : 'live' }, 200, { 'Set-Cookie': cookie })
}

export function verifyMutation(request: Request, token: string) {
  const csrf = request.headers.get('x-csrf-token')
  check(token && csrf === digest('csrf:' + token), 403, 'csrf_failed')
  const key = request.headers.get('idempotency-key')
  check(key && /^[\x21-\x7e]{16,128}$/.test(key), 400, 'idempotency_key_required')
  return key
}

async function valid(db: PoolClient, token: string) {
  if (!token) return false
  const { rowCount } = await db.query(
    `SELECT 1 FROM sessions s JOIN members m USING(workspace_id,user_id)
     WHERE s.workspace_id=$1 AND s.user_id=$2 AND s.digest=$3
       AND s.demo=$4 AND s.expires_at > now() AND m.member_role='owner'`,
    [WORKSPACE, USER, digest(token), DEMO])
  return rowCount === 1
}

export async function authenticate(db: PoolClient, token: string) {
  check(await valid(db, token), 401, 'session_expired')
}

// The loopback app has one local workspace and no password prompt.
// Never accept a caller-chosen token when creating a new browser session.
export async function session(token: string) {
  return tx(async db => {
    if (await valid(db,token)) return sessionInfo(token)
    const fresh = makeToken()
    await db.query('DELETE FROM sessions WHERE expires_at<=now()')
    await db.query('INSERT INTO sessions(workspace_id,user_id,digest,demo) VALUES($1,$2,$3,$4)', [WORKSPACE,USER,digest(fresh),DEMO])
    return sessionInfo(fresh)
  })
}
