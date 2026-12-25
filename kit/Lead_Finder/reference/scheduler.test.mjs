import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from './scheduler.mjs'

const setup = (s, i, opts = {}) => s.register({
  workspace: 'w', folder: 'f' + i, connection: 'c' + i,
  team: 't' + i, user: 'u' + i, budget: 4, ...opts
})
const offer = (s, i, id, opts = {}) => s.submit({
  id, workspace: 'w', folder: 'f' + i, person: 'person-' + id, domain: 'brand.example', ...opts
})
const record = (ticket, opts = {}) => ({
  source: 'apollo', person: ticket.person, currentEmployerDomain: 'brand.example',
  email: 'owner@brand.example', type: 'work', status: 'verified', ...opts
})
function scenario() {
  const s = new Scheduler()
  setup(s, 1)
  s.snapshot('t1', 1, 1, { u1: 1 })
  offer(s, 1, 'a')
  return s
}

test('arbitrary folder count, fair rotation and immutable ownership', () => {
  const s = new Scheduler()
  for (let i = 0; i < 128; i++) {
    setup(s, i)
    s.snapshot('t' + i, 1, 2, { ['u' + i]: 2 })
    offer(s, i, 'a' + i)
    offer(s, i, 'b' + i)
  }
  for (const prefix of ['a', 'b']) for (let i = 0; i < 128; i++) {
    const ticket = s.claim()
    assert.equal(ticket.id, prefix + i)
    assert.equal(ticket.connection, 'c' + i)
    assert.throws(() => { ticket.connection = 'other' }, TypeError)
    s.settle(ticket, { charge: 1 })
  }
  assert.equal(s.claim(), null)
})

test('a blocked folder remains pinned while another runs its own work', () => {
  const s = scenario()
  s.snapshot('t1', 2, 0, { u1: 0 })
  setup(s, 2)
  s.snapshot('t2', 1, 2, { u2: 2 })
  offer(s, 2, 'b')
  const b = s.claim()
  assert.equal(b.connection, 'c2')
  assert.equal(b.id, 'b')
  s.settle(b, { charge: 1 })
  assert.equal(s.claim(), null)
  assert.equal(s.inspect('w', 'a').state, 'waiting_credit')
  assert.deepEqual(s.sweep(), [])
  assert.throws(() => s.snapshot('t1', 1, 7, { u1: 7 }), /stale/)
  s.snapshot('t1', 3, 2, { u1: 2 })
  assert.equal(s.claim().connection, 'c1')
})

test('shared team balance permits just one last reservation across users', () => {
  const s = scenario()
  setup(s, 2, { team: 't1', workspace: 'v' })
  s.snapshot('t1', 2, 1, { u1: 2, u2: 3 })
  offer(s, 2, 'b', { workspace: 'v' })
  const first = s.claim()
  assert.equal(s.claim(), null)
  assert.equal(s.inspect('v', 'b').state, 'waiting_reservation')
  assert.deepEqual(s.sweep(), [])
  s.settle(first, { charge: 1 })
  assert.equal(s.inspect('v', 'b').state, 'waiting_credit')
  assert.equal(s.claim(), null)
})

test('two grants for the same team and user cannot double their cap', () => {
  const s = scenario()
  setup(s, 2, { team: 't1', user: 'u1' })
  s.snapshot('t1', 2, 9, { u1: 1 })
  offer(s, 2, 'b')
  const a = s.claim()
  assert.equal(s.claim(), null)
  s.settle(a, { charge: 0 })
  assert.equal(s.claim().id, 'b')
})

test('a timed-out paid call stays held until explicit settlement', () => {
  const s = scenario()
  offer(s, 1, 'b')
  const a = s.claim()
  s.settle(a)
  assert.equal(s.inspect('w', 'a').state, 'unknown_charge')
  assert.throws(() => s.snapshot('t1', 2, 1, { u1: 1 }), /Reconcile/)
  assert.equal(s.claim(), null)
  assert.deepEqual(s.sweep(), [])
  s.settle(a, { charge: 0 })
  assert.throws(() => s.settle(a, { charge: 1 }), /already settled/)
  assert.equal(s.claim().id, 'b')
})

