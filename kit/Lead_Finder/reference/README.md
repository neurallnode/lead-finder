# Scheduling reference

Use this executable model to specify worker behavior before wiring a real provider. The fixtures are fictional and use reserved example domains. No installation, network access, API credentials or billing actions are involved.

From the handoff root with Node.js 22 or 24, run

```sh
node --test reference/scheduler.test.mjs
```

The tests exercise 128 separately bound folders and 256 jobs. The model imposes no five-folder limit. This is a correctness example, not a throughput benchmark.

## Contract

1. `register` binds a folder to its approved workspace, connection, Apollo team and user. The folder stands for one campaign and one budget window. Each queue owns its jobs throughout their lifetime.
2. `snapshot` accepts a reconciled team balance and per-user allowances. The application assigns a strictly increasing revision from a serialized refresh. Resolve unlimited user allowances to the team balance only if the provider confirms them. Missing information stays unknown. Multiple connections to the same team cannot multiply the allowance.
3. `submit` requires an Apollo person ID and a resolved employer domain. Validate eligibility, current employment and suppressions upstream. IDs for jobs, folders and grants are globally unique within the simulation.
4. `claim` reserves at most one credit for a standard work-email lookup. One eligible folder receives a turn, then the scheduler moves on. If a folder has no funds, another folder runs only its own work. The model assumes the maximum one-credit cost was confirmed for the configured account. Personal data options, mobile and waterfall enrichment stay off.
5. `settle` receives a normalized result from a trusted Apollo adapter. A timeout leaves a hold until authoritative reconciliation. The model refuses balance replacement while reservations exist to avoid double counting. A charged lookup can yield no usable email. A second candidate needs its own approved job.
6. `sweep` emits one event per change in a workspace's aggregate condition. Zero credits, confirmed trial expiry and a mix are distinct. A refresh restoring available credits should trigger a new sweep before additional dispatch. `access` reflects trusted provider state, never a guessed expiry.

## Production boundary

This model is ephemeral. It deliberately omits database persistence, actual OAuth, HTTP retries, webhooks, an API server and delivery of notices. Ticket objects in these tests are process-local. In production use durable operation IDs, atomically reserve within a transaction, and enforce tenant identity and uniqueness in storage. Recheck grants and exclusions at dispatch. A domain match here is exact. Resolve approved aliases before invoking the model.

Use an indexed fair queue and durable notification outbox in production. Rate-limit by team and endpoint before dispatch. The model's rate-limit flag assumes a prefiltered eligibility decision. Require provider confirmation before leaving a paused state. Test database races and worker crashes separately. A passing simulation alone does not demonstrate production readiness or live API access.
