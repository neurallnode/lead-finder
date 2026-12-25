# Implementation order and completion checks

Build the following milestones as one working product. Use the existing repo’s stack where sensible. For a greenfield build use a TypeScript workspace, a Next.js web app, a standalone Node.js worker and PostgreSQL. Use the current supported [Node LTS](https://nodejs.org/en/about/previous-releases) and [Next.js LTS](https://nextjs.org/support-policy), verify compatibility and commit one lockfile. The reference tests ran on Node 24. The database exercises ran on PostgreSQL 17 and 19. No Redis or separate message broker is needed for the pilot.

## 1. A complete offline experience

Provide one documented development command that starts PostgreSQL, applies migrations, seeds the synthetic workspace and launches web and worker processes. Offer a separate production build command. Do not mix sample and live workspaces. Set a server-only mode and block sample login outside loopback development. Production fails closed if authentication, encryption, tenant isolation or live setup is missing.

Build the following modules. Boundaries are logical modules in two processes.

| Location | Responsibility |
| --- | --- |
| apps/web | Sign-in, workspace picker, campaign form, dashboard, server-only API routes, session checks, event stream and downloads |
| apps/worker | Cron, leases, per-folder scheduling, research, Apollo adapter, credit reservations, settlement, notifications and export jobs |
| packages/domain | Typed state machine, title dictionary, evidence score, normalization, deduplication and exclusion policy |
| packages/providers | Separate Meta, Google results, business summary and Apollo interfaces with deterministic fixtures and typed errors |
| packages/db | Migrations, restricted roles, repositories, connection-scoped transactions and test fixtures |
| packages/contracts | Generate runtime validators and a typed client from openapi.yaml. Keep provider DTOs private. |

Make the first-run experience concrete. From the demo login the user sees one fictional workspace and a prominent **Demo data** badge. In Connections, add an authorized demo grant, choose a folder and create a campaign using examples/campaign.json as defaults. Replace its illustrative folder ID with the created ID. Preview the search with automatic reveals off. Run Find brands, open Cutroom AI, inspect the two sources and the 85-point breakdown. The former employee must be absent. Reveal the best current candidate under a one-credit demo cap. Confirm the synthetic result, exhausted message and download. Run with a second folder and demonstrate that each folder completes only its own work. Reload after the worker restarts.

## 2. Data and transaction design

Start from database/001_schema.sql and database/README.md. The supplied schema implements the pilot core. Complete these migrations before accepting the live workflow.

| Extension | Required invariants |
| --- | --- |
| Identity and settings | Add owner identity and grant state to connections, provider cycle, refresh version, expiry, verification times, masked label, consent and policy version. Keep encrypted credentials in a vault. Membership must separately authorize using a grant. |
| Creator profile and runs | Add creator preferences, scheduled slot, immutable configuration snapshot, timezone, run status, pause flag, counts and state version. Use a unique scheduled occurrence key, even if the scheduler restarts. |
| Opportunities | Add one row per workspace, run, normalized brand and program. Link evidence, original event date, coverage, feature values, score version and candidate ranks. Keep candidates hidden outside the authorizing workspace and approved user scope. |
| Provider operations | Add period and per-provider budgets, rate windows, last served time, dispatch timestamps, reconciliation status, normalized reason codes, source connection on contact observations, safe audit events and an idempotency store. A blocked lookup keeps its original grant. |
| Progress and alerts | Add a durable outbox committed with each state change. Give progress events increasing run-local sequence IDs. Deduplicate notices by workspace, condition and episode. Store read markers per user. |
| Exports and deletion | Store creator, permission snapshot, selected run, format, storage reference, expiry and revocation. On removal erase data according to applicable retention requirements while keeping only necessary suppression markers. |

Use composite workspace keys and forced row-level security on every new tenant table. Treat separate clients as separate workspaces. One Apollo team belongs to one workspace in this pilot. Use explicit transaction-local role and membership claims. Provision users, new grants and folder bindings via a narrow, trusted service. Never give the web role service-role privileges. Use a separate permission-checked service to read or decrypt eligible contact fields. Apply provenance and access filters even to cached contacts. A suppression overrides caches and any existing export. Follow [OWASP tenant guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) and [secrets management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html).

## 3. Durable execution and switching

Persist one run and its initial job before acknowledging a start request. Idempotency keys are unique per actor, workspace, resource and action. Store the canonical request fingerprint and resulting resource ID. An exact replay returns the existing result. A changed payload with the same key returns 409. Do not cache OAuth exchange secrets in this mechanism.

Select eligible workspaces fairly, then use least-recently-served folder order and FIFO inside each folder. Use a single bounded job per turn. Skip sleeping, exhausted or otherwise blocked work and schedule at the next meaningful time. Use a short transaction with [FOR UPDATE SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html), an unpredictable lease token and expiry. Reclaim only expired jobs proven not sent. Confirm grant, suppressions, current employer, allowance and price again at dispatch. A second connection for the same team cannot increase its capacity. Store grants as rows, never numbered environment variables or a raw-key folder.

The SQL reservation debits net balances once. Keep aggregate team, connection, run and period accounting in the same transaction. Do not subtract holds twice. Block paid work when credit data is stale. Serialize refresh and protect updates with a monotonically increasing snapshot generation. An immediate unchanged balance can reflect provider lag. Cap locally available funds by the conservative reconciled remainder. Never use a delayed snapshot to reissue a spent credit.

| Scenario | Worker action |
| --- | --- |
| Job ready | Reserve once, commit, then claim the reserved attempt with a conditional update to sent. Only the winner sends. |
| Restart after reservation | Query the attempt. A never-sent reservation can be claimed once. A sent record without a result moves to uncertain. |
| Result received | Complete settlement, validate allowed fields, store the result and append an event in one transaction. Resolve only unused holds of the same cycle. |
| Missing email | Record actual cost if known. Try a different current person at that company only if the backup cap allows. |
| Account credits exhausted | Save the cursor under that grant. Process the next ready folder’s own jobs. Confirm credit renewal before resuming the original job. |
| All exhausted | Once per episode show “All connected accounts are out of credits. Your pending lookups are saved.” Distinguish access failures, actual trial expiry and mixed states. |
| Pause, cancel or removal | Stop new dispatch. Cancel pending work when requested. Reconcile sent requests even after cancellation. On disconnect remove vault access and hide affected contact data per policy. |

Use a separate operation for every selected person. A run-level soft target never increases a hard credit cap. A paid operation with an uncertain outcome is not eligible for automatic failover. For the pilot use a 60-second lease renewed every 20 seconds, worker heartbeat, a bounded retry budget and a reconciliation view. These are tuning defaults. The database and async worker must remain authoritative if a user closes a tab.

## 4. Product quality and acceptance

- Design a compact desktop workspace with navigation for Discover, Brands, Contacts, Connections and History. Use restrained color, readable typography, a fast filterable table and a details drawer. Include narrow screens, visible focus styles, keyboard operation, meaningful empty states, retry actions and accessible labels. Keep “No coverage”, “No matching contact” and “Waiting for credits” distinct.
- Show each brand once per program. Display the source and observation date. Keep paid, affiliate, gifted, unknown and ad-only signals distinct. Rank for India and global eligibility. Do not equate active ads with creator budget.
- Offer first, selected and all-eligible reveals, an upper bound on cost and explicit caps. Use the manual mode on initial setup. When the user enables automation, apply it to qualifying new results. Support a configurable schedule like 09:00 Asia/Kolkata. Default daily target of 50 brands is aspirational. Show actual counts and why work stopped.
- Exports must be real CSV and XLSX files. Use plain string cells, prevent spreadsheet formula execution, authorize every download, expire quickly, audit access and invalidate stale downloads after exclusions. Apply source filtering and export permissions at download time. Never place secrets in results. No outreach or outbound notifications to third parties.
- Track eligible brands, suppressed results, duplicate lookups avoided, net spend, unresolved operations, provider failures, age of oldest pending job and cost per unique verified address. Log only opaque IDs, status, duration and error code. Do not log response bodies or access tokens.

## 5. Release sequence

1. Run model tests, SQL checks, a real overlapping-worker test, API validation and browser tests for login through export. Keep CI fixture-only. Include replay, stale last-credit balance, revoked credentials, closed browser, temporary rate limit, crash after dispatch, and a subscription that ended with no explicit expiry flag.
2. Confirm production builds, automatic migrations, graceful shutdown and recovery. Seed two tenants and attempt cross-tenant reads, writes, exports, suppressions and event subscriptions. All unauthorized operations fail without revealing record existence.
3. Add the provider interfaces from docs/PROVIDERS.md. Test read-only live capabilities only when configured. Display missing scopes or product approval explicitly. For a paid smoke test require operator-enabled live spend and a known charge bound. Compare the ledger and provider balance. Do not claim success for a connector only exercised by a mock.
4. Ship an internal pilot first. Obtain appropriate Apollo partner/data rights before enabling other customer accounts. Document environment variables, setup commands, rollback and diagnostic steps. Do not auto-publish or send pitches.
