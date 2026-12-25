// Executable specification. No network, tokens, persistent storage or clock.
// This whole instance is trusted worker state. Never expose it to a browser.
import assert from 'node:assert/strict'

const key = (...parts) => JSON.stringify(parts)
const validId = x => typeof x === 'string' && x.length > 0
const units = x => Number.isSafeInteger(x) && x >= 0
const states = new Set(['active', 'trial_expired', 'needs_connection', 'rate_limited'])

export class Scheduler {
  #folders = new Map()
  #actors = new Map()
  #teams = new Map()
  #jobs = new Map()
  #people = new Map()
  #tickets = new Map()
  #previous = new Map()
  #notices = []
  #cursor = 0

  // The caller supplies IDs resolved from authenticated, approved grants.
  // One folder represents one campaign budget window for this simulation.
  register({ workspace, folder, connection, team, user, budget }) {
    assert([workspace, folder, connection, team, user].every(validId))
    assert(units(budget) && !this.#folders.has(folder), 'Invalid budget or duplicate folder')
    const actor = this.#actors.get(connection) ?? { workspace, connection, team, user, state: 'active' }
    assert(actor.workspace === workspace && actor.team === team && actor.user === user,
      'Cannot rebind a connection')
    this.#actors.set(connection, actor)
    if (!this.#teams.has(team)) this.#teams.set(team, { revision: -1, holds: 0 })
    this.#folders.set(folder, { actor, folder, budget, held: 0, queue: [] })
  }

  // Only a trusted grant refresh or authorization event may reactivate access.
  access(connection, state) {
    assert(states.has(state) && this.#actors.has(connection))
    this.#actors.get(connection).state = state
  }

  // Normalized, reconciled snapshots only. Unknown balances are null.
  // User balances already respect the applicable cap. They are never added
  // to the team's allowance. A newer snapshot must include all prior charges.
  snapshot(team, revision, left, users) {
    const t = this.#teams.get(team)
    assert(t && units(revision) && revision > t.revision, 'Unknown team or stale snapshot')
    assert(t.holds === 0, 'Reconcile outstanding operations before replacing balances')
    assert(left === null || units(left))
    assert(Object.values(users).every(v => v === null || units(v)))
    Object.assign(t, { revision, left, users: new Map(Object.entries(users)), reserved: new Map() })
  }

  submit({ id, workspace, folder, person, domain }) {
    const f = this.#folders.get(folder)
    assert(f && workspace === f.actor.workspace, 'Folder outside authorized workspace')
    assert([id, person, domain].every(validId))
    const normalized = domain.trim().toLowerCase()
    assert(normalized && !/[@/:\s]/.test(normalized))
    const identity = key(workspace, folder, person, normalized)
    const existing = this.#jobs.get(id)
    if (existing) {
      assert(existing.identity === identity, 'Idempotency key reused for different input')
      return id
    }
    const candidate = key(workspace, person)
    // Reject duplicate jobs instead of exposing another folder’s lookup result.
    assert(!this.#people.has(candidate), 'Duplicate Apollo person in this workspace')
    const job = { id, f, identity, person, domain: normalized, state: 'pending', email: null }
    this.#jobs.set(id, job)
    this.#people.set(candidate, id)
    f.queue.push(job)
    return id
  }

  #blocker(f) {
    const a = f.actor
    const t = this.#teams.get(a.team)
    if (a.state !== 'active') return a.state
    const userLeft = t.users?.get(a.user)
    if (!units(t.left) || !units(userLeft)) return 'unknown_balance'
    if (!f.budget) return 'budget_exhausted'
    if (!t.left || !userLeft) return 'waiting_credit'
    if (f.held >= f.budget || t.holds >= t.left ||
        (t.reserved.get(a.user) ?? 0) >= userLeft) return 'waiting_reservation'
    return null
  }

  // One atomic scheduling decision. Production must use a DB transaction.
  // Changing folder means changing work. A job never changes its connection.
  claim() {
    const folders = [...this.#folders.values()]
    for (let offset = 0; offset < folders.length; offset++) {
      const i = (this.#cursor + offset) % folders.length
      const f = folders[i]
      if (!f.queue.length || this.#blocker(f)) continue
      const job = f.queue.shift()
      const a = f.actor
      const t = this.#teams.get(a.team)
      f.held++
      t.holds++
      t.reserved.set(a.user, (t.reserved.get(a.user) ?? 0) + 1)
      job.state = 'reserved'
      this.#cursor = (i + 1) % folders.length
      const ticket = Object.freeze({
        id: job.id, workspace: a.workspace, folder: f.folder,
        connection: a.connection, person: job.person, source: 'apollo'
      })
      this.#tickets.set(ticket, job)
      return ticket
    }
    return null
  }

  // Missing charge means the paid call might have completed. Keep its hold.
  // No automatic replay. A trusted reconciliation result can settle it later.
  settle(ticket, { charge = null, record = null } = {}) {
    const j = this.#tickets.get(ticket)
    assert(j, 'Unknown or already settled operation')
    if (charge === null) {
      j.state = 'unknown_charge'
      return
    }
    assert(charge === 0 || charge === 1, 'This example assumes a one-credit maximum')
    const f = j.f
    const a = f.actor
    const t = this.#teams.get(a.team)
    this.#tickets.delete(ticket)
    f.held--
    f.budget -= charge
    t.holds--
    t.left -= charge
    t.users.set(a.user, t.users.get(a.user) - charge)
    t.reserved.set(a.user, t.reserved.get(a.user) - 1)
    j.charge = charge
    // Fixtures mimic the server-side adapter's normalized result. Production
    // verifies its origin through the adapter, never a client-supplied label.
    if (!record) j.state = 'no_work_email'
    else if (record.source !== 'apollo' || record.person !== j.person ||
             record.currentEmployerDomain !== j.domain) j.state = 'needs_review'
    else if (record.type !== 'work' || record.status !== 'verified' ||
             typeof record.email !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(record.email) ||
             record.email.split('@')[1].toLowerCase() !== j.domain) j.state = 'no_work_email'
    else {
      j.state = 'verified_work'
      j.email = record.email
    }
  }

  inspect(workspace, id) {
    const j = this.#jobs.get(id)
    assert(j && j.f.actor.workspace === workspace, 'Unknown job')
    const state = j.state === 'pending' ? this.#blocker(j.f) ?? 'ready' : j.state
    return { state, email: j.email, charge: j.charge ?? null }
  }

  // Call once per sweep, including after reactivation. Emit once on transition.
  // A budget cap, missing snapshot, temporary hold or 429 never means trial end.
  sweep() {
    const byWorkspace = new Map()
    for (const a of this.#actors.values()) {
      const t = this.#teams.get(a.team)
      const flags = byWorkspace.get(a.workspace) ?? []
      if (a.state === 'trial_expired') flags.push('expired')
      else if (a.state === 'active' && (t.left === 0 || t.users?.get(a.user) === 0)) flags.push('zero')
      else flags.push('other')
      byWorkspace.set(a.workspace, flags)
    }
    for (const [workspace, flags] of byWorkspace) {
      let event = null
      if (flags.every(x => x === 'expired')) event = 'all_trials_expired'
      else if (flags.every(x => x === 'zero')) event = 'all_credits_exhausted'
      else if (!flags.includes('other')) event = 'all_expired_or_exhausted'
      if (event && event !== this.#previous.get(workspace)) this.#notices.push({ workspace, event })
      this.#previous.set(workspace, event)
    }
    return this.#notices.splice(0)
  }
}