test('campaign budget remains binding after provider balance refresh', () => {
  const s = new Scheduler()
  setup(s, 1, { budget: 1 })
  s.snapshot('t1', 1, 12, { u1: 4 })
  offer(s, 1, 'a')
  offer(s, 1, 'b')
  const a = s.claim()
  assert.equal(s.claim(), null)
  s.settle(a, { charge: 1 })
  s.snapshot('t1', 2, 12, { u1: 4 })
  assert.equal(s.inspect('w', 'b').state, 'budget_exhausted')
  assert.equal(s.claim(), null)
  assert.deepEqual(s.sweep(), [])
})

test('unknown balances, missing access and rate limits do not signal expiry', () => {
  const s = scenario()
  s.snapshot('t1', 2, 7, {})
  assert.equal(s.inspect('w', 'a').state, 'unknown_balance')
  assert.equal(s.claim(), null)
  s.snapshot('t1', 3, 7, { u1: 7 })
  for (const state of ['rate_limited', 'needs_connection']) {
    s.access('c1', state)
    assert.equal(s.claim(), null)
    assert.deepEqual(s.sweep(), [])
  }
  s.access('c1', 'active')
  assert.equal(s.claim().id, 'a')
})

test('job idempotency and duplicate protection survive a successful lookup', () => {
  const s = scenario()
  const a = s.claim()
  assert.equal(offer(s, 1, 'a'), 'a')
  assert.throws(() => offer(s, 1, 'a', { person: 'other' }), /Idempotency/)
  s.settle(a, { charge: 1, record: record(a) })
  assert.deepEqual(s.inspect('w', 'a'), { state: 'verified_work', email: 'owner@brand.example', charge: 1 })
  assert.throws(() => offer(s, 1, 'b', { person: 'person-a' }), /Duplicate/)
  assert.equal(s.claim(), null)
})

test('non-Apollo, unrelated, personal, unverified or missing emails remain blank', () => {
  for (const overrides of [{ source: 'website' }, { source: 'model' }, { person: 'other' },
    { currentEmployerDomain: 'other.example' }, { type: 'personal' }, { status: 'unverified' },
    { email: 'owner@other.example' }, { email: null }]) {
    const s = scenario()
    const a = s.claim()
    s.settle(a, { charge: 1, record: record(a, overrides) })
    const result = s.inspect('w', 'a')
    assert.equal(result.email, null)
    assert.equal(result.charge, 1)
  }
})

test('workspace ownership prevents re-binding and cross-workspace reads', () => {
  const s = scenario()
  assert.throws(() => setup(s, 2, { connection: 'c1', workspace: 'v' }), /rebind/)
  assert.throws(() => offer(s, 1, 'b', { workspace: 'v' }), /authorized/)
  assert.throws(() => s.inspect('v', 'a'), /Unknown job/)
})

test('all exhausted is emitted once per episode and is distinct from expiry', () => {
  const s = scenario()
  setup(s, 2)
  s.snapshot('t2', 1, 0, { u2: 0 })
  assert.deepEqual(s.sweep(), [])
  s.settle(s.claim(), { charge: 1 })
  assert.deepEqual(s.sweep(), [{ workspace: 'w', event: 'all_credits_exhausted' }])
  assert.deepEqual(s.sweep(), [])
  s.snapshot('t1', 2, 4, { u1: 3 })
  assert.deepEqual(s.sweep(), [])
  s.snapshot('t1', 3, 0, { u1: 0 })
  assert.equal(s.sweep()[0].event, 'all_credits_exhausted')
  s.access('c1', 'trial_expired')
  assert.equal(s.sweep()[0].event, 'all_expired_or_exhausted')
  s.access('c2', 'trial_expired')
  assert.equal(s.sweep()[0].event, 'all_trials_expired')
  assert.deepEqual(s.sweep(), [])
})

test('a positive balance alone cannot reactivate an expired grant', () => {
  const s = scenario()
  s.access('c1', 'trial_expired')
  s.snapshot('t1', 2, 5, { u1: 5 })
  assert.equal(s.claim(), null)
  assert.equal(s.inspect('w', 'a').state, 'trial_expired')
  s.access('c1', 'active')
  assert.equal(s.claim().connection, 'c1')
})
