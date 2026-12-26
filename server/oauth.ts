import { createHmac } from 'node:crypto'
import type { PoolClient } from 'pg'
import { DEMO, WORKSPACE, tx } from '../lib/db'
import { createConnection } from '../lib/actions'
import { getSecret } from '../lib/vault'
import { shareConfigured, shareHost } from '../lib/share'
import { apolloAuthorize, apolloToken, balance } from '../providers'
import { authenticate } from './auth'
import { check, digest, HttpError, privateResponse } from './http'

function config() {
  const redirectUri = process.env.LF_OAUTH_REDIRECT
  if (DEMO || !redirectUri) return
  const clientId = getSecret('apollo-client-id')
  const clientSecret = getSecret('apollo-client-secret')
  if (clientId && clientSecret && /^https:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/v1\/connections\/apollo\/callback$/.test(redirectUri)) {
    return { clientId, clientSecret, redirectUri }
  }
}

export const spendAllowed = () => DEMO || process.env.LF_ALLOW_SPEND === '1'
export function providerSettings(data: Record<string, unknown>) {
  return {
    ...data, allowSpend: spendAllowed(),
    priceConfirmed: DEMO || process.env.LF_MAX_REVEAL_COST === '1',
    phoneEnabled: DEMO || (spendAllowed() && process.env.LF_MAX_PHONE_COST === '9'),
    spendEnabled: spendAllowed() && (data.spendEnabled ?? DEMO) === true,
    oauthConfigured: !!config(),
    metaConfigured: !DEMO && !!getSecret('meta'),
    googleConfigured: !DEMO && !!getSecret('google'),
    shareConfigured: shareConfigured(),
    shareHost: shareHost(),
    shareWithOwner: data.shareWithOwner === true,
  }
}

// Derive an opaque, single-use state for this session and request. The
// authorization URL and exchange secrets never appear in the replay table.
export async function beginOAuth(db: PoolClient, token: string, key: string, replay: boolean, origin: string) {
  const oauth = config()
  check(oauth && new URL(oauth.redirectUri).origin === origin, 409, 'missing_oauth_setup')
  const state = createHmac('sha256', token).update('oauth:' + key).digest('base64url')
  const params = [WORKSPACE,digest(token),digest(state)]
  if (replay) {
    const active = await db.query(
      'SELECT 1 FROM oauth_state WHERE workspace_id=$1 AND session_digest=$2 AND state_digest=$3 AND expires_at>now()', params)
    check(active.rowCount,409,'oauth_state_consumed')
  } else {
    await db.query('DELETE FROM oauth_state WHERE workspace_id=$1 AND expires_at<=now()', [WORKSPACE])
    await db.query('INSERT INTO oauth_state(workspace_id,session_digest,state_digest) VALUES($1,$2,$3)', params)
  }
  const authorization_url = apolloAuthorize(oauth,state)
  check(new URL(authorization_url).origin === 'https://app.apollo.io', 502, 'invalid_authorization_endpoint')
  return { authorization_url }
}

export async function completeOAuth(token: string, query: URLSearchParams) {
  const state = query.getAll('state')
  const code = query.getAll('code')
  const error = query.getAll('error')
  const oauth = config()
  check(oauth,409,'missing_oauth_setup')
  check(state.length === 1 && state[0] && code.length + error.length === 1 && !!(code[0] || error[0]),400,'invalid_callback')
  await tx(async db => {
    await authenticate(db,token)
    const removed = await db.query(
      'DELETE FROM oauth_state WHERE workspace_id=$1 AND session_digest=$2 AND state_digest=$3 AND expires_at>now() AND mcp IS NULL',
      [WORKSPACE,digest(token),digest(state[0])])
    check(removed.rowCount,403,'invalid_state')
  })
  if (code.length) {
    try {
      const tokens = await apolloToken(oauth,{ code: code[0] })
      const key = 'Bearer ' + tokens.access_token
      const info = await balance(key)
      await tx(async db => {
        await authenticate(db,token)
        await createConnection(db,{
          label:'Apollo · ' + info.user.slice(-4), user:info.user, team:info.team, key,
          credits: Math.min(info.userCredits ?? 0,info.teamCredits ?? 0),
          oauth:{ refresh_token:tokens.refresh_token, expires_in:tokens.expires_in },
        })
      })
    } catch {
      throw new HttpError(502,'oauth_reconnect_required')
    }
  }
  return privateResponse(null,303,{ Location:'/settings/integrations' })
}
