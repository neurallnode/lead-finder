# Lead Finder | Codex handoff

**Purpose** • Build a working lead research product for an India-based tech creator. This package contains a blueprint, small runnable reference implementations and tests. Codex still needs to build the web app, live integrations and durable worker.

## Give Codex this instruction

> Open this project, read AGENTS.md, ARCHITECTURE.md, docs/BUILD.md and openapi.yaml, then implement the working Lead Finder MVP. Run the included tests first. Build the full synthetic flow locally, then wire real integrations behind explicit configuration. Keep contacts exclusively sourced from Apollo and keep each job on its authorized connection. Test the UI, persistent queue, credit reservations, recovery and exports. Start the app locally and provide the URL, setup commands, test results and remaining live-access requirements. Do not stop at a plan.

For a new project, extract the archive into a clean folder and open it in Codex. For an existing project, keep this folder inside it as a design reference. Preserve existing instructions, code and dependency conventions. Copy no credentials into chat or the project.

## What is included

| File | Use |
| --- | --- |
| AGENTS.md | Product rules and completion criteria for Codex |
| ARCHITECTURE.md | Full searchable guide, diagram, source links, permission matrix and worker rules |
| docs/BUILD.md | Implementation order, UI, state transitions, missing migrations and release checks |
| docs/PROVIDERS.md | Apollo field mapping, Meta and Google coverage, limits, failure handling and links |
| openapi.yaml | Lead Finder’s HTTP contract with 21 operations. Product sign-in is handled by the auth library. |
| database/ | PostgreSQL schema, atomic reservation function, rollback checks and two-session race test |
| reference/ | Offline scheduling, evidence scoring and contact selection with automated tests |
| examples/ | Synthetic campaign, discovery, lookup and export cases |
| VERIFICATION.md | Tests performed on this package and remaining checks |

## Quick local check

With Node.js 24 LTS or another compatible supported LTS version, run these commands from the extracted directory. No install, keys or network calls are needed for this check.

```sh
node --test reference/*.test.mjs
node reference/demo.mjs
```

On a shell that does not expand globs, use `node --test reference/scheduler.test.mjs reference/discovery.test.mjs`. Database checks have a separate setup in database/README.md.

## Decision on switching

There is no app-level slot limit of five. Each approved folder has its own work. When a worker cannot proceed, it moves to the next ready folder and leaves the blocked request saved for its original account. A replacement key for the same identity just updates the existing connection. The design excludes transferring the same task between personal self-serve accounts to consume successive free trials.

## What needs live setup

Use an eligible Apollo account with the required endpoints, a secrets manager, an approved source for Google results, and eligible ad data for the countries you target. A customer-facing Apollo integration requires authorization and appropriate data rights. Production needs authentication and database configuration. Use synthetic mode as long as these are unavailable. No messages are sent.
