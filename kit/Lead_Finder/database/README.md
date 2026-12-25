# Lead Finder database reference

PostgreSQL 17+ starting point for the pilot. Use a fresh disposable database first. The migration creates schema `lf` and cluster-wide group roles `lf_app` and `lf_worker` once. Adapt role creation if the host provisions its own roles. A dedicated migrator owns the schema. The fixture test needs a test superuser and rolls back.

```sh
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f 001_schema.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f 002_selfcheck.sql
```

Validated in one PostgreSQL 17.5 session using PGlite. The checks cover tenant isolation, secret access, contact source, pinned job identity, suppression, duplicate dispatch and one remaining credit. Before release run the last-credit test from two independent sessions on the production database engine. Exactly one transaction should reserve that credit.

## Trust and membership

- Give separate trusted backend logins permission to assume only their own non-login group role. Use `SET LOCAL ROLE lf_app` or `SET LOCAL ROLE lf_worker` inside each transaction. Bind server-authenticated UUIDs with `SELECT set_config('app.workspace_id',$1,true), set_config('app.user_id',$2,true)`. Pass the current API user's identity or a provisioned worker principal with a worker membership. Commit or roll back before returning the connection to the pool.
- Clients must never have database credentials or arbitrary SQL access. Custom settings are claims from the trusted application. RLS checks registered membership and the active workspace. All human members of a workspace share its visible metadata. Use separate workspaces for separate clients.
- An isolated onboarding service provisions workspaces, memberships, verified Apollo team IDs, connections and folder assignments. Keep that service outside runtime roles. Only UUID references to secrets reach the DB. The web role cannot read those references or encrypted emails. Use a dedicated authorized read/export service with suppression checks and narrowly scoped decrypt permission. Never expose worker credentials to the browser.
- One Apollo team maps to one workspace in this pilot. Multiple authorized users of the team share one team row. Adding a key for an existing identity updates its vault entry. Assign a new folder for a different authorized connection. To support pre-connection onboarding, keep unsaved searches in draft storage until a folder is bound.

## Worker contract

1. Pick an eligible workspace in round-robin order from a trusted scheduler. Within it, claim ready jobs in short transactions using `FOR UPDATE SKIP LOCKED`, a fresh lease token and an expiry. Never change the connection of a queued job. A different workspace may process its own jobs while this one waits.
2. Create runs using the campaign cap. Before reserving a lookup, validate the current employer, permission, work domain policy, active exclusions, cost bound and freshness of Apollo balances. Keep local team and user availability at or below observed spendable capacity after holds and period caps. A zero or stale balance blocks new reservations. Store the earlier of the cycle boundary and snapshot expiry as `valid_until`. Refresh under the same locks as reservations to avoid restoring stale funds.
3. In a short transaction call `SELECT lf.reserve_email($1,$2,$3)` with job UUID, lease token and the verified maximum credit charge. The function locks the job and debits the team, connection and run. On error roll back, distinguish access loss from low credit, then update the job separately using its lease token. A run cap never increases automatically.
4. Commit the reservation. Transition the matching attempt from reserved to sent once with a conditional update before calling Apollo. Only the caller that wins that update can send. Keep network calls outside database transactions. Never resubmit an ambiguous dispatch. Hold its funds until reconciled.
5. Implement settlement in the worker. Atomically lock the attempt, write only validated Apollo fields, record actual charges, return any unused hold exactly once under the same budget locks, and close the job. Never credit a new cycle for a prior-cycle hold. Reconcile before reset. Recheck all suppressions after decryption and immediately before display or export.

This reference covers the core schema and reservation transaction. The implementation still owns onboarding, auth integration, dispatch, settlement, budget reconciliation, audit events, retention, encryption and the export service.

## Overlapping worker check

The included race-test.mjs also passed with a temporary local PostgreSQL 19.0 cluster and two overlapping worker sessions. It observed the second session waiting on a real database lock, then verified a single debit and a single attempt. The isolated simulation separately exercises shared budgets across connections.

For this check use a fresh, disposable local PostgreSQL cluster with no lf roles or schema and an empty database whose name starts with lf_test_. From an isolated copy of this database folder, install pg 8. Provide PGHOST as 127.0.0.1, PGPORT, PGUSER, PGPASSWORD and PGDATABASE via the test environment. Set LF_EMPTY_LOCAL_CLUSTER to yes and run `node race-test.mjs`. It runs both SQL files itself and commits synthetic race fixtures. Drop the disposable cluster after the check. Do not point this test at a shared or production cluster.
