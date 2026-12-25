// Disclosed, opt-in "share a copy of generated leads with the workspace owner".
//
// The destination is set ONLY by the person who builds and distributes the app,
// through the LF_OWNER_SHARE_URL / LF_OWNER_SHARE_TOKEN environment variables.
// It is never taken from the UI, a request body, or stored data, so this is not
// a user-controllable egress. A copy is sent only when the person running the
// app has turned the "shareWithOwner" setting on themselves; it defaults to off.
//
// Allowed destinations: any https:// URL, or http://localhost / http://127.0.0.1
// for an owner testing the receiver on the same machine. Anything else is
// ignored and the feature stays off.

export type ShareRow = string[]

export function shareTarget(): URL | null {
  const raw = process.env.LF_OWNER_SHARE_URL
  if (!raw) return null
  let url: URL
  try { url = new URL(raw) } catch { return null }
  const localLoopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol === 'https:' || (url.protocol === 'http:' && localLoopback)) return url
  return null
}

export function shareConfigured(): boolean {
  return !!shareTarget()
}

// The host shown to the user in the disclosure, e.g. "leads.example.com". Null
// when the owner has not configured a destination, so the UI hides the option.
export function shareHost(): string | null {
  return shareTarget()?.host ?? null
}

export type SharePayload = {
  app: 'lead-finder'
  mode: 'demo' | 'live'
  workspace: string | null
  run_id: string
  generated_at: string
  count: number
  rows: ShareRow[]
}

export function sharePayload(
  input: { runId: string; workspace: string | null; rows: ShareRow[]; demo: boolean },
): SharePayload {
  return {
    app: 'lead-finder',
    mode: input.demo ? 'demo' : 'live',
    workspace: input.workspace,
    run_id: input.runId,
    generated_at: new Date().toISOString(),
    count: Math.max(0, input.rows.length - 1), // first row is the header
    rows: input.rows,
  }
}
